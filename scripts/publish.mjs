// Publisher (2026-12-12, Ken's choice: Threads posts by itself, X stays one tap).
// Posts for real only when ALL of these hold:
//   1. the run is called with --live AND env AUTOPUBLISH=true (repository variable that Ken sets),
//   2. THREADS_USER_ID and THREADS_TOKEN are set (repository secrets that Ken adds),
//   3. the post passes scripts/qa.mjs with no errors and fits Threads' 500 characters,
//   4. today is not in config/quiet-days.json (election days etc.),
//   5. the same post (or the same consultation, R3 aside) was not posted to Threads before.
// Runs in four slots a day (threads-slots.yml: JST 09:00, 12:30, 18:00, 21:00; Ken 2026-12-12: "threadは常に複数").
// Each slot posts up to THREADS_PER_SLOT (default 2), and never more than THREADS_DAILY_MAX (default 8) in a
// JST day, counted from data/publish-log.jsonl. Reads Muse's drafts (data/drafts/muse-<date>.json) first, then
// the backup drafts (data/drafts/<date>.json). Waits ~30 s between creating and publishing, as Meta's docs
// advise. Every live result goes to data/publish-log.jsonl.
// X: no API posting (X's API is pay-per-use, about $0.20 a post with a link; Ken's rule is no paid X API).
// Images (2026-12-13, Ken: 「なぜ写真がないのか」): a draft that names its card files (Muse's card list) posts its first
// part as one image or a carousel (2-20), from kenmorowork/kasumi-watch-media ig/<date>/<name>.jpg. If those JPEGs are
// not there yet the draft is held for a later slot, never posted without them. A draft with no named images is text.
// Instagram: scripts/ig-publish.mjs (ig-daily.yml, 19:00 JST, IG_AUTOPUBLISH; images from kenmorowork/kasumi-watch-media).
//   node scripts/publish.mjs [drafts.json ...] [--live]
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { p, jstParts } from "./lib.mjs";
import { checkPost } from "./qa.mjs";
import { THREADS_MAX, threadsLength, threadsParts, xPostText, threadsImageUrls, imagesReady } from "./post-rules.mjs";

export { THREADS_MAX, threadsLength };
export const threadsText = (x) => threadsParts(x)[0];
const key = (x) => (x.type === "R3" ? `${x.egovId || x.id}-R3` : x.egovId || x.id);

// Muse's drafts first, then the backup drafts; the same key twice keeps the first.
export function mergeDrafts(files) {
  const seen = new Set(), posts = [];
  let sitePublic = false, updated;
  for (const d of files) {
    if (!d) continue;
    sitePublic ||= !!d.sitePublic; updated ||= d.updated;
    for (const x of d.posts || []) { if (seen.has(key(x))) continue; seen.add(key(x)); posts.push(x); }
  }
  return { sitePublic, updated, posts };
}
// How many Threads posts went out on this JST day (from the log), and how many this slot may post.
// Slot times (JST). GitHub starts scheduled runs late, often 1-2 hours on the hour (12/13: 09:00 ran 10:20), and a
// backup cron runs ~40 min after each slot. With \`now\`, a run may only fill the slots that have already begun, so
// a late or second run catches up without posting a slot early or twice.
export const SLOT_TIMES = ["09:00", "12:30", "18:00", "21:00"];
export function slotsBegun(now) { const t = jstParts(now).time; return SLOT_TIMES.filter((s) => s <= t).length; }
export function slotBudget(log, today, { perSlot = 2, dailyMax = 8, now } = {}) {
  // One Threads post can have two log lines (test-once writes a guard line); count each posted id once.
  const ids = log.filter((l) => l.platform === "threads" && /^posted/.test(l.result || "") && l.at && jstParts(new Date(l.at)).date === today).map((l) => (l.result.match(/^posted (\d+)/) || [])[1] || l.result);
  const postedToday = new Set(ids).size;
  const cap = now ? Math.min(dailyMax, perSlot * slotsBegun(now)) : dailyMax;
  return { postedToday, max: Math.max(0, Math.min(perSlot, cap - postedToday)) };
}

