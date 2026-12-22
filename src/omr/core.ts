// Lõi nhận diện phiếu trắc nghiệm — JS thuần, không phụ thuộc DOM (chạy trong Worker và Node).
export type Pt = [number, number];
export interface Template {
  id: string; name: string; width: number; height: number; bubbleRadius: number;
  markers: Record<'TL' | 'TR' | 'ML' | 'MR' | 'BL' | 'BR', Pt>;
  bigMarkerSize: number;
  orientationMarks: Pt[];
  nameBox: [number, number, number, number];
  blocks: { id: string; type: 'digits' | 'mcq'; label?: string; start?: number; cells: Pt[][]; base?: number[][] }[];
}
export interface Gray { w: number; h: number; d: Uint8Array }
export type Corners6 = { TL: Pt; TR: Pt; MR: Pt; BR: Pt; BL: Pt; ML: Pt };
export interface ReadResult {
  sbd: string; code: string;
  answers: string[];          // 'A'..'D', '' = bỏ trống, '*' = tô nhiều ô
  flags: ('double' | 'blank' | 'unsure')[][]; // theo câu
  fills: number[][];          // độ đậm từng ô (0..1) theo câu
  sbdFills: number[][]; codeFills: number[][];
  digitIssues: string[];      // cảnh báo SBD/Mã đề
  threshold: number;
  warped: Gray;               // ảnh kênh đỏ sau warp (1/2 kích thước template)
  warpedRGBA?: Uint8ClampedArray;
  corners: Corners6;
  ms: number;
}

/* ---------- tiện ích ảnh ---------- */
// Lấy kênh đỏ (watermark đỏ/hồng gần như trắng ở kênh này), có thể thu nhỏ theo hệ số nguyên/thực.
export function redChannel(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, outW = w): Gray {
  const s = w / outW, ow = Math.round(w / s), oh = Math.round(h / s);
  const d = new Uint8Array(ow * oh);
  if (s === 1) { for (let i = 0, j = 0; i < d.length; i++, j += 4) d[i] = rgba[j]; return { w: ow, h: oh, d }; }
  const k = Math.max(1, Math.floor(s));
  for (let y = 0; y < oh; y++) {
    const sy = Math.min(h - k, Math.floor(y * s));
    for (let x = 0; x < ow; x++) {
      const sx = Math.min(w - k, Math.floor(x * s));
      let acc = 0;
      for (let yy = 0; yy < k; yy++) { let p = ((sy + yy) * w + sx) * 4; for (let xx = 0; xx < k; xx++, p += 4) acc += rgba[p]; }
      d[y * ow + x] = acc / (k * k);
    }
  }
  return { w: ow, h: oh, d };
}

// Kênh sáng nhất max(R,G,B): ô định vị in ĐEN vẫn tối; mực xanh/tím (bút bi) và watermark đỏ trở nên sáng -> không bị nhầm là ô định vị
export function maxChannel(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, outW = w): Gray {
  const s = w / outW, ow = Math.round(w / s), oh = Math.round(h / s);
  const d = new Uint8Array(ow * oh), k = Math.max(1, Math.floor(s));
  for (let y = 0; y < oh; y++) {
    const sy = Math.min(h - k, Math.floor(y * s));
    for (let x = 0; x < ow; x++) {
      const sx = Math.min(w - k, Math.floor(x * s));
      let acc = 0;
      for (let yy = 0; yy < k; yy++) { let p = ((sy + yy) * w + sx) * 4; for (let xx = 0; xx < k; xx++, p += 4) { const r = rgba[p], g = rgba[p + 1], b = rgba[p + 2]; acc += r > g ? (r > b ? r : b) : (g > b ? g : b); } }
      d[y * ow + x] = acc / (k * k);
    }
  }
  return { w: ow, h: oh, d };
}

