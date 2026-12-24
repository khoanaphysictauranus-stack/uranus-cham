// POST {code, device, sender, scans[]}  -> giáo viên khác gửi kết quả (không có ảnh)
// GET  ?code=&token=                     -> người tạo gom kết quả: [{device, sender, at, scans}]
import { normCode, validCode, hash, latestKey, readJson, send, PUT_OPTS, sameOrigin, tooBig , limited } from './_lib.js';
import { put, list } from './_store.js';

const clean = s => ({
  id: String(s.id || '').slice(0, 40), sbd: String(s.sbd || '').replace(/[^0-9?]/g, '').slice(0, 10),
  code: String(s.code || '').slice(0, 8), name: String(s.name || '').slice(0, 80), no: +s.no || 0,
  answers: (s.answers || []).slice(0, 40).map(a => /^[ABCD*]$/.test(a) ? a : ''),
  flags: (s.flags || []).slice(0, 40).map(f => (Array.isArray(f) ? f : []).filter(x => ['double', 'blank', 'unsure'].includes(x))),
  warnings: (s.warnings || []).slice(0, 10).map(w => String(w).slice(0, 80)), edited: !!s.edited, createdAt: +s.createdAt || Date.now(),
});

export default async function handler(req, res) {
  if (limited(req, res, 'results', 60)) return;
  try {
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
      if (tooBig(req, 400000)) return send(res, 413, { error: 'Dữ liệu quá lớn' });
      const code = normCode(req.body?.code), device = String(req.body?.device || '').replace(/[^a-z0-9]/gi, '').slice(0, 24);
      if (!validCode(code) || !device) return send(res, 400, { error: 'Thiếu mã hoặc thiết bị' });
      if (!(await latestKey(code))) return send(res, 404, { error: 'Không tìm thấy mã này' });
      const scans = (req.body?.scans || []).slice(0, 500).map(clean);
      const doc = { device, sender: String(req.body?.sender || '').slice(0, 60), at: Date.now(), scans };
      await put(`results/${code}/${device}.json`, JSON.stringify(doc), { ...PUT_OPTS, allowOverwrite: true }); // mỗi người 1 file, ghi đè bản mới
      return send(res, 200, { ok: true, count: scans.length });
    }
    if (req.method === 'GET') {
      const code = normCode(req.query.code);
      if (!validCode(code)) return send(res, 400, { error: 'Mã không hợp lệ' });
      const cur = await latestKey(code);
      if (!cur) return send(res, 404, { error: 'Không tìm thấy mã này' });
      if (cur.tokenHash !== hash(req.query.token)) return send(res, 403, { error: 'Chỉ người tạo mã mới gom được kết quả' });
      const { blobs } = await list({ prefix: `results/${code}/` });
      const latest = {};
      for (const b of blobs) { const dev = b.pathname.split('/')[2].replace(/\.json$/, ''); if (!latest[dev] || b.pathname > latest[dev].pathname) latest[dev] = b; }
      const out = await Promise.all(Object.values(latest).map(b => readJson(b.pathname)));
      return send(res, 200, { senders: out });
    }
    return send(res, 405, { error: 'Phương thức không hỗ trợ' });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
