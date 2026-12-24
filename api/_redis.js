// Kết nối Upstash Redis dùng chung + đếm số lượt dùng (ước tính hạn mức 500.000 lượt/tháng)
import { Redis } from '@upstash/redis';
let _redis, _raw, pending = 0;
export const FREE_CMDS = 500000, FREE_MB = 256;
export const month = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 7);
function wrap(r) {
  return new Proxy(r, { get(t, k) { const v = t[k]; return typeof v === 'function' ? (...a) => { pending++; return v.apply(t, a); } : v; } });
}
export function redis() {
  if (_redis) return _redis;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Chưa kết nối cơ sở dữ liệu (Upstash Redis)');
  _raw = new Redis({ url, token });
  return (_redis = wrap(_raw));
}
export const setRedisForTest = r => { _raw = r; _redis = wrap(r); pending = 0; };
// Ghi số lượt của lần gọi này vào bộ đếm tháng (1 lượt thêm). Không chặn phản hồi.
export function flushUsage() {
  if (!_raw || !pending) return; const n = pending + 1; pending = 0;
  _raw.incrby('usage:' + month(), n).catch(() => {});
}
export async function usage() {
  const r = redis();
  const [cmds, keys] = await Promise.all([r.get('usage:' + month()), r.dbsize()]);
  return { cmds: Number(cmds) || 0, keys: Number(keys) || 0 };
}
