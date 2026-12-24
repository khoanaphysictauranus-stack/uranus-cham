// Chống tái diễn: báo cáo sáng báo nhầm, kho trên máy bị trình duyệt đóng
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
vi.mock('@vercel/blob', () => ({ list: async () => ({ blobs: [] }), put: async () => ({}), del: async () => {}, get: async () => null }));
// @ts-ignore
import { BASE, runOne, checkList } from '../api/_health.js';
import { readFileSync } from 'fs';

describe('Báo cáo sáng không báo nhầm', () => {
  it('luôn kiểm tra tên miền chính, không lấy địa chỉ từ yêu cầu', () => {
    expect(BASE).toBe('https://uranus-cham.vercel.app');
    const src = readFileSync('api/_health.js', 'utf8') + readFileSync('api/daily-report.js', 'utf8');
    expect(src).not.toMatch(/headers\[['"](x-forwarded-host|host)['"]\]/);
    expect(checkList().length).toBeGreaterThanOrEqual(5);
  });
  it('lỗi thoáng qua → ⚠ (thử lại được), lỗi thật → ❌ sau 3 lần', async () => {
    let n = 0;
    const flaky = await runOne('x', async () => { if (n++ === 0) throw new Error('mạng chập'); }, { gap: 0 });
    expect(flaky.status).toBe('warn');
    let m = 0;
    const dead = await runOne('y', async () => { m++; throw new Error('hỏng'); }, { gap: 0 });
    expect(dead.status).toBe('fail'); expect(m).toBe(3);
    expect((await runOne('z', async () => {}, { gap: 0 })).status).toBe('ok');
  });
});

describe('Kho trên máy tự hồi phục', () => {
  it('trình duyệt đóng kết nối → lần sau tự mở lại, không lỗi', async () => {
    const db = await import('../src/db');
    await db.exams.put({ id: 'a1', name: 'Bài 1', numQuestions: 40, totalScore: 10, keys: {}, createdAt: 1 } as any, true);
    // giả lập trình duyệt tự đóng kết nối app đang giữ (lỗi "The database connection is closing")
    (await db._dbForTest()).close();
    expect((await db.exams.all()).length).toBe(1);
    db._resetDbForTest();
    expect((await db.exams.get('a1'))?.name).toBe('Bài 1');
  });
});
