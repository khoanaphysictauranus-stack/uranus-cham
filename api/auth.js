// Đăng nhập bằng email + mã 6 số gửi về email (chỉ email trong danh sách nhân sự hoặc quản trị)
// POST {action:'otp', email} | {action:'verify', email, code} -> {token, user} | {action:'logout'}
// GET  -> {user} (kiểm tra phiên)
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { send, sameOrigin, tooBig, hash, redis, normEmail, isAdminEmail, currentUser } from './_lib.js';

const okEmail = e => /^[^\s@<>,;]{1,64}@[^\s@<>,;]{1,190}\.[a-z]{2,}$/i.test(e);
const SESSION_DAYS = 30;

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') { const u = await currentUser(req); return u ? send(res, 200, { user: u }) : send(res, 401, { error: 'Chưa đăng nhập' }); }
    if (req.method !== 'POST') return send(res, 405, { error: 'Phương thức không hỗ trợ' });
    if (!sameOrigin(req) || tooBig(req, 4000)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
    const b = req.body || {}, r = redis();
    if (b.action === 'logout') {
      const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
      if (tok) await r.del('sess:' + hash(tok));
      return send(res, 200, { ok: true });
    }
    const email = normEmail(b.email);
    if (!okEmail(email)) return send(res, 400, { error: 'Email không hợp lệ' });
    const allowed = isAdminEmail(email) || !!(await r.hget('staff', email));
    if (b.action === 'otp') {
      if (!allowed) return send(res, 403, { error: 'Email này chưa có trong danh sách nhân sự. Nhờ quản trị thêm vào trước.' });
      const n = await r.incr('otpn:' + email); if (n === 1) await r.expire('otpn:' + email, 3600);
      if (n > 5) return send(res, 429, { error: 'Đã gửi mã nhiều lần, vui lòng thử lại sau 1 giờ' });
      const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
      await r.set('otp:' + email, { h: hash(code + email), tries: 0 }, { ex: 600 });
      const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD;
      if (!user || !pass) return send(res, 503, { error: 'Máy chủ chưa cài đặt email gửi đi' });
      await nodemailer.createTransport({ service: 'gmail', auth: { user, pass } }).sendMail({
        from: `"Uranus Scan" <${user}>`, to: email, subject: `[Uranus Scan] Mã đăng nhập: ${code}`,
        html: `<div style="font-family:Arial,sans-serif;max-width:520px"><div style="background:#7a1230;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0"><b>Uranus Scan · Đăng nhập</b></div>
<div style="border:1px solid #ead6dc;border-top:0;padding:18px;border-radius:0 0 12px 12px"><p>Mã đăng nhập của bạn:</p>
<p style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#7a1230;margin:8px 0">${code}</p>
<p style="color:#6b4a55">Mã có hiệu lực 10 phút. Nếu bạn không yêu cầu đăng nhập, hãy bỏ qua thư này.</p></div></div>`,
      });
      return send(res, 200, { ok: true });
    }
    if (b.action === 'verify') {
      const otp = await r.get('otp:' + email);
      if (!otp) return send(res, 400, { error: 'Mã đã hết hạn, hãy bấm gửi lại mã' });
      if (otp.tries >= 5) return send(res, 429, { error: 'Nhập sai quá 5 lần, hãy gửi lại mã mới' });
      if (otp.h !== hash(String(b.code || '').trim() + email)) {
        await r.set('otp:' + email, { ...otp, tries: otp.tries + 1 }, { ex: 600 });
        return send(res, 403, { error: `Mã không đúng (còn ${4 - otp.tries} lần thử)` });
      }
      if (!allowed) return send(res, 403, { error: 'Email không còn trong danh sách nhân sự' });
      await r.del('otp:' + email);
      const token = crypto.randomBytes(32).toString('base64url');
      await r.set('sess:' + hash(token), email, { ex: SESSION_DAYS * 86400 });
      const st = await r.hget('staff', email);
      return send(res, 200, { token, user: { email, name: st?.name || (isAdminEmail(email) ? 'Quản trị' : email), role: isAdminEmail(email) ? 'admin' : 'staff' } });
    }
    return send(res, 400, { error: 'Thao tác không hợp lệ' });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
