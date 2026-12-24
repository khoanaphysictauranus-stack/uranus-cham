// Đồng bộ dữ liệu dùng chung của trung tâm.
// GET  ?since=N  -> {rev, items:[{t:'e'|'s', id, examId?, data|null}], more}
// POST {ops:[{t:'e'|'s', id, examId?, data?, deleted?}]} -> {rev}
// Lưu: hash 'exams' (id -> bài), hash 'scans:<examId>' (id -> phiếu, không có ảnh), zset 'changes' (thành viên -> số phiên bản)
import { send, sameOrigin, tooBig, redis, currentUser , limited } from './_lib.js';
const PAGE = 1500;
const okId = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(s);

export default async function handler(req, res) {
  if (limited(req, res, 'sync', 120)) return;
  try {
    const me = (await currentUser(req)) || { email: '', name: '', role: 'admin' };
    const r = redis();
    if (req.method === 'GET') {
      const since = Math.max(0, parseInt(req.query.since) || 0);
      const rev = (await r.get('rev')) || 0;
      if (rev <= since) return send(res, 200, { rev, items: [] }); // 1 lệnh khi không có gì mới
      const mem = await r.zrange('changes', since + 1, rev, { byScore: true, withScores: true, offset: 0, count: PAGE });
      const pairs = []; for (let i = 0; i < mem.length; i += 2) pairs.push([String(mem[i]), Number(mem[i + 1])]);
      const examIds = [], scanBy = {};
      for (const [m] of pairs) { const [t, a, b] = m.split(':'); if (t === 'e') examIds.push(a); else if (t === 's') (scanBy[a] ||= []).push(b); }
      const items = [];
      if (examIds.length) { const vals = await r.hmget('exams', ...examIds); examIds.forEach(id => { const v = vals?.[id]; items.push({ t: 'e', id, data: v && !v._deleted ? v : null }); }); }
      for (const [examId, ids] of Object.entries(scanBy)) { const vals = await r.hmget('scans:' + examId, ...ids); ids.forEach(id => { const v = vals?.[id]; items.push({ t: 's', id, examId, data: v && !v._deleted ? v : null }); }); }
      const more = pairs.length >= PAGE;
      return send(res, 200, { rev: more ? pairs[pairs.length - 1][1] : rev, items, more });
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Phương thức không hỗ trợ' });
    if (!sameOrigin(req) || tooBig(req, 3_500_000)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
    const ops = (req.body?.ops || []).filter(o => o && (o.t === 'e' ? okId(o.id) : o.t === 's' && okId(o.id) && okId(o.examId))).slice(0, 1000);
    if (!ops.length) return send(res, 200, { rev: (await r.get('rev')) || 0 });
    const end = await r.incrby('rev', ops.length); let rev = end - ops.length;
    const now = Date.now(), byHash = {}, z = [];
    for (const o of ops) {
      rev++;
      const data = o.deleted ? { _deleted: true, _by: me.email, _at: now } : { ...(o.data || {}), id: o.id, _by: me.email, _at: now };
      if (o.t === 's') { delete data.image; delete data.nameImage; data.examId = o.examId; }
      const key = o.t === 'e' ? 'exams' : 'scans:' + o.examId;
      (byHash[key] ||= {})[o.id] = data;
      z.push({ score: rev, member: o.t === 'e' ? `e:${o.id}` : `s:${o.examId}:${o.id}` });
    }
    for (const [key, fields] of Object.entries(byHash)) await r.hset(key, fields);
    await r.zadd('changes', ...z);
    return send(res, 200, { rev: end });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
