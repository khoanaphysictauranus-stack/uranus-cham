// Các mục kiểm tra sức khoẻ web. Mỗi mục lỗi được thử lại 2 lần (cách nhau vài giây) trước khi kết luận.
import { list, put, del } from '@vercel/blob';
import nodemailer from 'nodemailer';
import { readJson, PUT_OPTS } from './_lib.js';

// LUÔN là tên miền chính. Không lấy từ header của yêu cầu: địa chỉ bản deploy riêng bị Vercel khoá đăng nhập.
export const BASE = 'https://uranus-cham.vercel.app';
export const RETRY_GAP_MS = 8000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function checkList(base = BASE) {
  return [
    ['Trang chủ', async () => { const r = await fetch(base + '/', { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); const h = await r.text(); if (!h.includes('Uranus')) throw new Error('Nội dung trang không đúng'); }],
    ['Tệp ứng dụng (icon, manifest)', async () => { for (const p of ['/manifest.webmanifest', '/icon-192.png', '/logo-mark.png']) { const r = await fetch(base + p, { cache: 'no-store' }); if (!r.ok) throw new Error(p + ' HTTP ' + r.status); } }],
    ['Máy chủ mã Key', async () => { const r = await fetch(base + '/api/key?code=ZZZZZZ', { cache: 'no-store' }); if (r.status !== 404) throw new Error('Trả về HTTP ' + r.status + ' (mong đợi 404)'); }],
    ['Đồng bộ dữ liệu', async () => { const r = await fetch(base + '/api/sync?since=999999999', { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); if (typeof j.rev !== 'number') throw new Error('Trả về sai dạng'); }],
    ['Kho lưu trữ (ghi/đọc/xoá)', async () => { const p = `health/${Date.now()}.json`; await put(p, '{"ok":1}', PUT_OPTS); const j = await readJson(p); if (!j.ok) throw new Error('Đọc lại sai'); const b = (await list({ prefix: p })).blobs; if (b.length) await del(b.map(x => x.url)); }],
    ['Gmail gửi đi', async () => { if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) throw new Error('Chưa cài GMAIL_USER / GMAIL_APP_PASSWORD'); await nodemailer.createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } }).verify(); }],
  ];
}

// status: ok (lần đầu đạt) | warn (lỗi rồi thử lại thì đạt) | fail (cả 3 lần đều lỗi)
export async function runOne(name, fn, { tries = 3, gap = RETRY_GAP_MS } = {}) {
  let note = '';
  for (let i = 0; i < tries; i++) {
    const t = Date.now();
    try { await fn(); return { name, status: i ? 'warn' : 'ok', ms: Date.now() - t, note: i ? `Lần đầu lỗi (${note}), thử lại lần ${i + 1} thì được` : '' }; }
    catch (e) { note = String(e?.message || e).slice(0, 160); if (i < tries - 1) await sleep(gap); }
  }
  return { name, status: 'fail', ms: 0, note };
}
export async function runChecks(opts) { return Promise.all(checkList().map(([n, f]) => runOne(n, f, opts))); }
