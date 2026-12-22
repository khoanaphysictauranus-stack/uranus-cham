// IndexedDB tối giản: exams, scans
export interface Exam {
  id: string; name: string; numQuestions: number; totalScore: number;
  keys: Record<string, string[]>;   // mã đề -> đáp án
  className?: string; teacher?: string; note?: string; noteSig?: string; useCode?: boolean; /* mặc định: dùng mã đề */
  grader?: string; /* id người chấm */
  sentMailAt?: number;
  backupAt?: number;
  share?: { code: string; token?: string; role: 'owner' | 'member'; v: number; pending?: boolean; sentAt?: number; sentCount?: number }; createdAt: number;
}
export interface Scan {
  id: string; examId: string; sbd: string; code: string; answers: string[];
  flags: string[][]; warnings: string[]; image?: Blob; nameImage?: Blob;
  edited?: boolean; createdAt: number;
  dbl?: Record<number, string>;
  no?: number;      // thứ tự quét trong bài kiểm tra
  name?: string;    // họ tên (giáo viên gõ, không bắt buộc)
  from?: string;    // bài gom từ giáo viên khác (tên người gửi) // câu tô nhiều ô -> các ô đã tô, VD {5:'AC'}
}
let dbp: Promise<IDBDatabase> | null = null;
function db() {
  return dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('uranus-omr', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('exams', { keyPath: 'id' });
      const s = d.createObjectStore('scans', { keyPath: 'id' });
      s.createIndex('examId', 'examId');
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
function req<T>(r: IDBRequest<T>) { return new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function store(name: string, mode: IDBTransactionMode = 'readonly') { return (await db()).transaction(name, mode).objectStore(name); }
// Nhân sự chấm bài (tên + email), lưu trên máy
export interface Grader { id: string; name: string; email: string }
export const graders = {
  all(): Grader[] { try { return JSON.parse(localStorage.getItem('graders') || '[]'); } catch { return []; } },
  save(list: Grader[]) { try { localStorage.setItem('graders', JSON.stringify(list)); } catch { } },
  get(id?: string) { return id ? graders.all().find(g => g.id === id) : undefined; },
};
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const exams = {
  all: async () => (await req((await store('exams')).getAll()) as Exam[]).sort((a, b) => b.createdAt - a.createdAt),
  get: async (id: string) => req((await store('exams')).get(id)) as Promise<Exam | undefined>,
  put: async (e: Exam) => req((await store('exams', 'readwrite')).put(e)),
  del: async (id: string) => {
    for (const s of await scans.byExam(id)) await scans.del(s.id);
    return req((await store('exams', 'readwrite')).delete(id));
  },
};
export const scans = {
  byExam: async (examId: string) => req((await store('scans')).index('examId').getAll(examId)) as Promise<Scan[]>,
  get: async (id: string) => req((await store('scans')).get(id)) as Promise<Scan | undefined>,
  put: async (s: Scan) => req((await store('scans', 'readwrite')).put(s)),
  del: async (id: string) => req((await store('scans', 'readwrite')).delete(id)),
};

// Sao lưu / khôi phục (ảnh chuyển sang base64)
const b2u = (b: Blob) => new Promise<string>(r => { const f = new FileReader(); f.onload = () => r(f.result as string); f.readAsDataURL(b); });
const u2b = async (u: string) => (await fetch(u)).blob();
// Lưu file: trên iPhone/iPad (nhất là khi đã cài ra màn hình chính) mở bảng Chia sẻ để lưu vào Tệp/Zalo,
// vì tải file kiểu thường trong app đã cài dễ kẹt ở màn hình xem trước không có nút quay lại.
export async function saveFile(blob: Blob, name: string) {
  const file = new File([blob], name, { type: blob.type });
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e: any) { if (e?.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export async function backup(): Promise<Blob> {
  const ex = await exams.all(), all: any[] = [];
  for (const e of ex) for (const s of await scans.byExam(e.id))
    all.push({ ...s, image: s.image ? await b2u(s.image) : undefined, nameImage: s.nameImage ? await b2u(s.nameImage) : undefined });
  return new Blob([JSON.stringify({ app: 'uranus-omr', v: 1, exams: ex, scans: all, graders: graders.all() })], { type: 'application/json' });
}
export async function restore(file: File) {
  const j = JSON.parse(await file.text()); if (j.app !== 'uranus-omr') throw new Error('File không đúng định dạng');
  for (const e of j.exams) await exams.put(e);
  if (Array.isArray(j.graders)) { const cur = graders.all(); for (const g of j.graders) if (!cur.some(c => c.id === g.id)) cur.push(g); graders.save(cur); }
  for (const s of j.scans) await scans.put({ ...s, image: s.image ? await u2b(s.image) : undefined, nameImage: s.nameImage ? await u2b(s.nameImage) : undefined });
  return { exams: j.exams.length, scans: j.scans.length };
}
