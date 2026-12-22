import * as XLSXNS from 'xlsx-js-style';
// thư viện dạng CommonJS: lấy đúng đối tượng ở cả trình duyệt (Vite) và Node (test)
const XLSX: typeof XLSXNS = (XLSXNS as any).utils ? XLSXNS : (XLSXNS as any).default;
import { saveFile, type Exam } from './db';
import { stats, comments, perCode, difficulty, discLabel, band, bySbd, type Graded, type Stats } from './grading';

// ===== Định dạng theo tông web Uranus Scan (đỏ đô, hồng nhạt, vàng) =====
const C = { wine: '7A1230', wineDark: '4F0B1F', pink: 'FBF2F4', pink2: 'F6DFE5', line: 'EAD6DC', ink: '24090F', mut: '6B4A55', gold: 'F2C14E', white: 'FFFFFF' };
const FONT = 'Arial';
const border = { top: { style: 'thin', color: { rgb: C.line } }, bottom: { style: 'thin', color: { rgb: C.line } }, left: { style: 'thin', color: { rgb: C.line } }, right: { style: 'thin', color: { rgb: C.line } } };
const st = (o: any = {}) => ({ font: { name: FONT, sz: 11, color: { rgb: C.ink }, ...(o.font || {}) }, alignment: { vertical: 'center', ...(o.alignment || {}) }, ...(o.fill ? { fill: { patternType: 'solid', fgColor: { rgb: o.fill } } } : {}), ...(o.border ? { border } : {}) });
const BAND_STYLE: Record<string, [string, string]> = { 'Giỏi': ['DCFCE7', '166534'], 'Khá': ['ECFCCB', '3F6212'], 'Trung bình': ['FEF3C7', '92400E'], 'Yếu': ['FEE2E2', '991B1B'] };
const diffColor = (p: number): [string, string] => p >= 0.7 ? ['DCFCE7', '166534'] : p >= 0.4 ? ['FEF3C7', '92400E'] : ['FEE2E2', '991B1B'];

type WS = XLSXNS.WorkSheet;
const addr = (r: number, c: number) => XLSX.utils.encode_cell({ r, c });
function put(ws: WS, r: number, c: number, v: any, style: any) {
  const a = addr(r, c);
  ws[a] = v === '' || v == null ? { t: 's', v: '', s: style } : typeof v === 'number' ? { t: 'n', v, s: style } : { t: 's', v: String(v), s: style };
  const ref = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : { s: { r: 0, c: 0 }, e: { r: 0, c: 0 } };
  ref.e.r = Math.max(ref.e.r, r); ref.e.c = Math.max(ref.e.c, c); ws['!ref'] = XLSX.utils.encode_range(ref);
}
// Dải tiêu đề thương hiệu ở đầu mỗi sheet (3 hàng), trả về hàng tiếp theo
function banner(ws: WS, width: number, title: string, sub: string) {
  const merges = (ws['!merges'] ||= []);
  for (let c = 0; c < width; c++) {
    put(ws, 0, c, c ? '' : 'PHẦN MỀM CHẤM TRẮC NGHIỆM  ·  URANUS SCAN', st({ fill: C.wine, font: { sz: 9, bold: true, color: { rgb: 'F3D4DC' } } }));
    put(ws, 1, c, c ? '' : title, st({ fill: C.wine, font: { sz: 16, bold: true, color: { rgb: C.white } } }));
    put(ws, 2, c, c ? '' : sub, st({ fill: C.pink2, font: { sz: 10, color: { rgb: C.wineDark } } }));
  }
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: width - 1 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: width - 1 } }, { s: { r: 2, c: 0 }, e: { r: 2, c: width - 1 } });
  ws['!rows'] = [{ hpt: 18 }, { hpt: 30 }, { hpt: 20 }];
  return 4;
}
function headerRow(ws: WS, r: number, cols: string[]) {
  cols.forEach((h, c) => put(ws, r, c, h, st({ fill: C.wine, border: 1, font: { bold: true, color: { rgb: C.white } }, alignment: { horizontal: 'center', wrapText: true } })));
  (ws['!rows'] ||= [])[r] = { hpt: 30 };
}
function footer(ws: WS, r: number, width: number) {
  put(ws, r, 0, '© 2026 • Designed & developed by Khoaanhh  ·  Xuất từ Uranus Scan lúc ' + new Date().toLocaleString('vi-VN'), st({ font: { sz: 9, italic: true, color: { rgb: C.mut } } }));
  (ws['!merges'] ||= []).push({ s: { r, c: 0 }, e: { r, c: Math.max(0, width - 1) } });
}

