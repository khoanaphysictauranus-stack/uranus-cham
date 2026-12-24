// Test máy chủ (api/*) với kho lưu trữ và Gmail giả lập — chạy trước mỗi lần đưa bản mới lên
import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';

const store = new Map<string, { body: string; at: number }>();
const sent: any[] = [];
const ops = { list: 0, put: 0, get: 0 };
vi.mock('@vercel/blob', () => ({
  put: async (p: string, body: string, o: any) => { ops.put++; if (store.has(p) && !o?.allowOverwrite) throw new Error('blob đã tồn tại'); store.set(p, { body, at: Date.now() }); return { pathname: p }; },
  list: async ({ prefix = '', limit }: any) => { ops.list++; let b = [...store.keys()].filter(k => k.startsWith(prefix)).sort().map(pathname => ({ pathname, url: 'u:' + pathname, uploadedAt: new Date(store.get(pathname)!.at).toISOString() })); if (limit) b = b.slice(0, limit); return { blobs: b, hasMore: false }; },
  get: async (p: string) => (ops.get++, 0) || store.has(p) ? { stream: new Blob([store.get(p)!.body]).stream() } : null,
  del: async (urls: string[]) => { for (const u of urls) store.delete(u.slice(2)); },
}));
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async (m: any) => { sent.push(m); }, verify: async () => true }) } }));

const H = { host: 'uranus.vercel.app', origin: 'https://uranus.vercel.app', 'user-agent': 'test' };
async function call(mod: string, method: string, body?: any, query: any = {}, headers: any = H) {
  const h = (await import(`../api/${mod}.js`)).default; let out: any;
  await h({ method, body, query, headers, url: '/' }, { req: {}, setHeader() {}, status(c: number) { return { json(j: any) { out = { c, j }; } }; } });
  return out;
}
const exam = { name: 'Thử', numQuestions: 40, totalScore: 10, keys: { '101': Array(40).fill('A') } };
beforeEach(() => { store.clear(); sent.length = 0; ops.list = ops.put = ops.get = 0; process.env.GMAIL_USER = 'u@gmail.com'; process.env.GMAIL_APP_PASSWORD = 'x'; });

