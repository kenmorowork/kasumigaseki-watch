// Instagram publisher (2026-12-12, Ken: "自動化を進めて", about one image post a day).
// Uses Meta's free official API: create a container with a public JPEG URL, wait until it is FINISHED, then media_publish.
// Two kinds of key work (Meta "Content Publishing" requirements table, read 2026-12-12):
//   - Instagram Login (Instagram User token)            -> host graph.instagram.com, account id from /me
//   - Unified login (Business Integration System User token, the dashboard's recommended setup) or
//     Facebook login (Page token)                       -> host graph.facebook.com, account id from IG_USER_ID,
//     /me/assigned_instagram_accounts (Unified) or the Page's instagram_business_account (Facebook login)
// connect() tries them in that order and the rest of the code uses whatever host it found.
// One image = single post; 2-10 images = carousel (counts as one post; Meta caps 100 API posts / 24 h).
// Posts for real only when ALL of these hold:
//   1. called with --live AND env IG_AUTOPUBLISH=true (repository variable that only Ken sets),
//   2. IG_TOKEN is set (repository secret Ken adds) and connect() finds exactly one Instagram account for it
//      (IG_USER_ID, a repository variable or secret, picks the account when the key can reach several),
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
import { BANNED, COMPLIANCE, findHit } from "./post-rules.mjs";
import { mergeDrafts } from "./publish.mjs";

export const IG_HOST = "https://graph.instagram.com/v26.0";
export const FB_HOST = "https://graph.facebook.com/v26.0";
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
    const words = [...BANNED, ...COMPLIANCE].find((r) => findHit(r, cap));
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
export async function postIg({ urls, caption, alt }, { uid, tok, host = IG_HOST, f = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), waitMs = 30000 } = {}) {
  const post = async (path, params) => (await f(`${host}/${path}`, { method: "POST", body: new URLSearchParams({ ...params, access_token: tok }) })).json();
  const ready = async (id) => {
    for (let i = 0; i < 10; i++) {
      await sleep(i ? waitMs : 5000);
      const s = await (await f(`${host}/${id}?fields=status_code&access_token=${encodeURIComponent(tok)}`)).json();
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

// Which account and host the key belongs to. Never returns or logs the key.
// Returns { host, id, username, kind } or { error }. kind: "instagram" (60-day key, refreshable) or "facebook"
// (Unified login system-user key or Facebook-login Page key; no refresh call, expiry set in Meta's configuration).
export async function connect(tok, { uid = "", f = fetch } = {}) {
  const get = async (url) => { try { return await (await f(`${url}${url.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(tok)}`)).json(); } catch (e) { return { error: { message: e.message } }; } };
  const me = await get(`${IG_HOST}/me?fields=user_id,username,account_type`);
  if (me.user_id) {
    if (uid && uid !== String(me.user_id)) return { error: `IG_USER_ID does not match the key (the key belongs to @${me.username})` };
    return { host: IG_HOST, id: String(me.user_id), username: me.username, accountType: me.account_type, kind: "instagram" };
  }
  if (uid) {
    const a = await get(`${FB_HOST}/${uid}?fields=id,username`);
    if (a.id) return { host: FB_HOST, id: String(a.id), username: a.username, kind: "facebook" };
    return { error: String(a.error?.message || me.error?.message || "key check failed").slice(0, 160) };
  }
  const list = await get(`${FB_HOST}/me/assigned_instagram_accounts?fields=id,username`);
  const accts = Array.isArray(list.data) ? list.data.filter((x) => x && x.id) : [];
  if (accts.length === 1) return { host: FB_HOST, id: String(accts[0].id), username: accts[0].username, kind: "facebook" };
  if (accts.length > 1) return { error: `the key reaches ${accts.length} Instagram accounts (${accts.map((x) => "@" + x.username).join(", ")}); set IG_USER_ID` };
  const page = await get(`${FB_HOST}/me?fields=instagram_business_account{id,username}`);
  const ib = page.instagram_business_account;
  if (ib?.id) return { host: FB_HOST, id: String(ib.id), username: ib.username, kind: "facebook" };
  return { error: String(me.error?.message || list.error?.message || "key check failed").slice(0, 160) };
}
// Kept for older callers: the account behind the key, either kind.
export async function whoAmI(tok, f = fetch) {
  const c = await connect(tok, { f });
  return c.error ? c : { id: c.id, username: c.username, accountType: c.accountType || c.kind, host: c.host, kind: c.kind };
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
  let acct;
  if (live && picked.length) {
    acct = await connect(env.IG_TOKEN, { uid: env.IG_USER_ID || "" });
    if (acct.error) { console.log(`ig-publish: the Instagram key did not work (${acct.error}), nothing posted`); return 2; }
    console.log(`ig-publish: posting as @${acct.username} via ${acct.host.split("/")[2]}`);
  }
  let failed = 0;
  for (const x of picked) {
    const notReady = await imagesReady(x.igUrls);
    if (notReady) { console.log(`HOLD ${x.id}: ${notReady}`); continue; }
    const result = live ? await postIg({ urls: x.igUrls, caption: x.igText, alt: x.card?.title || x.title }, { uid: acct.id, host: acct.host, tok: env.IG_TOKEN }) : "dry-run";
    if (/^error/.test(result)) failed++;
    console.log(`${x.id} ${x.type} ig (${x.igUrls.length} image${x.igUrls.length > 1 ? "s" : ""}): ${result}`);
    if (live) appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), platform: "ig", id: x.id, key: key(x), images: x.igUrls.length, result }) + "\n");
  }
  if (!live) console.log("ig-publish: dry run, nothing posted");
  return failed ? 2 : 0;
}
if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = await main();
