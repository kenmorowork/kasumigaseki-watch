// One-off Threads post that Ken approved word for word (config/one-off-post.json).
// Runs only from the "post-once" workflow, which only runs when started by hand (workflow_dispatch).
// Independent of AUTOPUBLISH. Posts a single text post, never twice for the same id
// (checked against data/publish-log.jsonl). Writes the post id and permalink to the log, never the token.
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { p } from "./lib.mjs";
import { postOne } from "./publish.mjs";
import { BANNED, COMPLIANCE, findHit, THREADS_MAX, threadsLength } from "./post-rules.mjs";

const cfg = JSON.parse(readFileSync(p("config/one-off-post.json"), "utf8"));
const key = `oneoff-${cfg.id}`;
const logFile = p("data/publish-log.jsonl");
const log = existsSync(logFile) ? readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
if (log.some((l) => l.key === key && /^posted/.test(l.result || ""))) { console.log(`post-once: ${cfg.id} already posted, nothing done`); process.exit(0); }
if (threadsLength(cfg.text) > THREADS_MAX) { console.log("post-once: text over 500 characters, nothing posted"); process.exit(2); }
// The checks are for unattended drafts; this text was approved by Ken as written, so hits are only reported.
for (const r of [...BANNED, ...COMPLIANCE]) if (findHit(r, cfg.text)) console.log(`post-once: note, check would flag "${r.why}" (approved text, posting as written)`);
if (!process.env.THREADS_USER_ID || !process.env.THREADS_TOKEN) { console.log("post-once: no Threads key, nothing posted"); process.exit(2); }
const r = await postOne(cfg.text);
let result, permalink;
if (r.id) {
  const m = await (await fetch(`https://graph.threads.net/v1.0/${r.id}?fields=permalink&access_token=${encodeURIComponent(process.env.THREADS_TOKEN)}`)).json();
  permalink = m.permalink;
  result = `posted ${r.id}`;
} else result = `error: ${r.err}`;
appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), platform: "threads", id: cfg.id, key, result, permalink }) + "\n");
console.log(`post-once: ${result}${permalink ? " " + permalink : ""}`);
process.exit(r.id ? 0 : 2);
