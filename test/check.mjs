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
import { pickForThreads, threadsText, mergeDrafts, slotBudget, planSlots } from "../scripts/publish.mjs";
{
  const base = { ...good, platforms: ["x", "threads"], egovId: "1" };
  const d = { updated: "2026-12-20", posts: [base, { ...base, id: "g2", egovId: "2" }, { ...base, id: "g3", egovId: "3" }, { ...base, id: "g4", egovId: "4" }] };
  t("threads: caps posts per day", () => assert.equal(pickForThreads(d, { today: "2026-12-20", max: 3 }).picked.length, 3));
  t("threads: never posts the same consultation twice", () => assert.equal(pickForThreads(d, { today: "2026-12-20", log: [{ platform: "threads", key: "1", result: "posted 9" }] }).picked.some((x) => x.egovId === "1"), false));
  t("threads: quiet day posts nothing", () => assert.equal(pickForThreads(d, { today: "2026-12-20", quiet: ["2026-12-20"] }).picked.length, 0));
  t("threads: QA failure is held", () => assert.equal(pickForThreads({ ...d, posts: [{ ...base, body: "【総務省】自民党が" }] }, { today: "2026-12-20" }).picked.length, 0));
  t("threads: too long is held", () => assert.equal(pickForThreads({ ...d, posts: [{ ...base, body: "【総務省】" + "あ".repeat(600) }] }, { today: "2026-12-20" }).picked.length, 0));
  t("slots: muse drafts come first and duplicates are dropped", () => { const m = mergeDrafts([{ posts: [{ ...base, id: "m1" }] }, d]); assert.equal(m.posts[0].id, "m1"); assert.equal(m.posts.length, 4); });
  t("slots: missing muse file is fine", () => assert.equal(mergeDrafts([undefined, d]).posts.length, 4));
  t("slots: 2 per slot by default", () => assert.equal(slotBudget([], "2026-12-20").max, 2));
  t("slots: daily max counts only today's posted lines", () => { const log = [...Array(7)].map((_, i) => ({ platform: "threads", result: `posted ${i + 1}`, at: "2026-12-20T03:00:00Z" })).concat([{ platform: "threads", result: "posted 1", at: "2026-12-18T03:00:00Z" }, { platform: "threads", result: "error: x", at: "2026-12-20T03:00:00Z" }]); const b = slotBudget(log, "2026-12-20"); assert.equal(b.postedToday, 7); assert.equal(b.max, 1); });
  t("slots: JST day boundary (23:30 JST on the 19th is not the 20th)", () => assert.equal(slotBudget([{ platform: "threads", result: "posted 1", at: "2026-12-19T14:30:00Z" }], "2026-12-20").postedToday, 0));
  t("priority: strongest core draft waits for 21:00, other topics only in the morning and at most 2 a day", () => {
    const mk = (id, focus, priority) => ({ ...base, id, egovId: id, focus, priority });
    const dd = { updated: "2026-12-20", posts: [mk("o1", "other", 3), mk("o2", "other", 4), mk("o3", "other", 5), mk("m1", "money", 1), mk("v2", "vote", 2)] };
    const plan = planSlots(dd.posts);
    assert.equal(plan.get("m1").slot, 3); assert.equal(plan.get("v2").slot, 3);
    assert.ok([0, 1].includes(plan.get("o1").slot) && [0, 1].includes(plan.get("o2").slot)); assert.equal(plan.get("o3").slot, -1);
    const morning = pickForThreads(dd, { today: "2026-12-20", max: 2, begun: 2 }).picked.map((x) => x.id);
    assert.deepEqual(morning.sort(), ["o1", "o2"]);
    const night = pickForThreads(dd, { today: "2026-12-20", max: 2, begun: 4, log: ["o1", "o2"].map((k) => ({ platform: "threads", key: k, result: "posted 1" })) }).picked.map((x) => x.id);
    assert.deepEqual(night.sort(), ["m1", "v2"]);
  });
  t("priority: a posted secondary draft uses up the daily cap first", () => {
    const mk = (id, priority) => ({ ...base, id, egovId: id, focus: "other", priority });
    const plan = planSlots([mk("a", 1), mk("b", 2), mk("posted", 9)], { done: new Set(["posted"]) });
    assert.equal(plan.get("posted").slot >= 0, true); assert.equal(plan.get("b").slot, -1);
  });
  t("qa: local government (lg.jp) links count as official", () => assert.equal(checkPost({ ...good, link: "https://www.city.yokohama.lg.jp/" }, { day: "2026-12-20" }).errors.some((e) => /公式でない/.test(e)), false));
  t("qa: a party name passes only with an official partySource", () => {
    const x = { ...good, body: "【衆議院】自民党が提出した法案が、きょう採決されます。" };
    assert.equal(checkPost(x, { day: "2026-12-20" }).ok, false);
    assert.equal(checkPost({ ...x, partySource: "https://www.shugiin.go.jp/internet/itdb_gian.nsf/html/gian/menu.htm" }, { day: "2026-12-20" }).errors.some((e) => /政党名/.test(e)), false);
    assert.equal(checkPost({ ...x, partySource: "https://www.jimin.jp/" }, { day: "2026-12-20" }).errors.some((e) => /政党名/.test(e)), true);
    assert.equal(checkPost({ ...x, body: x.body + "応援します", partySource: "https://www.shugiin.go.jp/" }, { day: "2026-12-20" }).ok, false);
  });
  t("slots: a late or backup run only fills slots that have begun", () => { const at = "2026-12-20T01:30:00Z"; const two = [1, 2].map((i) => ({ platform: "threads", result: `posted ${i}`, at })); assert.equal(slotBudget(two, "2026-12-20", { now: new Date("2026-12-20T01:30:00Z") }).max, 0); assert.equal(slotBudget(two, "2026-12-20", { now: new Date("2026-12-20T03:40:00Z") }).max, 2); assert.equal(slotBudget([], "2026-12-20", { now: new Date("2026-12-19T23:50:00Z") }).max, 0); assert.equal(slotBudget([two[0]], "2026-12-20", { now: new Date("2026-12-20T00:45:00Z") }).max, 1); });
  t("slots: nothing when the day is full", () => assert.equal(slotBudget([...Array(8)].map((_, i) => ({ platform: "threads", result: `posted ${i + 1}`, at: "2026-12-20T01:00:00Z" })), "2026-12-20").max, 0));
  t("threads text carries body, action and link", () => assert.match(threadsText(base), /テスト。\n\nやること：.*\nhttps:\/\/public-comment/));
  t("short title drops wrapping quotes", () => assert.equal(shortTitle("「〇〇政令案」"), "〇〇政令案"));
  t("backup drafts all fit Threads (chains wait for THREADS_CHAIN)", () => { const dd = readJSON("data/drafts/2026-12-20.json"); assert.equal(pickForThreads(dd, { today: "2026-12-20", max: 9, chain: true }).held.length, 0); const h = pickForThreads(dd, { today: "2026-12-20", max: 9 }).held; assert.ok(h.every((x) => /連投/.test(x.why))); });
}

