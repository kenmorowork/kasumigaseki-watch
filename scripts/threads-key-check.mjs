// Checks the Threads key without posting: is it valid, whose is it, and when does it expire.
// Prints only yes/no, the account name and dates, never the key. Exit 2 if the key is not a
// long-lived one (under 30 days left), so a short-lived 1-hour key is caught before the slots run.
const { THREADS_TOKEN: tok, THREADS_USER_ID: uid } = process.env;
if (!tok) { console.log("key-check: no THREADS_TOKEN"); process.exit(2); }
const enc = encodeURIComponent(tok);
const me = await (await fetch(`https://graph.threads.net/v1.0/me?fields=id,username&access_token=${enc}`)).json();
const dbg = await (await fetch(`https://graph.threads.net/debug_token?input_token=${enc}&access_token=${enc}`)).json();
const d = dbg.data || {};
const exp = Number(d.expires_at || 0);
const days = exp ? Math.floor((exp * 1000 - Date.now()) / 864e5) : null;
const jst = (s) => new Date(s * 1000 + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ") + " JST";
console.log(`key-check: works=${!!me.id} account=@${me.username || "?"} idMatches=${uid ? uid === me.id : "no THREADS_USER_ID"}`);
if (dbg.error) console.log(`key-check: debug_token error: ${String(dbg.error.message || "").slice(0, 160)}`);
console.log(`key-check: valid=${d.is_valid} expires=${exp ? jst(exp) : (d.is_valid ? "never/unknown" : "?")} daysLeft=${days ?? "?"}${d.issued_at ? " issued=" + jst(d.issued_at) : ""}`);
const ok = me.id && (!uid || uid === me.id) && (days === null ? false : days >= 30);
console.log(ok ? "key-check: OK (long-lived key)" : "key-check: NOT OK — key missing, wrong account, or short-lived");
process.exit(ok ? 0 : 2);