// Tạo file Excel (dùng cho cả tải về và gửi email)
export function buildExcel(e: Exam, graded: Graded[]): { buf: ArrayBuffer; name: string } {
  const g = graded.slice().sort((a, b) => bySbd(a.scan, b.scan));
  const n = e.numQuestions, useCode = e.useCode !== false;
  const sub = [e.className ? 'Lớp ' + e.className : '', `${g.length} bài`, `${n} câu`, `thang ${e.totalScore} điểm`, 'Ngày ' + new Date().toLocaleDateString('vi-VN')].filter(Boolean).join('   ·   ');
  const wb = XLSX.utils.book_new();

  /* ---- Sheet 1: Bảng điểm ---- */
  const ws1: WS = {};
  const head = ['STT', 'SBD', 'Họ tên', 'Thứ tự quét', ...(useCode ? ['Mã đề'] : []), 'Số câu đúng', 'Điểm', 'Xếp loại', 'Ghi chú', ...Array.from({ length: n }, (_, i) => String(i + 1))];
  const fixed = head.length - n;
  let r = banner(ws1, Math.min(head.length, fixed + 8), `BẢNG ĐIỂM · ${e.name}`, sub);
  headerRow(ws1, r, head); r++;
  g.forEach((x, i) => {
    const zebra = i % 2 ? C.pink : C.white;
    const base = (o: any = {}) => st({ fill: o.fill || zebra, border: 1, font: o.font, alignment: o.alignment });
    const center = { horizontal: 'center' };
    const b10 = x.score != null ? band(x.score / e.totalScore * 10) : '';
    const note = x.notes.filter(t => !/cần xem lại/.test(t) || !x.scan.edited).join('; ');
    const vals: [any, any][] = [
      [i + 1, base({ alignment: center, font: { color: { rgb: C.mut } } })],
      [x.scan.sbd || '—', base({ alignment: center, font: { bold: true } })],
      [x.scan.name || (x.scan.sbd ? '' : `Bài ${x.scan.no ?? ''}`), base()],
      [x.scan.no ?? '', base({ alignment: center, font: { color: { rgb: C.mut } } })],
      ...(useCode ? [[x.scan.code, base({ alignment: center })] as [any, any]] : []),
      [x.key ? x.correct : '', base({ alignment: center })],
      [x.score ?? '', base({ alignment: center, font: { bold: true, sz: 12, color: { rgb: C.wine } } })],
      [b10, b10 ? st({ fill: BAND_STYLE[b10][0], border: 1, font: { bold: true, color: { rgb: BAND_STYLE[b10][1] } }, alignment: center }) : base()],
      [note, base({ font: { sz: 10, color: { rgb: note ? '92400E' : C.mut } }, alignment: { wrapText: true } })],
    ];
    vals.forEach(([v, s], c) => put(ws1, r, c, v, s));
    for (let q = 0; q < n; q++) {
      const a = x.scan.answers[q], k = x.key?.[q];
      const right = !!k && a === k, wrong = !!k && !!a && a !== k;
      put(ws1, r, fixed + q, a === '*' ? '≥2' : a || '', st({ fill: right ? 'DCFCE7' : wrong ? 'FEE2E2' : zebra, border: 1, alignment: center, font: { sz: 10, bold: right || wrong, color: { rgb: right ? '166534' : wrong ? '991B1B' : C.mut } } }));
    }
    r++;
  });
  // hàng Key đáp án (nếu 1 Key) để dễ đối chiếu
  const ks = Object.entries(e.keys);
  ks.slice(0, useCode ? 6 : 1).forEach(([code, key]) => {
    for (let c = 0; c < fixed; c++) put(ws1, r, c, c === 0 ? (useCode ? `ĐÁP ÁN mã ${code}` : 'ĐÁP ÁN') : '', st({ fill: C.gold, border: 1, font: { bold: true, color: { rgb: C.wineDark } } }));
    (ws1['!merges'] ||= []).push({ s: { r, c: 0 }, e: { r, c: fixed - 1 } });
    for (let q = 0; q < n; q++) put(ws1, r, fixed + q, key[q] || '', st({ fill: 'FDF1D0', border: 1, alignment: { horizontal: 'center' }, font: { bold: true, sz: 10, color: { rgb: C.wineDark } } }));
    r++;
  });
  footer(ws1, r + 1, fixed);
  ws1['!cols'] = [{ wch: 5 }, { wch: 10 }, { wch: 22 }, { wch: 8 }, ...(useCode ? [{ wch: 7 }] : []), { wch: 9 }, { wch: 8 }, { wch: 11 }, { wch: 28 }, ...Array(n).fill({ wch: 4.2 })];
  XLSX.utils.book_append_sheet(wb, ws1, 'Bảng điểm');

  const S = stats(e, g);
  if (S) {
    const groups = perCode(e, g);
    const text = (e.note && e.noteSig === `${S.n}|${S.mean.toFixed(3)}`) ? e.note : comments(S, groups);
    /* ---- Sheet 2: Báo cáo ---- */
    const ws2: WS = {}; const W = 6;
    r = banner(ws2, W, 'BIÊN BẢN BÁO CÁO KẾT QUẢ KIỂM TRA', `${e.name}   ·   ${sub}`);
    const label = st({ fill: C.pink, border: 1, font: { color: { rgb: C.mut } } });
    const big = st({ border: 1, font: { bold: true, sz: 14, color: { rgb: C.wine } }, alignment: { horizontal: 'center' } });
    const sec = (title: string) => { put(ws2, r, 0, title, st({ font: { bold: true, sz: 12, color: { rgb: C.wineDark } } })); r++; };
    sec('Số liệu chung');
    const kp: [string, any, string, any][] = [['Số bài', S.n, 'Điểm trung bình', +S.mean.toFixed(2)], ['Cao nhất', +S.max.toFixed(2), 'Thấp nhất', +S.min.toFixed(2)], ['Trung vị', +S.median.toFixed(2), 'Độ lệch chuẩn', +S.sd.toFixed(2)], ['Tỉ lệ ≥ 5 điểm', Math.round(S.passRate * 100) + '%', 'Số câu', n]];
    kp.forEach(([a, b, c, d]) => { put(ws2, r, 0, a, label); put(ws2, r, 1, b, big); put(ws2, r, 2, '', st()); put(ws2, r, 3, c, label); put(ws2, r, 4, d, big); (ws2['!rows'] ||= [])[r] = { hpt: 24 }; r++; });
    r++; sec('Xếp loại (thang 10)');
    ['Xếp loại', 'Số HS', 'Tỉ lệ'].forEach((h, c) => put(ws2, r, c, h, st({ fill: C.wine, border: 1, font: { bold: true, color: { rgb: C.white } }, alignment: { horizontal: 'center' } }))); r++;
    S.bands.forEach(b => { const [bg, fg] = BAND_STYLE[b.name]; put(ws2, r, 0, b.name, st({ fill: bg, border: 1, font: { bold: true, color: { rgb: fg } } })); put(ws2, r, 1, b.count, st({ border: 1, alignment: { horizontal: 'center' }, font: { bold: true } })); put(ws2, r, 2, Math.round(b.count / S.n * 100) + '%', st({ border: 1, alignment: { horizontal: 'center' } })); r++; });
    r++; sec('Phổ điểm');
    const mx = Math.max(...S.hist, 1);
    S.hist.forEach((h, i) => {
      put(ws2, r, 0, i === 10 ? '10 điểm' : `${i} – dưới ${i + 1}`, label);
      put(ws2, r, 1, h, st({ border: 1, alignment: { horizontal: 'center' }, font: { bold: true } }));
      put(ws2, r, 2, h ? '█'.repeat(Math.max(1, Math.round(h / mx * 30))) : '', st({ font: { color: { rgb: C.wine }, sz: 10 } }));
      (ws2['!merges'] ||= []).push({ s: { r, c: 2 }, e: { r, c: W - 1 } }); r++;
    });
    r++; sec('Nhận xét');
    const lines = text.split('\n');
    put(ws2, r, 0, text, st({ fill: C.pink, border: 1, alignment: { wrapText: true, vertical: 'top' }, font: { sz: 11 } }));
    for (let c = 1; c < W; c++) put(ws2, r, c, '', st({ fill: C.pink, border: 1 }));
    (ws2['!merges'] ||= []).push({ s: { r, c: 0 }, e: { r, c: W - 1 } });
    (ws2['!rows'] ||= [])[r] = { hpt: Math.min(409, 16 * lines.reduce((a, l) => a + Math.max(1, Math.ceil(l.length / 95)), 0) + 10) }; r += 2;
    put(ws2, r, 0, 'Người lập biểu', st({ font: { bold: true }, alignment: { horizontal: 'center' } })); put(ws2, r, 3, 'Tổ trưởng chuyên môn', st({ font: { bold: true }, alignment: { horizontal: 'center' } }));
    (ws2['!merges'] ||= []).push({ s: { r, c: 0 }, e: { r, c: 2 } }, { s: { r, c: 3 }, e: { r, c: 5 } }); r += 5;
    footer(ws2, r, W);
    ws2['!cols'] = [{ wch: 20 }, { wch: 12 }, { wch: 12 }, { wch: 20 }, { wch: 12 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Báo cáo');

    /* ---- Sheet 3+: Phân tích câu hỏi ---- */
    const qSheet = (x: Stats, title: string, subt: string) => {
      const ws: WS = {};
      const cols = ['Câu', 'Đáp án', '% đúng', 'Độ khó', 'Độ phân biệt', 'Đánh giá', 'Chọn A', 'Chọn B', 'Chọn C', 'Chọn D', 'Bỏ trống', 'Nhiều ô', 'Hay chọn sai'];
      let rr = banner(ws, cols.length, title.toUpperCase(), subt);
      headerRow(ws, rr, cols); rr++;
      x.q.forEach((q, i) => {
        const zebra = i % 2 ? C.pink : C.white;
        const cell = (o: any = {}) => st({ fill: o.fill || zebra, border: 1, alignment: { horizontal: 'center' }, font: o.font });
        const [dbg, dfg] = diffColor(q.pCorrect);
        const neg = q.disc < 0;
        const row: [any, any][] = [
          [q.q, cell({ font: { bold: true } })], [q.key, cell({ font: { bold: true, color: { rgb: C.wine } } })],
          [Math.round(q.pCorrect * 100) + '%', cell({ fill: dbg, font: { bold: true, color: { rgb: dfg } } })], [difficulty(q.pCorrect), cell({ fill: dbg, font: { color: { rgb: dfg } } })],
          [+q.disc.toFixed(2), cell({ font: { bold: neg, color: { rgb: neg ? '991B1B' : C.ink } } })], [discLabel(q.disc), cell({ fill: neg ? 'FEE2E2' : zebra, font: { bold: neg, color: { rgb: neg ? '991B1B' : C.mut } } })],
          ...(['A', 'B', 'C', 'D'] as const).map(c => [q.dist[c], cell({ font: { bold: c === q.key, color: { rgb: c === q.key ? '166534' : C.ink } } })] as [any, any]),
          [q.dist['Trống'], cell({ font: { color: { rgb: C.mut } } })], [q.dist['Nhiều ô'], cell({ font: { color: { rgb: C.mut } } })],
          [q.topWrong && q.topWrongP > 0 ? `${q.topWrong} (${Math.round(q.topWrongP * 100)}%)` : '', cell({ font: { color: { rgb: q.topWrongP >= 0.3 ? '991B1B' : C.ink }, bold: q.topWrongP >= 0.3 } })],
        ];
        row.forEach(([v, s], c) => put(ws, rr, c, v, s)); rr++;
      });
      rr++;
      put(ws, rr, 0, 'Chú thích: % đúng xanh = dễ (≥70%), vàng = trung bình, đỏ = khó (<40%). Độ phân biệt âm (đỏ) = nên kiểm tra lại đáp án.', st({ font: { sz: 9, italic: true, color: { rgb: C.mut } } }));
      (ws['!merges'] ||= []).push({ s: { r: rr, c: 0 }, e: { r: rr, c: cols.length - 1 } });
      footer(ws, rr + 1, cols.length);
      ws['!cols'] = [{ wch: 6 }, { wch: 8 }, { wch: 9 }, { wch: 12 }, { wch: 12 }, { wch: 13 }, ...Array(6).fill({ wch: 8 }), { wch: 14 }];
      XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 31));
    };
    if (groups) groups.forEach(x => qSheet(x.st, `Phân tích mã ${x.code}`, `${e.name}   ·   Mã đề ${x.code}   ·   ${x.st.n} bài`));
    else qSheet(S, 'Phân tích câu hỏi', `${e.name}   ·   ${S.n} bài`);
  }
  const safe = e.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'ket-qua';
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return { buf, name: `Bang diem ${safe}.xlsx` };
}
export async function exportExcel(e: Exam, graded: Graded[]) {
  const { buf, name } = buildExcel(e, graded);
  await saveFile(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
}
