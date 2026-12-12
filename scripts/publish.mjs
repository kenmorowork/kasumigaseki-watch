// Publisher (2026-12-12, Ken's choice: Threads posts by itself, X stays one tap).
// Posts for real only when ALL of these hold:
//   1. the run is called with --live AND env AUTOPUBLISH=true (repository variable that Ken sets),
//   2. THREADS_USER_ID and THREADS_TOKEN are set (repository secrets that Ken adds),
//   3. the post passes scripts/qa.mjs with no errors and fits Threads' 500 characters,
//   4. today is not in config/quiet-days.json (election days etc.),
//   5. the same post (or the same consultation, R3 aside) was not posted to Threads before.
// At most THREADS_MAX_PER_DAY (default 3) posts a run. Waits ~30 s between creating and publishing,
// as Meta's docs advise. Every live result goes to data/publish-log.jsonl.
// X: no API posting (X's API is pay-per-use, about $0.20 a post with a link; Ken's rule is no paid X API).
// Instagram: needs a public image URL; not wired.
//   node scripts/publish.mjs [drafts.json] [--live]
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { p, jstParts } from "./lib.mjs";
import { checkPost } from "./qa.mjs";

export const THREADS_MAX = 500;
export const threadsText = (x) =>
  `${x.body}\n\n${x.actionShort || x.action}\n${x.link}` + (x.threadsTag ? `\n#${x.threadsTag}` : "");
export const threadsLength = (s) => [...s].length;
const key = (x) => (x.type === "R3" ? `${x.egovId || x.id}-R3` : x.egovId || x.id);

export function pickForThreads(d, { log = [], quiet = [], today, max = 3 }) {
  if (quiet.includes(today)) return { picked: [], held: [{ id: "*", why: `${today} は投稿しない日（config/quiet-days.json）` }] };
  const done = new Set(log.filter((l) => l.platform === "threads" && /^posted/.test(l.result || "")).map((l) => l.key));
  const picked = [], held = [];
  for (const x of d.posts || []) {
    if (!(x.platforms || []).includes("threads")) continue;
    const qa = checkPost(x, { sitePublic: !!d.sitePublic, day: d.updated || today });
    const len = threadsLength(threadsText(x));
    if (!qa.ok) { held.push({ id: x.id, why: qa.errors.join(" / ") }); continue; }
    if (len > THREADS_MAX) { held.push({ id: x.id, why: `Threadsの文字数オーバー（${len}/${THREADS_MAX}）` }); continue; }
    if (done.has(key(x))) { held.push({ id: x.id, why: "同じ案はThreadsに投稿済み" }); continue; }
    if (picked.length >= max) { held.push({ id: x.id, why: `1日の上限${max}本に達した` }); continue; }
    picked.push(x); done.add(key(x));
  }
  return { picked, held };
}

async function postThreads(x) {
  const { THREADS_USER_ID: uid, THREADS_TOKEN: tok } = process.env;
  const base = `https://graph.threads.net/v1.0/${uid}`;
  const c = await (await fetch(`${base}/threads`, { method: "POST", body: new URLSearchParams({ media_type: "TEXT", text: threadsText(x), access_token: tok }) })).json();
  if (!c.id) return `error: ${JSON.stringify(c.error?.message || c).slice(0, 200)}`;
  await new Promise((r) => setTimeout(r, Number(process.env.THREADS_WAIT_MS ?? 30000)));
  const r = await (await fetch(`${base}/threads_publish`, { method: "POST", body: new URLSearchParams({ creation_id: c.id, access_token: tok }) })).json();
  return r.id ? `posted ${r.id}` : `error: ${JSON.stringify(r.error?.message || r).slice(0, 200)}`;
}
const xIntent = (x) => `https://x.com/intent/post?text=${encodeURIComponent(`${x.body}\n${x.actionShort || x.action}`)}&url=${encodeURIComponent(x.link)}`;

async function main() {
  const today = jstParts(new Date()).date;
  const file = process.argv.slice(2).find((a) => !a.startsWith("--")) || p(`data/drafts/${today}.json`);
  const wantLive = process.argv.includes("--live");
  const hasTok = !!(process.env.THREADS_USER_ID && process.env.THREADS_TOKEN);
  const live = wantLive && process.env.AUTOPUBLISH === "true" && hasTok;
  if (wantLive && !live) console.log(`publish: not live (AUTOPUBLISH=${process.env.AUTOPUBLISH === "true"}, Threads key set=${hasTok})`);
  if (!existsSync(file)) { console.log(`publish: no drafts file ${file}`); return 0; }
  const d = JSON.parse(readFileSync(file, "utf8"));
  const logFile = p("data/publish-log.jsonl");
  const log = existsSync(logFile) ? readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const quiet = existsSync(p("config/quiet-days.json")) ? JSON.parse(readFileSync(p("config/quiet-days.json"), "utf8")).days || [] : [];
  const { picked, held } = pickForThreads(d, { log, quiet, today, max: Number(process.env.THREADS_MAX_PER_DAY || 3) });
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
