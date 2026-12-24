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
    r.onsuccess = () => {
      const d = r.result;
      // Trình duyệt (nhất là iPhone khi app chạy nền lâu) có thể tự đóng kết nối: lần sau mở lại
      d.onclose = () => { dbp = null; };
      d.onversionchange = () => { d.close(); dbp = null; };
      res(d);
    };
    r.onerror = () => { dbp = null; rej(r.error); };
  });
}
// Quay lại web sau khi chạy nền lâu (>30 giây): mở lại kho cho chắc
let hiddenAt = 0;
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 30000 && dbp) { const old = dbp; dbp = null; old.then(d => d.close()).catch(() => {}); }
});
export function _resetDbForTest() { dbp = null; }
export function _dbForTest() { return db(); }
function req<T>(r: IDBRequest<T>) { return new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function store(name: string, mode: IDBTransactionMode = 'readonly') {
  try { return (await db()).transaction(name, mode).objectStore(name); }
  catch (e: any) { if (e?.name !== 'InvalidStateError') throw e; dbp = null; return (await db()).transaction(name, mode).objectStore(name); } // kết nối đang đóng: mở lại 1 lần
}
// Nhân sự chấm bài: danh sách dùng chung trên máy chủ, máy giữ bản tạm (id = email)
export interface Grader { id: string; name: string; email: string; role?: string }
export const graders = {
  all(): Grader[] { try { return JSON.parse(localStorage.getItem('staff-cache') || '[]'); } catch { return []; } },
  setCache(list: { email: string; name: string; role?: string }[]) { try { localStorage.setItem('staff-cache', JSON.stringify(list.map(x => ({ id: x.email, name: x.name, email: x.email, role: x.role })))); } catch { } },
  get(id?: string) { if (!id) return undefined; const l = graders.all(); return l.find(g => g.id === id || g.email === id); },
  // danh sách người chấm cũ lưu trên máy (trước khi có đồng bộ) — chỉ dùng khi chuyển dữ liệu lên
  legacy(): Grader[] { try { return JSON.parse(localStorage.getItem('graders') || '[]'); } catch { return []; } },
};
// Báo cho bộ đồng bộ biết bản ghi nào vừa đổi trên máy này (gán ở sync.ts)
export const changes = { mark: (_ref: string) => {} };
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const exams = {
  all: async () => (await req((await store('exams')).getAll()) as Exam[]).sort((a, b) => b.createdAt - a.createdAt),
  get: async (id: string) => req((await store('exams')).get(id)) as Promise<Exam | undefined>,
  put: async (e: Exam, remote = false) => { await req((await store('exams', 'readwrite')).put(e)); if (!remote) changes.mark('e:' + e.id); },
  del: async (id: string, remote = false) => {
    for (const s of await scans.byExam(id)) await scans.del(s.id, remote);
    await req((await store('exams', 'readwrite')).delete(id)); if (!remote) changes.mark('e:' + id);
  },
  clearAll: async () => { await req((await store('exams', 'readwrite')).clear()); await req((await store('scans', 'readwrite')).clear()); },
};
export const scans = {
  byExam: async (examId: string) => req((await store('scans')).index('examId').getAll(examId)) as Promise<Scan[]>,
  get: async (id: string) => req((await store('scans')).get(id)) as Promise<Scan | undefined>,
  put: async (s: Scan, remote = false) => { await req((await store('scans', 'readwrite')).put(s)); if (!remote) changes.mark(`s:${s.examId}:${s.id}`); },
  del: async (id: string, remote = false) => {
    const old = remote ? undefined : await scans.get(id);
    await req((await store('scans', 'readwrite')).delete(id)); if (old) changes.mark(`s:${old.examId}:${id}`);
  },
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
  return new Blob([JSON.stringify({ app: 'uranus-omr', v: 1, exams: ex, scans: all })], { type: 'application/json' });
}
export async function restore(file: File) {
  const j = JSON.parse(await file.text()); if (j.app !== 'uranus-omr') throw new Error('File không đúng định dạng');
  for (const e of j.exams) await exams.put(e);

  for (const s of j.scans) await scans.put({ ...s, image: s.image ? await u2b(s.image) : undefined, nameImage: s.nameImage ? await u2b(s.nameImage) : undefined });
  return { exams: j.exams.length, scans: j.scans.length, staff: (j.staff || []) as { email: string; name: string }[] };
}
