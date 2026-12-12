// Checks and keeps the Instagram key alive. A key made in the Meta app dashboard lasts 60 days; refreshing it
// (GET graph.instagram.com/refresh_access_token, grant_type=ig_refresh_token) gives 60 days from that day, but
// only once the key is at least 24 hours old (Meta: Instagram Platform, "Refresh Access Token").
// First sight: checks the key with /me and writes the account name, posts nothing. Then refreshes once a week.
// Writes only dates, the account name and days left to data/ig-token.json, never the key itself.
// If Meta hands back a different key string, the IG_TOKEN secret has to be replaced by hand, and this says so.
import { existsSync } from "node:fs";
import { readJSON, writeJSON, jstParts } from "./lib.mjs";
import { whoAmI } from "./ig-publish.mjs";

const tok = process.env.IG_TOKEN;
if (!tok) { console.log("ig-token: no IG_TOKEN, skipped"); process.exit(0); }
const f = "data/ig-token.json";
const st = existsSync(f) ? readJSON(f) : {};
const today = jstParts(new Date()).date;
const force = process.argv.includes("--check");
if (!st.refreshed || !st.ok || force) {
  const me = await whoAmI(tok);
  if (me.error) {
    writeJSON(f, { ...st, checked: today, ok: false, error: me.error });
    console.log("ig-token: the Instagram key did not work — Ken needs to check IG_TOKEN");
    process.exit(2);
  }
  const uid = process.env.IG_USER_ID;
  if (uid && uid !== me.id) {
    writeJSON(f, { ...st, checked: today, ok: false, username: me.username, error: "IG_USER_ID does not match the key's account" });
    console.log(`ig-token: IG_USER_ID does not match the key (the key belongs to @${me.username}) — nothing posted`);
    process.exit(2);
  }
  const first = !st.refreshed || !st.ok;
  writeJSON(f, { ...st, checked: today, refreshed: first ? today : st.refreshed, ok: true, username: me.username, accountType: me.accountType, firstSeen: first ? today : st.firstSeen });
  console.log(`ig-token: key works for @${me.username} (${me.accountType})${first ? "; first refresh in 7 days" : ""}`);
  process.exit(0);
}
const age = (Date.parse(today) - Date.parse(st.refreshed)) / 864e5;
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
