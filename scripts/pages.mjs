// Extra pages built from data/releases.json, after build.mjs:
//   docs/shimekiri.html   意見募集の締切カレンダー (open consultations, nearest deadline first)
//   docs/pc/<id>.html     one share page per e-Gov consultation, with link-card (OGP) tags
//   docs/hajimete.html    はじめての方へ: what a public comment is and how to send one
//   docs/feed.xml         Atom feed of 制度が動く releases
// Countdowns are worked out again in the reader's browser, so a page built in the morning stays right all day.
import { mkdirSync, writeFileSync } from "node:fs";
import { readJSON, p, jstParts, egovId } from "./lib.mjs";

const SITE = (process.env.SITE_URL || "https://kenmorowork.github.io/kasumigaseki-watch/").replace(/\/?$/, "/");
const db = readJSON("data/releases.json");
const now = new Date();
const today = jstParts(now).date;
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const WD = "日月火水木金土";

// "2027-01-04 00:00" means the end of 1月3日, so show it as 1月3日 24:00.
function dlParts(s) {
  const [d, t = "23:59"] = s.split(" ");
  let dt = new Date(`${d}T${t}:00+09:00`);
  let [y, m, day] = d.split("-").map(Number), time = t;
  if (t === "00:00") { const prev = new Date(dt.getTime() - 864e5); [y, m, day] = prev.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }).split("-").map(Number); time = "24:00"; }
  const wd = WD[new Date(Date.UTC(y, m - 1, day)).getUTCDay()];
  return { at: dt, y, m, day, wd, time, label: `${m}月${day}日（${wd}）${time}`, full: `${y}年${m}月${day}日（${wd}）${time}` };
}
const daysLeft = (at) => Math.ceil((at.getTime() - now.getTime()) / 864e5);
const office = (r) => r["部局"] || (r["発表元"] !== "e-Gov" ? r["発表元"] : "") || "所管は案件ページで確認";
const md = (d) => { const [, m, day] = d.split("-").map(Number); return `${m}月${day}日`; };

const PC = db.releases.filter((r) => r["種類"] === "意見募集" && r["状態"] !== "非掲載");
const egov = PC.filter((r) => egovId(r["出典URL"]));
const open = egov.filter((r) => r["意見募集締切"] && dlParts(r["意見募集締切"]).at > now)
  .sort((a, b) => a["意見募集締切"].localeCompare(b["意見募集締切"]));
// No deadline yet: e-Gov rows less than 30 days old, and consultations run on a ministry's own site.
const since30 = new Date(new Date(today + "T00:00:00+09:00").getTime() - 30 * 864e5).toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
const unknown = PC.filter((r) => !r["意見募集締切"] && r["掲載日"] >= since30);
// Closed in the last 14 days: kept in their own list so nobody tries to send to a closed one.
const since14 = new Date(now.getTime() - 14 * 864e5);
const closed = egov.filter((r) => r["意見募集締切"] && dlParts(r["意見募集締切"]).at <= now && dlParts(r["意見募集締切"]).at > since14)
  .sort((a, b) => b["意見募集締切"].localeCompare(a["意見募集締切"]));

