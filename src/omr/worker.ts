import { detectMarkers, maxChannel, redChannel, processFrame, Template } from './core';
import tpl from '../templates/uranus-a5-v1.json';
const t = tpl as unknown as Template;
self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  try {
    if (m.type === 'detect') {
      const g = maxChannel(m.data, m.w, m.h);
      const r = detectMarkers(g);
      (self as any).postMessage({ id: m.id, type: 'detect', corners: r.corners, candidates: r.candidates });
    } else if (m.type === 'read') {
      const r: any = processFrame(t, m.data, m.w, m.h, true);
      if (r.error) { (self as any).postMessage({ id: m.id, type: 'read', error: r.error }); return; }
      const { warped, warpedRGBA, ...rest } = r;
      (self as any).postMessage({ id: m.id, type: 'read', result: rest, rgba: warpedRGBA, w: warped.w, h: warped.h }, [warpedRGBA.buffer]);
    }
  } catch (err: any) { (self as any).postMessage({ id: m.id, type: m.type, error: String(err?.message || err) }); }
};