function integral(g: Gray) {
  const W = g.w + 1, I = new Float64Array(W * (g.h + 1));
  for (let y = 0; y < g.h; y++) { let row = 0; for (let x = 0; x < g.w; x++) { row += g.d[y * g.w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + row; } }
  return I;
}

interface Blob { area: number; cx: number; cy: number; x0: number; y0: number; x1: number; y1: number; round: number }
// round = diện tích / (π·r_max²): hình vuông ≈ 0.64, hình tròn ≈ 1 (không phụ thuộc góc xoay)

// Nhị phân thích nghi + tìm vùng liên thông
function darkBlobs(g: Gray, win: number, k: number): Blob[] {
  const { w, h, d } = g, I = integral(g), W = w + 1, r = win >> 1;
  const bin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const m = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((y1 - y0) * (x1 - x0));
      bin[y * w + x] = d[y * w + x] < m * k ? 1 : 0;
    }
  }
  const blobs: Blob[] = [], stack = new Int32Array(w * h), pix = new Int32Array(w * h);
  for (let i = 0; i < bin.length; i++) {
    if (bin[i] !== 1) continue;
    let sp = 0; stack[sp++] = i; bin[i] = 2;
    const b: Blob = { area: 0, cx: 0, cy: 0, x0: 1e9, y0: 1e9, x1: -1, y1: -1, round: 1 };
    while (sp) {
      const p = stack[--sp], x = p % w, y = (p / w) | 0;
      pix[b.area] = p; b.area++; b.cx += x; b.cy += y;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      if (x > 0 && bin[p - 1] === 1) { bin[p - 1] = 2; stack[sp++] = p - 1; }
      if (x < w - 1 && bin[p + 1] === 1) { bin[p + 1] = 2; stack[sp++] = p + 1; }
      if (y > 0 && bin[p - w] === 1) { bin[p - w] = 2; stack[sp++] = p - w; }
      if (y < h - 1 && bin[p + w] === 1) { bin[p + w] = 2; stack[sp++] = p + w; }
    }
    b.cx /= b.area; b.cy /= b.area;
    if (b.area >= 12 && b.area < 40000) {
      let r2 = 0;
      for (let k = 0; k < b.area; k++) { const q = pix[k], dx = q % w - b.cx, dy = ((q / w) | 0) - b.cy, d2 = dx * dx + dy * dy; if (d2 > r2) r2 = d2; }
      const r = Math.sqrt(r2) + 0.5; b.round = b.area / (Math.PI * r * r);
    }
    blobs.push(b);
  }
  return blobs;
}

/* ---------- homography ---------- */
export function homography(src: Pt[], dst: Pt[]): number[] {
  // giải 8x8 bằng Gauss
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]; }
  }
  return [...A.map((r, i) => r[8] / r[i]), 1];
}
export function applyH(H: number[], x: number, y: number): Pt {
  const z = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / z, (H[3] * x + H[4] * y + H[5]) / z];
}

/* ---------- tìm 6 marker lớn ---------- */
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// Toạ độ mẫu (URANUS A5): ô vuông nhỏ định vị khối + các điểm lề trắng
const SMALL_MARKS: Pt[] = [[572.5, 602.5], [872, 602.5], [572.5, 1225.5], [872, 1224.5], [572.5, 1848], [872, 1846.5]];
const WHITE_PTS: Pt[] = [[118, 574], [1320, 574], [118, 1462], [1320, 1462], [720, 1906], [250, 1906], [1190, 1906], [1320, 300]];
const TPL_M = { TL: [118, 131] as Pt, TR: [1320, 131] as Pt, ML: [118, 1018] as Pt, MR: [1320, 1018] as Pt, BL: [118, 1906] as Pt, BR: [1320, 1906] as Pt };
function verifyLayout(g: Gray, c: Corners6): number {
  const Ht = homography([TPL_M.TL, TPL_M.TR, TPL_M.MR, TPL_M.ML], [c.TL, c.TR, c.MR, c.ML]);
  const Hb = homography([TPL_M.ML, TPL_M.MR, TPL_M.BR, TPL_M.BL], [c.ML, c.MR, c.BR, c.BL]);
  const map = (x: number, y: number) => applyH(y < 1018 ? Ht : Hb, x, y);
  const val = (p: Pt) => { const x = Math.round(p[0]), y = Math.round(p[1]); return x >= 1 && y >= 1 && x < g.w - 1 && y < g.h - 1 ? (g.d[y * g.w + x] + g.d[y * g.w + x - 1] + g.d[y * g.w + x + 1] + g.d[(y - 1) * g.w + x] + g.d[(y + 1) * g.w + x]) / 5 : -1; };
  // mức đen/trắng tham chiếu: lấy từ chính 6 ô định vị lớn và các điểm lề
  const blacks = (['TL', 'TR', 'ML', 'MR', 'BL', 'BR'] as const).map(k => val(c[k]));
  const whites = WHITE_PTS.map(p => val(map(p[0], p[1])));
  if (blacks.some(v => v < 0) || whites.some(v => v < 0)) return 0;
  const bk = blacks.reduce((a, b) => a + b, 0) / 6, wsorted = whites.slice().sort((a, b) => a - b), wt = wsorted[Math.floor(wsorted.length / 2)];
  if (wt - bk < 25) return 0;
  const mid = (bk + wt) / 2;
  let v = 0;
  for (const p of SMALL_MARKS) if (val(map(p[0], p[1])) < mid) v += 1.5;
  for (const w of whites) if (w > mid) v += 0.5;
  return v; // tối đa 9 + 4 = 13
}

