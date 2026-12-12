// Keeps the Threads key alive and warns before it can die. A long-lived Threads token lasts 60 days; refreshing
// it extends it (Meta docs, Threads "Get started"). Runs each morning in daily-collect (07:07 JST).
// Every day: checks the key works, belongs to THREADS_USER_ID, and how many days it has left (debug_token).
// Once a week (or sooner when 7 days or fewer are left): refreshes it, but never a key under 24 hours old
// (Meta refuses those).
// ALERT (exit 2 → the run fails → GitHub emails the owner; the 08:15 check also reads data/threads-token.json):
//   - the key does not work, or belongs to another account
//   - the refresh failed
//   - the expiry cannot be read
//   - 7 days or fewer left (WARN_DAYS) — this also catches a short-lived 1-hour key on the first morning
// Writes only dates, the account name and days left to data/threads-token.json, never the key itself.
// If Meta hands back a different token string, the secret has to be replaced by hand, and this says so; the
// daily expiry check then still watches the key that is actually in the secret.
import { existsSync } from "node:fs";
import { readJSON, writeJSON, jstParts } from "./lib.mjs";

export const WARN_DAYS = 7;
const G = "https://graph.threads.net";
const jstDate = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ") + " JST";

export async function keepThreadsKey({ tok, uid = "", st = {}, today, now = Date.now(), f = fetch }) {
  const enc = encodeURIComponent(tok);
  const get = async (u) => { try { return await (await f(u)).json(); } catch (e) { return { error: { message: String(e?.message || e) } }; } };
  const base = { ...st, checked: today };
  const alert = (error, msg, extra = {}) => ({ code: 2, msg: `threads-token: ALERT — ${msg}`,
    state: { ...base, ...extra, ok: false, alert: true, error: String(error).slice(0, 160) } });

  const me = await get(`${G}/v1.0/me?fields=id,username&access_token=${enc}`);
  if (!me.id) return alert(me.error?.message || "key check failed", "the Threads key did not work; Ken needs to make a new one and replace THREADS_TOKEN");
  if (uid && uid !== me.id) return alert("THREADS_USER_ID does not match the key's account", `THREADS_USER_ID does not match the key (the key belongs to @${me.username})`, { username: me.username });

  const d = (await get(`${G}/debug_token?input_token=${enc}&access_token=${enc}`)).data || {};
  const exp = Number(d.expires_at || 0) * 1000, issued = Number(d.issued_at || 0) * 1000;
  let daysLeft = exp ? Math.floor((exp - now) / 864e5) : null;
  let expires = exp ? jstDate(exp) : null;
  let refreshed = st.refreshed || today, firstSeen = st.firstSeen || today, sameToken = st.sameToken, note = "";

  const sinceRefresh = st.refreshed ? (Date.parse(today) - Date.parse(st.refreshed)) / 864e5 : 0;
  const due = !!st.refreshed && (sinceRefresh >= 7 || (daysLeft !== null && daysLeft <= WARN_DAYS));
  const oldEnough = issued ? now - issued >= 24 * 3600e3 : true;
  if (due && oldEnough) {
    const r = await get(`${G}/refresh_access_token?grant_type=th_refresh_token&access_token=${enc}`);
    if (!r.access_token) return alert(r.error?.message || "refresh failed", "the weekly refresh FAILED; the key may expire — Ken needs to make a new one", { username: me.username, daysLeft, expires });
    sameToken = r.access_token === tok;
    refreshed = today;
    if (sameToken && r.expires_in) { daysLeft = Math.floor(r.expires_in / 86400); expires = jstDate(now + r.expires_in * 1000); }
    note = sameToken ? ", refreshed" : ", refreshed — Meta issued a NEW token string; replace the THREADS_TOKEN secret (the old one keeps its old expiry)";
  } else if (due) note = ", refresh skipped (key under 24 hours old)";

  const state = { ...base, refreshed, firstSeen, ok: true, alert: false, username: me.username, daysLeft, expires, sameToken, error: undefined };
  if (daysLeft === null) return alert("could not read the key's expiry", "could not read the key's expiry (debug_token); check THREADS_TOKEN", { ...state });
  if (daysLeft <= WARN_DAYS) return alert(`${daysLeft} days left`, `the Threads key has ${daysLeft} day(s) left (expires ${expires}); Ken needs to make a new 60-day key and replace THREADS_TOKEN`, { ...state });
  return { code: 0, msg: `threads-token: ok, @${me.username}, ${daysLeft} days left (expires ${expires})${note}`, state };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const tok = process.env.THREADS_TOKEN;
  if (!tok) { console.log("threads-token: no THREADS_TOKEN, skipped"); process.exit(0); }
  const f = "data/threads-token.json";
  const st = existsSync(f) ? readJSON(f) : {};
  const r = await keepThreadsKey({ tok, uid: process.env.THREADS_USER_ID || "", st, today: jstParts(new Date()).date });
  writeJSON(f, r.state);
  console.log(r.msg);
  process.exit(r.code);
}
