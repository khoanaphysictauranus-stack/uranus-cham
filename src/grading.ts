import type { Exam, Scan } from './db';
// Tên hiển thị của bài: SBD, hoặc họ tên/“Bài N” khi không tô SBD
export const label = (s: { sbd: string; no?: number; name?: string }) => s.sbd || s.name || `Bài ${s.no ?? '?'}`;
// Sắp xếp: có SBD theo SBD, không SBD theo thứ tự quét
export const bySbd = (a: { sbd: string; no?: number; createdAt: number }, b: { sbd: string; no?: number; createdAt: number }) =>
  a.sbd && b.sbd ? a.sbd.localeCompare(b.sbd) : a.sbd ? -1 : b.sbd ? 1 : (a.no ?? a.createdAt) - (b.no ?? b.createdAt);
export const KEY_ALL = 'chung'; // Key dùng chung khi tắt mã đề
export interface Graded { scan: Scan; key?: string[]; keyCode?: string; correct: number; score: number | null; notes: string[] }

export function grade(exam: Exam, s: Scan, all?: Scan[]): Graded {
  const notes: string[] = s.warnings.filter(w => exam.useCode !== false || !/^Mã đề/.test(w));
  const codes = Object.keys(exam.keys);
  const noCode = exam.useCode === false;
  let keyCode: string | undefined = noCode ? (exam.keys[KEY_ALL] ? KEY_ALL : codes[0]) : exam.keys[s.code] ? s.code : undefined;
  if (!noCode && !keyCode && codes.length === 1) { keyCode = codes[0]; if (s.code !== codes[0]) notes.push(`Mã đề ${s.code} khác Key (${codes[0]})`); }
  if (!noCode && !keyCode && codes.length > 1) notes.push(`Chưa có Key cho mã đề ${s.code}`);
  if (!codes.length) notes.push('Chưa quét Key');
  const key = keyCode ? exam.keys[keyCode] : undefined;
  const n = exam.numQuestions;
  let correct = 0, dbl = 0, blank = 0, unsure = 0;
  for (let i = 0; i < n; i++) {
    const a = s.answers[i];
    if (key && a && a === key[i]) correct++;
    if (a === '*') dbl++; else if (!a) blank++;
    if (s.flags[i]?.includes('unsure')) unsure++;
  }
  if (dbl) notes.push(`${dbl} câu tô nhiều ô`);
  if (blank) notes.push(`${blank} câu bỏ trống`);
  if (unsure && !s.edited) notes.push(`${unsure} câu cần xem lại`);
  if (s.sbd.includes('?')) notes.push('SBD chưa đọc được');
  if (!s.sbd) notes.push('Thiếu SBD');
  if (s.sbd && all && all.some(o => o.id !== s.id && o.sbd === s.sbd)) notes.push('Trùng SBD');
  const score = key ? Math.round(correct / n * exam.totalScore * 100) / 100 : null;
  return { scan: s, key, keyCode, correct, score, notes: [...new Set(notes)] };
}
export const needsReview = (g: Graded) => g.notes.some(n => /xem lại|Trùng|chưa đọc|Thiếu SBD|Chưa có Key|nhiều ô|khác Key/.test(n)) && !g.scan.edited;
export const fmt = (x: number | null | undefined, d = 2) => x == null || isNaN(x) ? '—' : (+x.toFixed(d)).toLocaleString('vi-VN');

export const BANDS = [
  { name: 'Giỏi', min: 8 }, { name: 'Khá', min: 6.5 }, { name: 'Trung bình', min: 5 }, { name: 'Yếu', min: 0 },
];
export function band(score10: number) { return BANDS.find(b => score10 >= b.min - 1e-9)!.name; }

