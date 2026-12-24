// Ảnh phiếu đã quét: lưu 2 ngày rồi tự xoá (Redis EX). Mọi máy xem được.
// POST {id, image, nameImage} (dataURL JPEG đã nén) | GET ?id= | DELETE ?id=
import { send, sameOrigin, tooBig, redis , limited } from './_lib.js';
export const TTL = 2 * 24 * 3600;
const okId = id => typeof id === 'string' && /^[a-z0-9]{6,24}$/i.test(id);
const okImg = u => typeof u === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(u);

export default async function handler(req, res) {
  if (limited(req, res, 'img', 120)) return;
  try {
    const r = redis();
    if (req.method === 'GET') {
      const id = String(req.query?.id || ''); if (!okId(id)) return send(res, 400, { error: 'Mã ảnh không hợp lệ' });
      const v = await r.get('img:' + id);
      if (!v) return send(res, 404, { error: 'Ảnh đã quá 2 ngày hoặc chưa được tải lên' });
      res.setHeader('Cache-Control', 'private, max-age=3600');
      return send(res, 200, typeof v === 'string' ? JSON.parse(v) : v);
    }
    if (!sameOrigin(req) || tooBig(req, 900000)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
    if (req.method === 'DELETE') { const id = String(req.query?.id || ''); if (okId(id)) await r.del('img:' + id); return send(res, 200, { ok: true }); }
    if (req.method !== 'POST') return send(res, 405, { error: 'Phương thức không hỗ trợ' });
    const b = req.body || {};
    if (!okId(b.id) || !okImg(b.image) || (b.nameImage && !okImg(b.nameImage))) return send(res, 400, { error: 'Dữ liệu ảnh không hợp lệ' });
    const at = Number(b.at) || Date.now(), left = Math.round(TTL - (Date.now() - at) / 1000);
    if (left <= 60) return send(res, 200, { ok: true, expired: true });
    await r.set('img:' + b.id, JSON.stringify({ image: b.image, nameImage: b.nameImage || null, at }), { ex: left });
    return send(res, 200, { ok: true });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
