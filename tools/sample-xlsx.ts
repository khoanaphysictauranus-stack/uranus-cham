// Tạo file Excel mẫu để xem định dạng: npx tsx tools/sample-xlsx.ts out.xlsx
import fs from 'node:fs';
import { buildExcel } from '../src/export';
import { grade } from '../src/grading';
const k1 = Array.from({ length: 40 }, (_, i) => 'ABCD'[i % 4]);
const e: any = { id: 'e', name: 'Kiểm tra 15 phút – Vật lý 10', className: '10A1', numQuestions: 40, totalScore: 10, keys: { '101': k1 }, createdAt: 0 };
const names = ['Nguyễn Văn An', 'Trần Thị Bình', '', 'Lê Hoàng Cường', 'Phạm Minh Đức', 'Võ Thu Hà', '', 'Đặng Quốc Huy', 'Bùi Lan Hương', 'Hồ Gia Khang', 'Ngô Bảo Ngọc', 'Dương Tuấn Phong'];
const scans: any[] = names.map((nm, s) => ({ id: 's' + s, examId: 'e', no: s + 1, sbd: s === 6 ? '' : String(100100 + s), code: '101', name: nm, answers: k1.map((a, i) => (i * 7 + s * 5) % 9 < s % 6 ? (i % 11 === 0 ? '*' : 'B') : (i % 17 === s ? '' : a)), flags: [], warnings: [], createdAt: s }));
const g = scans.map(sc => grade(e, sc, scans));
const { buf } = buildExcel(e, g);
fs.writeFileSync(process.argv[2] || 'sample.xlsx', Buffer.from(buf));
console.log('ok');