describe('Mã Key', () => {
  it('tạo, đọc, cập nhật, chặn người lạ, ngừng chia sẻ', async () => {
    const c = await call('key', 'POST', { exam }); expect(c.c).toBe(200); expect(c.j.code).toMatch(/^[A-Z2-9]{6}$/);
    const g = await call('key', 'GET', null, { code: c.j.code }); expect(g.j.v).toBe(1); expect(g.j).not.toHaveProperty('tokenHash');
    expect((await call('key', 'PUT', { code: c.j.code, token: 'sai', exam })).c).toBe(403);
    expect((await call('key', 'PUT', { code: c.j.code, token: c.j.token, exam })).j.v).toBe(2);
    expect((await call('key', 'DELETE', { code: c.j.code, token: c.j.token })).c).toBe(200);
    expect((await call('key', 'GET', null, { code: c.j.code })).c).toBe(404);
  });
  it('chặn trang lạ và dữ liệu quá lớn', async () => {
    expect((await call('key', 'POST', { exam }, {}, { ...H, origin: 'https://evil.com' })).c).toBe(403);
    expect((await call('key', 'POST', { exam: { ...exam, name: 'x'.repeat(70000) } })).c).toBe(413);
  });
});
describe('Gom kết quả', () => {
  it('chỉ người tạo gom được, lấy bản mới nhất mỗi người', async () => {
    const c = await call('key', 'POST', { exam });
    await call('results', 'POST', { code: c.j.code, device: 'a', sender: 'Lan', scans: [{ id: '1' }] });
    await new Promise(r => setTimeout(r, 3));
    await call('results', 'POST', { code: c.j.code, device: 'a', sender: 'Lan', scans: [{ id: '1' }, { id: '2' }] });
    expect((await call('results', 'GET', null, { code: c.j.code, token: 'x' })).c).toBe(403);
    const g = await call('results', 'GET', null, { code: c.j.code, token: c.j.token });
    expect(g.j.senders.map((s: any) => s.scans.length)).toEqual([2]);
  });
});
describe('Email báo cáo', () => {
  const xlsx = Buffer.concat([Buffer.from('PK'), Buffer.alloc(200)]).toString('base64');
  it('gửi đúng người, đính kèm Excel, chặn file lạ và email sai', async () => {
    const r = await call('send-report', 'POST', { to: 'co.lan@gmail.com', grader: 'Lan', exam: { name: '<b>X</b>' }, summary: { n: 3 }, file: { base64: xlsx } });
    expect(r.c).toBe(200); expect(sent[0].to).toBe('co.lan@gmail.com'); expect(sent[0].html).not.toContain('<b>X</b>');
    expect((await call('send-report', 'POST', { to: 'a@b.com', file: { base64: Buffer.from('MZ' + 'x'.repeat(200)).toString('base64') } })).c).toBe(400);
    expect((await call('send-report', 'POST', { to: 'abc', file: { base64: xlsx } })).c).toBe(400);
  });
});
describe('Báo lỗi', () => {
  it('lọc trùng trong ngày, tối đa 10 thư, ghi rõ người dùng', async () => {
    const ips = (i: number) => ({ ...H, 'x-forwarded-for': '1.1.1.' + i });
    expect((await call('report-error', 'POST', { message: 'Lỗi A 1', blocking: true, user: 'Cô Lan', screen: 'Màn hình quét bài' }, {}, ips(1))).j.emailed).toBe(true);
    expect((await call('report-error', 'POST', { message: 'Lỗi A 2' }, {}, ips(2))).j.repeat).toBe(true);
    expect(sent[0].subject).toContain('Cô Lan'); expect(sent[0].html).toContain('Màn hình quét bài');
    for (let i = 0; i < 12; i++) await call('report-error', 'POST', { message: 'Khác ' + 'abcdefghijkl'[i], blocking: true }, {}, ips(10 + i));
    expect(sent.length).toBe(10);
  });
  it('lỗi tự khắc phục được: chỉ email khi lặp lại 3 lần', async () => {
    const m = { message: 'Failed to execute transaction: The database connection is closing.' };
    for (let i = 1; i <= 2; i++) expect((await call('report-error', 'POST', m, {}, { ...H, 'x-forwarded-for': '2.2.2.' + i })).j.emailed).toBe(false);
    expect(sent.length).toBe(0);
    expect((await call('report-error', 'POST', m, {}, { ...H, 'x-forwarded-for': '2.2.2.3' })).j.emailed).toBe(true);
    expect(sent[0].html).toContain('Lặp lại 3 lần');
  });
  it('chặn gửi ồ ạt từ cùng một IP', async () => {
    const hh = { ...H, 'x-forwarded-for': '9.9.9.9' };
    let last: any; for (let i = 0; i < 7; i++) last = await call('report-error', 'POST', { message: 'spam ' + 'abcdefg'[i] }, {}, hh);
    expect(last.c).toBe(429);
  });
});
describe('Báo cáo sáng & dọn kho', () => {
  it('gửi 1 lần/ngày, mục kiểm tra đều chạy', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (u: any) => { if (!String(u).startsWith('https://uranus-cham.vercel.app/')) throw new Error('sai địa chỉ ' + u); return { ok: !String(u).includes('ZZZZZZ'), status: String(u).includes('ZZZZZZ') ? 404 : 200, text: async () => 'Uranus Scan', json: async () => ({ rev: 1, items: [] }) }; }) as any;
    try {
      const d = await call('daily-report', 'GET', null, {}); expect(d.j.mailed).toBe(true); expect(d.j.checks.every((c: string) => c.startsWith('ok'))).toBe(true);
      expect((await call('daily-report', 'GET', null, {})).j.skipped).toBeTruthy();
    } finally { globalThis.fetch = realFetch; }
  });
  it('chỉ Vercel Cron gọi được dọn kho', async () => {
    expect((await call('cleanup', 'GET', null, {}, { 'user-agent': 'curl' })).c).toBe(401);
    expect((await call('cleanup', 'GET', null, {}, { 'user-agent': 'vercel-cron/1.0' })).c).toBe(200);
  });
});

describe('Tiết kiệm hạn mức kho', () => {
  it('đọc mã Key, nhập mã, kiểm tra cập nhật: không tốn lượt "tìm"', async () => {
    const c = await call('key', 'POST', { exam });
    ops.list = 0;
    for (let i = 0; i < 20; i++) await call('key', 'GET', null, { code: c.j.code });
    expect(ops.list).toBe(0);
  });
  it('báo lỗi trùng không tốn lượt ghi', async () => {
    await call('report-error', 'POST', { message: 'Lỗi Z', blocking: true }, {}, { ...H, 'x-forwarded-for': '5.5.5.1' });
    ops.put = 0; ops.list = 0;
    for (let i = 0; i < 4; i++) await call('report-error', 'POST', { message: 'Lỗi Z' }, {}, { ...H, 'x-forwarded-for': '5.5.5.' + (2 + i) });
    expect(ops.put + ops.list).toBe(0);
  });
});

