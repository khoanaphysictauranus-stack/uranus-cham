// Kho dữ liệu trên Redis (thay Vercel Blob), sao lưu, đếm lượt, chặn gọi ồ ạt
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@upstash/redis', async () => ({ Redis: (await import('./fakeRedis')).FakeRedis }));
import { st, resetFake } from './fakeRedis';
process.env.KV_REST_API_URL = 'https://x'; process.env.KV_REST_API_TOKEN = 't';
// @ts-ignore
import { put, list, getText, del } from '../api/_store.js';
// @ts-ignore
import { flushUsage, usage, redis } from '../api/_redis.js';
// @ts-ignore
import { buildBackup } from '../api/_backup.js';
// @ts-ignore
import { limited } from '../api/_lib.js';
beforeEach(() => resetFake());

describe('Kho trên Redis', () => {
  it('ghi, đọc, liệt kê theo thư mục, xoá', async () => {
    await put('keys/ABC/latest.json', '{"a":1}'); await put('results/ABC/d1.json', '{"b":2}'); await put('results/ABC/d2.json', '{"b":3}');
    expect(JSON.parse(await getText('keys/ABC/latest.json'))).toEqual({ a: 1 });
    expect((await list({ prefix: 'results/ABC/' })).blobs.map((b: any) => b.pathname).sort()).toEqual(['results/ABC/d1.json', 'results/ABC/d2.json']);
    await del((await list({ prefix: 'results/' })).blobs.map((b: any) => b.url));
    expect((await list({ prefix: 'results/' })).blobs.length).toBe(0);
    expect(await getText('results/ABC/d1.json')).toBeNull();
  });
  it('đếm lượt dùng trong tháng', async () => {
    const r = redis(); await r.get('x'); await r.get('y'); flushUsage();
    await new Promise(r => setTimeout(r, 0));
    expect((await usage()).cmds).toBeGreaterThanOrEqual(3);
  });
  it('sao lưu đủ bài, phiếu, nhân sự; bỏ mục đã xoá', async () => {
    const r = redis();
    await r.hset('exams', { e1: { id: 'e1', name: 'A', _by: 'x' }, e2: { id: 'e2', _deleted: true } });
    await r.hset('scans:e1', { s1: { id: 's1', examId: 'e1', sbd: '1' }, s2: { id: 's2', _deleted: true } });
    await r.hset('staff', { 'a@b.c': { name: 'Cô A' } });
    const b = await buildBackup(); const j = JSON.parse(b.json);
    expect([b.exams, b.scans, b.staff]).toEqual([1, 1, 1]); expect(j.app).toBe('uranus-omr'); expect(j.exams[0]._by).toBeUndefined();
  });
});
describe('Chặn gọi ồ ạt', () => {
  it('quá số lần/phút thì trả 429', () => {
    let code = 0; const res: any = { setHeader() {}, status(c: number) { code = c; return { json() {} }; } };
    const req: any = { headers: { 'x-forwarded-for': '7.7.7.7' } };
    for (let i = 0; i < 5; i++) expect(limited(req, res, 't', 5)).toBe(false);
    expect(limited(req, res, 't', 5)).toBe(true); expect(code).toBe(429);
  });
});
