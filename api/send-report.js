// POST {to, grader, exam, summary, comments, file:{name, base64}} -> gửi email báo cáo điểm cho người chấm
// Cấu hình trên Vercel: GMAIL_USER (địa chỉ Gmail gửi đi), GMAIL_APP_PASSWORD (mật khẩu ứng dụng 16 ký tự)
import nodemailer from 'nodemailer';
import { put, list } from '@vercel/blob';
import { send, sameOrigin, tooBig } from './_lib.js';

const DAILY_CAP = 150;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const okEmail = e => /^[^\s@<>,;]{1,64}@[^\s@<>,;]{1,190}\.[a-z]{2,}$/i.test(e);
const num = (x, d = 2) => (x == null || isNaN(x)) ? '—' : (+(+x).toFixed(d)).toLocaleString('vi-VN');

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') return send(res, 405, { error: 'Phương thức không hỗ trợ' });
    if (!sameOrigin(req)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
    if (tooBig(req, 3_000_000)) return send(res, 413, { error: 'Dữ liệu quá lớn' });
    const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD;
    if (!user || !pass) return send(res, 503, { error: 'Máy chủ chưa cài đặt email gửi đi (GMAIL_USER, GMAIL_APP_PASSWORD)' });
    const b = req.body || {};
    const to = String(b.to || '').trim();
    if (!okEmail(to)) return send(res, 400, { error: 'Email người chấm không hợp lệ' });
    // File đính kèm: chỉ nhận Excel (.xlsx là file zip, bắt đầu bằng "PK")
    const raw = Buffer.from(String(b.file?.base64 || ''), 'base64');
    if (raw.length < 100 || raw.length > 2_000_000 || raw[0] !== 0x50 || raw[1] !== 0x4b) return send(res, 400, { error: 'File Excel không hợp lệ' });
    // Giới hạn số thư mỗi ngày (chống lạm dụng)
    const day = new Date().toISOString().slice(0, 10);
    const { blobs } = await list({ prefix: `mail/${day}/`, limit: DAILY_CAP + 1 });
    if (blobs.length >= DAILY_CAP) return send(res, 429, { error: 'Đã đạt giới hạn gửi email hôm nay' });

    const ex = b.exam || {}, sm = b.summary || {}, grader = String(b.grader || '').slice(0, 60);
    const name = String(ex.name || 'Bài kiểm tra').slice(0, 120);
    const bands = Array.isArray(sm.bands) ? sm.bands.slice(0, 6) : [];
    const review = +sm.review || 0;
    const html = `<div style="font-family:Arial,sans-serif;color:#24090f;max-width:620px">
<div style="background:#7a1230;color:#fff;padding:18px 22px;border-radius:14px 14px 0 0"><div style="font-size:11px;letter-spacing:1.5px;opacity:.85">PHẦN MỀM CHẤM TRẮC NGHIỆM</div><div style="font-size:20px;font-weight:bold">Uranus Scan · Báo cáo kết quả</div></div>
<div style="border:1px solid #ead6dc;border-top:0;padding:20px 22px;border-radius:0 0 14px 14px">
<p>Chào ${esc(grader || 'thầy/cô')},</p>
<p>Kết quả chấm bài <b>${esc(name)}</b>${ex.className ? ' – Lớp ' + esc(String(ex.className).slice(0, 60)) : ''}. File điểm chi tiết được đính kèm.</p>
<table style="border-collapse:collapse;width:100%;margin:12px 0">
${[['Số bài', sm.n], ['Điểm trung bình', num(sm.mean)], ['Cao nhất', num(sm.max)], ['Thấp nhất', num(sm.min)], ['Tỉ lệ từ 5 điểm', sm.pass != null ? Math.round(sm.pass * 100) + '%' : '—']].map(([k, v]) => `<tr><td style="padding:7px 10px;border-bottom:1px solid #f0e4e8;color:#6b4a55">${k}</td><td style="padding:7px 10px;border-bottom:1px solid #f0e4e8;font-weight:bold">${esc(v)}</td></tr>`).join('')}
</table>
${bands.length ? `<p><b>Xếp loại:</b> ${bands.map(x => `${esc(x.name)} ${+x.count || 0}`).join(' · ')}</p>` : ''}
${review ? `<p style="background:#fef3c7;color:#92400e;padding:8px 12px;border-radius:8px">Lưu ý: còn ${review} bài được đánh dấu cần xem lại khi gửi.</p>` : ''}
${b.comments ? `<p><b>Nhận xét:</b></p><div style="white-space:pre-line;background:#fbf2f4;padding:12px;border-radius:8px;font-size:14px">${esc(String(b.comments).slice(0, 6000))}</div>` : ''}
<p style="color:#8a7079;font-size:12px;margin-top:22px">Email tự động từ Uranus Scan · © 2026 • Designed &amp; developed by Khoaanhh</p>
</div></div>`;
    const tx = nodemailer.createTransport({ service: 'gmail', auth: { user, pass } });
    const safeFile = 'Bang diem ' + name.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 80) + '.xlsx';
    await tx.sendMail({
      from: `"Uranus Scan" <${user}>`, to, subject: `[Uranus Scan] Kết quả: ${name}`.slice(0, 180), html,
      attachments: [{ filename: safeFile, content: raw, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }],
    });
    await put(`mail/${day}/${Date.now()}.json`, JSON.stringify({ to: to.replace(/(.).*@/, '$1***@'), at: Date.now() }), { access: 'private', addRandomSuffix: true, contentType: 'application/json' });
    return send(res, 200, { ok: true });
  } catch (e) {
    const m = String(e?.message || e);
    return send(res, 500, { error: /Invalid login|Username and Password|535/.test(m) ? 'Gmail từ chối đăng nhập: kiểm tra GMAIL_USER và mật khẩu ứng dụng' : m });
  }
}
