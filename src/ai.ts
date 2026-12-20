// Lời nhận xét bằng AI — gọi thẳng từ trình duyệt bằng API key của giáo viên (lưu trên máy).
// Chỉ gửi số liệu thống kê tổng hợp, KHÔNG gửi SBD, tên hay ảnh học sinh.
import type { Exam } from './db';
import { difficulty, discLabel, type Stats } from './grading';

function buildPrompt(e: Exam, s: Stats): string {
  const r = (x: number) => Math.round(x * 100) / 100;
  const data = {
    bai: e.name, lop: e.className || undefined, so_cau: e.numQuestions, so_bai: s.n,
    diem_thang_10: { trung_binh: r(s.mean), trung_vi: r(s.median), cao_nhat: r(s.max), thap_nhat: r(s.min), do_lech_chuan: r(s.sd), ti_le_tu_5_diem: Math.round(s.passRate * 100) + '%' },
    xep_loai: Object.fromEntries(s.bands.map(b => [b.name, b.count])),
    pho_diem_theo_moc_0_den_10: s.hist,
    so_hs_duoi_5: s.low.length,
    kr20: r(s.kr20),
    tung_cau: s.q.map(q => ({ cau: q.q, dap_an: q.key, ti_le_dung: Math.round(q.pCorrect * 100) + '%', do_kho: difficulty(q.pCorrect), do_phan_biet: r(q.disc), danh_gia_phan_biet: discLabel(q.disc), chon: q.dist, phuong_an_sai_hay_chon: q.topWrong ? `${q.topWrong} (${Math.round(q.topWrongP * 100)}%)` : null })),
  };
  return `Bạn là chuyên gia khảo thí, viết phần NHẬN XÉT cho biên bản báo cáo kết quả kiểm tra trắc nghiệm gửi tổ chuyên môn.
Yêu cầu:
- Viết tiếng Việt, giọng văn hành chính sư phạm, khách quan, chỉ dựa trên số liệu dưới đây; không suy đoán điều số liệu không cho thấy, không khen chê cảm tính.
- Mỗi nhận định phải kèm số liệu cụ thể (%, điểm, số câu).
- Bố cục đánh số: 1. Kết quả chung; 2. Phân hoá và phân loại; 3. Những nội dung học sinh nắm vững; 4. Những câu/nội dung yếu, các phương án nhiễu học sinh hay mắc; 5. Đánh giá chất lượng đề (độ khó, độ phân biệt, KR-20; nêu câu nên xem lại đáp án nếu độ phân biệt âm); 6. Đề xuất biện pháp cụ thể cho giáo viên.
- Nếu số bài ít (dưới 15) phải lưu ý kết luận thống kê chỉ mang tính tham khảo.
- Không dùng markdown (không dấu *, #). Dài khoảng 250–400 từ.

Số liệu (JSON):
${JSON.stringify(data)}`;
}

// Gọi hàm máy chủ /api/comment (key nằm trên Vercel). Lỗi/mất mạng -> null để dùng nhận xét theo mẫu.
export async function aiComment(e: Exam, s: Stats): Promise<string | null> {
  if (!navigator.onLine) return null;
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 45000);
    const r = await fetch('api/comment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: buildPrompt(e, s) }), signal: ctl.signal });
    clearTimeout(to);
    if (!r.ok) return null;
    const j = await r.json(); return (j.text || '').trim() || null;
  } catch { return null; }
}
// Dấu vân tay số liệu: đổi khi có thêm bài / sửa điểm -> viết lại nhận xét
export const statsSig = (e: Exam, s: Stats) => [e.numQuestions, s.n, s.mean.toFixed(3), s.sd.toFixed(3), ...s.q.map(q => q.pCorrect.toFixed(2)), Object.values(e.keys).join('|')].join(',');
