// Tiện ích chung cho API mã Key (Vercel Blob). File bắt đầu bằng "_" không thành endpoint.
import { put, list, get, del } from '@vercel/blob';
export { del };
import crypto from 'node:crypto';

export const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // bỏ chữ dễ nhầm: I L O 0 1
export const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export const validCode = c => /^[A-HJKMNP-Z2-9]{6}$/.test(c);
export const newCode = () => Array.from(crypto.randomBytes(6), b => ALPHA[b % ALPHA.length]).join('');
export const newToken = () => crypto.randomBytes(18).toString('base64url');
export const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');

// Kho riêng tư (private): đọc qua SDK, không qua bộ nhớ đệm
export async function readJson(pathname) { const r = await get(pathname, { access: 'private', useCache: false }); if (!r) throw new Error('Không đọc được dữ liệu'); return new Response(r.stream).json(); }
export const PUT_OPTS = { access: 'private', addRandomSuffix: false, contentType: 'application/json' };

// Mỗi lần cập nhật ghi 1 file mới keys/CODE/v000N.json (tránh bộ nhớ đệm CDN), đọc bản có số lớn nhất
export async function latestKey(code) {
  const { blobs } = await list({ prefix: `keys/${code}/` });
  if (!blobs.length) return null;
  blobs.sort((a, b) => a.pathname.localeCompare(b.pathname));
  return readJson(blobs[blobs.length - 1].pathname);
}
export async function writeKey(code, doc) {
  await put(`keys/${code}/v${String(doc.v).padStart(4, '0')}.json`, JSON.stringify(doc), PUT_OPTS);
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
export function send(res, status, obj) { res.setHeader('Cache-Control', 'no-store'); res.status(status).json(obj); }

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
