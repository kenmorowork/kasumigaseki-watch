// Collect new releases from the official sources and merge them into data/releases.json.
// Usage: node scripts/collect.mjs            (live)
//        node scripts/collect.mjs --fixtures (reads test/fixtures/<id>.* instead of the network)
import { existsSync, readFileSync, readdirSync } from "node:fs";
import {
  RULES, readJSON, writeJSON, p, parseFeedDate, findDates, decodeEntities, stripTags, decodeBytes, stageFor, isDropped,
  classify, autoTheme, urlKey, EXCLUDE, jstParts, parseDeadline, parseOffice, egovId,
} from "./lib.mjs";

const FIX = process.argv.includes("--fixtures");
const UA = "KasumigasekiWatchBot/1.0 (public-interest news index; contact via site)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(src) {
  if (FIX) {
    const f = readdirSync(p("test/fixtures")).find((x) => x.startsWith(src.id + "."));
    if (!f) throw new Error("no fixture");
    return decodeBytes(readFileSync(p("test/fixtures", f)));
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch(src.url, { headers: { "user-agent": UA, "accept-language": "ja" }, signal: ctl.signal, redirect: "follow" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    return decodeBytes(new Uint8Array(await res.arrayBuffer()), res.headers.get("content-type") || "");
  } finally { clearTimeout(t); }
}

// ---- RSS 1.0 (RDF) and RSS 2.0 ----
function parseRss(xml) {
  const items = [];
  for (const m of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const body = m[1], about = (m[0].match(/rdf:about="([^"]+)"/) || [])[1];
    const tag = (n) => { const x = body.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`, "i")); return x ? decodeEntities(x[1]).trim() : ""; };
    const title = stripTags(tag("title"));
    const link = (tag("link") || about || "").trim();
    const d = parseFeedDate(tag("dc:date") || tag("pubDate") || tag("date"));
    const desc = tag("description");
    const deadline = parseDeadline(desc), office = parseOffice(desc);
    if (title && link) items.push({ title, url: link, date: d?.date || "", time: d?.time || "", deadline, office });
  }
  return items;
}

// ---- list pages: anchors that match the source's link pattern, dated by the nearest date ----
function parsePage(html, src) {
  const rx = new RegExp(src.link);
  const body = html.replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, "");
  // Blocks roughly equal one list row.
  const blocks = body.split(/<(?=(?:li|tr|dt|dd|p|h\d)[\s>])/i);
  let lastDate = "";
  const items = [];
  for (const b of blocks) {
    const text = stripTags(b);
    const ds = findDates(text);
    const blockDate = ds.length ? ds[0].date : "";
    for (const a of b.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      let url;
      try { url = new URL(decodeEntities(a[1]), src.url).href; } catch { continue; }
      if (!rx.test(url)) continue;
      const title = stripTags(a[2]);
      const date = blockDate || lastDate;
      if (title.length < 6 || !date) continue;
      items.push({ title, url, date, time: "" });
    }
    if (ds.length) lastDate = ds[ds.length - 1].date;
  }
  return items;
}

// ---- 官報: newest issue links (本紙 h / 号外 g) per day ----
function parseKanpo(html, src) {
  const out = {};
  for (const m of html.matchAll(/href=["']([^"']*?(\d{8})\/\2([hgtc])\d+\/\2\3\d+0000f\.html)["']/gi)) {
    const url = new URL(m[1], src.url).href, day = m[2], kind = { h: "本紙", g: "号外", t: "特別号外", c: "政府調達" }[m[3].toLowerCase()];
    (out[day] ||= {})[kind] ||= url;
  }
  return out;
}

function subFor(src, url) {
  try {
    const u = new URL(url);
    if (src.subByHost?.[u.host]) return src.subByHost[u.host];
    for (const [k, v] of Object.entries(src.subByPath || {})) if (u.pathname.startsWith(k)) return v;
  } catch {}
  return "";
}

const db = readJSON("data/releases.json");
const known = new Set(db.releases.map((r) => urlKey(r["出典URL"])));
const byKey = new Map(db.releases.map((r) => [urlKey(r["出典URL"]), r]));
let deadlinesFilled = 0;
const now = new Date();
const today = jstParts(now).date;
const status = [];
const added = [];
let kanpo = existsSync(p("data/kanpo.json")) ? readJSON("data/kanpo.json") : {};

const cutoff = new Date(new Date(today + "T00:00:00+09:00").getTime() - (RULES.maxAgeDays || 14) * 864e5)
  .toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
for (const src of readJSON("config/sources.json").sources) {
  const st = { id: src.id, org: src.org, type: src.type, url: src.url, ok: false, found: 0, added: 0, error: "" };
  try {
    const text = await get(src);
    if (src.type === "kanpo") {
      const k = parseKanpo(text, src);
      st.found = Object.keys(k).length;
      kanpo = { ...kanpo, ...k };
      st.ok = st.found > 0;
      if (!st.ok) st.error = "官報の号へのリンクが見つからない（ページの作りが変わった可能性）";
    } else {
      let items = src.type === "rss" ? parseRss(text) : parsePage(text, src);
      if (src.keep) items = items.filter((i) => src.keep.some((k) => i.url.includes(k)));
      if (src.drop) items = items.filter((i) => !isDropped(src, i.url, i.title));
      items = items.filter((i) => !EXCLUDE.test(i.title));
      st.found = items.length;
      st.ok = items.length > 0;
      if (!st.ok) st.error = "項目が0件（ページの作りが変わったか、取得を拒否された可能性）";
      for (const it of items) {
        const key = urlKey(it.url);
        if (known.has(key)) {
          // 既にある意見募集の締切が空なら、フィードの締切で埋める
          const old = byKey.get(key);
          if (old && it.deadline && !old["意見募集締切"]) { old["意見募集締切"] = it.deadline; deadlinesFilled++; }
          if (old && it.office && !old["部局"]) old["部局"] = it.office;
          continue;
        }
        known.add(key);
        let date = it.date || today, memo = it.date ? "" : "日付が取れず取得日を入れた";
        // 一覧ページの本文にある催しの日付などを掲載日と取り違えないよう、未来の日付は取得日にする
        if (date > today) { memo = `掲載日が未来の日付（${date}）だったため取得日を入れた`; date = today; }
        // 一覧ページが過去の発表まで載せている場合に、古い発表を新着として入れない
        if (date < cutoff) { st.old = (st.old || 0) + 1; continue; }
        const kind = classify(src.org, it.title);
        const th = autoTheme(kind.name, it.title);
        added.push({
          "掲載日": date, "時刻": it.time, "発表元": src.org, "部局": subFor(src, it.url) || it.office || "", "見出し": it.title,
          "種類": kind.name, "制度が動く": kind.moves ? "はい" : "いいえ", "テーマ": th?.name || "",
          "対象": th ? RULES.autoWho : "", "段階": stageFor(kind.name, it.title), "出典URL": it.url, "施行日": "", "意見募集締切": it.deadline || "",
          "取得方法": src.type === "rss" ? "RSS" : "ページ読み取り", "メモ": memo,
          "取得日": today, "状態": "掲載中", "テーマ自動": !!th,
        });
        st.added++;
      }
    }
  } catch (e) {
    st.error = String(e.message || e).slice(0, 200);
  }
  status.push(st);
  if (!FIX) await sleep(1500);
}

// e-Gov detail pages: fill 意見募集締切 for open consultations the feed no longer lists (at most 25 a run).
{
  // 意見募集は原則30日以上なので、掲載から45日以内のものを見る
  const since = new Date(new Date(today + "T00:00:00+09:00").getTime() - 45 * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  const need = [...added, ...db.releases]
    .filter((r) => r["種類"] === "意見募集" && !r["意見募集締切"] && egovId(r["出典URL"]) && r["掲載日"] >= since)
    .slice(0, FIX ? 0 : 25);
  let n = 0, fail = 0;
  for (const r of need) {
    try {
      const html = await get({ id: "egov-detail", url: r["出典URL"] });
      const dl = parseDeadline(html);
      if (dl) { r["意見募集締切"] = dl; n++; } else fail++;
    } catch { fail++; }
    await sleep(1500);
  }
  deadlinesFilled += n;
  if (need.length) console.log(`e-Gov detail pages: deadline found ${n}/${need.length}${fail ? ` (not found ${fail})` : ""}`);
}

// IDs: KW-YYYYMMDD-NNN, numbered after the highest existing number for that day.
const maxN = {};
for (const r of db.releases) { const [, d, n] = r.ID.split("-"); maxN[d] = Math.max(maxN[d] || 0, +n); }
added.sort((a, b) => (a["掲載日"] + a["時刻"]).localeCompare(b["掲載日"] + b["時刻"]));
for (const r of added) { const d = r["掲載日"].replace(/-/g, ""); maxN[d] = (maxN[d] || 0) + 1; r.ID = `KW-${d}-${String(maxN[d]).padStart(3, "0")}`; }
const ordered = (r) => ({ ID: r.ID, ...r });

db.releases = [...added.map(ordered), ...db.releases].sort((a, b) => (b["掲載日"] + (b["時刻"] || "")).localeCompare(a["掲載日"] + (a["時刻"] || "")) || a.ID.localeCompare(b.ID));
db.updated = now.toISOString();
writeJSON("data/releases.json", db);
writeJSON("data/kanpo.json", Object.fromEntries(Object.entries(kanpo).sort().reverse().slice(0, 14)));
writeJSON("data/source-status.json", { checked: now.toISOString(), sources: status });
writeJSON("data/last-added.json", added.map(ordered));

const bad = status.filter((s) => !s.ok);
console.log(`deadlines filled ${deadlinesFilled}`);
console.log(`added ${added.length}; sources ok ${status.length - bad.length}/${status.length}`);
for (const s of status) console.log(`${s.ok ? "OK " : "NG "} ${s.org.padEnd(6, "　")} found=${s.found} added=${s.added} ${s.error}`);
