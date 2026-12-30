import { loadBitmap } from '../ui';
// Giao tiếp với Worker nhận diện
import OmrWorker from './worker?worker';
import tpl from '../templates/uranus-a5-v1.json';
import type { Corners6, Template } from './core';
export const template = tpl as unknown as Template;
const w = new OmrWorker(); let seq = 0; const pending = new Map<number, (v: any) => void>();
w.onmessage = e => { const f = pending.get(e.data.id); if (f) { pending.delete(e.data.id); f(e.data); } };
function call(msg: any, transfer: Transferable[] = []) { const id = ++seq; return new Promise<any>(r => { pending.set(id, r); w.postMessage({ ...msg, id }, transfer); }); }
export const detect = (img: ImageData) => call({ type: 'detect', data: img.data, w: img.width, h: img.height }, [img.data.buffer]) as Promise<{ corners: Corners6 | null; candidates: [number, number][] }>;
export interface ReadOut { error?: string; result?: any; image?: Blob; nameImage?: Blob; canvas?: HTMLCanvasElement }
export async function read(img: ImageData): Promise<ReadOut> {
  const r = await call({ type: 'read', data: img.data, w: img.width, h: img.height }, [img.data.buffer]);
  if (r.error) return { error: r.error };
  const c = document.createElement('canvas'); c.width = r.w; c.height = r.h;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.rgba), r.w, r.h), 0, 0);
  const image = await new Promise<Blob>(res => c.toBlob(b => res(b!), 'image/jpeg', 0.8));
  const s = r.w / template.width, [x0, y0, x1, y1] = template.nameBox.map(v => v * s);
  const nc = document.createElement('canvas'); nc.width = x1 - x0; nc.height = y1 - y0;
  nc.getContext('2d')!.drawImage(c, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
  const nameImage = await new Promise<Blob>(res => nc.toBlob(b => res(b!), 'image/jpeg', 0.8));
  return { result: r.result, image, nameImage, canvas: c };
}
// Đọc từ file ảnh (chọn trong thư viện)
export async function fileToImageData(f: Blob, maxSide = 2400): Promise<ImageData> {
  const bmp = await loadBitmap(f); if (!bmp) throw new Error('Không đọc được ảnh này, thử chọn ảnh khác');
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(bmp, 0, 0, c.width, c.height);
  return x.getImageData(0, 0, c.width, c.height);
}
