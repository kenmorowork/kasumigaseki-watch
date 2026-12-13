// Imports one day of Muse's drafts: keeps only the drafts that pass the same check as the slots (qa.mjs),
// writes them to data/drafts/muse-<date>.json, and copies their card images into the media repo's inbox.
//   node scripts/import-muse.mjs <drafts_<date>.json> --images <dir with the PNGs> --media <kasumi-watch-media dir> [--dry]
// Images: every name in card / igImages of a kept draft (Threads and Instagram both use them).
// A kept draft whose image file is missing is still imported (Threads then holds it until the JPEGs exist),
// and the missing names are printed so the run can report them. Never overwrites a file already in the media repo.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeJSON, jstParts } from "./lib.mjs";
import { checkPost } from "./qa.mjs";
import { igImageNames } from "./post-rules.mjs";

export function importMuse(src, { images, media, dry = false, now = new Date() } = {}) {
  const d = JSON.parse(readFileSync(src, "utf8"));
  const day = d.date || d.updated || jstParts(now).date;
  const kept = [], held = [], copied = [], missing = [], skipped = [];
  for (const x of d.posts || []) {
    const r = checkPost(x, { day });
    if (!r.ok) { held.push({ id: x.id, errors: r.errors }); continue; }
    kept.push(x);
    if (!(typeof x.card === "string" || Array.isArray(x.card) || Array.isArray(x.igImages))) continue;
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
  return { day, out, kept: kept.map((x) => x.id), held, copied, missing, skipped };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2);
  const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const src = a.find((x, i) => !x.startsWith("--") && !["--images", "--media"].includes(a[i - 1]));
  if (!src) { console.error("usage: node scripts/import-muse.mjs <drafts_<date>.json> --images <dir> --media <dir> [--dry]"); process.exit(2); }
  const r = importMuse(src, { images: opt("--images") || path.dirname(src), media: opt("--media"), dry: a.includes("--dry") });
  console.log(`${r.day}: kept ${r.kept.length} -> ${r.out}`);
  for (const h of r.held) console.log(`held ${h.id}: ${h.errors.join(" / ")}`);
  console.log(`images copied ${r.copied.length}, already there ${r.skipped.length}, missing ${r.missing.length}${r.missing.length ? ": " + r.missing.join(", ") : ""}`);
}