const CSS = `:root{color-scheme:light dark;--bg:light-dark(#ffffff,#0f1520);--ink:light-dark(#14233d,#e8edf5);--mute:light-dark(#5b6575,#9aa6b8);--line:light-dark(#e1e5eb,#27313f);--panel:light-dark(#f3f6f8,#161f2c);--teal:light-dark(#0f7c7a,#4fc7c2);--red:light-dark(#c8361d,#ff7a62);--navy:light-dark(#14233d,#0a111b)}
*{box-sizing:border-box;min-width:0}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.65 "Noto Sans JP",system-ui,sans-serif;overflow-x:clip}a{color:var(--teal)}
.wrap{max-width:1040px;margin:0 auto;padding:0 max(5vw,16px)}
.mast{background:var(--navy);color:#fff;padding:clamp(18px,3vw,30px) 0 clamp(22px,3vw,32px)}
.home{color:#c9d4e3;text-decoration:none;font-size:14px;font-weight:700}.home:hover{text-decoration:underline}
.mast h1{font:900 clamp(28px,4.4vw,44px)/1.12 "Zen Old Mincho",serif;margin:8px 0 0;text-wrap:balance}
.mast .lead{margin:10px 0 0;max-width:62ch;color:#c9d4e3;font-size:15px}
.navl{margin:14px 0 0;display:flex;flex-wrap:wrap;gap:8px}.navl a{display:inline-flex;align-items:center;min-height:36px;padding:0 14px;border:1px solid #3b4d6b;border-radius:18px;color:#fff;text-decoration:none;font-size:14px;font-weight:700}.navl a:hover{background:#1c3560}
.band{padding:clamp(22px,4vw,40px) 0}.nowb{background:var(--panel)}
h2{font:900 clamp(22px,3vw,28px)/1.2 "Zen Old Mincho",serif;margin:0 0 6px;text-wrap:balance}
.sub{color:var(--mute);margin:0 0 16px;max-width:70ch;font-size:15px}
.board{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.tile{background:var(--bg);border:1px solid var(--line);border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;gap:4px}
.tile .k{font-size:13px;color:var(--mute);font-weight:700}.tile .v{font:700 clamp(22px,2.6vw,28px)/1.2 "Zen Old Mincho",serif}.tile .v.r{color:var(--red)}.tile p{margin:0;font-size:14px}
.day{border-top:1px solid var(--line);padding:14px 0 4px}
.day h3{margin:0 0 6px;font:700 19px/1.3 "Zen Old Mincho",serif;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
.left{font:700 14px/1 "Noto Sans JP",sans-serif;padding:5px 9px;border-radius:12px;background:var(--panel);color:var(--ink)}.left.soon{background:var(--red);color:#fff}
.row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 14px;align-items:center;padding:9px 0;border-top:1px dashed var(--line)}
.row:first-of-type{border-top:0}.row small{display:block;color:var(--mute);font-size:13px}
.acts{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.btn{display:inline-flex;align-items:center;min-height:40px;padding:0 14px;border-radius:10px;font-weight:700;font-size:14px;text-decoration:none;white-space:nowrap}
.btn.p{background:var(--teal);color:#fff}.btn.s{border:1.5px solid var(--line);color:var(--ink)}
.steps{counter-reset:s;list-style:none;padding:0;margin:0;display:grid;gap:10px;max-width:74ch}
.steps li{counter-increment:s;position:relative;padding:12px 14px 12px 52px;border:1px solid var(--line);border-radius:12px;background:var(--bg)}
.steps li::before{content:counter(s);position:absolute;left:14px;top:12px;width:26px;height:26px;border-radius:50%;background:var(--navy);color:#fff;font-weight:700;display:grid;place-items:center;font-size:14px}
.steps b{display:block}
.note{font-size:14px;color:var(--mute);max-width:74ch}
.callout{border-left:4px solid var(--red);background:var(--panel);border-radius:0 10px 10px 0;padding:10px 14px;margin:0 0 16px;font-size:15px;max-width:80ch}
.qa dt{font-weight:700;margin-top:12px}.qa dd{margin:4px 0 0}
.ended{opacity:.55}
footer{padding:24px 0 40px;color:var(--mute);font-size:13px;border-top:1px solid var(--line)}
@media(max-width:800px){.board{grid-template-columns:minmax(0,1fr)}.row{grid-template-columns:minmax(0,1fr)}.acts{justify-content:flex-start}}`;

