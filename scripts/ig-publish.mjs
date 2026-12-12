// Instagram publisher (2026-12-12, Ken: "自動化を進めて", about one image post a day).
// Uses Meta's free official API (Instagram API with Instagram Login, host graph.instagram.com):
// create a container with a public JPEG URL, wait until it is FINISHED, then media_publish.
// One image = single post; 2-10 images = carousel (counts as one post; Meta caps 100 API posts / 24 h).
// Posts for real only when ALL of these hold:
//   1. called with --live AND env IG_AUTOPUBLISH=true (repository variable that only Ken sets),
//   2. IG_TOKEN is set (repository secret Ken adds; IG_USER_ID is optional and only cross-checked),
//   3. the draft lists "ig" in platforms and passes scripts/qa.mjs (compliance guide included) with no errors,
//   4. the caption fits Instagram (2,200 characters, 30 hashtags) and passes the same word checks,
//   5. every image already sits in the public image store (kenmorowork/kasumi-watch-media) as a JPEG,
//   6. today is not a quiet day (config/quiet-days.json) and the same draft was never posted to Instagram,
//   7. fewer than IG_DAILY_MAX (default 1) Instagram posts went out this JST day (data/publish-log.jsonl).
// Image URLs are built only from file names, under IG_MEDIA_BASE; a URL written in a draft is never used.
//   node scripts/ig-publish.mjs [drafts.json ...] [--live]
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { p, jstParts } from "./lib.mjs";
import { checkPost } from "./qa.mjs";
import { BANNED, COMPLIANCE } from "./post-rules.mjs";
import { mergeDrafts } from "./publish.mjs";

export const IG_HOST = "https://graph.instagram.com/v26.0";
export const IG_CAPTION_MAX = 2200;
export const IG_TAG_MAX = 30;
export const IG_CAROUSEL_MAX = 10;
export const MEDIA_BASE = process.env.IG_MEDIA_BASE || "https://raw.githubusercontent.com/kenmorowork/kasumi-watch-media/main";
const key = (x) => `ig-${x.egovId || x.id}`;

// Caption: an explicit igCaption, or the Threads body (or body), the action, the official source, one tag.
// Links in Instagram captions are not clickable, so the source is written out as text.
export function igCaption(x) {
  if (x.igCaption) return x.igCaption;
  const tag = x.threadsTag ? `\n\n#${x.threadsTag}` : "";
  return `${x.threadsBody || x.body}\n\n${x.actionShort || x.action || ""}\n出典：${x.link}${tag}`.replace(/\n{3,}/g, "\n\n");
}
export const captionLength = (s) => [...s].length;

// Which image files belong to a draft: igImages (file names), else card file names (Muse's new format),
// else Muse's usual "<id>.png". Only the bare file name is kept, so nothing outside the store can be named.
export function igImageNames(x) {
  const list = Array.isArray(x.igImages) ? x.igImages : typeof x.card === "string" || Array.isArray(x.card) ? [].concat(x.card) : [`${x.id}.png`];
  return list.map((f) => String(f).split(/[\\/]/).pop()).filter((f) => /^[\w.-]+\.(png|jpe?g)$/i.test(f));
}
export function igImageUrls(x, day, base = MEDIA_BASE) {
  return igImageNames(x).map((f) => `${base}/ig/${day}/${f.replace(/\.(png|jpe?g)$/i, "")}.jpg`);
}

export function igSlotBudget(log, today, dailyMax = 1) {
  const postedToday = log.filter((l) => l.platform === "ig" && /^posted/.test(l.result || "") && l.at && jstParts(new Date(l.at)).date === today).length;
  return { postedToday, max: Math.max(0, dailyMax - postedToday) };
}