// Thử nhiều mức ngưỡng: lần 1 chuẩn; nếu không thấy (thiếu sáng, bóng đổ, nền tối/rối) thử ngưỡng nhẹ hơn và cửa sổ khác
export function detectMarkers(g: Gray): { corners: Corners6 | null; candidates: Pt[] } {
  const minSide = Math.min(g.w, g.h);
  let last: { corners: Corners6 | null; candidates: Pt[] } = { corners: null, candidates: [] };
  for (const [div, k] of [[10, 0.72], [6, 0.8], [14, 0.85]] as const) {
    last = detectPass(g, Math.max(15, Math.round(minSide / div)) | 1, k);
    if (last.corners) return last;
  }
  return last;
}
function detectPass(g: Gray, win: number, kk: number): { corners: Corners6 | null; candidates: Pt[] } {
  const minSide = Math.min(g.w, g.h);
  const blobs = darkBlobs(g, win, kk);
  const minA = Math.max(12, minSide * minSide * 0.00006), maxA = minSide * minSide * 0.01;
  const cands = blobs.filter(b => {
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    return b.area >= minA && b.area <= maxA && bw / bh > 0.4 && bw / bh < 2.5 && b.area / (bw * bh) > 0.38;
  }).sort((a, b) => b.area - a.area).slice(0, 30);
  const P = cands.map(b => [b.cx, b.cy] as Pt);
  const combos: { score: number; c: Corners6 }[] = [];
  const n = cands.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let e = c + 1; e < n; e++) {
    const idx = [a, b, c, e];
    const areas = idx.map(i => cands[i].area), amax = Math.max(...areas), amin = Math.min(...areas);
    if (amax / amin > 2.8) continue;
    // sắp xếp theo góc quanh tâm => tứ giác
    const cx = idx.reduce((s, i) => s + P[i][0], 0) / 4, cy = idx.reduce((s, i) => s + P[i][1], 0) / 4;
    const q = idx.slice().sort((i, j) => Math.atan2(P[i][1] - cy, P[i][0] - cx) - Math.atan2(P[j][1] - cy, P[j][0] - cx)).map(i => P[i]);
    // kiểm tra lồi
    let sign = 0, convex = true;
    for (let k = 0; k < 4; k++) {
      const p0 = q[k], p1 = q[(k + 1) % 4], p2 = q[(k + 2) % 4];
      const cr = (p1[0] - p0[0]) * (p2[1] - p1[1]) - (p1[1] - p0[1]) * (p2[0] - p1[0]);
      if (sign === 0) sign = Math.sign(cr); else if (Math.sign(cr) !== sign) { convex = false; break; }
    }
    if (!convex) continue;
    const s = [dist(q[0], q[1]), dist(q[1], q[2]), dist(q[2], q[3]), dist(q[3], q[0])];
    // cạnh dài = cạnh dọc của phiếu; thử 2 cách
    for (const off of [0, 1]) {
      const long = (s[off] + s[off + 2]) / 2, short = (s[off + 1] + s[(off + 3) % 4]) / 2;
      const ratio = long / short;
      if (ratio < 1.1 || ratio > 2.2) continue;
      if (Math.min(s[off], s[off + 2]) / Math.max(s[off], s[off + 2]) < 0.5) continue;
      const markerSide = Math.sqrt((amax + amin) / 2);
      const mids: (Pt | null)[] = [];
      let midErr = 0;
      for (const [i0, i1] of [[off, off + 1], [off + 2, (off + 3) % 4]]) {
        const m: Pt = [(q[i0][0] + q[i1][0]) / 2, (q[i0][1] + q[i1][1]) / 2];
        let bm: Pt | null = null, bd = Math.max(markerSide * 1.5, s[i0] * 0.12);
        for (let k = 0; k < n; k++) {
          if (idx.includes(k)) continue;
          const ar = cands[k].area; if (ar > amax * 2.2 || ar < amin / 2.2) continue;
          const dd = dist(P[k], m); if (dd < bd) { bd = dd; bm = P[k]; }
        }
        mids.push(bm); midErr += bd;
      }
      if (!mids[0] || !mids[1]) continue;
      const area = Math.abs((q[0][0] - q[2][0]) * (q[1][1] - q[3][1]) - (q[1][0] - q[3][0]) * (q[0][1] - q[2][1])) / 2;
      const score = area - midErr * long;
      {
        // đặt nhãn tạm (chiều 180° xác định sau): cạnh q[off]->q[off+1] là cạnh dọc trái
        let TL = q[off], BL = q[off + 1], BR = q[(off + 2) % 4], TR = q[(off + 3) % 4];
        let ML = mids[0]!, MR = mids[1]!;
        // bảo đảm đi theo chiều kim đồng hồ TL->TR->BR (trong hệ toạ độ ảnh)
        const cr = (TR[0] - TL[0]) * (BR[1] - TR[1]) - (TR[1] - TL[1]) * (BR[0] - TR[0]);
        if (cr < 0) { [TL, TR] = [TR, TL]; [BL, BR] = [BR, BL]; [ML, MR] = [MR, ML]; }
        combos.push({ score, c: { TL, TR, MR, BR, BL, ML } });
      }
    }
  }
  // Kiểm chứng theo mẫu phiếu: các ô vuông nhỏ phải đen, vùng lề phải trắng (thử cả 2 chiều)
  combos.sort((a, b) => b.score - a.score);
  let best: { v: number; c: Corners6 } | null = null;
  for (const cb of combos.slice(0, 80)) {
    for (const c of [cb.c, rotate180(cb.c)]) {
      const v = verifyLayout(g, c);
      if (v >= 9 && (!best || v > best.v)) best = { v, c };
    }
    if (best && best.v >= 10) break;
  }
  return { corners: best ? best.c : null, candidates: P };
}