const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Zen+Old+Mincho:wght@700;900&family=Noto+Sans+JP:wght@400;500;700&display=swap" rel="stylesheet">`;
const NAV = (base) => `<p class="navl"><a href="${base}shimekiri.html">締切カレンダー</a><a href="${base}hajimete.html">はじめての方へ</a><a href="${base}koe.html">声を届ける・投票する</a><a href="https://x.com/kasumi_watch">X</a><a href="https://www.threads.com/@kasumi_watch">Threads</a><a href="https://www.instagram.com/kasumi_watch/">Instagram</a></p>`;
const FOOT = (base) => `<footer><div class="wrap">霞が関ウォッチは、各省庁とe-Govの公式ページを毎朝自動で読み、出典つきでまとめています。どの主張・政党・候補者を勧めるものでもありません。内容は必ずリンク先の公式ページで確かめてください。議員を調べるなら <a href="https://kokkaimap.jp/">国会議員マップ</a>・<a href="https://chihogiin.jp/">地方議員マップ</a>。 <a href="${base}feed.xml">更新フィード</a></div></footer>`;
const head = ({ title, desc, url, base, type = "website" }) => `<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:type" content="${type}"><meta property="og:url" content="${esc(url)}"><meta property="og:site_name" content="霞が関ウォッチ"><meta property="og:locale" content="ja_JP">
<meta name="twitter:card" content="summary"><meta name="twitter:site" content="@kasumi_watch">
<link rel="canonical" href="${esc(url)}"><link rel="alternate" type="application/atom+xml" title="霞が関ウォッチ 制度が動く発表" href="${base}feed.xml">
${FONTS}<style>${CSS}</style></head><body>`;
// Re-count days left in the reader's browser, and grey out anything that has closed since the build.
const LIVE = `<script>(()=>{const n=Date.now();document.querySelectorAll("[data-dl]").forEach(e=>{const d=Math.ceil((+e.dataset.dl-n)/864e5);const el=e.querySelector(".left");if(d<=0){e.classList.add("ended");if(el){el.textContent="受付終了";el.classList.remove("soon")}}else if(el){el.textContent="あと"+d+"日";el.classList.toggle("soon",d<=7)}})})();</script>`;

const pcPath = (r) => `pc/${egovId(r["出典URL"])}.html`;

