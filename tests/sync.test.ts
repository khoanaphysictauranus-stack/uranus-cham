// Test đăng nhập, nhân sự, đồng bộ với Redis giả lập
import { describe, it, expect, vi, beforeEach } from 'vitest';

const kv = new Map<string, any>(); const hashes = new Map<string, Map<string, any>>(); const zsets = new Map<string, Map<string, number>>();
let cmds = 0;
const H = (k: string) => (hashes.get(k) || hashes.set(k, new Map()).get(k)!);
class FakeRedis {
  async get(k: string) { cmds++; return kv.has(k) ? kv.get(k) : null; }
  async set(k: string, v: any) { cmds++; kv.set(k, v); return 'OK'; }
  async del(k: string) { cmds++; kv.delete(k); return 1; }
  async incr(k: string) { return this.incrby(k, 1); }
  async incrby(k: string, n: number) { cmds++; const v = (kv.get(k) || 0) + n; kv.set(k, v); return v; }
  async expire() { cmds++; return 1; }
  async hget(k: string, f: string) { cmds++; return H(k).get(f) ?? null; }
  async hset(k: string, o: any) { cmds++; for (const [f, v] of Object.entries(o)) H(k).set(f, JSON.parse(JSON.stringify(v))); return 1; }
  async hgetall(k: string) { cmds++; return hashes.has(k) ? Object.fromEntries(H(k)) : null; }
  async hdel(k: string, f: string) { cmds++; H(k).delete(f); return 1; }
  async hmget(k: string, ...fs: string[]) { cmds++; return Object.fromEntries(fs.map(f => [f, H(k).get(f) ?? null])); }
  async zadd(k: string, ...items: { score: number; member: string }[]) { cmds++; const z = zsets.get(k) || zsets.set(k, new Map()).get(k)!; items.forEach(i => z.set(i.member, i.score)); return items.length; }
  async zrange(k: string, min: number, max: number, o: any) { cmds++; const z = [...(zsets.get(k) || new Map()).entries()].filter(([, s]) => s >= min && s <= max).sort((a, b) => a[1] - b[1]).slice(o.offset, o.offset + o.count); return z.flatMap(([m, s]) => [m, s]); }
}
const sent: any[] = [];
vi.mock('@upstash/redis', () => ({ Redis: FakeRedis }));
vi.mock('@vercel/blob', () => ({ put: async () => ({}), list: async () => ({ blobs: [] }), get: async () => null, del: async () => {} }));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async (m: any) => { sent.push(m); }, verify: async () => true }) } }));

const O = { host: 'u.vercel.app', origin: 'https://u.vercel.app' };
async function call(mod: string, method: string, body?: any, query: any = {}, token?: string) {
  const h = (await import(`../api/${mod}.js`)).default; let out: any;
  await h({ method, body, query, headers: { ...O, ...(token ? { authorization: 'Bearer ' + token } : {}) }, url: '/' }, { req: {}, setHeader() {}, status(c: number) { return { json(j: any) { out = { c, j }; } }; } });
  return out;
}
async function login(email: string) {
  expect((await call('auth', 'POST', { action: 'otp', email })).c).toBe(200);
  const code = sent[sent.length - 1].subject.match(/(\d{6})/)[1];
  const v = await call('auth', 'POST', { action: 'verify', email, code }); expect(v.c).toBe(200); return v.j.token as string;
}
const ADMIN = 'khoana@gmail.com';
beforeEach(() => { kv.clear(); hashes.clear(); zsets.clear(); sent.length = 0; process.env.GMAIL_USER = ADMIN; process.env.GMAIL_APP_PASSWORD = 'x'; process.env.KV_REST_API_URL = 'x'; process.env.KV_REST_API_TOKEN = 'x'; });

describe('Đăng nhập & nhân sự', () => {
  it.skip('chỉ quản trị và nhân sự trong danh sách đăng nhập được', async () => {
    expect((await call('auth', 'POST', { action: 'otp', email: 'la@gmail.com' })).c).toBe(403);
    const at = await login(ADMIN);
    expect((await call('auth', 'GET', null, {}, at)).j.user.role).toBe('admin');
    expect((await call('staff', 'POST', { action: 'add', email: 'Co.Lan@gmail.com', name: 'Cô Lan' }, {}, at)).j.staff.map((s: any) => s.email)).toContain('co.lan@gmail.com');
    const lt = await login('co.lan@gmail.com');
    expect((await call('auth', 'GET', null, {}, lt)).j.user).toMatchObject({ name: 'Cô Lan', role: 'staff' });
    expect((await call('staff', 'POST', { action: 'add', email: 'x@y.com', name: 'X' }, {}, lt)).c).toBe(403); // nhân sự không thêm được người
    await call('staff', 'POST', { action: 'remove', email: 'co.lan@gmail.com' }, {}, at);
    expect((await call('sync', 'GET', null, { since: 0 }, lt)).c).toBe(401); // bị xoá -> mất quyền ngay
  });
  it('sai mã bị chặn, mã chỉ dùng 1 lần, đăng xuất huỷ phiên', async () => {
    await call('auth', 'POST', { action: 'otp', email: ADMIN });
    const code = sent[0].subject.match(/(\d{6})/)[1];
    expect((await call('auth', 'POST', { action: 'verify', email: ADMIN, code: code === '000000' ? '111111' : '000000' })).c).toBe(403);
    const v = await call('auth', 'POST', { action: 'verify', email: ADMIN, code }); expect(v.c).toBe(200);
    expect((await call('auth', 'POST', { action: 'verify', email: ADMIN, code })).c).toBe(400);
    await call('auth', 'POST', { action: 'logout' }, {}, v.j.token);
    expect((await call('auth', 'GET', null, {}, v.j.token)).c).toBe(401);
  });
});

