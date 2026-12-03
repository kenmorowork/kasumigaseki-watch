// One-off: turn the prototype's 80 rows into data/releases.json.
import { readFileSync } from "node:fs";
import { writeJSON } from "./lib.mjs";
const [head, ...rows] = JSON.parse(readFileSync(process.argv[2], "utf8"));
const out = rows.map((r) => {
  const o = Object.fromEntries(head.map((h, i) => [h, r[i]]));
  delete o["出典ドメイン"];
  o["テーマ自動"] = false;
  return o;
});
writeJSON("data/releases.json", { updated: "2026-12-03T17:00:00+09:00", releases: out });
console.log(out.length, "rows");
