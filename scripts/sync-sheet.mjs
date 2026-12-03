// Send the releases of the newest 14 dates to the 霞が関ウォッチ サイトDB sheet through its Apps Script web app.
// The script in the sheet skips rows it already has (same ID or same URL), so resending is safe.
// Needs two GitHub secrets: SHEET_WEBAPP_URL and SHEET_TOKEN. Without them it does nothing.
import { readJSON, COLS, RULES } from "./lib.mjs";
const url = process.env.SHEET_WEBAPP_URL, token = process.env.SHEET_TOKEN;
if (!url || !token) { console.log("sheet sync skipped: SHEET_WEBAPP_URL / SHEET_TOKEN not set"); process.exit(0); }
const db = readJSON("data/releases.json");
const days = [...new Set(db.releases.map((r) => r["掲載日"]))].sort().reverse().slice(0, RULES.maxAgeDays || 14);
const rows = db.releases.filter((r) => days.includes(r["掲載日"])).map((r) => COLS.map((c) => r[c] ?? ""));
const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, run: process.env.GITHUB_RUN_ID || "local", rows }), redirect: "follow" });
const text = await res.text();
let out; try { out = JSON.parse(text); } catch { out = { ok: false, error: text.slice(0, 200) }; }
console.log("sheet sync:", JSON.stringify(out));
if (!out.ok) process.exit(1);
