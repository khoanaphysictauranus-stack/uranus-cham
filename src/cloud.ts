// Sao lưu bảng điểm lên kho riêng tư (theo email người chấm) và khôi phục bằng mã gửi về email
import { exams, scans, graders, uid, type Exam, type Scan } from './db';
import { apiFetch } from './net';

const post = (body: any, timeout = 30000) => apiFetch('api/backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { timeout });

export async function saveBackup(examId: string) {
  const e = await exams.get(examId); const gr = graders.get(e?.grader);
  if (!e || !gr) return;
  const list = (await scans.byExam(examId)).map(({ image, nameImage, ...s }) => s);
  const { share, ...rest } = e; // giữ mã Key (cả mã bí mật của người tạo) để máy mới gom kết quả tiếp được
  await post({ action: 'save', email: gr.email, name: gr.name, exam: { ...rest, share }, scans: list }, 45000);
  await exams.put({ ...(await exams.get(examId))!, backupAt: Date.now() });
}
export const requestCode = (email: string) => post({ action: 'otp', email });
export async function fetchBackups(email: string, code: string) {
  const j = await post({ action: 'list', email, code });
  return (j.backups || []) as { name: string; at: number; exam: Exam; scans: Scan[] }[];
}
export async function importBackups(items: { name: string; exam: Exam; scans: Scan[] }[], email: string) {
  let nE = 0, nS = 0;
  // thêm người chấm vào danh sách nếu chưa có
  const gl = graders.all(); let g = gl.find(x => x.email.toLowerCase() === email.toLowerCase());
  if (!g) { g = { id: uid(), name: items[0]?.name || email, email }; graders.save([...gl, g]); }
  for (const it of items) {
    const local = await exams.get(it.exam.id);
    await exams.put({ ...(local || {}), ...it.exam, grader: g.id }); nE++;
    for (const s of it.scans) { const old = await scans.get(s.id); await scans.put({ ...s, image: old?.image, nameImage: old?.nameImage }); nS++; }
  }
  return { exams: nE, scans: nS };
}