export function rotate180(c: Corners6): Corners6 {
  return { TL: c.BR, TR: c.BL, MR: c.ML, BR: c.TL, BL: c.TR, ML: c.MR };
}

// Tinh chỉnh tâm marker trên ảnh độ phân giải đầy đủ
function refineMarker(g: Gray, p: Pt, approxSide: number): Pt {
  const r = Math.round(approxSide * 1.2);
  const x0 = Math.max(0, Math.round(p[0] - r)), x1 = Math.min(g.w - 1, Math.round(p[0] + r));
  const y0 = Math.max(0, Math.round(p[1] - r)), y1 = Math.min(g.h - 1, Math.round(p[1] + r));
  let mn = 255, mx = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const v = g.d[y * g.w + x]; if (v < mn) mn = v; if (v > mx) mx = v; }
  const t = (mn + mx) / 2;
  let sx = 0, sy = 0, sw = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const v = g.d[y * g.w + x]; if (v < t) { const wgt = t - v; sx += x * wgt; sy += y * wgt; sw += wgt; }
  }
  return sw > 0 ? [sx / sw, sy / sw] : p;
}

/* ---------- warp 2 nửa (chống cong giấy) ---------- */
export const WARP_SCALE = 0.5;
function makeHs(t: Template, c: Corners6) {
  const m = t.markers;
  const Ht = homography([m.TL, m.TR, m.MR, m.ML], [c.TL, c.TR, c.MR, c.ML]);
  const Hb = homography([m.ML, m.MR, m.BR, m.BL], [c.ML, c.MR, c.BR, c.BL]);
  const yMid = m.ML[1];
  return (x: number, y: number) => applyH(y < yMid ? Ht : Hb, x, y);
}

