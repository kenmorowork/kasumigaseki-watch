// Checks and keeps the Instagram key alive. Writes only dates, the account name, the kind of key and days left
// to data/ig-token.json, never the key itself.
// Two kinds of key (see connect() in ig-publish.mjs):
//   - "instagram" (Instagram Login, 60 days): refreshed once a week with GET graph.instagram.com/refresh_access_token
//     (grant_type=ig_refresh_token; only once the key is at least 24 hours old). If Meta hands back a different
//     key string, the IG_TOKEN secret has to be replaced by hand, and this says so.
//   - "facebook" (Unified login system-user key, or Facebook-login Page key, host graph.facebook.com): Meta has no
//     refresh call for these; how long they last is set in Meta's login configuration (霞が関ウォッチ: "Never").
//     Re-checked every day (2026-12-13), so a key that stopped working (app removed, secret reset) fails that
//     day's 19:00 run and GitHub emails the owner; the 08:15 check also reads data/ig-token.json.
// First sight, a failed key, or --check: checks the key and writes the account name. Posts nothing.
import { existsSync } from "node:fs";
import { readJSON, writeJSON, jstParts } from "./lib.mjs";
import { connect } from "./ig-publish.mjs";

const tok = process.env.IG_TOKEN;
if (!tok) { console.log("ig-token: no IG_TOKEN, skipped"); process.exit(0); }
const f = "data/ig-token.json";
const st = existsSync(f) ? readJSON(f) : {};
const today = jstParts(new Date()).date;
const force = process.argv.includes("--check");
const age = st.refreshed ? (Date.parse(today) - Date.parse(st.refreshed)) / 864e5 : Infinity;
const recheck = st.kind === "facebook" && age >= 1;
if (!st.refreshed || !st.ok || force || recheck || !st.kind) {
  const c = await connect(tok, { uid: process.env.IG_USER_ID || "" });
  if (c.error) {
    writeJSON(f, { ...st, checked: today, ok: false, error: c.error });
    console.log(`ig-token: the Instagram key did not work (${c.error}) — Ken needs to check IG_TOKEN`);
    process.exit(2);
  }
  const first = !st.refreshed || !st.ok || st.username !== c.username;
  writeJSON(f, { ...st, checked: today, refreshed: first || c.kind === "facebook" ? today : st.refreshed, ok: true, username: c.username,
    accountType: c.accountType || null, kind: c.kind, host: c.host.split("/")[2], firstSeen: first ? today : st.firstSeen, error: undefined });
  console.log(`ig-token: key works for @${c.username} via ${c.host.split("/")[2]} (${c.kind === "instagram" ? "60-day key, refreshed weekly" : "no refresh call; re-checked daily"})`);
  process.exit(0);
}
if (st.kind === "facebook") { console.log(`ig-token: checked ${st.refreshed}, checked today already`); process.exit(0); }
if (age < 7) { console.log(`ig-token: refreshed ${st.refreshed}, next in ${Math.ceil(7 - age)} days`); process.exit(0); }
const r = await (await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(tok)}`)).json();
if (!r.access_token) {
  writeJSON(f, { ...st, checked: today, ok: false, error: String(r.error?.message || "refresh failed").slice(0, 160) });
  console.log("ig-token: refresh FAILED — the Instagram key may have expired; Ken needs to make a new one");
  process.exit(2);
}
const days = Math.floor((r.expires_in || 0) / 86400);
const same = r.access_token === tok;
writeJSON(f, { ...st, checked: today, refreshed: today, ok: true, daysLeft: days, sameToken: same });
console.log(`ig-token: ok, ${days} days left${same ? "" : " — Meta issued a NEW key string; replace the IG_TOKEN secret"}`);
