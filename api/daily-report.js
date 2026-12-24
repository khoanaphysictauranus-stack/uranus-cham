// Báo cáo kiểm tra web mỗi sáng 8:00 (giờ VN), gửi về email quản trị.
// Gọi bởi Vercel Cron (dự phòng) và bởi lịch hẹn 8:00; mỗi ngày chỉ gửi 1 lần (trừ ?force=1 tối đa 3 lần).
import { list, put, get, del } from '@vercel/blob';
import nodemailer from 'nodemailer';
import { today, adminEmail, readJson, readMaybe, PUT_OPTS } from './_lib.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function listAll(prefix) { const out = []; let cursor; do { const r = await list({ prefix, cursor, limit: 1000 }); out.push(...r.blobs); cursor = r.hasMore ? r.cursor : undefined; } while (cursor); return out; }

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const day = today();
  try {
    const done = (await readMaybe(`daily/${day}.json`))?.n || 0;
    const force = req.query.force === '1';
    if (done >= (force ? 3 : 1)) return res.status(200).json({ skipped: 'Hôm nay đã gửi báo cáo', day });
    await put(`daily/${day}.json`, JSON.stringify({ n: done + 1 }), { ...PUT_OPTS, allowOverwrite: true });

    // Luôn kiểm tra tên miền chính (địa chỉ bản deploy riêng bị Vercel khoá đăng nhập nên trả về trang khác)
    const base = process.env.PUBLIC_URL || 'https://uranus-cham.vercel.app';
    const checks = [];
    const check = async (name, fn) => { const t = Date.now(); try { const note = await fn(); checks.push({ name, ok: true, note: note || '', ms: Date.now() - t }); } catch (e) { checks.push({ name, ok: false, note: String(e?.message || e).slice(0, 200), ms: Date.now() - t }); } };
    await check('Trang chủ', async () => { const r = await fetch(base + '/', { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); const h = await r.text(); if (!h.includes('Uranus')) throw new Error('Nội dung trang không đúng'); });
    await check('Tệp ứng dụng (icon, manifest)', async () => { for (const p of ['/manifest.webmanifest', '/icon-192.png', '/logo-mark.png']) { const r = await fetch(base + p, { cache: 'no-store' }); if (!r.ok) throw new Error(p + ' HTTP ' + r.status); } });
    await check('Máy chủ mã Key', async () => { const r = await fetch(base + '/api/key?code=ZZZZZZ', { cache: 'no-store' }); if (r.status !== 404) throw new Error('Trả về HTTP ' + r.status + ' (mong đợi 404)'); });
    await check('Kho lưu trữ (ghi/đọc/xoá)', async () => { const p = `health/${Date.now()}.json`; await put(p, '{"ok":1}', PUT_OPTS); const j = await readJson(p); if (!j.ok) throw new Error('Đọc lại sai'); const b = (await list({ prefix: p })).blobs; if (b.length) await del(b.map(x => x.url)); });
    await check('Gmail gửi đi', async () => { if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) throw new Error('Chưa cài GMAIL_USER / GMAIL_APP_PASSWORD'); await nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } }).verify(); });

    // Số liệu 24 giờ qua
    const since = Date.now() - 864e5;
    const recent = b => new Date(b.uploadedAt).getTime() >= since;
    const everything = await listAll('');
    const by = pre => everything.filter(b => b.pathname.startsWith(pre));
    const keys = by('keys/'), results = by('results/'), errs = by('errors/').filter(recent);
    const codes = new Set(keys.map(b => b.pathname.split('/')[1]));
    const newCodes = new Set(keys.filter(recent).map(b => b.pathname.split('/')[1]));
    const mailsToday = (await readMaybe(`mail/${day}.json`))?.n || 0;
    const ym = day.slice(0, 7);
    // Ước tính lượt ghi/tìm tháng này (hạn mức miễn phí 2.000): số file ghi trong tháng + vài lượt tìm mỗi ngày
    const monthWrites = everything.filter(b => new Date(b.uploadedAt + '').toISOString().slice(0, 7) === ym).length;
    const estOps = monthWrites + (+day.slice(8, 10)) * 6;
    const usagePct = Math.round(estOps / 2000 * 100);
    const errItems = await Promise.all(errs.slice(-40).map(b => readJson(b.pathname).catch(() => null)));
    const groups = {};
    for (const e of errItems.filter(Boolean)) { const k = (e.user ? e.user + ' – ' : '') + (e.screen ? e.screen + ': ' : e.source + ': ') + e.message; groups[k] = (groups[k] || 0) + 1; }
    const top = Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const allOk = checks.every(c => c.ok);
    const stat = [['Mã Key đang lưu', codes.size], ['Mã Key mới/cập nhật (24h)', newCodes.size], ['Lần gửi kết quả (24h)', results.filter(recent).length], ['Email báo cáo hôm nay', mailsToday], ['Loại lỗi ghi nhận (24h)', errs.length], ['Mức dùng kho tháng này (ước tính)', `${estOps} / 2.000 lượt (${usagePct}%)`]];
    const vn = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    const html = `<div style="font-family:Arial,sans-serif;color:#24090f;max-width:640px">
<div style="background:#7a1230;color:#fff;padding:18px 22px;border-radius:14px 14px 0 0"><div style="font-size:11px;letter-spacing:1.5px;opacity:.85">PHẦN MỀM CHẤM TRẮC NGHIỆM</div><div style="font-size:20px;font-weight:bold">Uranus Scan · Kiểm tra buổi sáng</div></div>
<div style="border:1px solid #ead6dc;border-top:0;padding:18px 22px;border-radius:0 0 14px 14px">
<p style="font-size:16px;padding:10px 14px;border-radius:10px;background:${allOk ? '#dcfce7;color:#166534' : '#fee2e2;color:#991b1b'}"><b>${allOk ? '✅ Web hoạt động bình thường' : '❌ Có ' + checks.filter(c => !c.ok).length + ' mục gặp sự cố'}</b> · ${esc(vn)}</p>
<table style="border-collapse:collapse;width:100%">${checks.map(c => `<tr><td style="padding:7px 8px;border-bottom:1px solid #f0e4e8">${c.ok ? '✅' : '❌'} ${esc(c.name)}</td><td style="padding:7px 8px;border-bottom:1px solid #f0e4e8;color:${c.ok ? '#6b4a55' : '#991b1b'};font-size:13px">${c.ok ? c.ms + ' ms' : esc(c.note)}</td></tr>`).join('')}</table>
<h3 style="color:#4f0b1f;margin:18px 0 6px">Hoạt động 24 giờ qua</h3>
<table style="border-collapse:collapse;width:100%">${stat.map(([k, v]) => `<tr><td style="padding:6px 8px;border-bottom:1px solid #f0e4e8;color:#6b4a55">${k}</td><td style="padding:6px 8px;border-bottom:1px solid #f0e4e8;font-weight:bold">${v}</td></tr>`).join('')}</table>
${usagePct >= 70 ? `<p style="background:#fef3c7;color:#92400e;padding:10px 12px;border-radius:8px"><b>⚠ Kho lưu trữ đã dùng khoảng ${usagePct}% hạn mức miễn phí tháng này.</b> Nếu chạm 100%, mã Key và gửi kết quả sẽ tạm ngừng tới đầu tháng sau (chấm bài offline vẫn bình thường).</p>` : ''}
${top.length ? `<h3 style="color:#991b1b;margin:18px 0 6px">Lỗi gặp nhiều nhất</h3><ul>${top.map(([k, n]) => `<li>${esc(k)} <b>(${n} lần)</b></li>`).join('')}</ul>` : '<p style="color:#166534">Không có lỗi nào trong 24 giờ qua.</p>'}
<p style="color:#8a7079;font-size:12px;margin-top:20px">Báo cáo tự động mỗi sáng 8:00 · © 2026 • Designed &amp; developed by Khoaanhh</p></div></div>`;
    const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD, to = adminEmail();
    if (!user || !pass || !to) return res.status(200).json({ checks, mailed: false, error: 'Chưa cài Gmail' });
    await nodemailer.createTransport({ service: 'gmail', auth: { user, pass } }).sendMail({ from: `"Uranus Scan" <${user}>`, to, subject: `[Uranus Scan] ${allOk ? '✅ Web ổn định' : '❌ Có sự cố'} · Kiểm tra sáng ${day.split('-').reverse().join('/')}`, html });
    return res.status(200).json({ ok: allOk, mailed: true, to: to.replace(/(.).*@/, '$1***@'), checks: checks.map(c => `${c.ok ? 'OK' : 'LỖI'} ${c.name}`) });
  } catch (e) { return res.status(500).json({ error: String(e?.message || e) }); }
}
