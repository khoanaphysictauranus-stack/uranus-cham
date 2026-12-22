// Dọn kho mỗi ngày (Vercel Cron): xoá mã không được dùng quá 90 ngày, cùng kết quả của mã đó.
import { list } from '@vercel/blob';
import { deleteCode, send } from './_lib.js';
const DAYS = 90;

export default async function handler(req, res) {
  try {
    const secret = process.env.CRON_SECRET;
    const isCron = /vercel-cron/i.test(req.headers['user-agent'] || '');
    if (secret ? req.headers.authorization !== `Bearer ${secret}` : !isCron) return send(res, 401, { error: 'Không có quyền' });
    const last = {};
    let cursor;
    do {
      const r = await list({ cursor, limit: 1000 });
      for (const b of r.blobs) { const [top, code] = b.pathname.split('/'); if (top !== 'keys' && top !== 'results') continue; const t = new Date(b.uploadedAt).getTime(); if (code && (!last[code] || t > last[code])) last[code] = t; }
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    const cut = Date.now() - DAYS * 864e5, removed = [];
    const { del } = await import('@vercel/blob');
    for (const pre of ['errors/', 'errmail/', 'mail/', 'daily/', 'health/']) { let c2, old = []; do { const r = await list({ prefix: pre, cursor: c2, limit: 1000 }); old.push(...r.blobs.filter(b => new Date(b.uploadedAt).getTime() < Date.now() - 30 * 864e5)); c2 = r.hasMore ? r.cursor : undefined; } while (c2); if (old.length) await del(old.map(b => b.url)); }
    for (const [code, t] of Object.entries(last)) if (t < cut) { await deleteCode(code); removed.push(code); }
    return send(res, 200, { checked: Object.keys(last).length, removed });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
