// Checks drafts before anyone (or anything) posts them. Reads Muse's drafts_<date>.json or ours.
//   node scripts/qa.mjs [file.json ...]      default: data/drafts/<today>.json
// Writes data/qa/<date>.json and prints one line per post. Exit code 1 only with --strict and an error.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { readJSON, writeJSON, p, jstParts, egovId } from "./lib.mjs";
import { xLength, X_MAX, OFFICIAL, BANNED, COMPLIANCE, findHit, daysBetween, THREADS_MAX, CHAIN_MAX, threadsLength, threadsParts, xPostText } from "./post-rules.mjs";

const today = jstParts(new Date()).date;
const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!files.length) files.push(p(`data/drafts/${today}.json`));
const db = readJSON("data/releases.json");
const dlById = {};
for (const r of db.releases) { const id = egovId(r["出典URL"]); if (id && r["意見募集締切"]) dlById[id] = r["意見募集締切"]; }
const closeDate = (s) => { const [d, t] = s.split(" "); return t === "00:00" ? new Date(new Date(d + "T00:00:00+09:00").getTime() - 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }) : d; };
const MIN_LEFT = { I1: 4, T1: 4, R3: 3 };

export function checkPost(x, { sitePublic = false, day = today } = {}) {
  const errors = [], warns = [];
  const text = `${x.xText || x.body || ""}\n${x.xText ? "" : x.actionShort || x.action || ""}\n${x.link || ""}`;
  if (!x.body) errors.push("本文がない");
  if (x.body && !/^【/.test(x.body)) warns.push("本文が【発表元】で始まっていない");
  if (/^【(所管省庁|)】/.test(x.body || "")) errors.push("発表元がわからない");
  if (!/^やること：/.test(x.action || x.actionShort || "") && !String(x.type).startsWith("R")) errors.push("「やること：」がない");
  if (!x.link) errors.push("リンクがない");
  else { let h = ""; try { h = new URL(x.link).hostname; } catch { errors.push("リンクが壊れている"); } if (h && !OFFICIAL.test(h)) errors.push(`公式でないリンク（${h}）`); }
  const len = xLength(`${xPostText(x)}\n${x.link || ""}`);
  if (len > X_MAX) errors.push(`Xの文字数オーバー（${len}/${X_MAX}）`);
  // Threads: the single post or every part of a chain must fit 500 and pass the same rules.
  const parts = x.body || x.thread ? threadsParts(x) : [];
  parts.forEach((t, i) => { const n = threadsLength(t); if (n > THREADS_MAX) errors.push(`Threadsの文字数オーバー（${parts.length > 1 ? `${i + 1}つ目 ` : ""}${n}/${THREADS_MAX}）`); });
  if (parts.length > CHAIN_MAX) errors.push(`連投が長すぎる（${parts.length}/${CHAIN_MAX}）`);
  if (Array.isArray(x.thread)) {
    const links = x.thread.join("\n").match(/https?:\/\/\S+/g) || [];
    if (!links.length) errors.push("連投に公式リンクがない");
    for (const u of links) { let h = ""; try { h = new URL(u).hostname; } catch {} if (!OFFICIAL.test(h)) errors.push(`連投に公式でないリンク（${h || u}）`); }
  }
  const allText = [text, x.xText || "", x.threadsBody || "", x.igCaption || "", ...(x.thread || [])].join("\n");
  const officialUrl = (u) => { try { return OFFICIAL.test(new URL(u).hostname); } catch { return false; } };
  for (const b of BANNED) {
    const m = findHit(b, allText); if (!m) continue;
    if (b.allowWith && officialUrl(x[b.allowWith])) { warns.push(`${b.why}「${m}」あり：出典 ${x[b.allowWith]} で事実か確認`); continue; }
    errors.push(`${b.why}：「${m}」${b.allowWith ? `（記録で確かめられる事実なら ${b.allowWith} に公式の出典URLを入れる）` : ""}`);
  }
  const cardFiles = typeof x.card === "string" || Array.isArray(x.card);
  // Card text and the Threads hashtag are checked too, since they go out with the post.
  const all = [allText, x.title || "", x.threadsTag || "", ...(x.card && !cardFiles ? Object.values(x.card).flat(2).filter((v) => typeof v === "string") : [])].join("\n");
  for (const c of COMPLIANCE) { const m = findHit(c, all); if (m) errors.push(`${c.why}：「${m}」（コンプライアンスガイド${c.ref}）`); }
  if ((allText.match(/#/g) || []).length > 1) warns.push("ハッシュタグが2つ以上（ガイド2：機械的な繰り返しを避ける）");
  if (x.image && !x.card) warns.push("カード以外の画像：出所とAI生成の明示を確認（ガイド1-3・2）");
  if (!sitePublic && /kenmorowork\.github\.io/.test(allText)) errors.push("非公開サイトへのリンク");
  if (x.deadline) {
    const left = daysBetween(day, x.deadline);
    if (left < (MIN_LEFT[x.type] ?? 1)) errors.push(`締切まで${left}日（${x.type}は${MIN_LEFT[x.type] ?? 1}日以上）`);
    const id = x.egovId || egovId(x.link || "");
    if (id && dlById[id] && closeDate(dlById[id]) !== x.deadline) errors.push(`締切がe-Govの記録と違う（下書き ${x.deadline}、記録 ${closeDate(dlById[id])}）`);
    if (id && !dlById[id]) warns.push("この案件の締切が記録になく、照合できない");
  }
  // card is either a text spec for our own card ({..., src}) or Muse's image file names (string or list), whose
  // source line is printed on the image; those are checked by a person when Ken looks at the cards.
  if (x.card && !cardFiles && !x.card.src) errors.push("カードに出所がない");
  if (cardFiles && ![].concat(x.card).every((f) => /\.(png|jpe?g)$/i.test(f))) errors.push("カードのファイル名がpng/jpgでない");
  return { id: x.id, type: x.type, key: (x.egovId || egovId(x.link || "")) + (x.type === "R3" ? "-R3" : "") || "", len, ok: errors.length === 0, errors, warns };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync(p("data/qa"), { recursive: true });
  const report = { checked: new Date().toISOString(), files: [] };
  let bad = 0;
  for (const f of files) {
    if (!existsSync(f)) { console.log(`qa: no file ${f}`); continue; }
    const d = JSON.parse(readFileSync(f, "utf8"));
    const day = d.updated || today;
    const res = (d.posts || []).map((x) => checkPost(x, { sitePublic: !!d.sitePublic, day }));
    for (const r of res) { console.log(`${r.ok ? "ok  " : "FAIL"} ${r.id} ${r.type} ${r.len}字 ${[...r.errors, ...r.warns].join(" / ")}`); if (!r.ok) bad++; }
    report.files.push({ file: path.basename(f), day, posts: res });
  }
  // Same consultation drafted twice (for example by Muse and by the backup) is a warning.
  const seen = {};
  for (const f of report.files) for (const r of f.posts) { const k = r.key; if (!k) continue; if (seen[k] && seen[k] !== f.file) { r.warns.push(`${seen[k]}と同じ案件`); console.log(`warn ${r.id}: ${seen[k]}と同じ案件`); } else seen[k] = f.file; }
  writeJSON(`data/qa/${today}.json`, report);
  if (bad && process.argv.includes("--strict")) process.exitCode = 1;
}
