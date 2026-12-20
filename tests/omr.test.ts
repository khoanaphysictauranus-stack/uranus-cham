// Test nhận diện: mỗi ảnh tests/fixtures/*.jpg có file *.expected.json đi kèm
// { sbd, code, answers: ['A'|'B'|'C'|'D'|''|'*'] }  — thầy/cô thêm ảnh thật vào đây theo cùng định dạng.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs'; import path from 'node:path'; import jpeg from 'jpeg-js';
import { processFrame, Template } from '../src/omr/core';
const t: Template = JSON.parse(fs.readFileSync('src/templates/uranus-a5-v1.json', 'utf8'));
const dir = 'tests/fixtures';
const cases = fs.readdirSync(dir).filter(f => f.endsWith('.expected.json'));
let totalQ = 0, okQ = 0;
describe('Nhận diện phiếu', () => {
  for (const f of cases) {
    it(f.replace('.expected.json', ''), () => {
      const exp = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      const imgPath = path.join(dir, f.replace('.expected.json', '.jpg'));
      const img = jpeg.decode(fs.readFileSync(imgPath), { maxMemoryUsageInMB: 1024 });
      const r: any = processFrame(t, img.data, img.width, img.height, false);
      expect(r.error, r.error).toBeUndefined();
      // Câu đọc sai nhưng đã gắn cờ (giáo viên sẽ xem lại) được chấp nhận; sai mà KHÔNG gắn cờ là lỗi.
      const wrong = exp.answers.map((a: string, i: number) => a === r.answers[i] || r.flags[i].length ? null : `câu ${i + 1}: cần "${a}" đọc "${r.answers[i]}"`).filter(Boolean);
      totalQ += 40; okQ += 40 - wrong.length;
      expect({ sbd: r.sbd, code: r.code, wrong }).toEqual({ sbd: exp.sbd, code: exp.code, wrong: [] });
      expect(r.ms).toBeLessThan(1500);
    });
  }
  // Ảnh thật: thiếu 2 ô định vị phía trên, nhiều chấm bút bi đậm -> KHÔNG được ghép nhầm khung từ các chấm tô
  it('không nhận nhầm chấm tô là ô định vị', () => {
    const img = jpeg.decode(fs.readFileSync('tests/negative_user_bubbles_as_markers.jpg'));
    const r: any = processFrame(t, img.data, img.width, img.height, false);
    expect(r.error).toBeDefined();
  });
  it('tổng hợp', () => { console.log(`Đúng ${okQ}/${totalQ} câu`); });
});
