// Tiện ích chung cho API (dữ liệu lưu trên Upstash Redis). File bắt đầu bằng "_" không thành endpoint.
import { put, list, get, del, getText } from './_store.js';
export { del };
import crypto from 'node:crypto';

export const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // bỏ chữ dễ nhầm: I L O 0 1
export const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export const validCode = c => /^[A-HJKMNP-Z2-9]{6}$/.test(c);
export const newCode = () => Array.from(crypto.randomBytes(6), b => ALPHA[b % ALPHA.length]).join('');
export const newToken = () => crypto.randomBytes(18).toString('base64url');
export const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');

// Kho riêng tư (private): đọc qua SDK, không qua bộ nhớ đệm
export async function readJson(pathname) { const t = await getText(pathname); if (t == null) throw new Error('Không đọc được dữ liệu'); return JSON.parse(t); }
export const PUT_OPTS = { access: 'private', addRandomSuffix: false, contentType: 'application/json' };

// Mỗi mã lưu đúng 1 file keys/CODE/latest.json (ghi đè khi cập nhật) -> đọc thẳng, không phải "tìm trong kho".
// Kho riêng tư đọc không qua bộ nhớ đệm nên luôn ra bản mới nhất.
export async function readMaybe(pathname) { try { return await readJson(pathname); } catch { return null; } }
export async function latestKey(code) {
  const doc = await readMaybe(`keys/${code}/latest.json`);
  if (doc) return doc;
  // tương thích mã tạo theo cách cũ (nhiều file v000N)
  const { blobs } = await list({ prefix: `keys/${code}/v` });
  if (!blobs.length) return null;
  blobs.sort((a, b) => a.pathname.localeCompare(b.pathname));
  return readJson(blobs[blobs.length - 1].pathname);
}
export async function writeKey(code, doc) {
  await put(`keys/${code}/latest.json`, JSON.stringify(doc), { ...PUT_OPTS, allowOverwrite: true });
}
// Bộ đếm theo ngày lưu trong 1 file (đọc + ghi), thay cho việc liệt kê cả thư mục
export async function bump(pathname, max) {
  const cur = (await readMaybe(pathname))?.n || 0;
  if (cur >= max) return false;
  await put(pathname, JSON.stringify({ n: cur + 1 }), { ...PUT_OPTS, allowOverwrite: true });
  return true;
}

// Kiểm tra dữ liệu bài kiểm tra gửi lên
export function cleanExam(e) {
  if (!e || typeof e !== 'object') throw new Error('Thiếu dữ liệu bài');
  const n = Math.max(1, Math.min(40, parseInt(e.numQuestions) || 40));
  const keys = {};
  const codes = Object.keys(e.keys || {}).slice(0, 30);
  if (!codes.length) throw new Error('Bài chưa có Key');
  for (const c of codes) {
    if (!/^[0-9a-z]{1,8}$/i.test(c)) continue;
    keys[c] = (e.keys[c] || []).slice(0, 40).map(a => /^[ABCD]$/.test(a) ? a : '');
  }
  return {
    name: String(e.name || 'Bài kiểm tra').slice(0, 120), className: String(e.className || '').slice(0, 60),
    numQuestions: n, totalScore: Math.max(1, Math.min(1000, +e.totalScore || 10)), useCode: e.useCode !== false, keys,
  };
}
export function send(res, status, obj) {
  res.setHeader('Cache-Control', 'no-store'); res.status(status).json(obj); flushUsage();
  if (status >= 500) logError({ source: 'server', message: obj?.error || 'Lỗi máy chủ ' + status, url: res.req?.url }).catch(() => {});
}

// Chỉ nhận yêu cầu GHI từ chính trang Uranus Scan (chặn trang lạ gửi hàng loạt)
export function sameOrigin(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  const src = req.headers.origin || req.headers.referer || '';
  try { return !!src && new URL(src).host === host; } catch { return false; }
}
export function tooBig(req, max) { try { return JSON.stringify(req.body || {}).length > max; } catch { return true; } }
// Xoá toàn bộ dữ liệu của một mã
export async function deleteCode(code) {
  let n = 0;
  for (const prefix of [`keys/${code}/`, `results/${code}/`]) {
    let cursor;
    do { const r = await list({ prefix, cursor }); if (r.blobs.length) { await del(r.blobs.map(b => b.url)); n += r.blobs.length; } cursor = r.hasMore ? r.cursor : undefined; } while (cursor);
  }
  return n;
}