export interface QStat { q: number; key: string; pCorrect: number; dist: Record<string, number>; topWrong?: string; topWrongP: number; disc: number }
export interface Stats {
  n: number; mean: number; median: number; max: number; min: number; sd: number;
  passRate: number; bands: { name: string; count: number }[]; hist: number[]; q: QStat[];
  top: Graded[]; low: Graded[]; kr20: number;
}
export function stats(exam: Exam, graded: Graded[]): Stats | null {
  const g = graded.filter(x => x.score != null && x.key);
  if (!g.length) return null;
  const to10 = (s: number) => s / exam.totalScore * 10;
  const sc = g.map(x => to10(x.score!)).sort((a, b) => a - b);
  const n = sc.length, mean = sc.reduce((a, b) => a + b, 0) / n;
  const median = n % 2 ? sc[(n - 1) / 2] : (sc[n / 2 - 1] + sc[n / 2]) / 2;
  const sd = Math.sqrt(sc.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  const hist = new Array(11).fill(0); sc.forEach(s => hist[Math.min(10, Math.floor(s + 1e-9))]++);
  const bands = BANDS.map(b => ({ name: b.name, count: sc.filter(s => band(s) === b.name).length }));
  const ranked = g.slice().sort((a, b) => b.correct - a.correct);
  const k = Math.max(1, Math.round(n * 0.27)), upper = ranked.slice(0, k), lower = ranked.slice(-k);
  const right = (x: Graded, i: number) => x.scan.answers[i] === x.key![i];
  const q: QStat[] = [];
  let sumPQ = 0;
  for (let i = 0; i < exam.numQuestions; i++) {
    const dist: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, 'Trống': 0, 'Nhiều ô': 0 };
    g.forEach(x => { const a = x.scan.answers[i]; dist[a === '*' ? 'Nhiều ô' : a || 'Trống']++; });
    const keys = g.map(x => x.key![i]);
    const key = keys.every(c => c === keys[0]) ? keys[0] : '(nhiều mã đề)';
    const p = g.filter(x => right(x, i)).length / n;
    sumPQ += p * (1 - p);
    let topWrong: string | undefined, tw = 0;
    if (key.length === 1) for (const c of 'ABCD') if (c !== key && dist[c] > tw) { tw = dist[c]; topWrong = c; }
    const disc = upper.filter(x => right(x, i)).length / k - lower.filter(x => right(x, i)).length / k;
    q.push({ q: i + 1, key, pCorrect: p, dist, topWrong, topWrongP: tw / n, disc });
  }
  const varTot = g.map(x => x.correct).reduce((a, b, _, arr) => a + (b - arr.reduce((s, v) => s + v, 0) / n) ** 2, 0) / n;
  const N = exam.numQuestions, kr20 = varTot > 0 ? N / (N - 1) * (1 - sumPQ / varTot) : 0;
  return { n, mean, median, max: sc[n - 1], min: sc[0], sd, passRate: sc.filter(s => s >= 5).length / n, bands, hist, q, top: ranked.slice(0, 3), low: ranked.filter(x => to10(x.score!) < 5), kr20 };
}
export const difficulty = (p: number) => p >= 0.7 ? 'Dễ' : p >= 0.4 ? 'Trung bình' : 'Khó';
export const discLabel = (d: number) => d >= 0.4 ? 'Tốt' : d >= 0.2 ? 'Khá' : d >= 0 ? 'Kém' : 'Cần xem lại';

const pc = (x: number) => Math.round(x * 100) + '%';
const list = (a: number[]) => a.map(x => 'câu ' + x).join(', ').replace(/^câu/, 'Câu');

// Đề nhiều mã đề có Key khác nhau (thường là đảo câu): phân tích từng câu phải tách theo mã đề
export interface CodeGroup { code: string; st: Stats }
export function perCode(exam: Exam, graded: Graded[]): CodeGroup[] | null {
  const ks = Object.entries(exam.keys);
  if (exam.useCode === false || ks.length < 2 || new Set(ks.map(([, v]) => v.join())).size < 2) return null;
  const out: CodeGroup[] = [];
  for (const [code] of ks.sort((a, b) => a[0].localeCompare(b[0]))) {
    const st = stats(exam, graded.filter(g => g.keyCode === code));
    if (st) out.push({ code, st });
  }
  return out.length ? out : null;
}

