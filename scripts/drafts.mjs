// Backup daily drafts, made from data/releases.json with no outside calls.
// Muse makes the main drafts at 07:30 JST in the X One-Button Post space. This file is the fallback
// so a day never goes without drafts, and the input a future auto-publisher would read.
// Writes data/drafts/<JST date>.json in the same shape as Muse's drafts_<date>.json. Posts nothing.
//   node scripts/drafts.mjs [--date YYYY-MM-DD]
import { existsSync, mkdirSync } from "node:fs";
import { readJSON, writeJSON, p, jstParts, egovId } from "./lib.mjs";
import { xLength, shortTitle, md, daysBetween, X_MAX, THREADS_MAX, threadsLength } from "./post-rules.mjs";

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const today = arg("--date") || jstParts(new Date()).date;
const db = readJSON("data/releases.json");
mkdirSync(p("data/drafts"), { recursive: true });
const usedFile = "data/drafts/used.json";
const used = existsSync(p(usedFile)) ? readJSON(usedFile) : {};   // e-Gov id -> first date drafted

const office = (r) => r["部局"] || (r["発表元"] !== "e-Gov" ? r["発表元"] : "") || "";
const dlDate = (r) => {
  // "2027-01-04 00:00" closes at the end of 1/3.
  const [d, t] = r["意見募集締切"].split(" ");
  if (t !== "00:00") return d;
  return new Date(new Date(d + "T00:00:00+09:00").getTime() - 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
};
const open = db.releases
  .filter((r) => r["種類"] === "意見募集" && r["意見募集締切"] && egovId(r["出典URL"]) && r["状態"] !== "非掲載")
  .map((r) => ({ r, id: egovId(r["出典URL"]), dl: dlDate(r), left: daysBetween(today, dlDate(r)) }))
  .filter((x) => x.left >= 0)
  .sort((a, b) => a.dl.localeCompare(b.dl));

// One post per consultation: body + action + official link, fitted to X's 280.
function pcPost(x, type, n) {
  const org = office(x.r);
  const when = md(x.dl);
  const action = `やること：${when}まで、ここから意見を出せます`;
  const actionShort = `やること：${when}まで、e-Govから意見を出せます`;
  const lead = type === "R3" ? `締切まであと3日です。` : "";
  let t = shortTitle(x.r["見出し"]);
  const make = (tt) => `【${org}】${lead}「${tt}」について、意見を募集しています。誰でもe-Govから出せます（名前は任意）。`;
  let body = make(t);
  while (xLength(`${body}\n${actionShort}\n${x.r["出典URL"]}`) > X_MAX && t.length > 12) { t = t.slice(0, -2); body = make(t + "…"); }
  if (t !== shortTitle(x.r["見出し"])) body = make(t + "…");
  // Threads: the explainer form Ken confirmed on 2026-12-13 (his model: @kokkai_map). Headline with the fact and its
  // number, 「このニュース、やさしく説明します。」, the likely misunderstanding first, how it works with where each fact
  // comes from, one point to close (undecided stays undecided), then the action line and the source (added by
  // threadsParts). Reactions and the other side are left out here: the backup drafts only have e-Gov's own data.
  const [, hhmm] = x.r["意見募集締切"].split(" ");
  const until = `${x.dl.slice(0, 4)}年${when}${hhmm === "00:00" || hhmm === "23:59" ? "中（23:59まで）" : ` ${hhmm}まで`}`;
  const left = daysBetween(today, x.dl);
  const head = type === "R3" ? `意見募集の締切まであと${left}日（${when}）` : `意見募集、締切は${when}`;
  let ft = shortTitle(x.r["見出し"]);
  const makeT = (tt) => [
    `【${org}】「${tt}」${/案…?$/.test(tt) ? "" : "の案"}に${head}`,
    "このニュース、やさしく説明します。",
    "これは、もう決まった話ではありません。国が案を公開して、誰でも意見を出せるようにしている段階です（パブリックコメント）。",
    `e-Govによると、意見の締切は${until}です。案の全文と説明資料はe-Govのページで読めます。出すのは入力フォームからで、名前は書かなくても出せます。`,
    "大切なのは、これがまだ案だということです。集まった意見を見たうえで、最終的な中身が決まります。",
  ].join("\n\n");
  const tail = `\n\n${actionShort}\n出典：e-Govパブリック・コメント\n${x.r["出典URL"]}\n#パブリックコメント`;
  let threadsBody = makeT(ft);
  while (threadsLength(threadsBody + tail) > THREADS_MAX && ft.length > 12) { ft = ft.slice(0, -2); threadsBody = makeT(ft + "…"); }
  return {
    id: `${today}-auto-${n}`, type, org, topic: x.r["テーマ"] || "意見募集",
    title: shortTitle(x.r["見出し"]), deadline: x.dl, egovId: x.id,
    body, threadsBody, action, actionShort, link: x.r["出典URL"],
    platforms: type === "T1" ? ["x", "threads"] : ["x", "threads", "ig"],
    threadsTag: "パブリックコメント", sourceName: "e-Govパブリック・コメント",
    ...(type === "T1" ? {} : { card: { kind: type === "R3" ? "I1" : type, org, title: shortTitle(x.r["見出し"]), deadline: `${x.dl.slice(0, 4)}年${md(x.dl)}`, q: [`意見は${when}まで、`, "e-Govから誰でも出せます"], src: `出所：e-Govパブリック・コメント（${x.r["掲載日"].replace(/-/g, "/")}）` } }),
    origin: "backup-auto", status: "needs_qa",
  };
}

const cut = (s, n) => ([...s].length > n ? [...s].slice(0, n - 1).join("") + "…" : s);
const posts = [];
let n = 1;
// R3: consultations drafted before whose deadline is 3 days away.
for (const x of open.filter((x) => x.left === 3 && used[x.id])) posts.push(pcPost(x, "R3", n++));
// I1 and T1: nearest deadlines at least 4 days away that were not drafted yet.
// Prefer rows whose office is known and that touch daily life; system-spec notices go last.
const score = (x) => (office(x.r) ? 2 : -5) + (x.r["テーマ"] ? 1 : 0) + (x.r["対象"] ? 1 : 0) - (/システム|機能要件|様式|細目/.test(x.r["見出し"]) ? 2 : 0);
const fresh = open.filter((x) => x.left >= 4 && !used[x.id] && office(x.r)).sort((a, b) => score(b) - score(a) || a.dl.localeCompare(b.dl));
if (fresh[0]) posts.push(pcPost(fresh[0], "I1", n++));
if (fresh[1]) posts.push(pcPost(fresh[1], "T1", n++));
// Sunday: I4 list of the coming week's deadlines (one text post, carousel cards are drawn elsewhere).
const wd = new Date(today + "T12:00:00+09:00").getUTCDay();
if (wd === 0) {
  const week = open.filter((x) => x.left >= 1 && x.left <= 8);
  if (week.length) {
    const lines = week.slice(0, 5).map((x) => `・${md(x.dl)} ${office(x.r) || "e-Gov掲載"}`);
    // Threads: a chain (tier b). Part 1 is the list, then one part per consultation with its own link.
    const more = week.length > 5 ? `\nほか${week.length - 5}件は一覧で見られます：https://public-comment.e-gov.go.jp/pcm/list` : "";
    const thread = [`【来週締切の意見募集は${week.length}件、最初は${md(week[0].dl)}】\n\nこのニュース、やさしく説明します。\n\n国は法令などを決める前に、案を公開して誰でも意見を出せるようにしています（パブリックコメント）。e-Govによると、来週締切の案は次の${week.length}件です。\n${lines.join("\n")}\n\nそれぞれの中身と出し先を、この下に続けます。`,
      ...week.slice(0, 5).map((x, i) => `${i + 1}. ${md(x.dl)}締切｜${office(x.r) || "e-Gov掲載"}\n「${cut(shortTitle(x.r["見出し"]), 60)}」\n誰でも、e-Govのこのページから意見を出せます。\n${x.r["出典URL"]}` + (i === Math.min(week.length, 5) - 1 ? more : ""))];
    posts.push({ id: `${today}-auto-${n++}`, type: "I4", org: "e-Gov", topic: "意見募集", title: "来週締切の意見募集",
      body: `【今週の締切】国が意見を募集している案のうち、来週締切は${week.length}件です。\n${lines.join("\n")}`, thread, threadsTag: "パブリックコメント",
      action: "やること：一覧から、ここで意見を出せます", actionShort: "やること：一覧から、e-Govで意見を出せます",
      link: "https://public-comment.e-gov.go.jp/pcm/list", platforms: ["x", "threads", "ig"], origin: "backup-auto", status: "needs_qa" });
  }
}
for (const x of posts) if (x.egovId && !used[x.egovId]) used[x.egovId] = today;

const out = { account: "kasumi_watch", updated: today, origin: "backup-auto (scripts/drafts.mjs)",
  note: "予備の下書き。Museの07:30の下書きが本線。何も投稿しない。数字は data/releases.json（e-Govから自動取得）のみ。",
  posts, sitePublic: false };
writeJSON(`data/drafts/${today}.json`, out);
writeJSON(usedFile, used);
console.log(`drafts ${today}: ${posts.map((x) => x.type).join(", ") || "none"}`);