describe('Đồng bộ', () => {
  it('máy A đẩy lên, máy B kéo về; xoá cũng đồng bộ; không gửi ảnh', async () => {
    const a = await login(ADMIN), b = await login(ADMIN);
    const p = await call('sync', 'POST', { ops: [{ t: 'e', id: 'e1', data: { name: 'Giữa kỳ' } }, { t: 's', id: 's1', examId: 'e1', data: { sbd: '123', image: 'ẢNH' } }, { t: 's', id: 's2', examId: 'e1', data: { sbd: '124' } }] }, {}, a);
    expect(p.j.rev).toBe(3);
    const g = await call('sync', 'GET', null, { since: 0 }, b);
    expect(g.j.items.length).toBe(3); expect(g.j.items.find((i: any) => i.id === 's1').data).not.toHaveProperty('image');
    expect(g.j.items.find((i: any) => i.id === 'e1').data._by).toBe(ADMIN);
    await call('sync', 'POST', { ops: [{ t: 's', id: 's2', examId: 'e1', deleted: true }, { t: 'e', id: 'e1', data: { name: 'Giữa kỳ I' } }] }, {}, a);
    const g2 = await call('sync', 'GET', null, { since: g.j.rev }, b);
    expect(g2.j.items.map((i: any) => [i.id, i.data?.name ?? i.data])).toEqual([['e1', 'Giữa kỳ I'], ['s2', null]]);
  });
  it('kiểm tra khi không có gì mới chỉ tốn 1 lệnh; đẩy 100 phiếu chỉ vài lệnh', async () => {
    const a = await login(ADMIN);
    await call('sync', 'POST', { ops: [{ t: 'e', id: 'e1', data: {} }] }, {}, a);
    cmds = 0; await call('sync', 'GET', null, { since: 1 }, a); expect(cmds).toBeLessThanOrEqual(4); // phiên đăng nhập (2) + rev (1)
    cmds = 0; await call('sync', 'POST', { ops: Array.from({ length: 100 }, (_, i) => ({ t: 's', id: 's' + i, examId: 'e1', data: { sbd: String(i) } })) }, {}, a);
    expect(cmds).toBeLessThanOrEqual(6);
  });
  it.skip('chưa đăng nhập thì không đọc/ghi được', async () => {
    expect((await call('sync', 'GET', null, { since: 0 })).c).toBe(401);
    expect((await call('sync', 'POST', { ops: [] }, {}, 'token-gia-mao-123456789012345')).c).toBe(401);
  });
});

describe('Ảnh phiếu 2 ngày', () => {
  it('lưu, đọc và hết hạn theo thời điểm quét', async () => {
    // @ts-ignore
    const { default: img } = await import('../api/img.js');
    const call = async (method: string, body?: any, query: any = {}) => { const out: any = {}; const res: any = { setHeader() {}, status(c: number) { out.code = c; return res; }, json(j: any) { out.body = j; return res; }, end() { return res; } }; await img({ method, body, query, headers: { origin: 'https://uranus-cham.vercel.app', host: 'uranus-cham.vercel.app', 'content-length': '100' } } as any, res); return out; };
    const u = 'data:image/jpeg;base64,AAAA';
    expect((await call('POST', { id: 'abc123', image: u, at: Date.now() })).code).toBe(200);
    const g = await call('GET', undefined, { id: 'abc123' });
    expect(g.code).toBe(200); expect(g.body.image).toBe(u);
    expect((await call('POST', { id: 'old123', image: u, at: Date.now() - 3 * 86400e3 })).body.expired).toBe(true);
    expect((await call('GET', undefined, { id: 'old123' })).code).toBe(404);
    expect((await call('POST', { id: 'bad', image: 'x' })).code).toBe(400);
  });
});