// Sinh lời nhận xét theo quy tắc (chạy offline)
export function comments(s: Stats, groups?: CodeGroup[] | null): string {
  const out: string[] = [];
  const lvl = s.mean >= 8 ? 'tốt' : s.mean >= 6.5 ? 'khá' : s.mean >= 5 ? 'trung bình' : 'chưa đạt yêu cầu';
  out.push(`1. Kết quả chung: ${s.n} bài, điểm trung bình ${fmt(s.mean)}, trung vị ${fmt(s.median)}; kết quả chung ở mức ${lvl}. Tỉ lệ đạt từ 5 điểm trở lên là ${pc(s.passRate)}.`);
  const b = Object.fromEntries(s.bands.map(x => [x.name, x.count]));
  out.push(`2. Phân loại: Giỏi ${b['Giỏi']} (${pc(b['Giỏi'] / s.n)}), Khá ${b['Khá']} (${pc(b['Khá'] / s.n)}), Trung bình ${b['Trung bình']} (${pc(b['Trung bình'] / s.n)}), Yếu ${b['Yếu']} (${pc(b['Yếu'] / s.n)}).`);
  out.push(`3. Độ phân hoá: điểm cao nhất ${fmt(s.max)}, thấp nhất ${fmt(s.min)}, độ lệch chuẩn ${fmt(s.sd)}. ` +
    (s.sd < 1 ? 'Điểm khá đồng đều giữa các học sinh.' : s.sd > 2 ? 'Chênh lệch trình độ giữa các học sinh khá lớn, nên chia nhóm để phụ đạo và bồi dưỡng.' : 'Mức chênh lệch giữa các học sinh ở mức bình thường.'));
  // câu hỏi: gộp nếu 1 Key, tách theo mã đề nếu các mã có Key khác nhau
  const qs = groups ? groups.flatMap(g => g.st.q.map(q => ({ ...q, code: g.code, n: g.st.n }))) : s.q.map(q => ({ ...q, code: '', n: s.n }));
  const nm = (q: { q: number; code: string }) => q.code ? `câu ${q.q} (mã ${q.code})` : `câu ${q.q}`;
  const names = (a: { q: number; code: string }[]) => { const t = a.map(nm).join(', '); return t.charAt(0).toUpperCase() + t.slice(1); };
  const hard = qs.filter(q => q.pCorrect < 0.4).sort((a, b) => a.pCorrect - b.pCorrect);
  const easy = qs.filter(q => q.pCorrect >= 0.85);
  if (groups) out.push(`   Đề có ${groups.length} mã đề với đáp án khác nhau nên phần phân tích câu hỏi dưới đây tính riêng theo từng mã đề.`);
  if (hard.length) {
    out.push(`4. Kiến thức cần củng cố: ${names(hard.slice(0, 8))} có tỉ lệ làm đúng dưới 40%. Cần chữa kỹ và ôn lại nội dung liên quan.`);
    const trap = hard.filter(q => q.topWrong && q.topWrongP >= 0.3).slice(0, 4);
    if (trap.length) out.push(`   Nhiều học sinh cùng chọn một phương án sai: ` + trap.map(q => `${nm(q)} có ${pc(q.topWrongP)} chọn ${q.topWrong} (đáp án ${q.key})`).join('; ') + '. Đây có thể là lỗi hiểu sai phổ biến, nên phân tích riêng khi chữa bài.');
  } else out.push('4. Không có câu nào dưới 40% học sinh làm đúng, nghĩa là học sinh nắm được phần lớn kiến thức trong đề.');
  if (easy.length) out.push(`5. Phần nắm vững: ${easy.length} câu có từ 85% học sinh làm đúng (${names(easy.slice(0, 10))}${easy.length > 10 ? '…' : ''}).`);
  const bad = qs.filter(q => q.disc < 0 && q.n >= 10);
  if (bad.length) out.push(`6. Lưu ý về đề: ${names(bad)} có độ phân biệt âm (nhóm điểm cao làm sai nhiều hơn nhóm điểm thấp). Nên kiểm tra lại đáp án hoặc cách ra đề của các câu này.`);
  const relSrc = groups ? groups.filter(g => g.st.n >= 10) : s.n >= 10 ? [{ code: '', st: s }] : [];
  if (relSrc.length) {
    const kr = relSrc.reduce((a, g) => a + g.st.kr20 * g.st.n, 0) / relSrc.reduce((a, g) => a + g.st.n, 0);
    out.push(`7. Độ tin cậy của đề (KR-20) là ${fmt(kr)}: ` + (kr >= 0.7 ? 'đề có độ tin cậy tốt.' : kr >= 0.5 ? 'chấp nhận được.' : 'còn thấp, nên tăng số câu có độ phân biệt tốt.'));
  }
  if (s.low.length) out.push(`8. Học sinh dưới 5 điểm cần quan tâm, phụ đạo: ${s.low.length} em (${s.low.map(x => label(x.scan)).join(', ')}).`);
  return out.join('\n');
}
