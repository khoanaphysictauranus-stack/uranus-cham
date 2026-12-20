import fs from 'node:fs'; import jpeg from 'jpeg-js'; import { processFrame, maxChannel, detectMarkers } from '../src/omr/core';
const t = JSON.parse(fs.readFileSync('src/templates/uranus-a5-v1.json', 'utf8'));
for (const f of process.argv.slice(2)) {
  const img = jpeg.decode(fs.readFileSync(f), { maxMemoryUsageInMB: 1024 });
  const r: any = processFrame(t, img.data, img.width, img.height, false);
  console.log(f.split('/').pop(), r.error ? 'LỖI: ' + r.error : `SBD=${r.sbd || '(trống)'} mã=${r.code} đáp án: ${r.answers.map((a: string, i: number) => (i + 1) + (a || '-')).join(' ')}`);
  if (!r.error) console.log('  góc:', Object.entries(r.corners).map(([k, p]: any) => k + '(' + p.map((v: number) => Math.round(v)).join(',') + ')').join(' '));
}