// ---- 締切カレンダー ----
{
  const groups = [];
  for (const r of open) {
    const k = dlParts(r["意見募集締切"]).label;
    let g = groups.find((x) => x.k === k);
    if (!g) groups.push((g = { k, at: dlParts(r["意見募集締切"]).at, rows: [] }));
    g.rows.push(r);
  }
  const soon = open.filter((r) => daysLeft(dlParts(r["意見募集締切"]).at) <= 7).length;
  const next = open[0] ? dlParts(open[0]["意見募集締切"]) : null;
  const row = (r) => `<div class="row"><div>${esc(r["見出し"])}<small>${esc(office(r))}・${md(r["掲載日"])}公示</small></div><div class="acts"><a class="btn p" href="${esc(r["出典URL"])}">意見を出す ↗</a><a class="btn s" href="${pcPath(r)}">くわしく・共有</a></div></div>`;
  const u = jstParts(new Date(db.updated));
  const html = head({ title: "意見募集の締切カレンダー｜霞が関ウォッチ", desc: `いま国が意見を募集している案${open.length}件を、締切が近い順に並べました。e-Govへのリンクつき。毎朝自動更新。`, url: SITE + "shimekiri.html", base: "" }) + `
<header class="mast"><div class="wrap"><a class="home" href="./">← 霞が関ウォッチ トップ</a>
<h1>意見募集の締切カレンダー</h1>
<p class="lead">国の省令・政令・告示などの案は、決まる前に誰でも意見を出せます（パブリックコメント）。いま受付中の案を、締切が近い順に並べました。名前や連絡先の入力は任意です。</p>${NAV("")}</div></header>
<section class="band nowb"><div class="wrap"><div class="board">
<div class="tile"><span class="k">いま受付中</span><span class="v">${open.length}件</span><p>e-Govで締切を確認できた案</p></div>
<div class="tile"><span class="k">7日以内に締切</span><span class="v${soon ? " r" : ""}">${soon}件</span><p>赤い印が7日以内</p></div>
<div class="tile"><span class="k">次の締切</span><span class="v">${next ? `${next.m}月${next.day}日` : "—"}</span><p>${next ? esc(next.time) + "まで" : "受付中の案はありません"}</p></div>
</div><p class="note" style="margin-top:12px">最終更新 ${u.date.replace(/-/g, "/")} ${u.time}。締切はe-Govのフィードと案件ページから自動で読み取っています。提出前に必ず案件ページで確かめてください。<a href="hajimete.html">意見の出し方（3分）</a></p></div></section>
<section class="band"><div class="wrap">
<h2>締切が近い順</h2>
${groups.map((g) => `<div class="day" data-dl="${g.at.getTime()}"><h3>${esc(g.k)}締切 <span class="left${daysLeft(g.at) <= 7 ? " soon" : ""}">あと${daysLeft(g.at)}日</span></h3>${g.rows.map(row).join("")}</div>`).join("") || `<p class="sub">いま締切を確認できた受付中の案はありません。</p>`}
${unknown.length ? `<h2 style="margin-top:28px">締切を確認中</h2><p class="sub">掲載から30日以内で、締切をまだ読み取れていない案です。案件ページで締切を確かめてください。</p>${unknown.map((r) => `<div class="row"><div>${esc(r["見出し"])}<small>${esc(office(r))}・${md(r["掲載日"])}掲載</small></div><div class="acts"><a class="btn s" href="${esc(r["出典URL"])}">案件ページ ↗</a></div></div>`).join("")}` : ""}
${closed.length ? `<h2 style="margin-top:28px">最近、受付が終わった案</h2><p class="sub">締切から14日以内の案です。もう意見は出せません。結果と「意見に対する考え方」は、決まった後にe-Govで公示されます。</p>${closed.map((r) => `<div class="row ended"><div>${esc(r["見出し"])}<small>${esc(office(r))}・${dlParts(r["意見募集締切"]).label}に受付終了</small></div><div class="acts"><a class="btn s" href="${pcPath(r)}">くわしく</a></div></div>`).join("")}` : ""}
</div></section>
${FOOT("")}${LIVE}</body></html>\n`;
  writeFileSync(p("docs/shimekiri.html"), html);
}