// A chain (連投) needs the threads_manage_replies permission on Ken's Meta app. Until he adds it and sets the
// repository variable THREADS_CHAIN=true, chain drafts are held rather than posted as a cut-off first part.
// Ken 2026-12-14: the goal is to get 18-29s interested in politics and voting, so the main content touches money,
// war/security, politics or voting (draft field focus). Each draft also has priority (1 = strongest that day).
// The strongest go to 21:00, then 18:00, 12:30, 9:00. Other topics (focus "other") are allowed but secondary:
// at most SECONDARY_MAX a day and only at 9:00/12:30. A draft without focus (older drafts, the daily-collect
// backup) is placed last, into the earliest free slot in file order, as before this rule.
export const CORE_FOCUS = ["money", "security", "politics", "vote"];
export const SECONDARY_MAX = 2;
export function planSlots(posts, { perSlot = 2, done = new Set() } = {}) {
  const rank = (x) => (x.priority === undefined || x.priority === null || x.priority === "" || !Number.isFinite(Number(x.priority)) ? 99 : Number(x.priority));
  const items = posts.map((x, i) => ({ x, i, core: CORE_FOCUS.includes(x.focus), posted: done.has(key(x)) }));
  // Already-posted drafts are placed first so they use up their slot and the secondary cap.
  const tier = (it) => (it.core ? 0 : it.x.focus === "other" ? 1 : 2);
  items.sort((a, b) => (b.posted - a.posted) || tier(a) - tier(b) || rank(a.x) - rank(b.x) || a.i - b.i);
  const room = SLOT_TIMES.map(() => perSlot), plan = new Map();
  let secondary = 0;
  for (const it of items) {
    if (it.x.focus === "other" && secondary >= SECONDARY_MAX) { plan.set(it.x.id, { slot: -1, why: `優先度の低い話題は1日${SECONDARY_MAX}本まで（今日は出さない）` }); continue; }
    const allowed = it.core ? [3, 2, 1, 0] : it.x.focus === "other" ? [1, 0] : [0, 1, 2, 3];
    const s = allowed.find((k) => room[k] > 0);
    if (s === undefined) { plan.set(it.x.id, { slot: -1, why: it.core ? "今日の枠がいっぱい" : "朝・昼の枠がいっぱい（優先度の低い話題は18:00・21:00に出さない）" }); continue; }
    room[s]--; if (it.x.focus === "other") secondary++;
    plan.set(it.x.id, { slot: s });
  }
  return plan;
}

export function pickForThreads(d, { log = [], quiet = [], today, max = 3, chain = false, notReady = {}, begun = SLOT_TIMES.length, perSlot = 2 }) {
  if (quiet.includes(today)) return { picked: [], held: [{ id: "*", why: `${today} は投稿しない日（config/quiet-days.json）` }] };
  const done = new Set(log.filter((l) => l.platform === "threads" && /^posted/.test(l.result || "")).map((l) => l.key));
  const picked = [], held = [], ok = [];
  for (const x of d.posts || []) {
    if (!(x.platforms || []).includes("threads")) continue;
    const qa = checkPost(x, { sitePublic: !!d.sitePublic, day: d.updated || today });
    const parts = threadsParts(x);
    const len = Math.max(...parts.map(threadsLength));
    if (!qa.ok) { held.push({ id: x.id, why: qa.errors.join(" / ") }); continue; }
    if (len > THREADS_MAX) { held.push({ id: x.id, why: `Threadsの文字数オーバー（${len}/${THREADS_MAX}）` }); continue; }
    if (parts.length > 1 && !chain) { held.push({ id: x.id, why: "連投はまだ投稿しない（Metaアプリに threads_manage_replies を足し、THREADS_CHAIN=true にしてから）" }); continue; }
    ok.push(x);
  }
  const plan = planSlots(ok, { perSlot, done });
  ok.sort((a, b) => plan.get(a.id).slot - plan.get(b.id).slot);
  for (const x of ok) {
    const { slot, why } = plan.get(x.id);
    if (done.has(key(x))) { held.push({ id: x.id, why: "同じ案はThreadsに投稿済み" }); continue; }
    if (slot < 0) { held.push({ id: x.id, why }); continue; }
    if (slot >= begun) { held.push({ id: x.id, why: `${SLOT_TIMES[slot]}の枠で出す` }); continue; }
    if (notReady[x.id]) { held.push({ id: x.id, why: `${notReady[x.id]}（画像がそろってから次の枠で出す）` }); continue; }
    if (picked.length >= max) { held.push({ id: x.id, why: `この枠の上限${max}本に達した（次の枠で出す）` }); continue; }
    picked.push(x); done.add(key(x));
  }
  return { picked, held };
}

