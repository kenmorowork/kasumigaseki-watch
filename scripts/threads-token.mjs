// Keeps the Threads key alive. A long-lived Threads token lasts 60 days; refreshing it before then
// extends it (Meta docs, Threads "Get started"). Runs each morning before publish; refreshes at most
// once a week. Writes only dates and days left to data/threads-token.json, never the token itself.
// If Meta hands back a different token string, the secret has to be replaced by hand, and this says so.
import { existsSync } from "node:fs";
import { readJSON, writeJSON, jstParts } from "./lib.mjs";
const tok = process.env.THREADS_TOKEN;
if (!tok) { console.log("threads-token: no THREADS_TOKEN, skipped"); process.exit(0); }
const f = "data/threads-token.json";
const st = existsSync(f) ? readJSON(f) : {};
const today = jstParts(new Date()).date;
const age = st.refreshed ? (Date.parse(today) - Date.parse(st.refreshed)) / 864e5 : 99;
if (age < 7) { console.log(`threads-token: refreshed ${st.refreshed}, next in ${Math.ceil(7 - age)} days`); process.exit(0); }
const r = await (await fetch(`https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(tok)}`)).json();
if (!r.access_token) {
  writeJSON(f, { ...st, checked: today, ok: false, error: String(r.error?.message || "refresh failed").slice(0, 160) });
  console.log("threads-token: refresh FAILED — the Threads key may have expired; Ken needs to make a new one");
  process.exit(2);
}
const days = Math.floor((r.expires_in || 0) / 86400);
const same = r.access_token === tok;
writeJSON(f, { checked: today, refreshed: today, ok: true, daysLeft: days, sameToken: same });
console.log(`threads-token: ok, ${days} days left${same ? "" : " — Meta issued a NEW token string; replace the THREADS_TOKEN secret"}`);
