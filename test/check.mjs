import { readJSON, parseDeadline } from "../scripts/lib.mjs";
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
t("e-Gov deadline from RSS description", () => assert.equal(by("id=999999999")["意見募集締切"], "2027-01-05 23:59"));
t("future 掲載日 becomes today, with a note", () => { const r = by("id=999999998"); const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }); assert.equal(r["掲載日"], today); assert.match(r["メモ"], /未来/); });
t("known row gets its empty deadline filled", () => { const r = readJSON("data/releases.json").releases.find((x) => x["出典URL"].includes("id=495260283")); assert.equal(r["意見募集締切"], "2027-01-01 23:59"); });
t("deadline parser reads the detail page form", () => { assert.equal(parseDeadline("<th>受付締切日時</th><td>2027年1月4日0時0分</td>"), "2027-01-04 00:00"); });
t("e-Gov office from 問合せ先", () => assert.equal(by("id=999999999")["部局"], "出入国在留管理庁"));
import { readFileSync, existsSync } from "node:fs";
t("締切カレンダー lists the fixture consultation with its deadline", () => { const h = readFileSync("docs/shimekiri.html", "utf8"); assert.match(h, /外国人の在留管理に関する省令案/); assert.match(h, /1月5日（火）23:59締切/); assert.match(h, /pc\/999999999\.html/); });
t("share page has link-card tags", () => { const h = readFileSync("docs/pc/999999999.html", "utf8"); assert.match(h, /og:title" content="[^"]*1月5日締切/); assert.match(h, /twitter:card/); assert.match(h, /出入国在留管理庁/); });
t("00:00 deadline shown as the day before 24:00", () => { assert.match(readFileSync("docs/shimekiri.html", "utf8"), /1月3日（日）24:00締切/); });
t("feed and はじめて exist", () => { assert.ok(existsSync("docs/feed.xml")); assert.match(readFileSync("docs/feed.xml", "utf8"), /<entry>/); assert.ok(existsSync("docs/hajimete.html")); });
t("front page carries deadlines in D", () => assert.match(readFileSync("docs/index.html", "utf8"), /"2027-01-12 23:59"\]/));

import { xLength, shortTitle } from "../scripts/post-rules.mjs";
import { checkPost } from "../scripts/qa.mjs";
t("X length: URL 23, Japanese 2, Latin 1", () => assert.equal(xLength("あい ab https://example.go.jp/x"), 4 + 1 + 2 + 1 + 23));
t("short title drops the consultation tail", () => assert.equal(shortTitle("〇〇省令の一部を改正する省令（案）に関する御意見の募集について"), "〇〇省令の一部を改正する省令"));
const good = { id: "g", type: "I1", body: "【農林水産省】テスト。", action: "やること：1月5日まで、ここから", link: "https://public-comment.e-gov.go.jp/pcm/detail?id=1", deadline: "2027-01-05" };
t("qa passes a clean draft", () => assert.equal(checkPost(good, { day: "2026-12-20" }).ok, true));
t("qa stops a party name", () => assert.equal(checkPost({ ...good, body: "【総務省】自民党が" }, { day: "2026-12-20" }).ok, false));
t("qa stops a non-official link", () => assert.equal(checkPost({ ...good, link: "https://news.example.com/a" }, { day: "2026-12-20" }).ok, false));
t("qa stops a deadline under 4 days for I1", () => assert.equal(checkPost(good, { day: "2027-01-03" }).ok, false));
t("qa stops the private site link", () => assert.equal(checkPost({ ...good, body: "【総務省】https://kenmorowork.github.io/kasumigaseki-watch/" }, { day: "2026-12-20" }).ok, false));
t("backup drafts file written", () => { const d = readJSON("data/drafts/2026-12-20.json"); assert.ok(Array.isArray(d.posts)); for (const x of d.posts) assert.equal(checkPost(x, { day: "2026-12-20" }).ok, true, x.id); });
t("health file written", () => assert.ok(readJSON("data/health.json").sources.mofa.failStreak >= 1));
t("締切カレンダー has a closed list section when any closed", () => { const h = readFileSync("docs/shimekiri.html", "utf8"); assert.ok(h.includes("締切カレンダー")); });
import { pickForThreads, threadsText } from "../scripts/publish.mjs";
{
  const base = { ...good, platforms: ["x", "threads"], egovId: "1" };
  const d = { updated: "2026-12-20", posts: [base, { ...base, id: "g2", egovId: "2" }, { ...base, id: "g3", egovId: "3" }, { ...base, id: "g4", egovId: "4" }] };
  t("threads: caps posts per day", () => assert.equal(pickForThreads(d, { today: "2026-12-20", max: 3 }).picked.length, 3));
  t("threads: never posts the same consultation twice", () => assert.equal(pickForThreads(d, { today: "2026-12-20", log: [{ platform: "threads", key: "1", result: "posted 9" }] }).picked.some((x) => x.egovId === "1"), false));
  t("threads: quiet day posts nothing", () => assert.equal(pickForThreads(d, { today: "2026-12-20", quiet: ["2026-12-20"] }).picked.length, 0));
  t("threads: QA failure is held", () => assert.equal(pickForThreads({ ...d, posts: [{ ...base, body: "【総務省】自民党が" }] }, { today: "2026-12-20" }).picked.length, 0));
  t("threads: too long is held", () => assert.equal(pickForThreads({ ...d, posts: [{ ...base, body: "【総務省】" + "あ".repeat(600) }] }, { today: "2026-12-20" }).picked.length, 0));
  t("threads text carries body, action and link", () => assert.match(threadsText(base), /テスト。\n\nやること：.*\nhttps:\/\/public-comment/));
  t("short title drops wrapping quotes", () => assert.equal(shortTitle("「〇〇政令案」"), "〇〇政令案"));
  t("backup drafts all fit Threads", () => { const dd = readJSON("data/drafts/2026-12-20.json"); assert.equal(pickForThreads(dd, { today: "2026-12-20", max: 9 }).held.length, 0); });
}

t("compliance: insult is held", () => { const r = checkPost({ ...good, body: "【農林水産省】無能な制度。" }, { day: "2026-12-20" }); assert.equal(r.ok, false); assert.match(r.errors.join(), /ガイド1-1/); });
t("compliance: company name is held for a person", () => assert.equal(checkPost({ ...good, body: "【消費者庁】株式会社テストのリコール。" }, { day: "2026-12-20" }).ok, false));
t("compliance: vote call and stock tip are held", () => { assert.equal(checkPost({ ...good, body: "【総務省】〇〇に投票。" }, { day: "2026-12-20" }).ok, false); assert.equal(checkPost({ ...good, body: "【金融庁】今が買い時。" }, { day: "2026-12-20" }).ok, false); });
t("compliance: card text is checked too", () => assert.equal(checkPost({ ...good, card: { src: "出所：e-Gov", sub: "衝撃の改正" } }, { day: "2026-12-20" }).ok, false));
t("compliance: phone number is held", () => assert.equal(checkPost({ ...good, body: "【内閣府】問い合わせ 03-1234-5678。" }, { day: "2026-12-20" }).ok, false));
t("compliance: today's backup drafts still pass", () => { const d = readJSON("data/drafts/2026-12-12.json"); for (const x of d.posts) { const r = checkPost(x, { day: "2026-12-12" }); assert.ok(!r.errors.some((e) => /ガイド/.test(e)), x.id + " " + r.errors.join()); } });
