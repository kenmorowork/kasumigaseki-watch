// Rules every post must meet, shared by drafts.mjs, qa.mjs and publish.mjs.
export const X_MAX = 280;
// X's weighted count: URLs count 23, CJK and other wide characters 2, Latin 1.
export function xLength(text) {
  const urls = text.match(/https?:\/\/\S+/g) || [];
  let rest = text.replace(/https?:\/\/\S+/g, "");
  let n = urls.length * 23;
  for (const ch of rest) {
    const c = ch.codePointAt(0);
    n += (c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037)) ? 1 : 2;
  }
  return n;
}
export const md = (d) => { const [, m, day] = d.split("-").map(Number); return `${m}月${day}日`; };
export const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
export function shortTitle(s) {
  return String(s).replace(/(について|に関する|に対する|に係る)?の?(御|ご)?意見(・情報)?の?(募集|公募)(について)?$/, "").replace(/に関する(御|ご)?意見(の)?募集(について)?$/, "").replace(/に対する(御|ご)?意見(の)?募集(について)?$/, "")
    .replace(/（案）/g, "").replace(/\(案\)/g, "").replace(/について$/, "").replace(/\s+/g, " ").trim()
    .replace(/^「([^「」]*)」?$/, "$1");
}
// Official hosts a post may link to.
export const OFFICIAL = /(^|\.)(go\.jp|e-gov\.go\.jp)$/;
// Words that break neutrality: recommendations, calls to vote one way, party names.
export const BANNED = [
  { re: /おすすめ|オススメ|すべきです|しましょう|投票しよう|応援|支持します|賛成しよう|反対しよう/, why: "推奨・呼びかけの言葉" },
  { re: /自民党|自由民主党|立憲民主|公明党|日本維新|維新の会|共産党|国民民主|れいわ|参政党|社民党|日本保守党/, why: "政党名" },
];