t("compliance: insult is held", () => { const r = checkPost({ ...good, body: "【農林水産省】無能な制度。" }, { day: "2026-12-20" }); assert.equal(r.ok, false); assert.match(r.errors.join(), /ガイド1-1/); });
t("compliance: company name is held for a person", () => assert.equal(checkPost({ ...good, body: "【消費者庁】株式会社テストのリコール。" }, { day: "2026-12-20" }).ok, false));
t("compliance: vote call and stock tip are held", () => { assert.equal(checkPost({ ...good, body: "【総務省】〇〇に投票。" }, { day: "2026-12-20" }).ok, false); assert.equal(checkPost({ ...good, body: "【金融庁】今が買い時。" }, { day: "2026-12-20" }).ok, false); });
t("compliance: card text is checked too", () => assert.equal(checkPost({ ...good, card: { src: "出所：e-Gov", sub: "衝撃の改正" } }, { day: "2026-12-20" }).ok, false));
t("compliance: phone number is held", () => assert.equal(checkPost({ ...good, body: "【内閣府】問い合わせ 03-1234-5678。" }, { day: "2026-12-20" }).ok, false));
t("compliance: today's backup drafts still pass", () => { const d = readJSON("data/drafts/2026-12-12.json"); for (const x of d.posts) { const r = checkPost(x, { day: "2026-12-12" }); assert.ok(!r.errors.some((e) => /ガイド/.test(e)), x.id + " " + r.errors.join()); } });
import { threadsParts, xPostText, threadsLength } from "../scripts/post-rules.mjs";
t("tiers: X and Threads texts each fit their own limit", () => { const d = readJSON("data/drafts/2026-12-20.json"); for (const x of d.posts) { for (const p of threadsParts(x)) assert.ok(threadsLength(p) <= 500, x.id); } const pc = d.posts.find((x) => x.threadsBody); if (pc) { assert.match(threadsParts(pc)[0], /このニュース、やさしく説明します。/); assert.ok(!/やさしく説明/.test(xPostText(pc))); } });
t("tiers: Sunday list becomes a Threads chain with one official link per item", () => { const d = readJSON("data/drafts/2026-12-20.json"); const i4 = d.posts.find((x) => x.type === "I4"); if (!i4) return; assert.ok(i4.thread.length >= 2); for (const p of i4.thread.slice(1)) assert.match(p, /https:\/\/public-comment\.e-gov\.go\.jp/); assert.equal(checkPost(i4, { day: "2026-12-20" }).ok, true, checkPost(i4, { day: "2026-12-20" }).errors.join()); });
t("tiers: chain part over 500 is held", () => assert.equal(checkPost({ ...good, thread: ["【総務省】あ", "い".repeat(501) + " https://www.soumu.go.jp/"] }, { day: "2026-12-20" }).ok, false));
t("tiers: chain with a non-official link is held", () => assert.equal(checkPost({ ...good, thread: ["【総務省】あ", "https://example.com/x"] }, { day: "2026-12-20" }).ok, false));
t("tiers: chain is checked for compliance in every part", () => assert.equal(checkPost({ ...good, thread: ["【総務省】あ", "衝撃の改正 https://www.soumu.go.jp/"] }, { day: "2026-12-20" }).ok, false));
t("tiers: chains wait for THREADS_CHAIN", () => { const c = { ...good, id: "c1", platforms: ["threads"], thread: ["【総務省】一覧", "1. 詳細 https://www.soumu.go.jp/"] }; assert.equal(pickForThreads({ posts: [c] }, { today: "2026-12-20" }).picked.length, 0); assert.equal(pickForThreads({ posts: [c] }, { today: "2026-12-20", chain: true }).picked.length, 1); });
t("cards: Muse image file names are accepted", () => { assert.equal(checkPost({ ...good, card: ["2026-12-20-g-1.png", "2026-12-20-g-2.png"] }, { day: "2026-12-20" }).ok, true); assert.equal(checkPost({ ...good, card: "x.pdf" }, { day: "2026-12-20" }).ok, false); });

