import * as XLSX from 'xlsx';
import { saveFile, type Exam } from './db';
import { stats, comments, perCode, difficulty, discLabel, band, bySbd, type Graded, type Stats } from './grading';

// Tạo file Excel (dùng cho cả tải về và gửi email)
export function buildExcel(e: Exam, graded: Graded[]): { buf: ArrayBuffer; name: string } {
  const g = graded.slice().sort((a, b) => bySbd(a.scan, b.scan));
  const n = e.numQuestions;
  const head = ['STT', 'SBD', 'Họ tên', 'Thứ tự quét', 'Mã đề', 'Số câu đúng', 'Điểm', 'Xếp loại', 'Ghi chú', ...Array.from({ length: n }, (_, i) => 'Câu ' + (i + 1))];
  const rows = g.map((x, i) => [i + 1, x.scan.sbd, x.scan.name || '', x.scan.no ?? '', x.scan.code, x.key ? x.correct : '', x.score ?? '', x.score != null ? band(x.score / e.totalScore * 10) : '',
    x.notes.filter(t => !/cần xem lại/.test(t) || !x.scan.edited).join('; '),
    ...Array.from({ length: n }, (_, q) => { const a = x.scan.answers[q]; return a === '*' ? 'Nhiều' : a || ''; })]);
  if (e.useCode === false) { const ci = head.indexOf('Mã đề'); head.splice(ci, 1); rows.forEach(r => r.splice(ci, 1)); }
  const wb = XLSX.utils.book_new();
  const ws1 = XLSX.utils.aoa_to_sheet([[`BẢNG ĐIỂM: ${e.name}${e.className ? ' - Lớp ' + e.className : ''}`], [], head, ...rows]);
  ws1['!cols'] = [{ wch: 5 }, { wch: 9 }, { wch: 22 }, { wch: 8 }, { wch: 7 }, { wch: 11 }, { wch: 7 }, { wch: 11 }, { wch: 30 }, ...Array(n).fill({ wch: 6 })];
  ws1['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 9 } }];
  XLSX.utils.book_append_sheet(wb, ws1, 'Bảng điểm');

  const st = stats(e, g);
  if (st) {
    const groups = perCode(e, g);
    const text = (e.note && e.noteSig === `${st.n}|${st.mean.toFixed(3)}`) ? e.note : comments(st, groups);
    const rep: any[][] = [
      ['BIÊN BẢN BÁO CÁO KẾT QUẢ KIỂM TRA'], [e.name + (e.className ? ' - Lớp ' + e.className : '')], ['Ngày lập', new Date().toLocaleDateString('vi-VN')], [],
      ['Số bài', st.n], ['Điểm trung bình', +st.mean.toFixed(2)], ['Trung vị', +st.median.toFixed(2)], ['Cao nhất', +st.max.toFixed(2)], ['Thấp nhất', +st.min.toFixed(2)],
      ['Độ lệch chuẩn', +st.sd.toFixed(2)], ['Tỉ lệ ≥ 5 điểm', +(st.passRate * 100).toFixed(1) + '%'], [],
      ['Xếp loại', 'Số HS', 'Tỉ lệ'], ...st.bands.map(b => [b.name, b.count, +(b.count / st.n * 100).toFixed(1) + '%']), [],
      ['Phổ điểm (thang 10)', 'Số HS'], ...st.hist.map((h, i) => [i === 10 ? '10' : `${i} – dưới ${i + 1}`, h]), [],
      ['NHẬN XÉT'], ...text.split('\n').map(l => [l]),
    ];
    const ws2 = XLSX.utils.aoa_to_sheet(rep); ws2['!cols'] = [{ wch: 22 }, { wch: 12 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Báo cáo');
    const qSheet = (x: Stats, title: string) => {
      const qa = [['Câu', 'Đáp án', '% đúng', 'Độ khó', 'Độ phân biệt', 'Đánh giá', 'Chọn A', 'Chọn B', 'Chọn C', 'Chọn D', 'Bỏ trống', 'Nhiều ô', 'Hay chọn sai'],
        ...x.q.map(q => [q.q, q.key, +(q.pCorrect * 100).toFixed(1), difficulty(q.pCorrect), +q.disc.toFixed(2), discLabel(q.disc), q.dist.A, q.dist.B, q.dist.C, q.dist.D, q.dist['Trống'], q.dist['Nhiều ô'], q.topWrong ? `${q.topWrong} (${Math.round(q.topWrongP * 100)}%)` : ''])];
      const ws = XLSX.utils.aoa_to_sheet(qa); ws['!cols'] = Array(13).fill({ wch: 11 });
      XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 31));
    };
    if (groups) groups.forEach(x => qSheet(x.st, `Phân tích mã ${x.code}`)); else qSheet(st, 'Phân tích câu hỏi');
  }
  const safe = e.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'ket-qua';
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  return { buf, name: `Bang diem ${safe}.xlsx` };
}
export async function exportExcel(e: Exam, graded: Graded[]) {
  const { buf, name } = buildExcel(e, graded);
  await saveFile(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
}