// One part: create a container, wait until Meta says it is FINISHED, publish. A reply part passes reply_to_id.
// Errors name the stage and Meta's code/subcode (never the token). Meta sometimes answers a publish with a bare
// "Fatal" error; then we look at the account's latest posts first (the post may have gone out anyway) and, only if
// it is not there, wait and publish the same container once more. Never creates a second container for one part.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WAIT = () => Number(process.env.THREADS_WAIT_MS ?? 30000);
const errText = (stage, e) => {
  const x = e?.error || e || {};
  const bits = [x.message, x.error_user_msg, x.code != null && `code ${x.code}`, x.error_subcode != null && `sub ${x.error_subcode}`, x.is_transient && "transient"].filter(Boolean);
  return `${stage}: ${bits.join(", ") || JSON.stringify(e).slice(0, 120)}`.slice(0, 240);
};
async function getJSON(url, init) {
  try { return await (await fetch(url, init)).json(); } catch (e) { return { error: { message: `network ${e.message}`.slice(0, 80) } }; }
}
async function alreadyPosted(text, since) {
  const { THREADS_TOKEN: tok } = process.env;
  const r = await getJSON(`https://graph.threads.net/v1.0/me/threads?fields=id,text,timestamp&limit=10&access_token=${encodeURIComponent(tok)}`);
  const hit = (r.data || []).find((t) => t.text === text && Date.parse(t.timestamp) >= since - 120000);
  return hit?.id;
}
export async function postOne(text, replyTo, images = []) {
  const { THREADS_USER_ID: uid, THREADS_TOKEN: tok } = process.env;
  const base = `https://graph.threads.net/v1.0/${uid}`;
  const started = Date.now();
  // A part that an earlier run reported as failed may still have gone out: never post the same text twice.
  const prior = await alreadyPosted(text, started - 2 * 864e5);
  if (prior) return { id: prior, note: "already on Threads from an earlier run, not posted again" };
  const create = (fields) => getJSON(`${base}/threads`, { method: "POST", body: new URLSearchParams({ ...fields, access_token: tok }) });
  const ready = async (id) => {
    for (let i = 0; i < 10; i++) {
      const st = await getJSON(`https://graph.threads.net/v1.0/${id}?fields=status,error_message&access_token=${encodeURIComponent(tok)}`);
      if (st.status === "FINISHED" || st.status === "PUBLISHED" || !st.status) return "";
      if (st.status === "ERROR" || st.status === "EXPIRED") return `container ${st.status}: ${st.error_message || ""}`.slice(0, 240);
      await sleep(Math.min(WAIT(), 15000));
    }
    return "";
  };
  const reply = replyTo ? { reply_to_id: replyTo } : {};
  let c;
  if (images.length === 1) c = await create({ media_type: "IMAGE", image_url: images[0], text, ...reply });
  else if (images.length > 1) {
    const kids = [];
    for (const [i, url] of images.entries()) {
      const k = await create({ media_type: "IMAGE", image_url: url, is_carousel_item: "true" });
      if (!k.id) return { err: errText(`create image ${i + 1}/${images.length}`, k) };
      kids.push(k.id);
    }
    await sleep(WAIT());
    for (const [i, k] of kids.entries()) { const bad = await ready(k); if (bad) return { err: `image ${i + 1}: ${bad}` }; }
    c = await create({ media_type: "CAROUSEL", children: kids.join(","), text, ...reply });
  } else c = await create({ media_type: "TEXT", text, ...reply });
  if (!c.id) return { err: errText(images.length > 1 ? "create carousel" : "create", c) };
  await sleep(WAIT());
  const bad = await ready(c.id);
  if (bad) return { err: bad };
  const pub = () => getJSON(`${base}/threads_publish`, { method: "POST", body: new URLSearchParams({ creation_id: c.id, access_token: tok }) });
  let r = await pub();
  if (r.id) return { id: r.id };
  const first = errText("publish", r);
  await sleep(Math.min(WAIT(), 20000));
  const found = await alreadyPosted(text, started);
  if (found) return { id: found, note: `published despite "${first}"` };
  await sleep(WAIT());
  r = await pub();
  if (r.id) return { id: r.id, note: `second publish try after "${first}"` };
  return { err: `${first}; retry ${errText("publish", r)}` };
}
// A chain posts each part as a reply to the part before, so it reads top to bottom. Images go on the first part.
export async function postThreads(x, images = []) {
  const ids = [], notes = [];
  for (const part of threadsParts(x)) {
    const r = await postOne(part, ids[ids.length - 1], ids.length ? [] : images);
    if (r.err) return ids.length ? `error after ${ids.length} parts (${ids.join(",")}): ${r.err}` : `error: ${r.err}`;
    ids.push(r.id);
    if (r.note) notes.push(r.note);
  }
  return `posted ${ids.join(",")}${notes.length ? ` (${notes.join("; ")})` : ""}`;
}
const xIntent = (x) => `https://x.com/intent/post?text=${encodeURIComponent(xPostText(x))}&url=${encodeURIComponent(x.link)}`;

