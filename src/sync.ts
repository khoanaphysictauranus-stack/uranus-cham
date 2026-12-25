// Đồng bộ dữ liệu dùng chung của trung tâm với máy chủ.
// Máy giữ bản tạm (IndexedDB) để chấm được khi mất mạng; mọi thay đổi được ghi vào hàng đợi và tự đẩy lên,
// đồng thời định kỳ kéo thay đổi của máy khác về. Ảnh phiếu chỉ lưu ở máy đã quét.
import { exams, scans, changes, graders, type Exam, type Scan } from './db';
import { session, authHeader } from './auth';
import { apiFetch, NetError } from './net';

const QK = 'sync-q', RK = 'sync-rev';
const readQ = (): string[] => { try { return JSON.parse(localStorage.getItem(QK) || '[]'); } catch { return []; } };
const writeQ = (q: string[]) => { try { localStorage.setItem(QK, JSON.stringify([...new Set(q)])); } catch { } };
const getRev = () => { try { return +(localStorage.getItem(RK) || 0); } catch { return 0; } };
const setRev = (n: number) => { try { localStorage.setItem(RK, String(n)); } catch { } };

let dirtyVersion = 0, pushTimer: any = 0, busy = false;
export const syncState = { pending: () => readQ().length, lastOk: 0, error: '', onRemoteChange: (_n: number) => {} };

// Ghi nhận thay đổi trên máy -> đẩy lên sau 1,5 giây
changes.mark = (ref: string) => {
  if (!session.get()) return;
  writeQ([...readQ(), ref]); dirtyVersion++;
  clearTimeout(pushTimer); pushTimer = setTimeout(() => syncNow(), 1500);
};

const api = (path: string, init: RequestInit = {}) => apiFetch('api/' + path, { ...init, headers: { 'Content-Type': 'application/json', ...authHeader(), ...(init.headers || {}) } }, { timeout: 30000, retries: 1 });

async function push() {
  let q = readQ();
  while (q.length) {
    const batch = q.slice(0, 300), v0 = dirtyVersion;
    const ops: any[] = [];
    for (const ref of batch) {
      const [t, a, b] = ref.split(':');
      if (t === 'e') { const e = await exams.get(a); ops.push(e ? { t: 'e', id: a, data: e } : { t: 'e', id: a, deleted: true }); }
      else if (t === 's') { const s = await scans.get(b); if (s) { const { image, nameImage, ...rest } = s; ops.push({ t: 's', id: b, examId: a, data: rest }); } else ops.push({ t: 's', id: b, examId: a, deleted: true }); }
    }
    await api('sync', { method: 'POST', body: JSON.stringify({ ops }) });
    // bỏ khỏi hàng đợi những mục đã đẩy (trừ khi vừa bị sửa tiếp trong lúc đẩy)
    if (dirtyVersion !== v0) break; // có sửa mới trong lúc đẩy: giữ nguyên hàng đợi, lần sau đẩy lại (không mất gì)
    writeQ(readQ().filter(r => !batch.includes(r)));
    q = readQ();
  }
}

async function pull() {
  let changed = 0;
  for (let guard = 0; guard < 20; guard++) {
    const j = await api('sync?since=' + getRev());
    const pending = new Set(readQ());
    for (const it of j.items as any[]) {
      const ref = it.t === 'e' ? 'e:' + it.id : `s:${it.examId}:${it.id}`;
      if (pending.has(ref)) continue; // máy này đang có thay đổi chưa đẩy: giữ bản của máy
      if (it.t === 'e') {
        if (it.data) { const local = await exams.get(it.id); await exams.put({ ...(local || {}), ...it.data } as Exam, true); }
        else await exams.del(it.id, true);
      } else {
        if (it.data) { const local = await scans.get(it.id); await scans.put({ ...it.data, image: local?.image, nameImage: local?.nameImage } as Scan, true); }
        else await scans.del(it.id, true);
      }
      changed++;
    }
    setRev(j.rev);
    if (!j.more) break;
  }
  return changed;
}