// ---- one page per e-Gov consultation ----
mkdirSync(p("docs/pc"), { recursive: true });
let pcCount = 0;
for (const r of egov) {
  const id = egovId(r["出典URL"]);
  const dl = r["意見募集締切"] ? dlParts(r["意見募集締切"]) : null;
  const ended = dl && dl.at <= now;
  const url = SITE + pcPath(r);
  const title = dl ? `${r["見出し"]}｜意見募集 ${dl.m}月${dl.day}日締切` : `${r["見出し"]}｜意見募集`;
  const desc = `${office(r)}が意見を募集中の案。${dl ? `締切は${dl.full}。` : ""}e-Govから誰でも意見を出せます（名前は任意）。出典：e-Gov パブリック・コメント`;
  const share = `https://x.com/intent/post?text=${encodeURIComponent(`${r["見出し"]}${dl ? `\n意見募集の締切：${dl.m}月${dl.day}日` : ""}`)}&url=${encodeURIComponent(url)}`;
  const html = head({ title, desc, url, base: "../", type: "article" }) + `
<header class="mast"><div class="wrap"><a class="home" href="../shimekiri.html">← 締切カレンダー</a>
<h1>${esc(r["見出し"])}</h1>
<p class="lead">${esc(office(r))}が、この案について意見を募集しています。案が正式に決まる前に、誰でも意見を出せます。</p></div></header>
<section class="band nowb"><div class="wrap"><div class="board"${dl ? ` data-dl="${dl.at.getTime()}"` : ""}>
<div class="tile"><span class="k">締切</span><span class="v${dl && !ended && daysLeft(dl.at) <= 7 ? " r" : ""}">${dl ? `${dl.m}月${dl.day}日` : "案件ページで確認"}</span><p>${dl ? esc(`${dl.full}まで`) : "締切を読み取れませんでした"}</p></div>
<div class="tile"><span class="k">残り</span><span class="v"><span class="left${dl && daysLeft(dl.at) <= 7 ? " soon" : ""}">${!dl ? "—" : ended ? "受付終了" : `あと${daysLeft(dl.at)}日`}</span></span><p>${ended ? "結果はe-Govの「結果公示案件」に出ます" : "締切を過ぎると出せません"}</p></div>
<div class="tile"><span class="k">所管・公示</span><span class="v" style="font-size:20px">${esc(office(r))}</span><p>${md(r["掲載日"])}にe-Govで公示</p></div>
</div>
<p class="acts" style="justify-content:flex-start;margin:16px 0 0">${ended ? "" : `<a class="btn p" href="${esc(r["出典URL"])}">e-Govで意見を出す ↗</a>`}<a class="btn s" href="${esc(r["出典URL"])}">案と資料を読む ↗</a><a class="btn s" href="${esc(share)}">Xで共有</a></p>
</div></section>
<section class="band"><div class="wrap">
<h2>意見の出し方（3分）</h2>
<ol class="steps">
<li><b>案件ページを開く</b>上の「案と資料を読む」から、e-Govの案件ページへ。「意見公募要領」に、何についての意見を求めているかと提出方法が書いてあります。</li>
<li><b>意見を書く</b>「意見入力へ」を押し、「提出意見」の欄に書きます。入力画面は約120分で切れるので、メモ帳で書いてから貼るのが安全です。</li>
<li><b>送って、受付番号を控える</b>名前・住所・連絡先の入力は任意です。送った後の受付番号を控えておくと、訂正するときに使えます。</li>
</ol>
<p class="note">意見は数ではなく内容で考慮されます。結果と「意見に対する考え方」は、決定後にe-Govで公示されます（行政手続法43条）。<a href="../hajimete.html">パブリックコメントとは</a></p>
</div></section>
${FOOT("../")}${LIVE}</body></html>\n`;
  writeFileSync(p(`docs/${pcPath(r)}`), html);
  pcCount++;
}

