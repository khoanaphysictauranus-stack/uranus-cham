// POST {message, stack, url, ua} -> ghi lỗi từ trình duyệt, gửi email quản trị (lọc trùng, giới hạn/ngày)
import { send, sameOrigin, tooBig, logError } from './_lib.js';
// Chặn gửi ồ ạt: mỗi địa chỉ IP tối đa 5 báo lỗi/phút, mỗi máy chủ tối đa 300 báo lỗi/ngày
const perIp = new Map(); let dayKey = '', dayCount = 0;
function throttled(ip) {
  const now = Date.now(), d = new Date().toISOString().slice(0, 10);
  if (d !== dayKey) { dayKey = d; dayCount = 0; perIp.clear(); }
  if (++dayCount > 300) return true;
  const h = (perIp.get(ip) || []).filter(t => now - t < 60000); h.push(now); perIp.set(ip, h);
  return h.length > 5;
}
export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Phương thức không hỗ trợ' });
    if (!sameOrigin(req) || tooBig(req, 8000)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
    const b = req.body || {};
    if (!b.message) return send(res, 400, { error: 'Thiếu nội dung lỗi' });
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    if (throttled(ip)) { res.setHeader('Cache-Control', 'no-store'); return res.status(429).json({ throttled: true }); }
    const r = await logError({ source: 'client', message: b.message, stack: b.stack, url: b.url, screen: b.screen, user: b.user, email: b.email, exam: b.exam, version: b.version, blocking: !!b.blocking, ua: req.headers['user-agent'] });
    res.setHeader('Cache-Control', 'no-store'); return res.status(200).json(r);
  } catch (e) { res.status(200).json({ ok: false }); } // không báo lỗi vòng lặp
}
