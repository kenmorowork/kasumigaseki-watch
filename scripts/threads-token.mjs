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
if (!st.refreshed) {
  // First sight of this key. Meta refuses to refresh a token that is under 24 hours old, so check it
  // works and start the 7-day clock from today instead of refreshing.
  const me = await (await fetch(`https://graph.threads.net/v1.0/me?fields=id,username&access_token=${encodeURIComponent(tok)}`)).json();
  const uid = process.env.THREADS_USER_ID;
  if (!me.id) {
    writeJSON(f, { checked: today, ok: false, error: String(me.error?.message || "key check failed").slice(0, 160) });
    console.log("threads-token: the Threads key did not work — Ken needs to check THREADS_TOKEN");
    process.exit(2);
  }
  if (uid && uid !== me.id) {
    writeJSON(f, { checked: today, ok: false, username: me.username, error: "THREADS_USER_ID does not match the key's account" });
    console.log(`threads-token: THREADS_USER_ID does not match the key (the key belongs to @${me.username}) — nothing posted`);
    process.exit(2);
  }
  writeJSON(f, { checked: today, refreshed: today, ok: true, username: me.username, firstSeen: today });
  console.log(`threads-token: key works for @${me.username}; first refresh in 7 days`);
  process.exit(0);
}
const age = (Date.parse(today) - Date.parse(st.refreshed)) / 864e5;
if (age < 7) { console.log(`threads-token: refreshed ${st.refreshed}, next in ${Math.ceil(7 - age)} days`); process.exit(0); }
const r = await (await fetch(`https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(tok)}`)).json();
if (!r.access_token) {
  writeJSON(f, { ...st, checked: today, ok: false, error: String(r.error?.message || "refresh failed").slice(0, 160) });
  console.log("threads-token: refresh FAILED — the Threads key may have expired; Ken needs to make a new one");
  process.exit(2);
}
const days = Math.floor((r.expires_in || 0) / 86400);
const same = r.access_token === tok;
writeJSON(f, { ...st, checked: today, refreshed: today, ok: true, daysLeft: days, sameToken: same });
console.log(`threads-token: ok, ${days} days left${same ? "" : " — Meta issued a NEW token string; replace the THREADS_TOKEN secret"}`);