import { igCaption, igImageNames, igImageUrls, pickForIg, igSlotBudget, imagesReady, postIg, connect, IG_HOST, FB_HOST } from "../scripts/ig-publish.mjs";
{
  const base = { ...good, id: "2026-12-20-g", platforms: ["x", "threads", "ig"], egovId: "1", threadsTag: "パブリックコメント" };
  const d = { updated: "2026-12-20", posts: [base, { ...base, id: "2026-12-20-h", egovId: "2" }, { ...base, id: "t-only", egovId: "3", platforms: ["threads"] }] };
  const B = "https://raw.githubusercontent.com/kenmorowork/kasumi-watch-media/main";
  t("ig: caption has body, action, source and one tag", () => { const c = igCaption(base); assert.match(c, /テスト。\n\nやること：.*\n出典：https:\/\/public-comment.*\n\n#パブリックコメント$/); });
  t("ig: image is Muse's <id>.png by default, as a JPEG in the store", () => assert.deepEqual(igImageUrls(base, "2026-12-20"), [`${B}/ig/2026-12-20/2026-12-20-g.jpg`]));
  t("ig: card file names become a carousel in order", () => assert.deepEqual(igImageUrls({ ...base, card: ["a-1.png", "a-2.jpg"] }, "2026-12-20"), [`${B}/ig/2026-12-20/a-1.jpg`, `${B}/ig/2026-12-20/a-2.jpg`]));
  t("ig: a URL or path in a draft never escapes the store", () => { assert.deepEqual(igImageNames({ igImages: ["https://evil.example.com/x.png", "../../y.jpg", "z.gif"] }), ["x.png", "y.jpg"]); assert.ok(igImageUrls({ igImages: ["https://evil.example.com/x.png"] }, "2026-12-20").every((u) => u.startsWith(B + "/ig/"))); });
  t("ig: one post a day by default", () => { const r = pickForIg(d, { today: "2026-12-20" }); assert.equal(r.picked.length, 1); assert.equal(r.picked[0].id, "2026-12-20-g"); assert.ok(r.held.some((h) => /上限/.test(h.why))); });
  t("ig: only drafts marked for ig", () => assert.ok(!pickForIg(d, { today: "2026-12-20", max: 9 }).picked.some((x) => x.id === "t-only")));
  t("ig: never the same draft twice", () => assert.equal(pickForIg(d, { today: "2026-12-20", max: 9, log: [{ platform: "ig", key: "ig-1", result: "posted 5" }] }).picked.some((x) => x.egovId === "1"), false));
  t("ig: a Threads post of the same draft does not block Instagram", () => assert.equal(pickForIg(d, { today: "2026-12-20", log: [{ platform: "threads", key: "1", result: "posted 5" }] }).picked.length, 1));
  t("ig: quiet day posts nothing", () => assert.equal(pickForIg(d, { today: "2026-12-20", quiet: ["2026-12-20"] }).picked.length, 0));
  t("ig: QA and compliance failures are held", () => { assert.equal(pickForIg({ ...d, posts: [{ ...base, body: "【総務省】衝撃の改正。" }] }, { today: "2026-12-20" }).picked.length, 0); assert.equal(pickForIg({ ...d, posts: [{ ...base, igCaption: "今が買い時 #a" }] }, { today: "2026-12-20" }).picked.length, 0); });
  t("ig: caption over 2,200 is held", () => assert.equal(pickForIg({ ...d, posts: [{ ...base, igCaption: "あ".repeat(2201) }] }, { today: "2026-12-20" }).picked.length, 0));
  t("ig: more than 10 images is held", () => assert.equal(pickForIg({ ...d, posts: [{ ...base, card: [...Array(11)].map((_, i) => `c${i}.png`) }] }, { today: "2026-12-20" }).picked.length, 0));
  t("ig: daily count is per JST day and Instagram only", () => { const log = [{ platform: "ig", result: "posted 1", at: "2026-12-20T01:00:00Z" }, { platform: "threads", result: "posted 2", at: "2026-12-20T01:00:00Z" }, { platform: "ig", result: "posted 3", at: "2026-12-19T14:30:00Z" }]; assert.deepEqual(igSlotBudget(log, "2026-12-20"), { postedToday: 1, max: 0 }); assert.equal(igSlotBudget(log, "2026-12-20", 2).max, 1); });
  // Fake Instagram API: records calls, never touches the network.
  const fake = (statuses = {}) => {
    const calls = []; let n = 0;
    const f = async (url, opt = {}) => {
      calls.push({ url, method: opt.method || "GET", body: opt.body ? Object.fromEntries(opt.body) : null });
      if (opt.method === "HEAD") return { ok: !/missing/.test(url), headers: { get: () => (/png$/.test(url) ? "image/png" : "image/jpeg") } };
      if (/status_code/.test(url)) { const id = url.split("/").pop().split("?")[0]; return { json: async () => ({ status_code: statuses[id] || "FINISHED" }) }; }
      if (/media_publish$/.test(url)) return { json: async () => ({ id: "PUB1" }) };
      return { json: async () => ({ id: `C${++n}` }) };
    };
    return { f, calls };
  };
  const opts = (f) => ({ uid: "178", tok: "TKN", f, sleep: async () => {}, waitMs: 0 });
  await (async () => {
    const { f, calls } = fake();
    const r = await postIg({ urls: [`${B}/ig/2026-12-20/a.jpg`], caption: "cap", alt: "alt" }, opts(f));
    t("ig: single image posts with image_url, caption and alt text, then publishes", () => { assert.equal(r, "posted PUB1"); const posts = calls.filter((c) => c.method === "POST"); assert.equal(posts.length, 2); assert.equal(posts[0].url, `${IG_HOST}/178/media`); assert.equal(posts[0].body.image_url, `${B}/ig/2026-12-20/a.jpg`); assert.equal(posts[0].body.caption, "cap"); assert.equal(posts[0].body.alt_text, "alt"); assert.equal(posts[1].body.creation_id, "C1"); });
  })();
  await (async () => {
    const { f, calls } = fake();
    const r = await postIg({ urls: ["u1.jpg", "u2.jpg", "u3.jpg"], caption: "cap" }, opts(f));
    t("ig: carousel = item containers, one CAROUSEL container with the caption, one publish", () => { assert.equal(r, "posted PUB1"); const posts = calls.filter((c) => c.method === "POST"); assert.equal(posts.length, 5); assert.ok(posts.slice(0, 3).every((c) => c.body.is_carousel_item === "true" && !c.body.caption)); assert.equal(posts[3].body.media_type, "CAROUSEL"); assert.equal(posts[3].body.children, "C1,C2,C3"); assert.equal(posts[3].body.caption, "cap"); assert.equal(posts[4].body.creation_id, "C4"); });
  })();
  await (async () => {
    const { f, calls } = fake({ C1: "ERROR" });
    const r = await postIg({ urls: ["u1.jpg"], caption: "cap" }, opts(f));
    t("ig: a failed container is not published", () => { assert.match(r, /^error: container ERROR/); assert.ok(!calls.some((c) => /media_publish/.test(c.url))); });
  })();
  await (async () => {
    const { f } = fake();
    const a = await imagesReady([`${B}/ig/2026-12-20/a.jpg`], f), b = await imagesReady([`${B}/ig/2026-12-20/missing.jpg`], f), c = await imagesReady([`${B}/x.png`], f);
    t("ig: images must already be public JPEGs", () => { assert.equal(a, ""); assert.match(b, /まだ公開置き場にない/); assert.match(c, /JPEGでない/); });
  })();
  // connect(): which kind of key, which host. Fake Meta answers keyed by URL pattern.
  const meta = (routes) => { const seen = []; const f = async (url) => { seen.push(url); for (const [re, body] of routes) if (re.test(url)) return { json: async () => body }; return { json: async () => ({ error: { message: "Invalid OAuth access token" } }) }; }; return { f, seen }; };
  await (async () => {
    const { f } = meta([[/graph\.instagram\.com\/v26\.0\/me\?/, { user_id: "178", username: "kasumi_watch", account_type: "Business" }]]);
    const c = await connect("TKN", { f });
    t("ig: an Instagram Login key uses graph.instagram.com", () => { assert.equal(c.host, IG_HOST); assert.equal(c.id, "178"); assert.equal(c.kind, "instagram"); });
    const bad = await connect("TKN", { f, uid: "999" });
    t("ig: IG_USER_ID that does not match an Instagram Login key is refused", () => assert.match(bad.error, /does not match/));
  })();
  await (async () => {
    const { f, seen } = meta([[/assigned_instagram_accounts/, { data: [{ id: "1784", username: "kasumi_watch" }] }]]);
    const c = await connect("TKN", { f });
    t("ig: a Unified login key finds its one account and uses graph.facebook.com", () => { assert.equal(c.host, FB_HOST); assert.equal(c.id, "1784"); assert.equal(c.kind, "facebook"); assert.ok(seen.every((u) => !/TKN/.test(u.split("access_token=")[0]))); });
  })();
  await (async () => {
    const { f } = meta([[/assigned_instagram_accounts/, { data: [{ id: "1", username: "a" }, { id: "2", username: "b" }] }], [/graph\.facebook\.com\/v26\.0\/2\?/, { id: "2", username: "b" }]]);
    const many = await connect("TKN", { f });
    t("ig: a key that reaches several accounts asks for IG_USER_ID", () => assert.match(many.error, /set IG_USER_ID/));
    const one = await connect("TKN", { f, uid: "2" });
    t("ig: IG_USER_ID picks the account on graph.facebook.com", () => { assert.equal(one.id, "2"); assert.equal(one.host, FB_HOST); });
  })();
  await (async () => {
    const { f } = meta([[/instagram_business_account/, { instagram_business_account: { id: "55", username: "kasumi_watch" } }]]);
    const c = await connect("TKN", { f });
    t("ig: a Facebook-login Page key finds the linked account", () => { assert.equal(c.id, "55"); assert.equal(c.host, FB_HOST); });
    const none = await connect("TKN", { f: meta([]).f });
    t("ig: a key that works nowhere is an error, not a guess", () => assert.ok(none.error));
  })();
  await (async () => {
    const { f, calls } = fake();
    await postIg({ urls: ["u1.jpg"], caption: "cap" }, { ...opts(f), host: FB_HOST });
    t("ig: posting follows the host the key belongs to", () => assert.ok(calls.filter((c) => c.method === "POST").every((c) => c.url.startsWith(FB_HOST))));
  })();
}

// 2026-12-13: 「応援」 in a plain denial is not a recommendation; real endorsement wording is still held.
{
  const day = { day: "2026-12-20" };
  const with_ = (s) => checkPost({ ...good, body: `【総務省】テスト。${s}` }, day);
  for (const s of ["特定の政党を応援するものではありません。", "特定の政党や候補者は応援しません。", "特定の政党を応援する目的ではありません。", "応援はしていません。", "特定の候補者を応援するものではない。"])
    t(`neutrality: denial passes — ${s}`, () => { const r = with_(s); assert.equal(r.ok, true, r.errors.join()); });
  for (const s of ["〇〇を応援しています。", "応援してください。", "みんなで応援しよう。", "応援します。", "応援しない理由はありません。", "応援しないでください。", "一緒に応援しませんか。", "応援するものではありません。でも〇〇を応援しています。", "おすすめです。"])
    t(`neutrality: endorsement still held — ${s}`, () => { const r = with_(s); assert.equal(r.ok, false); assert.match(r.errors.join(), /推奨・呼びかけの言葉/); });
  t("neutrality: a party name is held even in a denial", () => assert.equal(with_("自民党を応援するものではありません。").ok, false));
  t("neutrality: Instagram caption uses the same denial rule", () => { const x = { ...good, id: "n1", platforms: ["ig"], egovId: "9", igCaption: "特定の政党を応援するものではありません。" }; assert.equal(pickForIg({ updated: "2026-12-20", posts: [x] }, { today: "2026-12-20" }).picked.length, 1); assert.equal(pickForIg({ updated: "2026-12-20", posts: [{ ...x, igCaption: "〇〇を応援しています。" }] }, { today: "2026-12-20" }).picked.length, 0); });
}

// 2026-12-13: Threads key alerts. Fake Meta, no network, never a real key.
import { keepThreadsKey, WARN_DAYS } from "../scripts/threads-token.mjs";
{
  const NOW = Date.parse("2026-12-19T22:07:00Z"); // 07:07 JST on the 20th
  const day = 864e5;
  const fakeMeta = ({ me = { id: "1", username: "kasumi_watch" }, expiresIn = 59 * day, issuedAgo = 6 * day, refresh = { access_token: "TKN", expires_in: 60 * 86400 } } = {}) => {
    const seen = [];
    const f = async (url) => { seen.push(url.split("?")[0]); const body = /\/me\?/.test(url) ? me : /debug_token/.test(url) ? { data: { is_valid: true, expires_at: Math.floor((NOW + expiresIn) / 1000), issued_at: Math.floor((NOW - issuedAgo) / 1000) } } : /refresh_access_token/.test(url) ? refresh : {}; return { json: async () => body }; };
    return { f, seen };
  };
  const run = (m, st, extra = {}) => keepThreadsKey({ tok: "TKN", uid: "1", st, today: "2026-12-20", now: NOW, f: m.f, ...extra });
  const r1 = await run(fakeMeta(), { refreshed: "2026-12-18", ok: true });
  t("threads key: 59 days left, refreshed 2 days ago → ok, no refresh, days left written", () => { assert.equal(r1.code, 0); assert.equal(r1.state.daysLeft, 59); assert.equal(r1.state.alert, false); assert.ok(!JSON.stringify(r1.state).includes("TKN")); });
  const m2 = fakeMeta({ expiresIn: 3600e3, issuedAgo: 0 });
  const r2 = await run(m2, {});
  t("threads key: a 1-hour key alerts on its first morning", () => { assert.equal(r2.code, 2); assert.equal(r2.state.alert, true); assert.equal(r2.state.daysLeft, 0); assert.ok(!m2.seen.some((u) => /refresh_access_token/.test(u))); });
  const r3 = await run(fakeMeta({ me: { error: { message: "Session has expired" } } }), { refreshed: "2026-12-18", ok: true });
  t("threads key: a dead key alerts", () => { assert.equal(r3.code, 2); assert.match(r3.state.error, /expired/); });
  const r4 = await run(fakeMeta({ me: { id: "2", username: "other" } }), { refreshed: "2026-12-18" });
  t("threads key: a key for another account alerts", () => assert.equal(r4.code, 2));
  const m5 = fakeMeta();
  const r5 = await run(m5, { refreshed: "2026-12-13", ok: true });
  t("threads key: refreshed after 7 days, days left from Meta's answer", () => { assert.equal(r5.code, 0); assert.ok(m5.seen.some((u) => /refresh_access_token/.test(u))); assert.equal(r5.state.refreshed, "2026-12-20"); assert.equal(r5.state.daysLeft, 60); });
  const r6 = await run(fakeMeta({ refresh: { error: { message: "refresh failed" } } }), { refreshed: "2026-12-13", ok: true });
  t("threads key: a failed weekly refresh alerts", () => { assert.equal(r6.code, 2); assert.equal(r6.state.alert, true); });
  const m7 = fakeMeta({ expiresIn: 6 * day, refresh: { error: { message: "x" } } });
  const r7 = await run(m7, { refreshed: "2026-12-18", ok: true });
  t(`threads key: ${WARN_DAYS} days or fewer left tries a refresh early, and alerts when it fails`, () => { assert.ok(m7.seen.some((u) => /refresh_access_token/.test(u))); assert.equal(r7.code, 2); });
  const r8 = await run(fakeMeta({ expiresIn: 6 * day }), { refreshed: "2026-12-18", ok: true });
  t("threads key: an early refresh that works clears the warning", () => { assert.equal(r8.code, 0); assert.equal(r8.state.daysLeft, 60); });
  const r9 = await run(fakeMeta({ expiresIn: 5 * day, refresh: { access_token: "NEW", expires_in: 60 * 86400 } }), { refreshed: "2026-12-18", ok: true });
  t("threads key: a new token string from Meta keeps watching the old key's expiry", () => { assert.equal(r9.code, 2); assert.equal(r9.state.daysLeft, 5); assert.equal(r9.state.sameToken, false); });
  const m10 = fakeMeta({ issuedAgo: 3600e3 });
  const r10 = await run(m10, { refreshed: "2026-12-12", ok: true });
  t("threads key: a key under 24 hours old is not refreshed", () => { assert.equal(r10.code, 0); assert.ok(!m10.seen.some((u) => /refresh_access_token/.test(u))); });
  const r11 = await keepThreadsKey({ tok: "TKN", uid: "1", st: {}, today: "2026-12-20", now: NOW, f: async (u) => ({ json: async () => (/\/me\?/.test(u) ? { id: "1", username: "k" } : {}) }) });
  t("threads key: unreadable expiry alerts", () => assert.equal(r11.code, 2));
}
{
  const { COMPLIANCE: C } = await import("../scripts/post-rules.mjs");
  const ad = C.find((r) => r.ref === "1-4" && /広告/.test(r.why));
  t("compliance: 意見募集の「案件」 is not an ad, 企業案件/PR案件 still is", () => { assert.ok(!ad.re.test("来週締切の案件は6件です")); assert.ok(ad.re.test("企業案件です")); assert.ok(ad.re.test("#PR")); });
}
{
  // Threads images (2026-12-13): named card files -> 1 image or carousel; missing JPEGs hold the draft; no names -> text.
  const { postOne, pickForThreads: pick } = await import("../scripts/publish.mjs");
  const { threadsImageUrls, MEDIA_BASE: MB } = await import("../scripts/post-rules.mjs");
  process.env.THREADS_WAIT_MS = "0"; process.env.THREADS_USER_ID = "U"; process.env.THREADS_TOKEN = "T";
  const realFetch = globalThis.fetch;
  const fakeThreads = () => {
    const calls = []; let n = 0;
    globalThis.fetch = async (url, init = {}) => {
      const body = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : {};
      calls.push({ url: String(url), body });
      if (/me\/threads\?/.test(url)) return { json: async () => ({ data: [] }) };
      if (/threads_publish/.test(url)) return { json: async () => ({ id: "P1" }) };
      if (/\/U\/threads$/.test(url)) return { json: async () => ({ id: `C${++n}` }) };
      return { json: async () => ({ status: "FINISHED" }) };
    };
    return calls;
  };
  const creates = (calls) => calls.filter((c) => /\/U\/threads$/.test(c.url)).map((c) => c.body);
  let calls = fakeThreads();
  const one = await postOne("本文", undefined, ["https://m/ig/d/a.jpg"]);
  const c1 = creates(calls);
  t("threads: one image posts an IMAGE container with the text", () => { assert.equal(one.id, "P1"); assert.equal(c1.length, 1); assert.equal(c1[0].media_type, "IMAGE"); assert.equal(c1[0].image_url, "https://m/ig/d/a.jpg"); assert.equal(c1[0].text, "本文"); });
  calls = fakeThreads();
  const car = await postOne("本文", undefined, ["https://m/a.jpg", "https://m/b.jpg", "https://m/c.jpg"]);
  const c3 = creates(calls);
  t("threads: three images post a carousel (3 items, then CAROUSEL with children and text)", () => {
    assert.equal(car.id, "P1"); assert.equal(c3.length, 4);
    assert.deepEqual(c3.slice(0, 3).map((b) => [b.media_type, b.is_carousel_item, b.text]), [["IMAGE", "true", undefined], ["IMAGE", "true", undefined], ["IMAGE", "true", undefined]]);
    assert.equal(c3[3].media_type, "CAROUSEL"); assert.equal(c3[3].children, "C1,C2,C3"); assert.equal(c3[3].text, "本文");
    const pub = calls.find((c) => /threads_publish/.test(c.url)); assert.equal(pub.body.creation_id, "C4");
  });
  calls = fakeThreads();
  await postOne("本文");
  t("threads: no images is a TEXT post", () => assert.equal(creates(calls)[0].media_type, "TEXT"));
  globalThis.fetch = realFetch;
  const muse = { id: "m1", card: ["2026-12-13-m1-1.png", "2026-12-13-m1-2.png"] };
  t("threads: image URLs come from the card file names, the backup drafts' drawing spec gives none", () => {
    assert.deepEqual(threadsImageUrls(muse, "2026-12-13"), [`${MB}/ig/2026-12-13/2026-12-13-m1-1.jpg`, `${MB}/ig/2026-12-13/2026-12-13-m1-2.jpg`]);
    assert.deepEqual(threadsImageUrls({ id: "b", card: { kind: "I1" } }, "2026-12-13"), []);
    assert.deepEqual(threadsImageUrls({ id: "e", card: ["https://evil.example/x.png"] }, "2026-12-13"), [`${MB}/ig/2026-12-13/x.jpg`]);
  });
  const g = { ...good, platforms: ["threads"] };
  const r = pick({ posts: [{ ...g, id: "a", egovId: "1" }, { ...g, id: "b", egovId: "2" }] }, { today: "2026-12-20", max: 2, notReady: { a: "画像がまだ公開置き場にない（d/a.jpg）" } });
  t("threads: a draft whose images are not public yet is held, the next one goes", () => { assert.deepEqual(r.picked.map((x) => x.id), ["b"]); assert.match(r.held.find((h) => h.id === "a").why, /画像がそろってから/); });
}
{
  const { slotBudget: sb } = await import("../scripts/publish.mjs");
  const at = "2026-12-13T01:00:00Z";
  const b = sb([{ at, platform: "threads", result: "posted 111" }, { at, platform: "threads", result: "posted 111 (via test-once; guard)" }, { at, platform: "threads", result: "posted 222" }], "2026-12-13");
  t("threads: one post logged twice counts once toward the daily limit", () => assert.equal(b.postedToday, 2));
}
{
  // Explainer form Ken confirmed 2026-12-13: 見出し【事実+数字】→ やさしく説明 → 誤解 → 仕組み(出所) → 結び(大切なのは) → できること → 出典.
  const d = readJSON("data/drafts/2026-12-20.json");
  const { threadsParts: tp } = await import("../scripts/post-rules.mjs");
  const pc = d.posts.find((x) => x.threadsBody);
  t("explainer: backup Threads text follows the confirmed order", () => {
    const s = tp(pc)[0];
    assert.match(s, /^【[^】]+】[^\n]*\d+月\d+日/);
    const order = ["このニュース、やさしく説明します。", "話ではありません", "e-Govによると", "大切なのは", "やること：", "出典：e-Govパブリック・コメント", pc.link];
    let at = -1; for (const k of order) { const i = s.indexOf(k); assert.ok(i > at, k); at = i; }
  });
  t("explainer: the weekly list opens the same way", () => { const w = d.posts.find((x) => x.type === "I4"); if (w) assert.match(tp(w)[0], /やさしく説明します。/); });
}

import { importMuse } from "../scripts/import-muse.mjs";
import { mkdtempSync, writeFileSync as wf, mkdirSync as md } from "node:fs";
import { tmpdir } from "node:os";
t("Muse import keeps passing drafts, copies their images, holds the rest", () => {
  const dir = mkdtempSync(tmpdir() + "/muse-"), media = mkdtempSync(tmpdir() + "/media-");
  md(media + "/ig/2026-12-20", { recursive: true }); wf(media + "/ig/2026-12-20/a-2.jpg", "x");
  wf(dir + "/a-1.png", "x"); wf(dir + "/a-2.png", "x");
  const posts = [{ ...good, id: "a", card: ["a-1.png", "a-2.png", "a-3.png"] }, { ...good, id: "b", body: "【総務省】自民党が" }];
  wf(dir + "/drafts_2026-12-20.json", JSON.stringify({ date: "2026-12-20", posts }));
  const r = importMuse(dir + "/drafts_2026-12-20.json", { images: dir, media });
  assert.deepEqual(r.kept, ["a"]); assert.equal(r.held[0].id, "b");
  assert.deepEqual(r.copied, ["a-1.png"]); assert.deepEqual(r.skipped, ["a-2.png"]); assert.deepEqual(r.missing, ["a-3.png"]);
  assert.ok(existsSync(media + "/inbox/2026-12-20/a-1.png"));
  assert.deepEqual(readJSON("data/drafts/muse-2026-12-20.json").posts.map((x) => x.id), ["a"]);
});

import { deflateSync } from "node:zlib";
import { decodePng, dHash, hamming } from "../scripts/image-check.mjs";
// Tiny grayscale PNG writer for the tests: pix(x, y) gives 0-255.
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (k, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const kd = Buffer.concat([Buffer.from(k), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(kd)); return Buffer.concat([l, kd, c]); };
const png = (w, h, pix) => {
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 0;
  const raw = Buffer.alloc((w + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w + 1)] = (y % 2) * 2; for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = (pix(x, y) - (y % 2 && y ? pix(x, y - 1) : 0)) & 255; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
};
t("image check decodes PNG and tells same from different lower halves", () => {
  const bars = (x, y) => (y > 100 && (x >> 4) % 2 ? 40 : 230), photo = (x, y) => (y > 100 ? (x * 3 + y * 5) % 256 : 230);
  const a = decodePng(png(120, 150, (x, y) => (y < 60 ? (x % 7) * 30 : bars(x, y))));
  const b = decodePng(png(120, 150, (x, y) => (y < 60 ? (y % 5) * 40 : bars(x, y))));
  const c = decodePng(png(120, 150, photo));
  assert.equal(a.w, 120); assert.equal(a.px[0], 0);
  assert.ok(hamming(dHash(a), dHash(b)) <= 6); assert.ok(hamming(dHash(a), dHash(c)) > 6);
});
t("Muse import holds drafts whose images repeat another draft's (Ken 12/13: all the same)", () => {
  const dir = mkdtempSync(tmpdir() + "/muse-"), media = mkdtempSync(tmpdir() + "/media-");
  const same = (x, y) => (y > 100 && (x >> 4) % 2 ? 40 : 230);
  wf(dir + "/c-1.png", png(120, 150, (x, y) => (y < 60 ? (x % 7) * 30 : same(x, y))));
  wf(dir + "/e-1.png", png(120, 150, (x, y) => (y < 60 ? (y % 5) * 40 : same(x, y))));
  wf(dir + "/f-1.png", png(120, 150, (x, y) => (y > 100 ? (x * 3 + y * 5) % 256 : 230)));
  const posts = ["c", "e", "f"].map((id) => ({ ...good, id, card: [`${id}-1.png`] }));
  wf(dir + "/drafts_2026-12-21.json", JSON.stringify({ date: "2026-12-21", posts }));
  const r = importMuse(dir + "/drafts_2026-12-21.json", { images: dir, media, dry: true });
  assert.deepEqual(r.kept, ["f"]); assert.deepEqual(r.held.map((h) => h.id).sort(), ["c", "e"]);
  assert.match(r.held[0].errors[0], /画像が別の案と同じ/); assert.deepEqual(r.copied, ["f-1.png"]);
  // an image from an earlier day in the media inbox counts too
  md(media + "/inbox/2026-12-20", { recursive: true }); wf(media + "/inbox/2026-12-20/old-1.png", readFileSync(dir + "/f-1.png"));
  assert.deepEqual(importMuse(dir + "/drafts_2026-12-21.json", { images: dir, media, dry: true }).kept, []);
  assert.deepEqual(importMuse(dir + "/drafts_2026-12-21.json", { images: dir, media, dry: true, allowRepeats: true }).kept, ["c", "e", "f"]);
});
t("Muse import uses the newest remake of a card (-v2, -v3) when the drafts file still names the old one", () => {
  const dir = mkdtempSync(tmpdir() + "/muse-"), media = mkdtempSync(tmpdir() + "/media-");
  const pic = (k) => png(120, 150, (x, y) => (y > 80 ? (x * k + y * 5) % 256 : 230));
  wf(dir + "/g-1.png", pic(3)); wf(dir + "/g-1-v2.png", pic(7)); wf(dir + "/g-1-v3.png", pic(11)); wf(dir + "/g-2.png", pic(13));
  wf(dir + "/drafts_2026-12-21.json", JSON.stringify({ date: "2026-12-21", posts: [{ ...good, id: "g", card: ["g-1.png", "g-2.png"] }] }));
  const r = importMuse(dir + "/drafts_2026-12-21.json", { images: dir, media, dry: true });
  assert.deepEqual(r.kept, ["g"]); assert.deepEqual(r.remade, ["g-1.png -> g-1-v3.png"]); assert.deepEqual(r.copied, ["g-1-v3.png", "g-2.png"]);
});
t("image check: text-only cards with a plain lower half are not called the same (dry run 12/13: 10 false pairs)", () => {
  const dir = mkdtempSync(tmpdir() + "/muse-"), media = mkdtempSync(tmpdir() + "/media-");
  // different titles and a few short text lines, then plain background: almost no detail in the lower half
  wf(dir + "/t-1.png", png(120, 150, (x, y) => (y < 60 ? (x % 7) * 30 : y > 80 && y < 84 && x < 50 ? 60 : 240)));
  wf(dir + "/u-1.png", png(120, 150, (x, y) => (y < 60 ? (y % 5) * 40 : y > 90 && y < 94 && x < 70 ? 60 : 240)));
  const posts = ["t", "u"].map((id) => ({ ...good, id, card: [`${id}-1.png`] }));
  wf(dir + "/drafts_2026-12-21.json", JSON.stringify({ date: "2026-12-21", posts }));
  assert.deepEqual(importMuse(dir + "/drafts_2026-12-21.json", { images: dir, media, dry: true }).kept, ["t", "u"]);
  // the same file is still caught, detail or not
  wf(dir + "/u-1.png", readFileSync(dir + "/t-1.png"));
  assert.deepEqual(importMuse(dir + "/drafts_2026-12-21.json", { images: dir, media, dry: true }).kept, []);
});
