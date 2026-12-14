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
// Official = national government (go.jp) or a local government (lg.jp: prefectures, cities, towns). Ken 2026-12-14.
export const OFFICIAL = /(^|\.)(go\.jp|lg\.jp)$/;
// Words that break neutrality: recommendations, calls to vote one way, party names.
export const BANNED = [
  { re: /おすすめ|オススメ|すべきです|しましょう|投票しよう|応援|支持します|賛成しよう|反対しよう/, why: "推奨・呼びかけの言葉", negatable: true },
  // Ken 2026-12-14: a party name may appear only as a fact checkable in the Diet record or an official
  // announcement (e.g. 「〇〇党が提出した法案」). The draft then carries partySource, an official (go.jp/lg.jp)
  // page showing that fact; without it the name is still held. Recommending words stay banned either way.
  { re: /自民党|自由民主党|立憲民主|公明党|日本維新|維新の会|共産党|国民民主|れいわ|参政党|社民党|日本保守党/, why: "政党名", allowWith: "partySource" },
];

// A word right before a plain denial is not a recommendation: 「特定の政党を応援するものではありません」,
// 「特定の政党や候補者は応援しません」 pass (2026-12-13). Only a denial that follows the word directly counts, so
// 「応援しない理由はありません」「応援しないでください」「応援しませんか」「応援する人は少なくありません」 are still
// held. Used only by rules marked negatable.
const DENIAL = /^(?:は|も)?(?:する|し|せ|いたし|して|しており|しては)?(?:(?:もの|こと|目的|意図|趣旨|つもり|わけ)?(?:では|じゃ|は))?(?:ありません|ございません|ません|いません|おりません|ない|ず|おらず)(?![かでのと]|理由|人|方|者|声)/;
export const isDenied = (text, end) => DENIAL.test(text.slice(end));
// First hit of a rule in text, or null. A negatable rule skips hits that are only denied.
export function findHit(rule, text) {
  const re = new RegExp(rule.re.source, rule.re.flags.replace("g", "") + "g");
  for (const m of String(text).matchAll(re)) if (!(rule.negatable && isDenied(text, m.index + m[0].length))) return m[0];
  return null;
}

