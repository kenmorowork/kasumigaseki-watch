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
// Instagram: scripts/ig-publish.mjs (ig-daily.yml, 19:00 JST, IG_AUTOPUBLISH; images from kenmorowork/kasumi-watch-media).
//   node scripts/publish.mjs [drafts.json ...] [--live]
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { p, jstParts } from "./lib.mjs";
import { checkPost } from "./qa.mjs";
import { THREADS_MAX, threadsLength, threadsParts, xPostText } from "./post-rules.mjs";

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
export function slotBudget(log, today, { perSlot = 2, dailyMax = 8 } = {}) {
  const postedToday = log.filter((l) => l.platform === "threads" && /^posted/.test(l.result || "") && l.at && jstParts(new Date(l.at)).date === today).length;
  return { postedToday, max: Math.max(0, Math.min(perSlot, dailyMax - postedToday)) };
}

// A chain (連投) needs the threads_manage_replies permission on Ken's Meta app. Until he adds it and sets the
// repository variable THREADS_CHAIN=true, chain drafts are held rather than posted as a cut-off first part.
export function pickForThreads(d, { log = [], quiet = [], today, max = 3, chain = false }) {
  if (quiet.includes(today)) return { picked: [], held: [{ id: "*", why: `${today} は投稿しない日（config/quiet-days.json）` }] };
  const done = new Set(log.filter((l) => l.platform === "threads" && /^posted/.test(l.result || "")).map((l) => l.key));
  const picked = [], held = [];
  for (const x of d.posts || []) {
    if (!(x.platforms || []).includes("threads")) continue;
    const qa = checkPost(x, { sitePublic: !!d.sitePublic, day: d.updated || today });
    const parts = threadsParts(x);
    const len = Math.max(...parts.map(threadsLength));
    if (!qa.ok) { held.push({ id: x.id, why: qa.errors.join(" / ") }); continue; }
    if (len > THREADS_MAX) { held.push({ id: x.id, why: `Threadsの文字数オーバー（${len}/${THREADS_MAX}）` }); continue; }
    if (parts.length > 1 && !chain) { held.push({ id: x.id, why: "連投はまだ投稿しない（Metaアプリに threads_manage_replies を足し、THREADS_CHAIN=true にしてから）" }); continue; }
    if (done.has(key(x))) { held.push({ id: x.id, why: "同じ案はThreadsに投稿済み" }); continue; }
    if (picked.length >= max) { held.push({ id: x.id, why: `この枠の上限${max}本に達した（次の枠で出す）` }); continue; }
    picked.push(x); done.add(key(x));
  }
  return { picked, held };
}

// One part: create a container, wait, publish. A reply part passes reply_to_id (Meta: "create replies").
export async function postOne(text, replyTo) {
  const { THREADS_USER_ID: uid, THREADS_TOKEN: tok } = process.env;
  const base = `https://graph.threads.net/v1.0/${uid}`;
  const body = new URLSearchParams({ media_type: "TEXT", text, access_token: tok });
  if (replyTo) body.set("reply_to_id", replyTo);
  const c = await (await fetch(`${base}/threads`, { method: "POST", body })).json();
  if (!c.id) return { err: JSON.stringify(c.error?.message || c).slice(0, 200) };
  await new Promise((r) => setTimeout(r, Number(process.env.THREADS_WAIT_MS ?? 30000)));
  const r = await (await fetch(`${base}/threads_publish`, { method: "POST", body: new URLSearchParams({ creation_id: c.id, access_token: tok }) })).json();
  return r.id ? { id: r.id } : { err: JSON.stringify(r.error?.message || r).slice(0, 200) };
}
// A chain posts each part as a reply to the part before, so it reads top to bottom.
async function postThreads(x) {
  const ids = [];
  for (const part of threadsParts(x)) {
    const r = await postOne(part, ids[ids.length - 1]);
    if (r.err) return ids.length ? `error after ${ids.length} parts (${ids.join(",")}): ${r.err}` : `error: ${r.err}`;
    ids.push(r.id);
  }
  return `posted ${ids.join(",")}`;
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
  const { postedToday, max } = slotBudget(log, today, { perSlot, dailyMax });
  console.log(`publish: ${postedToday} posted today, this slot may post ${max} (per slot ${perSlot}, daily max ${dailyMax})`);
  if (!max) { console.log("publish: today's limit reached, nothing to post in this slot"); return 0; }
  const { picked, held } = pickForThreads(d, { log, quiet, today, max, chain: env.THREADS_CHAIN === "true" });
  for (const h of held) console.log(`HOLD ${h.id}: ${h.why}`);
  let failed = 0;
  for (const x of picked) {
    const result = live ? await postThreads(x) : "dry-run";
    if (/^error/.test(result)) failed++;
    console.log(`${x.id} ${x.type} threads: ${result}\n  x: one-tap link for Ken ${xIntent(x).slice(0, 50)}…`);
    if (live) appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), platform: "threads", id: x.id, key: key(x), result }) + "\n");
  }
  if (!live) console.log("publish: dry run, nothing posted");
  return failed ? 2 : 0;
}
if (import.meta.url === `file://${process.argv[1]}`) process.exitCode = await main();
