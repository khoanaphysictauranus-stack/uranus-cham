// Danh sách nhân sự dùng chung. GET: mọi người đã đăng nhập. POST: chỉ quản trị.
// POST {action:'add', email, name} | {action:'remove', email} | {action:'bulk', list:[{email,name}]}
import { send, sameOrigin, tooBig, redis, normEmail, currentUser, adminEmail, isAdminEmail , limited } from './_lib.js';
const okEmail = e => /^[^\s@<>,;]{1,64}@[^\s@<>,;]{1,190}\.[a-z]{2,}$/i.test(e);

export default async function handler(req, res) {
  if (limited(req, res, 'staff', 60)) return;
  try {
    const me = (await currentUser(req)) || { email: '', name: '', role: 'admin' };
    const r = redis();
    const listAll = async () => {
      const h = (await r.hgetall('staff')) || {};
      const out = Object.entries(h).map(([email, v]) => ({ email, name: v?.name || email, role: isAdminEmail(email) ? 'admin' : 'staff' }));
      if (!out.some(x => isAdminEmail(x.email))) out.unshift({ email: normEmail(adminEmail()), name: 'Quản trị', role: 'admin' });
      return out.sort((a, b) => (a.role === 'admin' ? -1 : b.role === 'admin' ? 1 : a.name.localeCompare(b.name, 'vi')));
    };
    if (req.method === 'GET') return send(res, 200, { staff: await listAll(), me });
    if (req.method !== 'POST') return send(res, 405, { error: 'Phương thức không hỗ trợ' });
    if (!sameOrigin(req) || tooBig(req, 50000)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
    const b = req.body || {};
    // Mỗi người tự sửa được tên của mình; còn lại chỉ quản trị
    if (b.action === 'rename-self' && me.email) { const name = String(b.name || '').trim().slice(0, 60); if (!name) return send(res, 400, { error: 'Thiếu tên' }); await r.hset('staff', { [me.email]: { name } }); return send(res, 200, { staff: await listAll() }); }
    if (me.role !== 'admin') return send(res, 403, { error: 'Chỉ quản trị được thêm hoặc xoá nhân sự' });
    if (b.action === 'add' || b.action === 'bulk') {
      const items = (b.action === 'add' ? [b] : (b.list || []).slice(0, 200)).map(x => ({ email: normEmail(x.email), name: String(x.name || '').trim().slice(0, 60) })).filter(x => okEmail(x.email) && x.name);
      if (!items.length) return send(res, 400, { error: 'Email hoặc tên không hợp lệ' });
      await r.hset('staff', Object.fromEntries(items.map(x => [x.email, { name: x.name }])));
      return send(res, 200, { staff: await listAll() });
    }
    if (b.action === 'remove') {
      const email = normEmail(b.email);
      if (isAdminEmail(email)) return send(res, 400, { error: 'Không xoá được tài khoản quản trị' });
      await r.hdel('staff', email);
      return send(res, 200, { staff: await listAll() });
    }
    return send(res, 400, { error: 'Thao tác không hợp lệ' });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
