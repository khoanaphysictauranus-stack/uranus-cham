import fs from 'node:fs'; import jpeg from 'jpeg-js'; import { processFrame } from '../src/omr/core';
const t = JSON.parse(fs.readFileSync('src/templates/uranus-a5-v1.json', 'utf8'));
for (const f of process.argv.slice(2)) { const img = jpeg.decode(fs.readFileSync(f), { maxMemoryUsageInMB: 1024 });
  const r: any = processFrame(t, img.data, img.width, img.height, false);
  const e = JSON.parse(fs.readFileSync(f.replace('.jpg', '.expected.json'), 'utf8'));
  console.log(f.split('/').pop(), 'SBD="' + r.sbd + '"', 'mã', r.code, 'cảnh báo:', r.digitIssues.join('; ') || 'không', '| đáp án đúng', r.answers.filter((a: string, i: number) => a === e.answers[i]).length + '/40'); }
