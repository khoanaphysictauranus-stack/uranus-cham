// Báo cáo kiểm tra web mỗi sáng 8:00 (giờ VN), gửi về email quản trị.
// Gọi bởi Vercel Cron (dự phòng) và bởi lịch hẹn 8:00; mỗi ngày chỉ gửi 1 lần (trừ ?force=1 tối đa 3 lần).
import { list, put, get, del } from './_store.js';
import nodemailer from 'nodemailer';
import { today, adminEmail, mailAdmin, readJson, readMaybe, PUT_OPTS , limited } from './_lib.js';
import { runChecks } from './_health.js';
import { usage, FREE_CMDS, redis, month } from './_redis.js';
import { buildBackup } from './_backup.js';
// Hướng dẫn nạp thêm khi kho sắp đầy
export const LIMIT_HELP = pct => `<div style="background:#fef3c7;color:#92400e;padding:12px 14px;border-radius:8px;margin:12px 0"><b>⚠ Kho dữ liệu đã dùng khoảng ${pct}% hạn mức miễn phí tháng này (500.000 lượt).</b><br>Hạn mức tự làm mới vào đầu tháng sau. Nếu chạm 100%, đồng bộ, mã Key và gom kết quả tạm ngừng (chấm bài trên máy vẫn bình thường).<br><b>Muốn nạp thêm ngay:</b> vào vercel.com → dự án uranus-cham → Storage → upstash-kv-beige-crystal → <i>Open in Upstash</i> → <i>Upgrade</i> → chọn <b>Pay as You Go</b> và nhập thẻ (khoảng 0,2 USD cho mỗi 100.000 lượt dùng thêm; nên đặt <i>Budget</i> 2–5 USD để không bị tính quá tay).</div>`;
export const config = { maxDuration: 60 };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function listAll(prefix) { const out = []; let cursor; do { const r = await list({ prefix, cursor, limit: 1000 }); out.push(...r.blobs); cursor = r.hasMore ? r.cursor : undefined; } while (cursor); return out; }

