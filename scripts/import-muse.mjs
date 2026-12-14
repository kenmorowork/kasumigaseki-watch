// Imports one day of Muse's drafts: keeps only the drafts that pass the same check as the slots (qa.mjs),
// writes them to data/drafts/muse-<date>.json, and copies their card images into the media repo's inbox.
//   node scripts/import-muse.mjs <drafts_<date>.json> --images <dir with the PNGs> --media <kasumi-watch-media dir> [--dry]
// Images: every name in card / igImages of a kept draft (Threads and Instagram both use them).
// A kept draft whose image file is missing is still imported (Threads then holds it until the JPEGs exist),
// and the missing names are printed so the run can report them. Never overwrites a file already in the media repo.
// Repeated images (Ken 2026-12-13 "all the same"): a draft whose card image is the same file as, or looks the same
// in its lower half (photo / chart area) as, an image of another draft that day or of the last 7 days in the media
// inbox is held, not imported, and reported. --allow-repeats turns this off for one run.
// Remakes: when Muse remakes a card as <name>-v2.png (v3, ...) next to <name>.png and leaves the drafts file naming the
// old card (seen 2026-12-13), the newest version found in the images folder is used, and the run reports it.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { writeJSON, jstParts } from "./lib.mjs";
import { checkPost } from "./qa.mjs";
import { igImageNames } from "./post-rules.mjs";
import { findRepeats } from "./image-check.mjs";

const hasCard = (x) => typeof x.card === "string" || Array.isArray(x.card) || Array.isArray(x.igImages);
// The newest remake of a card file in dir: a-1.png -> a-1-v3.png if a-1-v2.png and a-1-v3.png exist there.
export function newestVersion(dir, f) {
  if (!dir || !existsSync(dir)) return f;
  const m = /^(.*?)(?:-v(\d+))?\.(png|jpe?g)$/i.exec(f);
  if (!m) return f;
  const [, stem, , ext] = m, re = new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-v(\\d+)\\.${ext}$`, "i");
  let best = f, bestN = Number(m[2] || 1);
  for (const g of readdirSync(dir)) { const k = re.exec(g); if (k && Number(k[1]) > bestN) { best = g; bestN = Number(k[1]); } }
  return best;
}
const useRemakes = (x, dir, remade) => {
  for (const key of ["card", "igImages"]) {
    if (!Array.isArray(x[key]) && typeof x[key] !== "string") continue;
    const list = [].concat(x[key]).map((f) => { const g = typeof f === "string" ? newestVersion(dir, f) : f; if (g !== f) remade.push(`${f} -> ${g}`); return g; });
    x[key] = Array.isArray(x[key]) ? list : list[0];
  }
};
const dayBefore = (day, n) => { const t = new Date(`${day}T00:00:00Z`); t.setUTCDate(t.getUTCDate() - n); return t.toISOString().slice(0, 10); };

// Images of earlier days in the media inbox, for the repeat check.
export function earlierImages(media, day, days = 7) {
  const out = [];
  if (!media) return out;
  for (let n = 1; n <= days; n++) {
    const d = dayBefore(day, n), dir = path.join(media, "inbox", d);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (/\.png$/i.test(f)) out.push({ draft: `${d}/${f.replace(/-\d+(-v\d+)?\.png$/i, "")}`, file: `${d}/${f}`, path: path.join(dir, f) });
  }
  return out;
}

export function importMuse(src, { images, media, dry = false, now = new Date(), allowRepeats = false } = {}) {
  const d = JSON.parse(readFileSync(src, "utf8"));
  const day = d.date || d.updated || jstParts(now).date;
  const kept = [], held = [], copied = [], missing = [], skipped = [], remade = [];
  let passed = [];
  for (const x of d.posts || []) {
    useRemakes(x, images, remade);
    const r = checkPost(x, { day });
    if (!r.ok) { held.push({ id: x.id, errors: r.errors }); continue; }
    passed.push(x);
  }
  // Repeat check: where the file is, the source folder first, else the copy already in the media inbox.
  const where = (f) => [images && path.join(images, f), media && path.join(media, "inbox", day, f)].find((q) => q && existsSync(q));
  const items = passed.filter(hasCard).flatMap((x) => igImageNames(x).map((f) => ({ draft: x.id, file: f, path: where(f) })).filter((i) => i.path));
  const repeats = allowRepeats ? [] : findRepeats(items, earlierImages(media, day));
  const bad = new Map();
  for (const r of repeats) for (const [me, other] of [[r.a, r.b], [r.b, r.a]]) if (me.now && !bad.has(me.draft)) bad.set(me.draft, `画像が別の案と同じ：${me.file} と ${other.file}（${r.how}）`);
  for (const x of passed) {
    if (bad.has(x.id)) { held.push({ id: x.id, errors: [bad.get(x.id)] }); continue; }
    kept.push(x);
    if (!hasCard(x)) continue;
    for (const f of igImageNames(x)) {
      const from = images ? path.join(images, f) : "";
      const to = media ? path.join(media, "inbox", day, f) : "";
      if (to && (existsSync(to) || existsSync(path.join(media, "ig", day, f.replace(/\.(png|jpe?g)$/i, ".jpg"))))) { skipped.push(f); continue; }
      if (!from || !existsSync(from)) { missing.push(f); continue; }
      if (!to) continue;
      if (!dry) { mkdirSync(path.dirname(to), { recursive: true }); copyFileSync(from, to); }
      copied.push(f);
    }
  }
  const out = `data/drafts/muse-${day}.json`;
  if (!dry) writeJSON(out, { updated: day, source: `Muse ${path.basename(src)}, imported ${jstParts(now).date} by import-muse.mjs; ${kept.length} of ${(d.posts || []).length} passed qa.mjs`, sitePublic: false, posts: kept });
  return { day, out, kept: kept.map((x) => x.id), held, copied, missing, skipped, remade, repeats: repeats.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const src = a.find((x, i) => !x.startsWith("--") && !["--images", "--media"].includes(a[i - 1]));
  if (!src) { console.error("usage: node scripts/import-muse.mjs <drafts_<date>.json> --images <dir> --media <dir> [--dry] [--allow-repeats]"); process.exit(2); }
  const r = importMuse(src, { images: opt("--images") || path.dirname(src), media: opt("--media"), dry: a.includes("--dry"), allowRepeats: a.includes("--allow-repeats") });
  console.log(`${r.day}: kept ${r.kept.length} -> ${r.out}${r.repeats ? ` (repeated images: ${r.repeats} pairs)` : ""}`);
  if (r.remade.length) console.log(`remade cards used: ${r.remade.join(", ")}`);
  for (const h of r.held) console.log(`held ${h.id}: ${h.errors.join(" / ")}`);
  console.log(`images copied ${r.copied.length}, already there ${r.skipped.length}, missing ${r.missing.length}${r.missing.length ? ": " + r.missing.join(", ") : ""}`);
}
