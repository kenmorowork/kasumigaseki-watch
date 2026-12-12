// Keeps a count of how many daily runs in a row each source has failed, so a silent break
// (like 厚生労働省's RSS going empty) shows up on its second day. Writes data/health.json.
import { existsSync } from "node:fs";
import { readJSON, writeJSON, p } from "./lib.mjs";
const st = readJSON("data/source-status.json");
const prev = existsSync(p("data/health.json")) ? readJSON("data/health.json") : { sources: {} };
const out = { checked: st.checked, sources: {}, alerts: [] };
for (const s of st.sources) {
  const was = prev.sources[s.id] || { failStreak: 0 };
  const failStreak = s.ok ? 0 : was.failStreak + 1;
  out.sources[s.id] = { org: s.org, ok: s.ok, failStreak, lastError: s.ok ? "" : s.error, lastOk: s.ok ? st.checked : was.lastOk || "" };
  if (failStreak >= 2) out.alerts.push(`${s.org}：${failStreak}回続けて取得できていない（${s.error}）`);
}
writeJSON("data/health.json", out);
console.log(out.alerts.length ? "health alerts:\n" + out.alerts.join("\n") : "health: all sources ok or first failure only");
