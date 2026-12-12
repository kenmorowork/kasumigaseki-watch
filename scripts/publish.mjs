// Publisher. OFF by default: with no flags it only prints what it would post (dry run).
// It posts for real only when ALL of these hold:
//   1. env AUTOPUBLISH=true (repository variable, set only after Ken says yes)
//   2. the platform's own token is present (secrets), and
//   3. the post passed scripts/qa.mjs with no errors.
// Routes (2026-12-12):
//   Threads : official Threads API (free, 250 posts per 24h). Needs THREADS_USER_ID + THREADS_TOKEN.
//   X       : no API posting. X's API is pay-per-use (about $0.20 a post with a link) and Ken's rule is
//             no paid X API. So X gets a one-tap intent link for Ken, never an automatic post.
//   Instagram: Graph API needs a public image URL; not wired until the site or an image host is public.
//   node scripts/publish.mjs [drafts.json] [--live]
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { p, jstParts } from "./lib.mjs";
import { checkPost } from "./qa.mjs";

const today = jstParts(new Date()).date;
const file = process.argv.slice(2).find((a) => !a.startsWith("--")) || p(`data/drafts/${today}.json`);
const live = process.argv.includes("--live") && process.env.AUTOPUBLISH === "true";
if (!existsSync(file)) { console.log(`publish: no drafts file ${file}`); process.exit(0); }
const d = JSON.parse(readFileSync(file, "utf8"));
const text = (x) => `${x.body}\n${x.actionShort || x.action}\n${x.link}`;

async function threads(x) {
  const { THREADS_USER_ID: uid, THREADS_TOKEN: tok } = process.env;
  if (!uid || !tok) return "skip: Threads token not set";
  const base = `https://graph.threads.net/v1.0/${uid}`;
  const q = new URLSearchParams({ media_type: "TEXT", text: text(x) + (x.threadsTag ? `\n#${x.threadsTag}` : ""), access_token: tok });
  const c = await (await fetch(`${base}/threads`, { method: "POST", body: q })).json();
  if (!c.id) return `error: ${JSON.stringify(c).slice(0, 200)}`;
  const r = await (await fetch(`${base}/threads_publish`, { method: "POST", body: new URLSearchParams({ creation_id: c.id, access_token: tok }) })).json();
  return r.id ? `posted ${r.id}` : `error: ${JSON.stringify(r).slice(0, 200)}`;
}
const xIntent = (x) => `https://x.com/intent/post?text=${encodeURIComponent(`${x.body}\n${x.actionShort || x.action}`)}&url=${encodeURIComponent(x.link)}`;

for (const x of d.posts || []) {
  const qa = checkPost(x, { sitePublic: !!d.sitePublic, day: d.updated || today });
  if (!qa.ok) { console.log(`HOLD ${x.id}: ${qa.errors.join(" / ")}`); continue; }
  const plats = x.platforms || ["x"];
  const lines = [];
  if (plats.includes("threads")) lines.push(`threads: ${live ? await threads(x) : "dry-run"}`);
  if (plats.includes("x")) lines.push(`x: one-tap link for Ken ${xIntent(x).slice(0, 60)}…`);
  if (plats.includes("ig")) lines.push("ig: not wired (needs a public image URL)");
  console.log(`${x.id} ${x.type}\n  ${lines.join("\n  ")}`);
  if (live) appendFileSync(p("data/publish-log.jsonl"), JSON.stringify({ at: new Date().toISOString(), id: x.id, result: lines }) + "\n");
}
if (!live) console.log("publish: dry run, nothing posted (AUTOPUBLISH is not true or --live not given)");
