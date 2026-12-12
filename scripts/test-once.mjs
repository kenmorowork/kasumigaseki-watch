// One approved post, once, to Threads and Instagram: 1 image, or a carousel of 2-10 (cover + explainers).
// For the 2026-12-13 end-to-end test (Ken: "とりあえずtest runで 一つの案件で"). Runs only from the
// "test-once" workflow, which only runs when started by hand. Reads config/test-once.json, which holds the
// exact text Ken approved. Independent of AUTOPUBLISH / IG_AUTOPUBLISH. Never posts the same id twice per
// platform (data/publish-log.jsonl). Writes post ids and permalinks to the log, never a key.
import { existsSync, readFileSync, appendFileSync } from "node:fs";
import { p } from "./lib.mjs";
import { THREADS_MAX, threadsLength } from "./post-rules.mjs";
import { connect, postIg, imagesReady, IG_CAPTION_MAX } from "./ig-publish.mjs";

const cfg = JSON.parse(readFileSync(p("config/test-once.json"), "utf8"));
const logFile = p("data/publish-log.jsonl");
const log = existsSync(logFile) ? readFileSync(logFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const done = (platform) => log.some((l) => l.platform === platform && l.key === `test-${cfg.id}` && /^posted/.test(l.result || ""));
const write = (o) => {
  appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), id: cfg.id, key: `test-${cfg.id}`, ...o }) + "\n");
  // Also log under the key the automatic publishers use (publish.mjs: egovId, ig-publish.mjs: ig-egovId),
  // so the 4 Threads slots and ig-daily don't post the same item again.
  if (cfg.egovId && /^posted/.test(o.result || "")) {
    const k = o.platform === "ig" ? `ig-${cfg.egovId}` : cfg.egovId;
    appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), id: cfg.id, key: k, ...o, result: `${o.result} (via test-once)` }) + "\n");
  }
};
const only = (process.env.TEST_ONLY || "both").toLowerCase();
let failed = 0;

const urls = cfg.imageUrls || [cfg.imageUrl];
const ready = await imagesReady(urls);
if (ready) { console.log(`test-once: ${ready}, nothing posted`); process.exit(2); }

// Threads: IMAGE container with text, wait, publish (Meta Threads API "single image post").
if (only !== "ig") {
  if (done("threads")) console.log("test-once: already on Threads, skipped");
  else if (threadsLength(cfg.threadsText) > THREADS_MAX) { console.log("test-once: Threads text over 500"); failed++; }
  else if (!process.env.THREADS_USER_ID || !process.env.THREADS_TOKEN) { console.log("test-once: no Threads key"); failed++; }
  else {
    const { THREADS_USER_ID: uid, THREADS_TOKEN: tok } = process.env;
    const base = `https://graph.threads.net/v1.0/${uid}`;
    const post = async (params) => (await (await fetch(`${base}/threads`, { method: "POST", body: new URLSearchParams({ ...params, access_token: tok }) })).json());
    let c;
    if (urls.length === 1) c = await post({ media_type: "IMAGE", image_url: urls[0], text: cfg.threadsText });
    else {
      // Carousel: one item container per image, then a CAROUSEL container with the text (Threads API).
      const kids = [];
      for (const u of urls) {
        const k = await post({ media_type: "IMAGE", image_url: u, is_carousel_item: "true" });
        if (!k.id) { c = k; break; }
        kids.push(k.id);
      }
      if (kids.length === urls.length) {
        await new Promise((r) => setTimeout(r, 15000));
        c = await post({ media_type: "CAROUSEL", children: kids.join(","), text: cfg.threadsText });
      }
    }
    let result, permalink;
    if (!c.id) result = `error: ${JSON.stringify(c.error?.message || c).slice(0, 200)}`;
    else {
      await new Promise((r) => setTimeout(r, 30000));
      const r = await (await fetch(`${base}/threads_publish`, { method: "POST", body: new URLSearchParams({ creation_id: c.id, access_token: tok }) })).json();
      if (r.id) {
        result = `posted ${r.id}`;
        permalink = (await (await fetch(`https://graph.threads.net/v1.0/${r.id}?fields=permalink&access_token=${encodeURIComponent(tok)}`)).json()).permalink;
      } else result = `error: ${JSON.stringify(r.error?.message || r).slice(0, 200)}`;
    }
    if (/^error/.test(result)) failed++;
    write({ platform: "threads", result, permalink });
    console.log(`threads: ${result}${permalink ? " " + permalink : ""}`);
  }
}

// Instagram: same calls as ig-publish.mjs (connect, container, FINISHED, media_publish).
if (only !== "threads") {
  if (done("ig")) console.log("test-once: already on Instagram, skipped");
  else if ([...cfg.igCaption].length > IG_CAPTION_MAX) { console.log("test-once: caption too long"); failed++; }
  else if (!process.env.IG_TOKEN) { console.log("test-once: no Instagram key"); failed++; }
  else {
    const acct = await connect(process.env.IG_TOKEN, { uid: process.env.IG_USER_ID || "" });
    if (acct.error) { console.log(`test-once: Instagram key did not work (${acct.error})`); failed++; }
    else {
      const result = await postIg({ urls, caption: cfg.igCaption, alt: cfg.alt }, { uid: acct.id, host: acct.host, tok: process.env.IG_TOKEN });
      let permalink;
      const m = /^posted (\S+)/.exec(result);
      if (m) permalink = (await (await fetch(`${acct.host}/${m[1]}?fields=permalink&access_token=${encodeURIComponent(process.env.IG_TOKEN)}`)).json()).permalink;
      if (/^error/.test(result)) failed++;
      write({ platform: "ig", images: urls.length, result, permalink });
      console.log(`ig (@${acct.username}): ${result}${permalink ? " " + permalink : ""}`);
    }
  }
}
process.exit(failed ? 2 : 0);
