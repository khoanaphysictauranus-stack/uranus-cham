// POST {message, stack, url, ua} -> ghi lỗi từ trình duyệt, gửi email quản trị (lọc trùng, giới hạn/ngày)
import { send, sameOrigin, tooBig, logError } from './_lib.js';
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Phương thức không hỗ trợ' });
    if (!sameOrigin(req) || tooBig(req, 8000)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
    const b = req.body || {};
    if (!b.message) return send(res, 400, { error: 'Thiếu nội dung lỗi' });
    const r = await logError({ source: 'client', message: b.message, stack: b.stack, url: b.url, screen: b.screen, user: b.user, email: b.email, exam: b.exam, ua: req.headers['user-agent'] });
    res.setHeader('Cache-Control', 'no-store'); return res.status(200).json(r);
  } catch (e) { res.status(200).json({ ok: false }); } // không báo lỗi vòng lặp
}