function warp(t: Template, c: Corners6, src: Gray, rgba?: { d: Uint8ClampedArray | Uint8Array; w: number; h: number; sx: number; sy: number }) {
  const ow = Math.round(t.width * WARP_SCALE), oh = Math.round(t.height * WARP_SCALE);
  const out = new Uint8Array(ow * oh), col = rgba ? new Uint8ClampedArray(ow * oh * 4) : undefined;
  const map = makeHs(t, c), inv = 1 / WARP_SCALE;
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    const [u, v] = map(x * inv, y * inv);
    const i = y * ow + x;
    const xi = Math.floor(u), yi = Math.floor(v);
    if (xi < 0 || yi < 0 || xi >= src.w - 1 || yi >= src.h - 1) { out[i] = 255; if (col) { col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = 255; col[i * 4 + 3] = 255; } continue; }
    const fx = u - xi, fy = v - yi, p = yi * src.w + xi;
    out[i] = (src.d[p] * (1 - fx) + src.d[p + 1] * fx) * (1 - fy) + (src.d[p + src.w] * (1 - fx) + src.d[p + src.w + 1] * fx) * fy;
    if (col && rgba) {
      const X = Math.min(rgba.w - 1, Math.round(u * rgba.sx)), Y = Math.min(rgba.h - 1, Math.round(v * rgba.sy)), q = (Y * rgba.w + X) * 4;
      col[i * 4] = rgba.d[q]; col[i * 4 + 1] = rgba.d[q + 1]; col[i * 4 + 2] = rgba.d[q + 2]; col[i * 4 + 3] = 255;
    }
  }
  return { g: { w: ow, h: oh, d: out } as Gray, col };
}

// Chuẩn hoá ánh sáng: chia cho nền giấy (max theo khối, làm mượt) -> darkness 0..1
export function darknessExport(g: Gray) { return darkness(g); }
function darkness(g: Gray): Float32Array {
  const B = 16, bw = Math.ceil(g.w / B), bh = Math.ceil(g.h / B);
  let bg = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    // dùng phân vị cao (~90%) để bền với nhiễu
    const hist = new Uint16Array(256); let n = 0;
    for (let y = by * B; y < Math.min(g.h, by * B + B); y++) for (let x = bx * B; x < Math.min(g.w, bx * B + B); x++) { hist[g.d[y * g.w + x]]++; n++; }
    let acc = 0, v = 255; for (; v > 0; v--) { acc += hist[v]; if (acc >= n * 0.1) break; }
    bg[by * bw + bx] = v;
  }
  // max lọc 3x3 rồi trung bình 3x3 (2 lần)
  const pass = (f: (a: number[]) => number) => {
    const o = new Float32Array(bg.length);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const a: number[] = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < bw && Y < bh) a.push(bg[Y * bw + X]); }
      o[y * bw + x] = f(a);
    }
    bg = o;
  };
  pass(a => Math.max(...a)); pass(a => a.reduce((s, v) => s + v, 0) / a.length); pass(a => a.reduce((s, v) => s + v, 0) / a.length);
  const out = new Float32Array(g.w * g.h);
  for (let y = 0; y < g.h; y++) {
    const fy = Math.min(bh - 1.001, Math.max(0, y / B - 0.5)), y0 = Math.floor(fy), ty = fy - y0;
    for (let x = 0; x < g.w; x++) {
      const fx = Math.min(bw - 1.001, Math.max(0, x / B - 0.5)), x0 = Math.floor(fx), tx = fx - x0;
      const i0 = y0 * bw + x0, y1 = Math.min(bh - 1, y0 + 1), x1 = Math.min(bw - 1, x0 + 1);
      const b = (bg[i0] * (1 - tx) + bg[y0 * bw + x1] * tx) * (1 - ty) + (bg[y1 * bw + x0] * (1 - tx) + bg[y1 * bw + x1] * tx) * ty;
      out[y * g.w + x] = Math.max(0, Math.min(1, 1 - g.d[y * g.w + x] / Math.max(40, b)));
    }
  }
  return out;
}

