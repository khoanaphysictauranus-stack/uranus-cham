// Sao lưu bảng điểm lên kho riêng tư theo email người chấm, khôi phục bằng mã 6 số gửi về email đó.
// POST {action:'save', email, name, exam, scans}   -> lưu/ghi đè bản sao lưu của 1 bài (1 lượt ghi)
// POST {action:'otp', email}                        -> gửi mã 6 số về email (tối đa 3 lần/giờ)
// POST {action:'list', email, code}                 -> đúng mã: trả về các bài đã sao lưu
import crypto from 'node:crypto';
import { put, list } from '@vercel/blob';
import { send, sameOrigin, tooBig, hash, readMaybe, readJson, PUT_OPTS } from './_lib.js';
import nodemailer from 'nodemailer';

const okEmail = e => /^[^\s@<>,;]{1,64}@[^\s@<>,;]{1,190}\.[a-z]{2,}$/i.test(e);
const folder = email => 'backups/' + hash(String(email).trim().toLowerCase()).slice(0, 24);
const W = { ...PUT_OPTS, allowOverwrite: true };

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Phương thức không hỗ trợ' });
    if (!sameOrigin(req)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
    if (tooBig(req, 2_500_000)) return send(res, 413, { error: 'Dữ liệu quá lớn' });
    const b = req.body || {}, email = String(b.email || '').trim().toLowerCase();
    if (!okEmail(email)) return send(res, 400, { error: 'Email không hợp lệ' });
    const dir = folder(email);

    if (b.action === 'save') {
      const exam = b.exam || {};
      if (!exam.id || !/^[a-z0-9-]{4,40}$/i.test(exam.id)) return send(res, 400, { error: 'Thiếu bài kiểm tra' });
      const scans = (Array.isArray(b.scans) ? b.scans : []).slice(0, 2000).map(s => { const { image, nameImage, ...rest } = s || {}; return rest; });
      await put(`${dir}/${exam.id}.json`, JSON.stringify({ v: 1, name: String(b.name || '').slice(0, 60), at: Date.now(), exam, scans }), W);
      return send(res, 200, { ok: true, count: scans.length });
    }

    if (b.action === 'otp') {
      const lim = (await readMaybe(`${dir}/_otp.json`)) || {};
      const recent = (lim.sent || []).filter(t => Date.now() - t < 3600e3);
      if (recent.length >= 3) return send(res, 429, { error: 'Đã gửi mã 3 lần trong 1 giờ, vui lòng thử lại sau' });
      const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
      await put(`${dir}/_otp.json`, JSON.stringify({ h: hash(code + dir), exp: Date.now() + 10 * 60e3, tries: 0, sent: [...recent, Date.now()] }), W);
      const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD;
      if (!user || !pass) return send(res, 503, { error: 'Máy chủ chưa cài đặt email gửi đi' });
      await nodemailer.createTransport({ service: 'gmail', auth: { user, pass } }).sendMail({
        from: `"Uranus Scan" <${user}>`, to: email, subject: `[Uranus Scan] Mã khôi phục dữ liệu: ${code}`,
        html: `<div style="font-family:Arial,sans-serif;max-width:520px"><div style="background:#7a1230;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0"><b>Uranus Scan · Khôi phục dữ liệu</b></div>
<div style="border:1px solid #ead6dc;border-top:0;padding:18px;border-radius:0 0 12px 12px"><p>Mã khôi phục bảng điểm của bạn:</p>
<p style="font-size:32px;letter-spacing:8px;font-weight:bold;color:#7a1230;margin:8px 0">${code}</p>
<p style="color:#6b4a55">Mã có hiệu lực 10 phút. Nếu bạn không yêu cầu khôi phục, hãy bỏ qua thư này.</p></div></div>`,
      });
      return send(res, 200, { ok: true });
    }

    if (b.action === 'list') {
      const otp = await readMaybe(`${dir}/_otp.json`);
      if (!otp || Date.now() > otp.exp) return send(res, 400, { error: 'Mã đã hết hạn, hãy bấm gửi lại mã' });
      if (otp.tries >= 5) return send(res, 429, { error: 'Nhập sai quá 5 lần, hãy gửi lại mã mới' });
      if (otp.h !== hash(String(b.code || '').trim() + dir)) {
        await put(`${dir}/_otp.json`, JSON.stringify({ ...otp, tries: otp.tries + 1 }), W);
        return send(res, 403, { error: `Mã không đúng (còn ${4 - otp.tries} lần thử)` });
      }
      await put(`${dir}/_otp.json`, JSON.stringify({ ...otp, exp: 0 }), W); // dùng 1 lần
      const { blobs } = await list({ prefix: `${dir}/` });
      const items = await Promise.all(blobs.filter(x => !x.pathname.endsWith('/_otp.json')).map(x => readJson(x.pathname).catch(() => null)));
      return send(res, 200, { backups: items.filter(Boolean) });
    }
    return send(res, 400, { error: 'Thao tác không hợp lệ' });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