export default async function handler(req, res) {
  if (limited(req, res, 'daily-report', 10)) return;
  res.setHeader('Cache-Control', 'no-store');
  const day = today();
  try {
    if (req.query.mode === 'deploy') {
      // Kiểm tra ngay sau khi cập nhật web: chỉ gửi email khi có lỗi thật
      const checks = await runChecks();
      const bad = checks.filter(c => c.status === 'fail');
      if (bad.length) await mailAdmin(`[Uranus Scan] ❌ Bản cập nhật mới có sự cố (${bad.length} mục)`, `<div style="font-family:Arial,sans-serif;max-width:640px"><div style="background:#7a1230;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0"><b>Uranus Scan · Kiểm tra sau khi cập nhật</b></div><div style="border:1px solid #ead6dc;border-top:0;padding:16px 18px;border-radius:0 0 12px 12px"><ul>${checks.map(c => `<li>${c.status === 'ok' ? '✅' : c.status === 'warn' ? '⚠' : '❌'} ${esc(c.name)}: ${esc(c.status === 'ok' ? c.ms + ' ms' : c.note)}</li>`).join('')}</ul><p style="color:#8a7079;font-size:12px">Mục ❌ đã thử 3 lần đều lỗi.</p></div></div>`).catch(() => {});
      return res.status(200).json({ mode: 'deploy', ok: !bad.length, checks: checks.map(c => c.status + ' ' + c.name) });
    }
    const done = (await readMaybe(`daily/${day}.json`))?.n || 0;
    const force = req.query.force === '1';
    if (done >= (force ? 3 : 1)) return res.status(200).json({ skipped: 'Hôm nay đã gửi báo cáo', day });
    await put(`daily/${day}.json`, JSON.stringify({ n: done + 1 }), { ...PUT_OPTS, allowOverwrite: true });

    const checks = await runChecks();
    const deploy = req.query.mode === 'deploy';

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
    // Mức dùng kho Redis tháng này (gói miễn phí 500.000 lượt, 256 MB)
    const u = await usage().catch(() => ({ cmds: 0, keys: 0 }));
    const usagePct = Math.round(u.cmds / FREE_CMDS * 100);
    const errItems = await Promise.all(errs.slice(-40).map(b => readJson(b.pathname).catch(() => null)));
    const groups = {};
    for (const e of errItems.filter(Boolean)) { const k = (e.user ? e.user + ' – ' : '') + (e.screen ? e.screen + ': ' : e.source + ': ') + e.message; groups[k] = (groups[k] || 0) + (e.count || 1); }
    const top = Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const allOk = checks.every(c => c.status !== 'fail'), warnN = checks.filter(c => c.status === 'warn').length;
    const stat = [['Mã Key đang lưu', codes.size], ['Mã Key mới/cập nhật (24h)', newCodes.size], ['Lần gửi kết quả (24h)', results.filter(recent).length], ['Email báo cáo hôm nay', mailsToday], ['Loại lỗi ghi nhận (24h)', errs.length], ['Mức dùng kho tháng này (ước tính)', `${u.cmds.toLocaleString('vi-VN')} / 500.000 lượt (${usagePct}%)`], ['Số mục đang lưu trong kho', u.keys.toLocaleString('vi-VN')]];
    const vn = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    const html = `<div style="font-family:Arial,sans-serif;color:#24090f;max-width:640px">
<div style="background:#7a1230;color:#fff;padding:18px 22px;border-radius:14px 14px 0 0"><div style="font-size:11px;letter-spacing:1.5px;opacity:.85">PHẦN MỀM CHẤM TRẮC NGHIỆM</div><div style="font-size:20px;font-weight:bold">Uranus Scan · Kiểm tra buổi sáng</div></div>
<div style="border:1px solid #ead6dc;border-top:0;padding:18px 22px;border-radius:0 0 14px 14px">
<p style="font-size:16px;padding:10px 14px;border-radius:10px;background:${!allOk ? '#fee2e2;color:#991b1b' : warnN ? '#fef3c7;color:#92400e' : '#dcfce7;color:#166534'}"><b>${allOk ? (warnN ? '⚠ Web hoạt động, có ' + warnN + ' mục chậm/không ổn định' : '✅ Web hoạt động bình thường') : '❌ Có ' + checks.filter(c => c.status === 'fail').length + ' mục gặp sự cố (đã thử 3 lần)'}</b> · ${esc(vn)}</p>
<table style="border-collapse:collapse;width:100%">${checks.map(c => `<tr><td style="padding:7px 8px;border-bottom:1px solid #f0e4e8">${c.status === 'ok' ? '✅' : c.status === 'warn' ? '⚠' : '❌'} ${esc(c.name)}</td><td style="padding:7px 8px;border-bottom:1px solid #f0e4e8;color:${c.status === 'ok' ? '#6b4a55' : c.status === 'warn' ? '#92400e' : '#991b1b'};font-size:13px">${c.status === 'ok' ? c.ms + ' ms' : esc(c.note)}</td></tr>`).join('')}</table>
<h3 style="color:#4f0b1f;margin:18px 0 6px">Hoạt động 24 giờ qua</h3>
<table style="border-collapse:collapse;width:100%">${stat.map(([k, v]) => `<tr><td style="padding:6px 8px;border-bottom:1px solid #f0e4e8;color:#6b4a55">${k}</td><td style="padding:6px 8px;border-bottom:1px solid #f0e4e8;font-weight:bold">${v}</td></tr>`).join('')}</table>
${usagePct >= 70 ? LIMIT_HELP(usagePct) : ''}
${top.length ? `<h3 style="color:#991b1b;margin:18px 0 6px">Lỗi gặp nhiều nhất</h3><ul>${top.map(([k, n]) => `<li>${esc(k)} <b>(${n} lần)</b></li>`).join('')}</ul>` : '<p style="color:#166534">Không có lỗi nào trong 24 giờ qua.</p>'}
%%BACKUP%%<p style="color:#8a7079;font-size:12px;margin-top:20px">Báo cáo tự động mỗi sáng 8:00 · © 2026 • Designed &amp; developed by Khoaanhh</p></div></div>`;
    const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD, to = adminEmail();
    const r = redis(), attachments = [];
    if (usagePct >= 70 && !(await r.get('alert70:' + month()))) {
      await r.set('alert70:' + month(), '1');
      await mailAdmin(`[Uranus Scan] ⚠ Kho dữ liệu đã dùng ${usagePct}% hạn mức tháng này`, `<div style="font-family:Arial,sans-serif;max-width:640px">${LIMIT_HELP(usagePct)}</div>`).catch(() => {});
    }
    // Chủ nhật: kèm file sao lưu toàn bộ dữ liệu chung
    const isSunday = new Date(Date.now() + 7 * 3600e3).getUTCDay() === 0;
    let backupNote = '';
    if (isSunday || req.query.backup === '1') {
      try { const b = await buildBackup(); attachments.push({ filename: `uranus-scan-saoluu-${day}.json`, content: b.json, contentType: 'application/json' }); backupNote = `<p style="background:#e0f2fe;color:#075985;padding:10px 12px;border-radius:8px">💾 <b>Sao lưu hằng tuần</b> đính kèm thư này: ${b.exams} bài kiểm tra, ${b.scans} bài đã chấm, ${b.staff} nhân sự. Khôi phục: mở web → Cài đặt → Nạp từ file sao lưu.</p>`; }
      catch (e) { backupNote = `<p style="color:#991b1b">Không tạo được file sao lưu: ${esc(e?.message || e)}</p>`; }
    }
    if (!user || !pass || !to) return res.status(200).json({ checks, mailed: false, error: 'Chưa cài Gmail' });
    await nodemailer.createTransport({ service: 'gmail', auth: { user, pass } }).sendMail({ from: `"Uranus Scan" <${user}>`, to, attachments, html: html.replace('%%BACKUP%%', backupNote), subject: `[Uranus Scan] ${allOk ? '✅ Web ổn định' : '❌ Có sự cố'} · Kiểm tra sáng ${day.split('-').reverse().join('/')}` });
    return res.status(200).json({ ok: allOk, mailed: true, to: to.replace(/(.).*@/, '$1***@'), checks: checks.map(c => `${c.status} ${c.name}`) });
  } catch (e) { return res.status(500).json({ error: String(e?.message || e) }); }
}