function discMean(dk: Float32Array, w: number, cx: number, cy: number, r: number) {
  let s = 0, n = 0; const R = Math.ceil(r);
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    if (dx * dx + dy * dy > r * r) continue;
    const x = Math.round(cx + dx), y = Math.round(cy + dy);
    s += dk[y * w + x]; n++;
  }
  return s / n;
}
function squareMean(dk: Float32Array, w: number, cx: number, cy: number, r: number) {
  let s = 0, n = 0;
  for (let y = Math.round(cy - r); y <= Math.round(cy + r); y++) for (let x = Math.round(cx - r); x <= Math.round(cx + r); x++) { s += dk[y * w + x]; n++; }
  return s / n;
}

// Đo độ đậm thô tất cả bubble trên ảnh darkness đã warp
export function measureAll(t: Template, dk: Float32Array, w: number): number[][][] {
  const r = t.bubbleRadius * 0.62 * WARP_SCALE;
  return t.blocks.map(b => b.cells.map(row => row.map(([x, y]) => discMean(dk, w, x * WARP_SCALE, y * WARP_SCALE, r))));
}

function otsu(vals: number[]): number {
  const bins = 100, hist = new Array(bins).fill(0);
  vals.forEach(v => hist[Math.min(bins - 1, Math.max(0, Math.floor(v * bins)))]++);
  const total = vals.length; let sum = 0; hist.forEach((c, i) => sum += i * c);
  let sB = 0, wB = 0, best = 0, thr = 0;
  for (let i = 0; i < bins; i++) {
    wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break;
    sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; thr = (i + 1) / bins; }
  }
  return thr;
}

