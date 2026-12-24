// Tạo file sao lưu toàn bộ dữ liệu chung (cùng định dạng với "Xuất file sao lưu" trên web)
import { redis } from './_redis.js';
export async function buildBackup() {
  const r = redis();
  const ex = (await r.hgetall('exams')) || {};
  const exams = Object.values(ex).filter(e => e && !e._deleted).map(e => { const { _by, _at, ...rest } = e; return rest; });
  const scans = [];
  for (const e of exams) {
    const h = (await r.hgetall('scans:' + e.id)) || {};
    for (const s of Object.values(h)) if (s && !s._deleted) { const { _by, _at, ...rest } = s; scans.push(rest); }
  }
  const staff = Object.entries((await r.hgetall('staff')) || {}).map(([email, v]) => ({ email, name: v?.name || email }));
  const json = JSON.stringify({ app: 'uranus-omr', v: 1, exams, scans, staff, at: Date.now() });
  return { json, exams: exams.length, scans: scans.length, staff: staff.length };
}