// Đồng bộ ngay: đẩy thay đổi của máy rồi kéo thay đổi của máy khác
export async function syncNow() {
  if (busy || !session.get() || !navigator.onLine) return;
  busy = true;
  try {
    await push();
    const n = await pull();
    syncState.lastOk = Date.now(); syncState.error = '';
    if (n) syncState.onRemoteChange(n);
  } catch (e: any) {
    syncState.error = e?.message || 'Lỗi đồng bộ';
    if (e instanceof NetError && e.status === 401) { /* không còn đăng nhập */ }
  } finally { busy = false; banner(); }
}

// Dòng báo nhỏ đầu trang khi đồng bộ tạm dừng (mất mạng hoặc kho chung gặp sự cố) — web vẫn dùng bình thường
let failN = 0;
export function banner() {
  if (typeof document === 'undefined') return;
  const stEl = document.getElementById('sync-st'), pq = readQ().length;
  if (stEl) stEl.textContent = syncState.error ? '⚠ ' + syncState.error : pq ? `⏳ ${pq} thay đổi chờ đẩy lên` : '✓ Đã đồng bộ vừa xong';
  failN = syncState.error ? failN + 1 : 0;
  const off = !navigator.onLine, bad = failN >= 2; // lỗi 2 lần liên tiếp mới báo, tránh chớp tắt
  let el = document.getElementById('sync-banner');
  if (!off && !bad) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'sync-banner'; document.body.prepend(el); }
  const p = readQ().length;
  el.textContent = (off ? '📴 Đang mất mạng' : '⏸ Đồng bộ tạm dừng') + ' · dữ liệu vẫn lưu trên máy' + (p ? ` (${p} thay đổi chờ đẩy lên)` : '') + ', có lại sẽ tự đồng bộ';
}
if (typeof window !== 'undefined') { window.addEventListener('offline', banner); window.addEventListener('online', () => { failN = 0; banner(); }); }

// Lần đầu đăng nhập trên máy có sẵn dữ liệu cũ: đưa tất cả lên kho chung
export async function migrateLocal() {
  if (getRev() > 0 || localStorage.getItem('migrated')) return 0;
  const legacy = graders.legacy();
  const all = await exams.all(); let n = 0;
  for (const e of all) {
    const g = legacy.find(x => x.id === e.grader);
    if (g) await exams.put({ ...e, grader: g.email }, true);
    changes.mark('e:' + e.id); n++;
    for (const s of await scans.byExam(e.id)) changes.mark(`s:${e.id}:${s.id}`);
  }
  // quản trị: đưa danh sách người chấm cũ lên danh sách nhân sự chung
  if (legacy.length) await api('staff', { method: 'POST', body: JSON.stringify({ action: 'bulk', list: legacy.map(x => ({ email: x.email, name: x.name })) }) }).catch(() => {});
  localStorage.setItem('migrated', '1');
  return n;
}

export async function refreshStaff() {
  try { const j = await api('staff'); graders.setCache(j.staff); if (j.me) { const s = session.get(); if (s) session.set({ ...s, user: j.me }); } return j.staff; } catch { return graders.all(); }
}
export async function staffAction(body: any) { const j = await api('staff', { method: 'POST', body: JSON.stringify(body) }); graders.setCache(j.staff); return j.staff; }

let loop: any = 0;
export function startSync() {
  clearInterval(loop);
  loop = setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 45000);
  window.addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  syncNow(); refreshStaff();
}

// Đăng xuất: xoá phiên và toàn bộ bản tạm trên máy
export async function logout() {
  const pend = readQ().length;
  if (pend && navigator.onLine) await syncNow().catch(() => {});
  try { await apiFetch('api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader() }, body: JSON.stringify({ action: 'logout' }) }, { retries: 0, timeout: 8000 }); } catch { }
  session.clear(); clearInterval(loop);
  await exams.clearAll();
  for (const k of [QK, RK, 'staff-cache', 'last-grader', 'outbox', 'migrated']) try { localStorage.removeItem(k); } catch { }
}
export const pendingCount = () => readQ().length;
