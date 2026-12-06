import { readJSON } from "../scripts/lib.mjs";
import assert from "node:assert/strict";
const added = readJSON("data/last-added.json");
const by = (u) => added.find((r) => r["出典URL"].includes(u));
const t = (name, fn) => { try { fn(); console.log("ok  ", name); } catch (e) { console.log("FAIL", name, "-", e.message); process.exitCode = 1; } };
t("known items are not added twice", () => { assert.equal(by("ai_technology/016"), undefined); assert.equal(by("sogo12_hh_000559"), undefined); assert.equal(by("press_05886"), undefined); });
t("CAO sub-office from host", () => assert.equal(by("fsc.go.jp/fixture/new1")["部局"], "食品安全委員会"));
t("Shift_JIS feed decodes, theme auto", () => { const r = by("fixture_hh_000001"); assert.equal(r["見出し"], "大雨に備えた避難の呼びかけについて"); assert.equal(r["テーマ"], "防災・身の安全"); assert.equal(r["テーマ自動"], true); });
t("RSS2 pubDate to JST, ordinance = 制度が動く", () => { const r = by("fixture/kaisei"); assert.equal(r["掲載日"], "2026-12-04"); assert.equal(r["時刻"], "15:30"); assert.equal(r["種類"], "閣議・法令・認可"); assert.equal(r["制度が動く"], "はい"); });
t("recruitment excluded", () => assert.equal(by("saiyo"), undefined));
t("e-Gov malformed date fixed, 意見募集, 在留 theme", () => { const r = by("id=999999999"); assert.equal(r["掲載日"], "2026-12-04"); assert.equal(r["種類"], "意見募集"); assert.equal(r["テーマ"], "外国人・在留"); assert.ok(!r["出典URL"].includes("&amp;")); });
t("MIC keeps only s-news", () => { assert.ok(by("01toukei04_fixture")); assert.equal(by("sitemap"), undefined); });
t("page: dated row added, undated nav skipped", () => { assert.ok(by("press_09999")); assert.equal(by("press_00001"), undefined); assert.equal(by("press_09999")["掲載日"], "2026-12-04"); });
t("衆議院 Shift_JIS page, 令和 date, 国会", () => { const r = by("keika/FIXTURE"); assert.equal(r["掲載日"], "2026-12-04"); assert.equal(r["種類"], "国会"); });
t("IDs continue per day", () => {
  // New IDs for a day carry on after that day's IDs already in the database, with no gaps or repeats.
  const before = readJSON("data/releases.json").releases.filter((r) => r["掲載日"] === "2026-12-04" && !added.some((a) => a.ID === r.ID)).length;
  const ids = added.filter((r) => r["掲載日"] === "2026-12-04").map((r) => r.ID).sort();
  ids.forEach((id, i) => assert.equal(id, `KW-20261204-${String(before + i + 1).padStart(3, "0")}`));
});
t("官報 links parsed", () => { const k = readJSON("data/kanpo.json"); assert.ok(k["20261204"]["本紙"].endsWith("20261204h018420000f.html")); assert.ok(k["20261204"]["号外"]); });
t("unreachable sources reported, not fatal", () => { const s = readJSON("data/source-status.json").sources; assert.equal(s.find((x) => x.id === "mofa").ok, false); });
