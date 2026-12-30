import { loadBitmap } from './ui';
// Ảnh phiếu: giữ 2 ngày, đưa lên kho để máy nào cũng xem được
import { scans, type Scan } from './db';
import { apiFetch, outbox, NetError } from './net';
export const KEEP_MS = 2 * 24 * 3600 * 1000;
const b2u = (b: Blob) => new Promise<string>(r => { const f = new FileReader(); f.onload = () => r(f.result as string); f.readAsDataURL(b); });
const u2b = async (u: string) => (await fetch(u)).blob();

// Nén lại cho nhẹ (rộng 1000px, JPEG 0.6) trước khi gửi
async function shrink(b: Blob, maxW: number, q: number): Promise<string> {
  const bmp = await loadBitmap(b); if (!bmp) throw new Error('Ảnh phiếu hỏng, bỏ qua'); const k = Math.min(1, maxW / bmp.width);
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', q);
}
export async function uploadImage(id: string) {
  const s = await scans.get(id); if (!s?.image || Date.now() - s.createdAt > KEEP_MS) return;
  const body = { id, at: s.createdAt, image: await shrink(s.image, 1000, 0.6), nameImage: s.nameImage ? await shrink(s.nameImage, 900, 0.7) : undefined };
  await apiFetch('api/img', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { retries: 1, timeout: 30000 });
}
outbox.on('img', id => uploadImage(id));
export function queueImage(id: string) {
  uploadImage(id).catch(err => { if (err instanceof NetError && err.retryable) outbox.add('img', id); });
}
// Lấy ảnh: có trên máy thì dùng, không thì tải từ kho (trong 2 ngày) rồi giữ lại trên máy
export async function ensureImage(s: Scan): Promise<Scan> {
  if (s.image || Date.now() - s.createdAt > KEEP_MS) return s;
  try {
    const j = await apiFetch('api/img?id=' + encodeURIComponent(s.id), {}, { retries: 0, timeout: 20000 });
    const cur = (await scans.get(s.id)) || s;
    const n: Scan = { ...cur, image: await u2b(j.image), nameImage: j.nameImage ? await u2b(j.nameImage) : cur.nameImage };
    await scans.put(n, true); return n;
  } catch { return s; }
}
// Xoá ảnh quá 2 ngày trên máy (điểm và đáp án vẫn giữ)
export async function pruneImages(list: Scan[]) {
  for (const s of list) if ((s.image || s.nameImage) && Date.now() - s.createdAt > KEEP_MS) await scans.put({ ...s, image: undefined, nameImage: undefined }, true);
}
export { b2u };