async function main() {
  const today = jstParts(new Date()).date;
  const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const files = args.length ? args : [p(`data/drafts/muse-${today}.json`), p(`data/drafts/${today}.json`)];
  const wantLive = process.argv.includes("--live");
  const hasTok = !!(process.env.THREADS_USER_ID && process.env.THREADS_TOKEN);
  const live = wantLive && process.env.AUTOPUBLISH === "true" && hasTok;
  if (wantLive && !live) console.log(`publish: not live (AUTOPUBLISH=${process.env.AUTOPUBLISH === "true"}, Threads key set=${hasTok})`);
  const found = files.filter((f) => existsSync(f));
  for (const f of files) if (!existsSync(f)) console.log(`publish: no drafts file ${f}`);
  if (!found.length) return 0;
  const d = mergeDrafts(found.map((f) => JSON.parse(readFileSync(f, "utf8"))));
  const logFile = p("data/publish-log.jsonl");
  const log = existsSync(logFile) ? readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const quiet = existsSync(p("config/quiet-days.json")) ? JSON.parse(readFileSync(p("config/quiet-days.json"), "utf8")).days || [] : [];
  const env = process.env;
  const perSlot = Number(env.THREADS_PER_SLOT || env.THREADS_MAX_PER_DAY || 2);
  const dailyMax = Number(env.THREADS_DAILY_MAX || 8);
  const { postedToday, max } = slotBudget(log, today, { perSlot, dailyMax, now: new Date() });
  console.log(`publish: ${postedToday} posted today, this slot may post ${max} (per slot ${perSlot}, daily max ${dailyMax})`);
  if (!max) { console.log("publish: today's limit reached, nothing to post in this slot"); return 0; }
  const day = d.updated || today;
  const imgs = {}, notReady = {};
  for (const x of d.posts || []) {
    const urls = threadsImageUrls(x, day);
    if (!urls.length) continue;
    const why = await imagesReady(urls);
    if (why) notReady[x.id] = why; else imgs[x.id] = urls;
  }
  const { picked, held } = pickForThreads(d, { log, quiet, today, max, chain: env.THREADS_CHAIN === "true", notReady, begun: slotsBegun(new Date()), perSlot });
  for (const h of held) console.log(`HOLD ${h.id}: ${h.why}`);
  let failed = 0;
  for (const x of picked) {
    const n = (imgs[x.id] || []).length;
    const result = live ? await postThreads(x, imgs[x.id] || []) : "dry-run";
    if (/^error/.test(result)) failed++;
    console.log(`${x.id} ${x.type} threads (${n ? `${n} image${n > 1 ? "s" : ""}` : "text"}): ${result}\n  x: one-tap link for Ken ${xIntent(x).slice(0, 50)}…`);
    if (live) appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), platform: "threads", id: x.id, key: key(x), images: n, result }) + "\n");
  }
  if (!live) console.log("publish: dry run, nothing posted");
  return failed ? 2 : 0;
}
if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = await main();