/* ---------- đọc phiếu ---------- */
export function readSheet(t: Template, full: Gray, corners: Corners6, rgba?: { d: Uint8ClampedArray | Uint8Array; w: number; h: number }): ReadResult | { error: string } {
  const t0 = Date.now();
  // kích thước marker ước lượng trên ảnh
  const side = dist(corners.TL, corners.TR) / (t.markers.TR[0] - t.markers.TL[0]) * t.bigMarkerSize;
  let c: Corners6 = Object.fromEntries(Object.entries(corners).map(([k, p]) => [k, refineMarker(full, p, side)])) as Corners6;
  // xác định chiều: thử cả 2, chọn chiều mà các marker nhỏ (bất đối xứng) thật sự đen
  const orientScore = (cc: Corners6) => {
    const { g } = warp(t, cc, full); const dk = darkness(g);
    const r = 8 * WARP_SCALE * 1.6; // nửa cạnh ô vuông nhỏ (~15px ở template) -> lấy lõi
    return t.orientationMarks.reduce((s, [x, y]) => s + (squareMean(dk, g.w, x * WARP_SCALE, y * WARP_SCALE, r) > 0.45 ? 1 : 0), 0);
  };
  const s0 = orientScore(c), c180 = rotate180(c), s1 = orientScore(c180);
  if (s1 > s0) c = c180;
  if (Math.max(s0, s1) < 3) return { error: 'Không xác định được chiều phiếu' };

  const sc = rgba ? { d: rgba.d, w: rgba.w, h: rgba.h, sx: rgba.w / full.w, sy: rgba.h / full.h } : undefined;
  const { g, col } = warp(t, c, full, sc);
  const dk = darkness(g);
  const raw = measureAll(t, dk, g.w);
  // trừ nền (chữ số xám in sẵn) rồi chuẩn hoá
  const fillsAll = raw.map((blk, bi) => blk.map((row, ri) => row.map((v, ci) => {
    const base = t.blocks[bi].base?.[ri]?.[ci] ?? 0;
    return Math.max(0, (v - base) / (1 - base));
  })));
  const flat = fillsAll.flat(2);
  const sorted = flat.slice().sort((a, b) => a - b), med = sorted[Math.floor(sorted.length * 0.5)];
  const adj = fillsAll.map(blk => blk.map(row => row.map(v => Math.max(0, v - med))));
  const adjFlat = adj.flat(2);
  let thr = otsu(adjFlat);
  thr = Math.min(0.42, Math.max(0.2, thr));

  const pick = (vals: number[]) => {
    const order = vals.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
    const [v1, i1] = order[0], v2 = order[1][0];
    const marked = vals.filter(v => v >= thr).length;
    if (marked === 0) return { idx: -1, flag: v1 > thr * 0.7 ? 'unsure' as const : 'blank' as const };
    if (marked === 1) return { idx: i1, flag: (v1 < thr * 1.15 || v2 > thr * 0.8) ? 'unsure' as const : null };
    // nhiều ô vượt ngưỡng: nếu ô đậm nhất vượt trội rõ (ô kia có thể là vết tẩy) -> lấy, đánh dấu không chắc
    if (v2 < v1 * 0.62) return { idx: i1, flag: 'unsure' as const };
    return { idx: -2, flag: 'double' as const };
  };

  const answers: string[] = [], flags: ReadResult['flags'] = [], fills: number[][] = [];
  const digitIssues: string[] = [];
  let sbd = '', code = '';
  let sbdFills: number[][] = [], codeFills: number[][] = [];
  t.blocks.forEach((b, bi) => {
    if (b.type === 'mcq') {
      adj[bi].forEach(row => {
        const p = pick(row);
        answers.push(p.idx >= 0 ? 'ABCD'[p.idx] : p.idx === -2 ? '*' : '');
        flags.push(p.flag ? [p.flag] : []); fills.push(row);
      });
    } else {
      const cols = b.cells[0].length; let s = '';
      const colVals: number[][] = [];
      const issues0 = digitIssues.length;
      for (let ci = 0; ci < cols; ci++) {
        const vals = adj[bi].map(row => row[ci]); colVals.push(vals);
        const p = pick(vals);
        if (p.idx >= 0) { s += String(p.idx); if (p.flag === 'unsure') digitIssues.push(`${b.label} cột ${ci + 1} không chắc`); }
        else { s += '?'; digitIssues.push(`${b.label} cột ${ci + 1} ${p.flag === 'double' ? 'tô nhiều ô' : 'bỏ trống'}`); }
      }
      // SBD không bắt buộc: để trống toàn bộ -> sbd rỗng, không cảnh báo
      if (b.id === 'sbd' && /^\?+$/.test(s) && colVals.every(v => Math.max(...v) < thr * 0.7)) { s = ''; digitIssues.length = issues0; }
      if (b.id === 'sbd') { sbd = s; sbdFills = colVals; } else { code = s; codeFills = colVals; }
    }
  });
  return { sbd, code, answers, flags, fills, sbdFills, codeFills, digitIssues, threshold: thr, warped: g, warpedRGBA: col, corners: c, ms: Date.now() - t0 };
}

// Phát hiện trên ảnh nhỏ, đọc trên ảnh đầy đủ
export const DETECT_W = 640;
export function processFrame(t: Template, rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, wantColor = true) {
  const t0 = Date.now();
  const detectW = Math.min(DETECT_W, Math.min(w, h)) * (w > h ? w / h : 1);
  const small = maxChannel(rgba, w, h, Math.round(Math.min(w, detectW)));
  const det = detectMarkers(small);
  if (!det.corners) return { error: 'Không tìm thấy đủ 6 ô định vị' as string, candidates: det.candidates };
  const s = w / small.w;
  const scaled = Object.fromEntries(Object.entries(det.corners).map(([k, p]) => [k, [p[0] * s, p[1] * s]])) as Corners6;
  const full = redChannel(rgba, w, h);
  const res = readSheet(t, full, scaled, wantColor ? { d: rgba, w, h } : undefined);
  if ('error' in res) return res;
  res.ms = Date.now() - t0;
  return res;
}
