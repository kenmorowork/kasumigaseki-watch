// Finds card images that repeat across drafts (Ken 2026-12-13: "wtf is wrong with these pics ... all the same").
// Two checks per image, no extra packages:
//   - exact: the same file bytes (sha256),
//   - near: the lower half of the card (where the photo or chart sits) looks the same, by a 64-bit
//     difference hash (dHash) of that area; a Hamming distance of NEAR_MAX or less counts as the same picture.
// Only 8-bit, non-interlaced PNG (gray, RGB, RGBA, gray+alpha) is decoded; any other file gets the exact check only.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

export const NEAR_MAX = 6;
// An area with almost no picture in it (a text card whose lower half is plain background) gives a dHash that is
// mostly noise, so two different text cards can look "the same". The near check is used only when both areas have
// at least this much detail: the spread (standard deviation) of the 72 grid cells' average gray values.
// Measured 2026-12-13: Muse's repeated photo/chart cards 22.6-30.7, text-only cards 2.5-17.7.
export const MIN_DETAIL = 20;
const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) return null;
  let off = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off), kind = buf.toString("ascii", off + 4, off + 8), data = buf.subarray(off + 8, off + 8 + len);
    if (kind === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (kind === "IDAT") idat.push(data);
    else if (kind === "IEND") break;
    off += 12 + len;
  }
  const ch = CHANNELS[type];
  if (depth !== 8 || !ch || interlace) return null;
  const raw = inflateSync(Buffer.concat(idat)), stride = w * ch, out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, prev = row - stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i], a = i >= ch ? out[row + i - ch] : 0, b = y ? out[prev + i] : 0, c = y && i >= ch ? out[prev + i - ch] : 0;
      let v = x;
      if (f === 1) v = x + a; else if (f === 2) v = x + b; else if (f === 3) v = x + ((a + b) >> 1);
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      out[row + i] = v & 255;
    }
  }
  return { w, h, ch, px: out };
}

// dHash of the area from top*h to bottom*h: 9x8 grid of average gray values, one bit per left<right.
export function dHash(img, opts = {}) { return areaHash(img, opts).bits; }

// The dHash bits and the area's detail (see MIN_DETAIL) together.
export function areaHash(img, { top = 0.5, bottom = 0.92 } = {}) {
  const { w, h, ch, px } = img, y0 = Math.floor(h * top), y1 = Math.floor(h * bottom), gw = 9, gh = 8;
  const cell = new Array(gw * gh).fill(0), cnt = new Array(gw * gh).fill(0);
  for (let y = y0; y < y1; y += 2) {
    const gy = Math.min(gh - 1, Math.floor(((y - y0) * gh) / (y1 - y0)));
    for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * ch, g = ch >= 3 ? (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000 : px[i];
      const k = gy * gw + Math.min(gw - 1, Math.floor((x * gw) / w));
      cell[k] += g; cnt[k]++;
    }
  }
  const m = cell.map((v, k) => v / (cnt[k] || 1)), avg = m.reduce((a, b) => a + b, 0) / m.length;
  const detail = Math.sqrt(m.reduce((a, b) => a + (b - avg) ** 2, 0) / m.length);
  let bits = 0n;
  for (let r = 0; r < gh; r++) for (let c = 0; c < gw - 1; c++) {
    const a = cell[r * gw + c] / (cnt[r * gw + c] || 1), b = cell[r * gw + c + 1] / (cnt[r * gw + c + 1] || 1);
    bits = (bits << 1n) | (a < b ? 1n : 0n);
  }
  return { bits, detail };
}
export const hamming = (a, b) => { let x = a ^ b, n = 0; while (x) { n += Number(x & 1n); x >>= 1n; } return n; };

export function fingerprint(file) {
  const buf = readFileSync(file);
  const sha = createHash("sha256").update(buf).digest("hex");
  let hash = null, detail = null;
  try { const img = decodePng(buf); if (img) ({ bits: hash, detail } = areaHash(img)); } catch { hash = null; }
  return { sha, hash, detail };
}

// items: [{ draft, file, path }]; earlier: the same shape for images already posted on other days (compared too).
// Returns pairs of images from DIFFERENT drafts that are the same file or look the same.
export function findRepeats(items, earlier = [], { nearMax = NEAR_MAX, minDetail = MIN_DETAIL } = {}) {
  const fp = (x) => (x.fp ||= fingerprint(x.path));
  const pairs = [];
  const all = [...items.map((x) => ({ ...x, now: true })), ...earlier.map((x) => ({ ...x, now: false }))];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], b = all[j];
    if (!a.now && !b.now) continue;
    if (a.draft === b.draft) continue;
    const fa = fp(a), fb = fp(b);
    if (fa.sha === fb.sha) { pairs.push({ a, b, how: "同じファイル" }); continue; }
    if (fa.hash !== null && fb.hash !== null && fa.detail >= minDetail && fb.detail >= minDetail) { const d = hamming(fa.hash, fb.hash); if (d <= nearMax) pairs.push({ a, b, how: `下半分がほぼ同じ（差${d}/64）` }); }
  }
  return pairs;
}