// From Ken's SNS運用コンプライアンス・リスク管理ガイド (Drive, JP Politics folder, added 2026-12-12).
// Each rule names the guide section it comes from. Any hit holds the post: it is not auto-posted and
// shows as an error in the daily check, so a person decides. Section B of the guide is the human checklist.
export const COMPLIANCE_GUIDE = "https://docs.google.com/document/d/1xEhVJ0pLpBYin0ILlcG87Pbb_7jCUkAjjs4m7xF__Zk/edit";
export const COMPLIANCE = [
  { ref: "1-1", why: "侮辱・人格攻撃の言葉", re: /バカ|馬鹿|アホ|犯罪者|売国奴|無能|嘘つき|うそつき|クズ|税金泥棒|反日|国賊|非国民/ },
  { ref: "1-1", why: "個人情報らしき文字列（電話番号・メール）", re: /0\d{1,4}-\d{1,4}-\d{3,4}|[\w.+-]+@[\w-]+\.[\w.]+/ },
  { ref: "1-1・3", why: "企業名が入っている（名誉と本業の利益相反を人が確認）", re: /株式会社|有限会社|（株）|\(株\)|㈱|ホールディングス|証券コード/ },
  { ref: "1-2", why: "選挙運動にあたる言葉", re: /に投票|投票して|投票を|当選させ|落選させ|一票を|入れよう|入れてください/ },
  { ref: "1-4", why: "投資の売買をすすめる言葉", re: /買い時|売り時|買い推奨|売り推奨|今が買い|爆上げ|仕込み|目標株価/ },
  { ref: "1-4", why: "効能・効果をうたう言葉", re: /効く|治る|治せる|痩せる|やせる|効果抜群|予防できる/ },
  { ref: "1-4", why: "広告・案件の表示（このアカウントでは扱わない）", re: /#PR|【PR】|［PR］|アフィリエイト|プロモーション|PR案件|企業案件|案件紹介|ステマ/ },
  { ref: "2", why: "煽り・断定の言葉", re: /衝撃|ヤバ|やば|炎上|激怒|許せない|ふざけるな|暴露|闇が|緊急拡散|拡散希望|拡散して|絶対に/ },
  { ref: "2", why: "国籍・属性をひとまとめにした言い方", re: /(中国|韓国|朝鮮|在日|外国)人(は|って|ども|め)/ },
];

// Content tiers (Ken, 2026-12-12: "x/thread用に文字数を合わせる / スレッドの連投 / 詳しくnote/substack").
// (a) one post per platform, each fitted to its own limit:
//     xText       text for X without the link (the link goes in the intent's url), weighted ≤ 280 with the link.
//     threadsBody fuller body for Threads; action, link and tag are added after it, ≤ 500 characters.
//     Both are optional: without them, X and Threads use body + actionShort.
// (b) a Threads chain (連投) for explainers: thread = ["part 1", "part 2", …], each part ≤ 500 and posted as a
//     reply to the part before. Part 1 is the root and carries the tag. The official link must be in some part.
// (c) long articles for note / Substack are prepared as Google Docs by hand; nothing here posts them.
export const THREADS_MAX = 500;
export const CHAIN_MAX = 10;
export const threadsLength = (s) => [...s].length;
export const xPostText = (x) => x.xText || `${x.body}\n${x.actionShort || x.action}`;
export function threadsParts(x) {
  const tag = x.threadsTag ? `\n#${x.threadsTag}` : "";
  if (Array.isArray(x.thread) && x.thread.length) return x.thread.map((t, i) => (i === 0 ? t + tag : t));
  // Explainer form (2026-12-13): …結び → できること → 出典. A draft that names its source gets a 出典 line before the link.
  const src = x.sourceName ? `出典：${x.sourceName}\n` : "";
  return [`${x.threadsBody || x.body}\n\n${x.actionShort || x.action}\n${src}${x.link}` + tag];
}

// Card images (2026-12-13, moved here from ig-publish.mjs so Threads uses them too). Muse's PNGs go to
// kenmorowork/kasumi-watch-media inbox/<date>/; its convert.yml writes ig/<date>/<name>.jpg. Only bare file names
// from the draft are used; a URL written in a draft is never used.
export const MEDIA_BASE = process.env.IG_MEDIA_BASE || "https://raw.githubusercontent.com/kenmorowork/kasumi-watch-media/main";
export function igImageNames(x) {
  const list = Array.isArray(x.igImages) ? x.igImages : typeof x.card === "string" || Array.isArray(x.card) ? [].concat(x.card) : [`${x.id}.png`];
  return list.map((f) => String(f).split(/[\\/]/).pop()).filter((f) => /^[\w.-]+\.(png|jpe?g)$/i.test(f));
}
export function igImageUrls(x, day, base = MEDIA_BASE) {
  return igImageNames(x).map((f) => `${base}/ig/${day}/${f.replace(/\.(png|jpe?g)$/i, "")}.jpg`);
}
// Threads: only a draft that names its image files (igImages, or card as a file name or list) gets images.
// The backup drafts' card is a drawing spec (an object), so they stay text. Threads takes up to 20 in a carousel.
export const THREADS_IMAGES_MAX = 20;
export function threadsImageUrls(x, day, base = MEDIA_BASE) {
  const named = Array.isArray(x.igImages) || typeof x.card === "string" || Array.isArray(x.card);
  return named ? igImageUrls(x, day, base).slice(0, THREADS_IMAGES_MAX) : [];
}
// HEAD each image; "" when all are public JPEGs, otherwise the reason (Japanese, for the HOLD line).
export async function imagesReady(urls, f = fetch) {
  for (const u of urls) {
    try {
      const r = await f(u, { method: "HEAD" });
      const type = r.headers?.get?.("content-type") || "";
      if (!r.ok) return `画像がまだ公開置き場にない（${u.split("/").slice(-2).join("/")}）`;
      if (!/image\/jpeg/.test(type)) return `画像がJPEGでない（${type || "不明"}）`;
    } catch (e) { return `画像を確かめられない（${e.message}）`; }
  }
  return "";
}
