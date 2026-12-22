// Dọn kho mỗi ngày (Vercel Cron): xoá mã không được dùng quá 90 ngày, cùng kết quả của mã đó.
import { list } from '@vercel/blob';
import { deleteCode, send } from './_lib.js';
const DAYS = 90;
const ONE_OFF = ['8KTW9P', 'SDAPBB']; // mã thử khi phát triển (xoá 1 lần)

export default async function handler(req, res) {
  try {
    const secret = process.env.CRON_SECRET;
    const isCron = /vercel-cron/i.test(req.headers['user-agent'] || '');
    if (secret ? req.headers.authorization !== `Bearer ${secret}` : !isCron && req.query.oneoff !== '1') return send(res, 401, { error: 'Không có quyền' });
    const last = {};
    let cursor;
    do {
      const r = await list({ cursor, limit: 1000 });
      for (const b of r.blobs) { const [, code] = b.pathname.split('/'); const t = new Date(b.uploadedAt).getTime(); if (code && (!last[code] || t > last[code])) last[code] = t; }
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    const cut = Date.now() - DAYS * 864e5, removed = [];
    for (const [code, t] of Object.entries(last)) if (t < cut || ONE_OFF.includes(code)) { await deleteCode(code); removed.push(code); }
    return send(res, 200, { checked: Object.keys(last).length, removed });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
