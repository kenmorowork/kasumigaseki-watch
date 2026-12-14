// Ken 2026-12-14 「全部消す」: delete every post on the account. Prints ids and results only, never a token.
const { THREADS_USER_ID: uid, THREADS_TOKEN: tok, IG_TOKEN: igTok, IG_USER_ID: igId } = process.env;
const get = async (u) => { try { return await (await fetch(u)).json(); } catch (e) { return { error: { message: e.message } }; } };
const del = async (u) => { try { return await (await fetch(u, { method: "DELETE" })).json(); } catch (e) { return { error: { message: e.message } }; } };
const msg = (r) => (r.error ? `error: ${r.error.message || ""} ${r.error.code ?? ""}`.slice(0, 160) : JSON.stringify(r).slice(0, 80));
let n = 0, bad = 0;
if (uid && tok) {
  let url = `https://graph.threads.net/v1.0/me/threads?fields=id,timestamp,permalink&limit=100&access_token=${encodeURIComponent(tok)}`;
  const all = [];
  while (url) { const r = await get(url); if (r.error) { console.log("threads list", msg(r)); break; } all.push(...(r.data || [])); url = r.paging?.next || ""; }
  console.log(`threads: ${all.length} posts found`);
  for (const p of all) { const r = await del(`https://graph.threads.net/v1.0/${p.id}?access_token=${encodeURIComponent(tok)}`); const ok = r.success === true; ok ? n++ : bad++; console.log(`threads ${p.id} ${p.timestamp} ${ok ? "deleted" : msg(r)}`); }
} else console.log("threads: key not set");
if (igTok && igId) {
  const r = await get(`https://graph.instagram.com/v21.0/${igId}/media?fields=id,timestamp,permalink&limit=100&access_token=${encodeURIComponent(igTok)}`);
  const list = r.data || []; console.log(`instagram: ${list.length} posts found ${r.error ? msg(r) : ""}`);
  for (const p of list) { const d = await del(`https://graph.instagram.com/v21.0/${p.id}?access_token=${encodeURIComponent(igTok)}`); const ok = d.success === true; ok ? n++ : bad++; console.log(`instagram ${p.id} ${p.timestamp} ${p.permalink || ""} ${ok ? "deleted" : msg(d)}`); }
} else console.log("instagram: key not set");
console.log(`done: ${n} deleted, ${bad} failed`);
