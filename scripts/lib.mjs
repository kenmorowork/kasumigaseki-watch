// Shared helpers for collect / build / sync. No external packages.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const p = (...xs) => path.join(ROOT, ...xs);
export const readJSON = (f) => JSON.parse(readFileSync(p(f), "utf8"));
export const writeJSON = (f, v) => writeFileSync(p(f), JSON.stringify(v, null, 1) + "\n");

export const RULES = readJSON("config/rules.json");

// Sheet / DB column order. Keep in sync with the 発表 tab.
export const COLS = ["ID", "掲載日", "時刻", "発表元", "部局", "見出し", "種類", "制度が動く", "テーマ", "対象", "段階", "出典URL", "施行日", "意見募集締切", "取得方法", "メモ"];

// ---- time (always JST) ----
export function jstParts(d) {
  const t = new Date(d.getTime() + 9 * 3600e3);
  const pad = (n) => String(n).padStart(2, "0");
  return { date: `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`, time: `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}` };
}
// Accepts ISO 8601 (incl. the malformed e-Gov "15:00:Z"), RFC 822, or "YYYY-MM-DD".
export function parseFeedDate(s) {
  if (!s) return null;
  s = s.trim().replace(/T(\d{2}):(\d{2}):Z$/, "T$1:$2:00Z");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return { date: s, time: "" };
  const d = new Date(s);
  if (isNaN(d)) { const m = s.match(/(\d{4})-(\d{2})-(\d{2})/); return m ? { date: `${m[1]}-${m[2]}-${m[3]}`, time: "" } : null; }
  const { date, time } = jstParts(d);
  return { date, time: time === "00:00" ? "" : time };
}
// Japanese dates in page text: 2026年12月3日 / 令和8年12月3日 / 2026/12/03 / 2026.12.3
export function findDates(text) {
  const out = [];
  const re = /(?:(\d{4})|令和\s*(\d{1,2}|元))\s*[年./]\s*(\d{1,2})\s*[月./]\s*(\d{1,2})\s*日?/g;
  let m;
  while ((m = re.exec(text))) {
    const y = m[1] ? +m[1] : 2018 + (m[2] === "元" ? 1 : +m[2]);
    const mo = +m[3], d = +m[4];
    if (y < 2000 || mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    out.push({ index: m.index, date: `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` });
  }
  return out;
}

// ---- text ----
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const decodeEntities = (s) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, n) => ENT[n]);
export const stripTags = (s) => decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

// Decode bytes using the XML/HTML declared charset (Shift_JIS, EUC-JP, UTF-8).
export function decodeBytes(buf, contentType = "") {
  const head = Buffer.from(buf.subarray(0, 2048)).toString("latin1");
  const cs = (contentType.match(/charset=([\w-]+)/i) || head.match(/encoding=["']([\w-]+)/i) || head.match(/charset=["']?([\w-]+)/i) || [])[1] || "utf-8";
  const norm = cs.toLowerCase().replace(/^(x-)?(sjis|shift-jis|ms932|windows-31j|cp932)$/, "shift_jis");
  try { return new TextDecoder(norm).decode(buf); } catch { return new TextDecoder("utf-8").decode(buf); }
}

// ---- classification ----
const KINDS = RULES.kinds.map((k) => ({ ...k, rx: k.re ? new RegExp(k.re) : null }));
export function classify(org, title) {
  return KINDS.find((k) => k.orgs.includes(org) || (k.rx && k.rx.test(title)));
}
const THEMES = RULES.themeOrder.map((key) => { const t = RULES.themes.find((x) => x.key === key); return { ...t, rx: new RegExp(t.re) }; });
export function autoTheme(kindName, title) {
  if (RULES.themeSkipKinds.includes(kindName)) return null;
  return THEMES.find((t) => t.rx.test(title)) || null;
}
export const themeByName = (name) => RULES.themes.find((t) => t.name === name);
export const urlKey = (u) => u.trim().replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
export const EXCLUDE = new RegExp(RULES.exclude);
const OVERRIDES = (RULES.stageOverride || []).map((o) => ({ ...o, rx: new RegExp(o.re) }));
export function stageFor(kindName, title) {
  const o = OVERRIDES.find((x) => x.kind === kindName && x.rx.test(title));
  return o ? o.stage : RULES.stage[kindName];
}

// 情報源ごとの除外ルール（sources.json の drop）。ニュースでない項目を取り込まない。
export function isDropped(src, url, title) {
  const d = src.drop; if (!d) return false;
  return (d.url && new RegExp(d.url).test(url)) || (d.title && new RegExp(d.title).test(title));
}

// e-Gov deadline, from the RSS description ("受付締切日時：2027/01/12 23:59")
// or from the detail page ("受付締切日時 2027年1月12日23時59分"). Returns "YYYY-MM-DD HH:MM" or "".
export function parseDeadline(text) {
  const t = stripTags(text || "");
  const pad = (n) => String(n).padStart(2, "0");
  let m = t.match(/受付締切日時\s*[：:]?\s*(\d{4})\/(\d{1,2})\/(\d{1,2})\s*(\d{1,2}):(\d{2})/);
  if (!m) m = t.match(/受付締切日時\s*[：:]?\s*(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日\s*(\d{1,2})時\s*(\d{1,2})分/);
  return m ? `${m[1]}-${pad(m[2])}-${pad(m[3])} ${pad(m[4])}:${pad(m[5])}` : "";
}
export const egovId = (url) => (String(url).match(/public-comment\.e-gov\.go\.jp\/.*[?&]id=(\d+)/) || [])[1] || "";
// e-Gov RSS description "問合せ先：消費者庁食品表示課 …" -> "消費者庁"
export function parseOffice(text) {
  const t = stripTags(text || "");
  const m = t.match(/問合せ先\s*[：:]\s*(.+?(?:委員会|省|庁|府|院))/);
  return m ? m[1].trim() : "";
}
