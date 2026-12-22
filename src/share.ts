// Chia sẻ Key bằng mã ngắn + gom kết quả (cần mạng). Máy chủ: /api/key, /api/results
import { exams, scans, uid, type Exam, type Scan } from './db';
import { apiFetch, NetError } from './net';

const API = 'api/';
export const deviceId = () => { try { let d = localStorage.getItem('device-id'); if (!d) { d = uid().replace(/[^a-z0-9]/gi, ''); localStorage.setItem('device-id', d); } return d; } catch { return 'dev' + Date.now(); } };
export const senderName = (v?: string) => { try { if (v !== undefined) localStorage.setItem('sender-name', v); return localStorage.getItem('sender-name') || ''; } catch { return v || ''; } };
export const normCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
export const shareLink = (code: string) => `${location.origin}${location.pathname}#/join/${code}`;

const examPayload = (e: Exam) => ({ name: e.name, className: e.className, numQuestions: e.numQuestions, totalScore: e.totalScore, useCode: e.useCode !== false, keys: e.keys });

async function call(method: string, path: string, body?: any) {
  if (!navigator.onLine) throw new NetError('Cần có mạng để dùng mã Key', true);
  return apiFetch(API + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
}

// Người tạo: tạo mã (hoặc trả về mã đã có)
export async function createShare(e: Exam): Promise<Exam> {
  if (e.share?.role === 'owner') return e;
  const j = await call('POST', 'key', { exam: examPayload(e) });
  const fresh = { ...(await exams.get(e.id))!, share: { code: j.code, token: j.token, role: 'owner' as const, v: j.v } };
  await exams.put(fresh); return fresh;
}
// Người tạo: đẩy Key mới lên sau khi sửa (gọi sau mỗi lần lưu Key / đổi cấu hình)
export async function syncShare(id: string) {
  const e = await exams.get(id); if (!e?.share || e.share.role !== 'owner') return;
  try {
    const j = await call('PUT', 'key', { code: e.share.code, token: e.share.token, exam: examPayload(e) });
    await exams.put({ ...(await exams.get(id))!, share: { ...e.share, v: j.v, pending: false } });
  } catch { await exams.put({ ...(await exams.get(id))!, share: { ...e.share, pending: true } }); }
}
// Người tạo: ngừng chia sẻ (xoá mã và kết quả trên máy chủ)
export async function stopShare(e: Exam) {
  await call('DELETE', 'key', { code: e.share!.code, token: e.share!.token });
  const fresh = (await exams.get(e.id))!; delete fresh.share; await exams.put(fresh);
}
// Người nhận: nhập mã -> tạo bài (hoặc mở bài đã nhập trước đó)
export async function joinByCode(raw: string): Promise<Exam> {
  const code = normCode(raw);
  if (code.length !== 6) throw new Error('Mã gồm 6 ký tự');
  const all = await exams.all();
  const had = all.find(x => x.share?.code === code);
  if (had) return had;
  const j = await call('GET', 'key?code=' + code);
  const e: Exam = { id: uid(), createdAt: Date.now(), ...j.exam, share: { code, role: 'member', v: j.v } };
  await exams.put(e); return e;
}
// Người nhận: kiểm tra Key có bản mới không
export async function checkUpdate(e: Exam): Promise<{ v: number; exam: any } | null> {
  if (e.share?.role !== 'member' || !navigator.onLine) return null;
  const k = 'chk-' + e.share.code; try { if (Date.now() - +(localStorage.getItem(k) || 0) < 3600e3) return null; localStorage.setItem(k, String(Date.now())); } catch { }
  try { const j = await call('GET', 'key?code=' + e.share.code); return j.v > e.share.v ? j : null; } catch { return null; }
}
export async function applyUpdate(e: Exam, j: { v: number; exam: any }) {
  const fresh = (await exams.get(e.id))!;
  await exams.put({ ...fresh, ...j.exam, id: fresh.id, createdAt: fresh.createdAt, share: { ...fresh.share!, v: j.v } });
}
// Người nhận: gửi kết quả (không gửi ảnh)
export async function sendResults(e: Exam) {
  const list = await scans.byExam(e.id);
  const payload = list.filter(s => !s.from).map(s => ({ id: s.id, sbd: s.sbd, code: s.code, name: s.name, no: s.no, answers: s.answers, flags: s.flags, warnings: s.warnings, edited: s.edited, createdAt: s.createdAt }));
  const j = await call('POST', 'results', { code: e.share!.code, device: deviceId(), sender: senderName(), scans: payload });
  await exams.put({ ...(await exams.get(e.id))!, share: { ...e.share!, sentAt: Date.now(), sentCount: j.count } });
  return j.count as number;
}
// Người tạo: gom kết quả từ các giáo viên khác vào bài của mình
export async function gatherResults(e: Exam) {
  const j = await call('GET', `results?code=${e.share!.code}&token=${encodeURIComponent(e.share!.token!)}`);
  const mine = deviceId();
  const existing = await scans.byExam(e.id);
  let added = 0, updated = 0, teachers = 0;
  for (const s of j.senders as any[]) {
    if (s.device === mine || !s.scans.length) continue;
    teachers++;
    const from = s.sender || 'Giáo viên khác';
    const keep = new Set<string>();
    for (const r of s.scans) {
      const id = `ext-${s.device}-${r.id}`; keep.add(id);
      const prev = existing.find(x => x.id === id);
      const sc: Scan = { ...r, id, examId: e.id, from, dbl: prev?.dbl, image: undefined, nameImage: undefined };
      await scans.put(sc); prev ? updated++ : added++;
    }
    // bài người kia đã xoá thì xoá theo
    for (const x of existing) if (x.id.startsWith(`ext-${s.device}-`) && !keep.has(x.id)) await scans.del(x.id);
  }
  return { added, updated, teachers };
}
