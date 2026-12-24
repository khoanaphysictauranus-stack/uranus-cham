// Chuyển dữ liệu cũ từ Vercel Blob sang Redis (chạy 1 lần; gọi lại không làm gì).
import { list, get } from '@vercel/blob';
import { put } from './_store.js';
import { redis } from './_redis.js';
import { send , limited } from './_lib.js';
export const config = { maxDuration: 60 };
export default async function handler(req, res) {
  if (limited(req, res, 'migrate', 5)) return;
  try {
    const r = redis();
    if (await r.get('migrated:blob')) return send(res, 200, { done: true, note: 'Đã chuyển trước đó' });
    let cursor, n = 0, skipped = 0;
    do {
      const page = await list({ cursor, limit: 1000 });
      for (const b of page.blobs) {
        if (/^(health|daily|mail|errmail)\//.test(b.pathname)) { skipped++; continue; } // bộ đếm tạm, không cần chuyển
        const f = await get(b.pathname, { access: 'private', useCache: false }); if (!f) continue;
        await put(b.pathname, await new Response(f.stream).text()); n++;
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    await r.set('migrated:blob', JSON.stringify({ n, at: Date.now() }));
    return send(res, 200, { done: true, moved: n, skipped });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