export function pickForIg(d, { log = [], quiet = [], today, max = 1, day }) {
  if (quiet.includes(today)) return { picked: [], held: [{ id: "*", why: `${today} は投稿しない日（config/quiet-days.json）` }] };
  const done = new Set(log.filter((l) => l.platform === "ig" && /^posted/.test(l.result || "")).map((l) => l.key));
  const picked = [], held = [];
  for (const x of d.posts || []) {
    if (!(x.platforms || []).includes("ig")) continue;
    const qa = checkPost(x, { sitePublic: !!d.sitePublic, day: d.updated || today });
    if (!qa.ok) { held.push({ id: x.id, why: qa.errors.join(" / ") }); continue; }
    const cap = igCaption(x);
    const words = [...BANNED, ...COMPLIANCE].find((r) => r.re.test(cap));
    if (words) { held.push({ id: x.id, why: `キャプション：${words.why}` }); continue; }
    if (captionLength(cap) > IG_CAPTION_MAX) { held.push({ id: x.id, why: `キャプションが長すぎる（${captionLength(cap)}/${IG_CAPTION_MAX}）` }); continue; }
    if ((cap.match(/#/g) || []).length > IG_TAG_MAX) { held.push({ id: x.id, why: "ハッシュタグが30を超える" }); continue; }
    const urls = igImageUrls(x, day || d.updated || today);
    if (!urls.length) { held.push({ id: x.id, why: "画像のファイル名がない" }); continue; }
    if (urls.length > IG_CAROUSEL_MAX) { held.push({ id: x.id, why: `画像が多すぎる（${urls.length}/${IG_CAROUSEL_MAX}）` }); continue; }
    if (done.has(key(x))) { held.push({ id: x.id, why: "同じ案はInstagramに投稿済み" }); continue; }
    if (picked.length >= max) { held.push({ id: x.id, why: `今日の上限${max}本に達した` }); continue; }
    picked.push({ ...x, igUrls: urls, igText: cap }); done.add(key(x));
  }
  return { picked, held };
}

// Every image must already be a public JPEG; otherwise Instagram would fail mid-way.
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

// One post: containers (one per image, plus the carousel), wait for FINISHED, publish.
// Meta: check status_code about once a minute for up to 5 minutes; images are usually ready at once.
export async function postIg({ urls, caption, alt }, { uid, tok, f = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), waitMs = 30000 } = {}) {
  const post = async (path, params) => (await f(`${IG_HOST}/${path}`, { method: "POST", body: new URLSearchParams({ ...params, access_token: tok }) })).json();
  const ready = async (id) => {
    for (let i = 0; i < 10; i++) {
      await sleep(i ? waitMs : 5000);
      const s = await (await f(`${IG_HOST}/${id}?fields=status_code&access_token=${encodeURIComponent(tok)}`)).json();
      if (s.status_code === "FINISHED") return "";
      if (s.status_code === "ERROR" || s.status_code === "EXPIRED") return `container ${s.status_code}`;
    }
    return "container not ready after 5 minutes";
  };
  const err = (r) => `error: ${JSON.stringify(r.error?.message || r).slice(0, 200)}`;
  let creation;
  if (urls.length === 1) {
    const c = await post(`${uid}/media`, { image_url: urls[0], caption, ...(alt ? { alt_text: alt } : {}) });
    if (!c.id) return err(c);
    creation = c.id;
  } else {
    const kids = [];
    for (const u of urls) {
      const c = await post(`${uid}/media`, { image_url: u, is_carousel_item: "true" });
      if (!c.id) return err(c);
      kids.push(c.id);
    }
    for (const k of kids) { const e = await ready(k); if (e) return `error: ${e}`; }
    const c = await post(`${uid}/media`, { media_type: "CAROUSEL", children: kids.join(","), caption });
    if (!c.id) return err(c);
    creation = c.id;
  }
  const e = await ready(creation);
  if (e) return `error: ${e}`;
  const r = await post(`${uid}/media_publish`, { creation_id: creation });
  return r.id ? `posted ${r.id}` : err(r);
}

// The Instagram account id behind the key (Meta: GET /me?fields=user_id,username).
export async function whoAmI(tok, f = fetch) {
  const me = await (await f(`${IG_HOST}/me?fields=user_id,username,account_type&access_token=${encodeURIComponent(tok)}`)).json();
  return me.user_id ? { id: String(me.user_id), username: me.username, accountType: me.account_type } : { error: String(me.error?.message || "key check failed").slice(0, 160) };
}

async function main() {
  const today = jstParts(new Date()).date;
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const files = args.length ? args : [p(`data/drafts/muse-${today}.json`), p(`data/drafts/${today}.json`)];
  const env = process.env;
  const wantLive = process.argv.includes("--live");
  const live = wantLive && env.IG_AUTOPUBLISH === "true" && !!env.IG_TOKEN;
  if (wantLive && !live) console.log(`ig-publish: not live (IG_AUTOPUBLISH=${env.IG_AUTOPUBLISH === "true"}, Instagram key set=${!!env.IG_TOKEN})`);
  const found = files.filter((f) => existsSync(f));
  for (const f of files) if (!existsSync(f)) console.log(`ig-publish: no drafts file ${f}`);
  if (!found.length) return 0;
  const d = mergeDrafts(found.map((f) => JSON.parse(readFileSync(f, "utf8"))));
  const logFile = p("data/publish-log.jsonl");
  const log = existsSync(logFile) ? readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const quiet = existsSync(p("config/quiet-days.json")) ? JSON.parse(readFileSync(p("config/quiet-days.json"), "utf8")).days || [] : [];
  const { postedToday, max } = igSlotBudget(log, today, Number(env.IG_DAILY_MAX || 1));
  console.log(`ig-publish: ${postedToday} posted today, may post ${max}`);
  if (!max) return 0;
  const { picked, held } = pickForIg(d, { log, quiet, today, max });
  for (const h of held) console.log(`HOLD ${h.id}: ${h.why}`);
  let uid;
  if (live && picked.length) {
    const me = await whoAmI(env.IG_TOKEN);
    if (me.error) { console.log(`ig-publish: the Instagram key did not work (${me.error}), nothing posted`); return 2; }
    if (env.IG_USER_ID && env.IG_USER_ID !== me.id) { console.log(`ig-publish: IG_USER_ID does not match the key (@${me.username}), nothing posted`); return 2; }
    uid = me.id;
  }
  let failed = 0;
  for (const x of picked) {
    const notReady = await imagesReady(x.igUrls);
    if (notReady) { console.log(`HOLD ${x.id}: ${notReady}`); continue; }
    const result = live ? await postIg({ urls: x.igUrls, caption: x.igText, alt: x.card?.title || x.title }, { uid, tok: env.IG_TOKEN }) : "dry-run";
    if (/^error/.test(result)) failed++;
    console.log(`${x.id} ${x.type} ig (${x.igUrls.length} image${x.igUrls.length > 1 ? "s" : ""}): ${result}`);
    if (live) appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), platform: "ig", id: x.id, key: key(x), images: x.igUrls.length, result }) + "\n");
  }
  if (!live) console.log("ig-publish: dry run, nothing posted");
  return failed ? 2 : 0;
}
if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = await main();
