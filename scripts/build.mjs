// Build docs/index.html from Ken's page (template/source-v2.html) and data/releases.json.
// The template keeps its design; only the data parts are swapped. If the template changes
// and a marker is no longer found, the build stops rather than publishing a broken page.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { RULES, readJSON, p, jstParts } from "./lib.mjs";

const DAYS = 14;
const db = readJSON("data/releases.json");
const kanpo = existsSync(p("data/kanpo.json")) ? readJSON("data/kanpo.json") : {};
let html = readFileSync(p("template/source-v2.html"), "utf8");

const swap = (label, re, to) => {
  if (!re.test(html)) throw new Error(`build: marker not found: ${label}`);
  html = html.replace(re, to);
};
const js = (v) => JSON.stringify(v);

// Window: the newest DAYS calendar days that have releases.
const dates = [...new Set(db.releases.map((r) => r["掲載日"]))].sort().reverse();
const keep = new Set(dates.slice(0, DAYS));
const rows = db.releases.filter((r) => keep.has(r["掲載日"]) && r["状態"] !== "非掲載");
const themeKey = (name) => RULES.themes.find((t) => t.name === name)?.key || "";

// 1. Data rows. Extra columns 6, 7 and 8 carry theme key, 対象 and 意見募集締切 from the database.
const D = rows.map((r) => [r["発表元"], r["部局"] || "", r["掲載日"], r["時刻"] || "", r["見出し"], r["出典URL"], themeKey(r["テーマ"]), r["対象"] || "", r["意見募集締切"] || ""]);
swap("D", /const D=\[\n[\s\S]*?\n\];/, `const D=[\n${D.map(js).join(",\n")}\n];`);

// 2. Kinds, from config/rules.json (same rules the collector uses).
const K = RULES.kinds.map((k) => {
  const cond = [k.orgs.length ? `${js(k.orgs)}.includes(r[0])` : "", k.re && k.re !== ".*" ? `/${k.re}/.test(r[4])` : ""].filter(Boolean).join("||") || "true";
  return `[${js(k.name)},${js(k.color)},${k.moves},r=>${cond}]`;
});
swap("K", /const K=\[\n[\s\S]*?\n\];/, `const K=[\n${K.join(",\n")}\n];`);

// 3. Theme and 対象 come from the database first, then the hand-tag list in the template.
swap("forEach",
  /D\.forEach\(r=>\{r\.kind=K\.find\(k=>k\[3\]\(r\)\);const l=LF\.find\(x=>r\[5\]\.includes\(x\[0\]\)\);if\(l\)\{r\.th=TH\.find\(t=>t\[0\]===l\[1\]\);r\.who=l\[2\]\}\}\);/,
  `D.forEach(r=>{r.kind=K.find(k=>k[3](r));const l=LF.find(x=>r[5].includes(x[0]));const tk=r[6]||(l&&l[1]);if(tk){r.th=TH.find(t=>t[0]===tk);r.who=r[7]||(l&&l[2])||${js(RULES.autoWho)}}});`);

// 4. "Recent" = the two newest days, and their label.
const recent = dates.slice(0, 2).sort();
const md = (s) => { const [, m, d] = s.split("-").map(Number); return [m, d]; };
const [m1, d1] = md(recent[0]), [m2, d2] = md(recent[recent.length - 1]);
const label = recent.length < 2 ? `${m2}月${d2}日` : m1 === m2 ? `${m1}月${d1}日〜${d2}日` : `${m1}月${d1}日〜${m2}月${d2}日`;
swap("RECENT", /const RECENT=\[[^\]]*\];/, `const RECENT=${js(recent)};`);
swap("recent label", /\d+月\d+日〜(?:\d+月)?\d+日の新着/g, `${label}の新着`);

// 5. Last-updated line in the masthead.
const u = jstParts(new Date(db.updated));
const [y, mo, da] = u.date.split("-").map(Number);
swap("proto", /<span class="proto">[^<]*<\/span>/, `<span class="proto">最終更新 ${y}年${mo}月${da}日 ${u.time}　各省庁の公式サイトから毎朝自動取得</span>`);

// 6. 官報: the two newest days.
const kd = Object.keys(kanpo).sort().reverse().slice(0, 2);
if (kd.length) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const part = (day) => { const [, m, d] = [day.slice(0, 4), +day.slice(4, 6), +day.slice(6)]; return `${m}月${d}日 ` + Object.entries(kanpo[day]).map(([k, url]) => `<a href="${esc(url)}">${k}</a>`).join("・"); };
  swap("kanpo", /<div class="kanpo">[\s\S]*?<\/div>/, `<div class="kanpo">官報 ${kd.map(part).join("　")}</div>`);
}

writeFileSync(p("docs/index.html"), html);
writeFileSync(p("docs/data.json"), JSON.stringify({ updated: db.updated, releases: rows }));
console.log(`built docs/index.html: ${rows.length} releases over ${keep.size} days, recent=${label}`);
