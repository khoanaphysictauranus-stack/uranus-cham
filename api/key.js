// POST   {exam}                 -> tạo mã mới  {code, token, v}
// PUT    {code, token, exam}    -> cập nhật Key (chỉ người tạo) {v}
// GET    ?code=XXXXXX           -> {v, exam, at}
// DELETE {code, token}          -> ngừng chia sẻ, xoá mã và kết quả (chỉ người tạo)
import { normCode, validCode, newCode, newToken, hash, latestKey, writeKey, cleanExam, send, sameOrigin, tooBig, deleteCode } from './_lib.js';
import { list } from '@vercel/blob';

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const code = normCode(req.query.code);
      if (!validCode(code)) return send(res, 400, { error: 'Mã không hợp lệ' });
      const doc = await latestKey(code);
      if (!doc) return send(res, 404, { error: 'Không tìm thấy mã này' });
      return send(res, 200, { code, v: doc.v, exam: doc.exam, at: doc.at });
    }
    if (req.method !== 'GET' && !sameOrigin(req)) return send(res, 403, { error: 'Yêu cầu không hợp lệ' });
    if (tooBig(req, 64000)) return send(res, 413, { error: 'Dữ liệu quá lớn' });
    if (req.method === 'DELETE') {
      const code = normCode(req.body?.code);
      const cur = validCode(code) && await latestKey(code);
      if (!cur) return send(res, 404, { error: 'Không tìm thấy mã này' });
      if (cur.tokenHash !== hash(req.body?.token)) return send(res, 403, { error: 'Chỉ người tạo mã mới xoá được' });
      return send(res, 200, { deleted: await deleteCode(code) });
    }
    if (req.method === 'POST') {
      const exam = cleanExam(req.body?.exam);
      let code = '';
      for (let i = 0; i < 6; i++) { const c = newCode(); const { blobs } = await list({ prefix: `keys/${c}/`, limit: 1 }); if (!blobs.length) { code = c; break; } }
      if (!code) return send(res, 503, { error: 'Thử lại sau' });
      const token = newToken();
      await writeKey(code, { v: 1, exam, tokenHash: hash(token), at: Date.now() });
      return send(res, 200, { code, token, v: 1 });
    }
    if (req.method === 'PUT') {
      const code = normCode(req.body?.code);
      if (!validCode(code)) return send(res, 400, { error: 'Mã không hợp lệ' });
      const cur = await latestKey(code);
      if (!cur) return send(res, 404, { error: 'Không tìm thấy mã này' });
      if (cur.tokenHash !== hash(req.body?.token)) return send(res, 403, { error: 'Chỉ người tạo mã mới cập nhật được' });
      const exam = cleanExam(req.body?.exam);
      const v = cur.v + 1;
      await writeKey(code, { v, exam, tokenHash: cur.tokenHash, at: Date.now() });
      return send(res, 200, { v });
    }
    return send(res, 405, { error: 'Phương thức không hỗ trợ' });
  } catch (e) { return send(res, 500, { error: String(e?.message || e) }); }
}