// ===== Ghi lỗi + báo về email quản trị =====
import nodemailer from 'nodemailer';
export const adminEmail = () => process.env.ADMIN_EMAIL || process.env.GMAIL_USER || '';
export const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); // ngày theo giờ Việt Nam
export async function mailAdmin(subject, html) {
  const user = process.env.GMAIL_USER, pass = process.env.GMAIL_APP_PASSWORD, to = adminEmail();
  if (!user || !pass || !to) return false;
  await nodemailer.createTransport({ service: 'gmail', auth: { user, pass } }).sendMail({ from: `"Uranus Scan" <${user}>`, to, subject, html });
  return true;
}
const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export async function logError(err) {
  const day = today();
  const e = { source: String(err.source || 'client').slice(0, 20), message: String(err.message || '').slice(0, 500), stack: String(err.stack || '').slice(0, 2000), url: String(err.url || '').slice(0, 300), screen: String(err.screen || '').slice(0, 60), user: String(err.user || '').slice(0, 60), email: String(err.email || '').slice(0, 120), exam: String(err.exam || '').slice(0, 120), version: String(err.version || '').slice(0, 40), ua: String(err.ua || '').slice(0, 300), at: Date.now() };
  const sig = hash(e.source + '|' + e.message.replace(/\d+/g, '#')).slice(0, 16);
  const path = `errors/${day}/${sig}.json`;
  const prev = await readMaybe(path);
  // Đếm số lần gặp trong ngày. Lỗi web tự khắc phục được chỉ ghi đếm; gửi email khi làm người dùng
  // không thao tác được (blocking) hoặc cùng lỗi lặp lại từ 3 lần trong ngày. Mỗi lỗi tối đa 1 email/ngày.
  if (prev?.mailed) return { emailed: false, repeat: true }; // đã báo hôm nay: không ghi thêm (tiết kiệm hạn mức kho)
  const count = (prev?.count || 1) + (prev ? 1 : 0), blocking = !!err.blocking || !!prev?.blocking;
  const mailed = !!prev?.mailed, should = !mailed && (e.source === 'server' || blocking || count >= 3);
  await put(path, JSON.stringify({ ...(prev || e), count, blocking, mailed: mailed || should, last: Date.now() }), { ...PUT_OPTS, allowOverwrite: true });
  if (!should) return { emailed: false, count };
  if (!(await bump(`errmail/${day}.json`, 10))) return { emailed: false, capped: true };
  const ok = await mailAdmin(`[Uranus Scan] ⚠ Lỗi ${e.source === 'server' ? 'máy chủ' : 'trên web'}${e.user ? ' · ' + e.user : ''}: ${e.message.slice(0, 70)}`,
    `<div style="font-family:Arial,sans-serif;max-width:640px"><div style="background:#7a1230;color:#fff;padding:14px 18px;border-radius:12px 12px 0 0"><b>Uranus Scan · Báo lỗi tự động</b></div>
<div style="border:1px solid #ead6dc;border-top:0;padding:16px 18px;border-radius:0 0 12px 12px">
<p><b>Lỗi:</b> ${escH(e.message)}</p><p><b>Mức độ:</b> ${e.source === 'server' ? 'Lỗi máy chủ' : blocking ? 'Làm người dùng không thao tác được' : `Lặp lại ${count} lần trong hôm nay`}</p><p><b>Người đang dùng:</b> ${e.source === 'server' ? 'Máy chủ (không gắn với người dùng)' : e.user ? `<b>${escH(e.user)}</b>${e.email ? ' · ' + escH(e.email) : ''}` : '<i>Chưa chọn người chấm</i>'}</p>
${e.exam ? `<p><b>Bài kiểm tra:</b> ${escH(e.exam)}</p>` : ''}
<p><b>Nơi xảy ra:</b> ${e.source === 'server' ? 'Máy chủ · ' + escH(e.url) : escH(e.screen || e.url || 'Không rõ')}</p>
<p><b>Thời gian:</b> ${new Date(e.at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>${e.ua ? `<p><b>Thiết bị:</b> ${escH(e.ua)}</p>` : ''}${e.version ? `<p><b>Phiên bản app:</b> ${escH(e.version)}</p>` : ''}
${e.stack ? `<pre style="background:#fbf2f4;padding:10px;border-radius:8px;font-size:12px;white-space:pre-wrap">${escH(e.stack)}</pre>` : ''}
<p style="color:#8a7079;font-size:12px">Lỗi web tự khắc phục được không gửi email (chỉ ghi đếm). Cùng một lỗi chỉ báo 1 lần mỗi ngày, tối đa 10 thư lỗi/ngày. Tổng hợp đầy đủ có trong báo cáo 8:00 sáng.</p></div></div>`).catch(() => false);
  return { emailed: ok };
}

// ===== Cơ sở dữ liệu dùng chung (Upstash Redis) + đăng nhập =====
import { redis, setRedisForTest, flushUsage } from './_redis.js';
export { redis, setRedisForTest };
export const normEmail = e => String(e || '').trim().toLowerCase();
export const isAdminEmail = e => !!e && normEmail(e) === normEmail(adminEmail());
// Người dùng đang đăng nhập (từ header Authorization: Bearer <token>), null nếu chưa/hết hạn hoặc đã bị xoá khỏi nhân sự
export async function currentUser(req) {
  const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!tok || tok.length < 20) return null;
  const email = await redis().get('sess:' + hash(tok));
  if (!email) return null;
  if (isAdminEmail(email)) return { email, name: (await redis().hget('staff', email))?.name || 'Quản trị', role: 'admin' };
  const st = await redis().hget('staff', email);
  return st ? { email, name: st.name, role: 'staff' } : null;
}

// ===== Chặn gọi ồ ạt (bộ nhớ trong máy chủ, không tốn lượt kho) =====
const _hits = new Map();
export function limited(req, res, name, perMin) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const k = name + '|' + ip, now = Date.now();
  const h = (_hits.get(k) || []).filter(t => now - t < 60000); h.push(now); _hits.set(k, h);
  if (_hits.size > 5000) _hits.clear();
  if (h.length <= perMin) return false;
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('Retry-After', '30');
  res.status(429).json({ error: 'Thao tác quá nhanh, vui lòng thử lại sau ít giây', throttled: true });
  return true;
}
