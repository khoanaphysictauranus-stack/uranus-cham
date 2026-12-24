// Kho file JSON nhỏ trên Upstash Redis — thay cho Vercel Blob (hạn mức 2.000 lượt/tháng).
// Giữ đúng cách gọi put/list/get/del như @vercel/blob để các API khác không phải đổi.
// Mỗi file: key "f:<đường dẫn>" = {b: nội dung, t: thời điểm ghi}; danh mục: zset "files" (điểm = thời điểm ghi).
import { redis } from './_redis.js';

const K = p => 'f:' + p;
export async function put(pathname, body, _opts = {}) {
  const r = redis(), t = Date.now();
  await r.set(K(pathname), JSON.stringify({ b: String(body), t }));
  await r.zadd('files', { score: t, member: pathname });
  return { pathname, url: pathname, uploadedAt: new Date(t) };
}
export async function getText(pathname) {
  const v = await redis().get(K(pathname)); if (v == null) return null;
  const o = typeof v === 'string' ? JSON.parse(v) : v;
  return typeof o.b === 'string' ? o.b : JSON.stringify(o.b);
}
export async function get(pathname, _opts) {
  const s = await getText(pathname); if (s == null) return null;
  return { stream: new Blob([s]).stream() };
}
export async function list({ prefix = '', cursor, limit = 1000 } = {}) {
  const all = await redis().zrange('files', 0, -1, { withScores: true });
  const items = [];
  for (let i = 0; i < all.length; i += 2) if (String(all[i]).startsWith(prefix)) items.push({ pathname: String(all[i]), url: String(all[i]), uploadedAt: new Date(Number(all[i + 1])), size: 0 });
  const start = Number(cursor) || 0, page = items.slice(start, start + limit);
  return { blobs: page, hasMore: start + limit < items.length, cursor: start + limit < items.length ? String(start + limit) : undefined };
}
export async function del(urls) {
  const arr = (Array.isArray(urls) ? urls : [urls]).filter(Boolean); if (!arr.length) return;
  const r = redis();
  await r.del(...arr.map(K));
  await r.zrem('files', ...arr);
}