// ---- はじめての方へ ----
{
  const html = head({ title: "はじめての方へ：パブリックコメントの出し方｜霞が関ウォッチ", desc: "国の省令や政令は、決まる前に誰でも意見を出せます。パブリックコメントのしくみと、e-Govで3分で出す手順、このサイトの使い方。", url: SITE + "hajimete.html", base: "" }) + `
<header class="mast"><div class="wrap"><a class="home" href="./">← 霞が関ウォッチ トップ</a>
<h1>決まる前に、知る。<br>締切の前に、動く。</h1>
<p class="lead">ニュースになるのは、たいてい決まった後です。霞が関ウォッチは、各省庁の発表とe-Govの意見募集を毎朝読み、まだ間に合うものを出典つきで届けます。</p>${NAV("")}</div></header>
<section class="band nowb"><div class="wrap">
<h2>パブリックコメントとは</h2>
<dl class="qa">
<dt>何に意見を出せる？</dt><dd>国の政令・省令、処分の基準を定める告示、審査基準、行政指導の指針などの「案」です（行政手続法38〜45条）。法律そのものは国会で決まるため、国会への請願など別の窓口になります（<a href="koe.html">声を届ける・投票する</a>）。</dd>
<dt>期間は？</dt><dd>原則として、案の公示から30日以上です。締切が近い順の一覧は<a href="shimekiri.html">締切カレンダー</a>にあります。</dd>
<dt>だれが出せる？</dt><dd>だれでも出せます。名前・住所・連絡先の入力は任意です。</dd>
<dt>出した意見はどうなる？</dt><dd>役所は意見を考慮したうえで決め、出された意見と「意見に対する考え方」をe-Govで公示します。意見の数ではなく、内容が考慮されます。</dd>
</dl></div></section>
<section class="band"><div class="wrap">
<h2>3分で出す手順</h2>
<ol class="steps">
<li><b>案を選ぶ</b><a href="shimekiri.html">締切カレンダー</a>で、気になる案の「意見を出す」を押すと、e-Govの案件ページが開きます。</li>
<li><b>要領と案を読む</b>「意見公募要領」に、何についての意見を求めているか、提出方法、締切が書いてあります。</li>
<li><b>書いて送る</b>「意見入力へ」から「提出意見」に書いて送ります。画面は約120分で切れるので、先にメモ帳で書くのが安全です。受付番号を控えておきましょう。</li>
</ol>
<p class="note">手続の細部は案件ごとに違います。必ず案件ページの意見公募要領で確かめてください。</p>
</div></section>
<section class="band nowb"><div class="wrap">
<h2>このサイトの使い方</h2>
<dl class="qa">
<dt><a href="./">トップ</a></dt><dd>各省庁の発表を毎朝自動で集め、くらしに関わるもの、制度が動くもの（赤い線）を先に並べています。</dd>
<dt><a href="shimekiri.html">締切カレンダー</a></dt><dd>いま意見を出せる国の案を、締切が近い順に。1件ずつの共有ページもあります。</dd>
<dt><a href="koe.html">声を届ける・投票する</a></dt><dd>請願、直接請求、情報公開請求、投票まで、法律で決まった参加の方法と公式ページ。</dd>
<dt>議員を調べたいとき</dt><dd>国会議員なら<a href="https://kokkaimap.jp/">国会議員マップ</a>、地方議員なら<a href="https://chihogiin.jp/">地方議員マップ</a>が便利です（別の運営者のサイトです）。</dd>
<dt>中立について</dt><dd>どの主張・政党・候補者も勧めません。投票を呼びかけることもしません。すべての項目に公式の出典をつけ、AIで作った絵は使いません。</dd>
</dl></div></section>
${FOOT("")}</body></html>\n`;
  writeFileSync(p("docs/hajimete.html"), html);
}

// ---- Atom feed: 制度が動く ----
{
  const xe = (s) => esc(s).replace(/&quot;/g, '"');
  const rows = db.releases.filter((r) => r["制度が動く"] === "はい" && r["状態"] !== "非掲載").slice(0, 50);
  const ts = (r) => `${r["掲載日"]}T${r["時刻"] || "00:00"}:00+09:00`;
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>霞が関ウォッチ 制度が動く発表</title>
<subtitle>各省庁の公式発表のうち、制度が動くもの（法令・閣議決定・意見募集など）。毎朝自動更新。</subtitle>
<link href="${SITE}" /><link rel="self" href="${SITE}feed.xml" />
<id>${SITE}feed.xml</id><updated>${db.updated}</updated><author><name>霞が関ウォッチ</name></author>
${rows.map((r) => `<entry><title>${xe(`【${r["種類"]}】${r["見出し"]}`)}</title><link href="${xe(egovId(r["出典URL"]) ? SITE + pcPath(r) : r["出典URL"])}" /><id>tag:kasumi-watch,2026:${r.ID}</id><updated>${ts(r)}</updated><summary>${xe(`${r["発表元"]}${r["部局"] ? " " + r["部局"] : ""}・${r["段階"] || ""}${r["意見募集締切"] ? `・締切 ${dlParts(r["意見募集締切"]).label}` : ""}`)}</summary></entry>`).join("\n")}
</feed>\n`;
  writeFileSync(p("docs/feed.xml"), xml);
}

console.log(`pages: shimekiri ${open.length} open (+${unknown.length} unknown, ${closed.length} closed in 14 days), pc pages ${pcCount}, hajimete, feed`);
