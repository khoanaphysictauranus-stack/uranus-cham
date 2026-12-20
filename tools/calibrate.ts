// Tính độ đậm nền của từng bubble trên phiếu trắng (chữ số xám in sẵn) và ghi vào template
import fs from 'node:fs'; import jpeg from 'jpeg-js';
import { redChannel, measureAll, readSheet, darknessExport, Template } from '../src/omr/core';
const tp = 'src/templates/uranus-a5-v1.json';
const t: Template = JSON.parse(fs.readFileSync(tp, 'utf8'));
t.blocks.forEach(b => delete b.base);
const img = jpeg.decode(fs.readFileSync('tests/fixtures/blank_form.jpg'));
const full = redChannel(img.data, img.width, img.height);
const m = t.markers;
const r = readSheet(t, full, { TL: m.TL, TR: m.TR, MR: m.MR, BR: m.BR, BL: m.BL, ML: m.ML });
if ('error' in r) throw new Error(r.error);
const raw = measureAll(t, darknessExport(r.warped), r.warped.w);
t.blocks.forEach((b, i) => b.base = raw[i].map(row => row.map(v => +v.toFixed(3))));
fs.writeFileSync(tp, JSON.stringify(t));
const f = raw.flat(2);
console.log('base max', Math.max(...f).toFixed(3), 'mean', (f.reduce((a, b) => a + b, 0) / f.length).toFixed(3));
