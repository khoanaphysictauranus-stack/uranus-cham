// npx tsx tools/accuracy.ts <thư mục ảnh>  — báo độ chính xác + số câu bị gắn cờ
import fs from 'node:fs'; import path from 'node:path'; import jpeg from 'jpeg-js'; import { processFrame } from '../src/omr/core';
const t = JSON.parse(fs.readFileSync(new URL('../src/templates/uranus-a5-v1.json', import.meta.url), 'utf8'));
const dir = process.argv[2] || 'tests/fixtures';
let tot = 0, ok = 0, silentWrong = 0, sheets = 0, fail = 0, idOk = 0, ms = 0;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.expected.json'))) {
  const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const img = jpeg.decode(fs.readFileSync(path.join(dir, f.replace('.expected.json', '.jpg'))), { maxMemoryUsageInMB: 1024 });
  const r: any = processFrame(t, img.data, img.width, img.height, false); sheets++;
  if (r.error) { fail++; console.log(f, r.error); continue; }
  ms += r.ms; if (r.sbd === e.sbd && r.code === e.code) idOk++; else console.log(f, 'SBD/mã', r.sbd, r.code, 'cần', e.sbd, e.code);
  e.answers.forEach((a: string, i: number) => { tot++; if (a === r.answers[i]) ok++; else { if (!r.flags[i].length) silentWrong++; console.log(f, 'câu', i + 1, 'cần', a || '-', 'đọc', r.answers[i] || '-', r.flags[i].join()); } });
}
console.log(`Phiếu: ${sheets}, không đọc được: ${fail}, SBD+mã đúng: ${idOk}, câu đúng ${ok}/${tot}, sai mà KHÔNG gắn cờ: ${silentWrong}, TB ${Math.round(ms / (sheets - fail))} ms`);
