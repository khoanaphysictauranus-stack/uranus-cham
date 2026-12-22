// Gọi máy chủ bền hơn: giới hạn thời gian chờ, tự thử lại khi mạng chập chờn, hàng đợi gửi lại khi có mạng
export class NetError extends Error { constructor(msg: string, public retryable: boolean, public status = 0) { super(msg); } }

export async function apiFetch(path: string, init: RequestInit = {}, opt: { timeout?: number; retries?: number } = {}) {
  const timeout = opt.timeout ?? 20000, retries = opt.retries ?? 2;
  let last: NetError = new NetError('Lỗi mạng', true);
  for (let i = 0; i <= retries; i++) {
    if (!navigator.onLine) throw new NetError('Không có mạng', true);
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(path, { ...init, signal: ctl.signal });
      clearTimeout(t);
      const j = await r.json().catch(() => ({}));
      if (r.ok) return j;
      last = new NetError(j.error || 'Lỗi máy chủ ' + r.status, r.status >= 500 || r.status === 429, r.status);
      if (!last.retryable) throw last;
    } catch (e: any) {
      clearTimeout(t);
      if (e instanceof NetError && !e.retryable) throw e;
      last = e instanceof NetError ? e : new NetError(e?.name === 'AbortError' ? 'Máy chủ phản hồi quá lâu' : 'Mạng chập chờn, không kết nối được', true);
    }
    if (i < retries) await new Promise(r => setTimeout(r, 1000 * (i * 2 + 1))); // chờ 1s, 3s rồi thử lại
  }
  throw last;
}

// ---- Hàng đợi: việc chưa gửi được sẽ tự gửi lại khi có mạng ----
type Job = { kind: string; id: string; at: number };
const KEY = 'outbox';
const handlers: Record<string, (id: string) => Promise<void>> = {};
const read = (): Job[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = (j: Job[]) => { try { localStorage.setItem(KEY, JSON.stringify(j)); } catch { } };
export const outbox = {
  add(kind: string, id: string) { const j = read().filter(x => !(x.kind === kind && x.id === id)); j.push({ kind, id, at: Date.now() }); write(j); },
  has(kind: string, id: string) { return read().some(x => x.kind === kind && x.id === id); },
  remove(kind: string, id: string) { write(read().filter(x => !(x.kind === kind && x.id === id))); },
  on(kind: string, fn: (id: string) => Promise<void>) { handlers[kind] = fn; },
  async flush(onDone?: (n: number) => void) {
    if (!navigator.onLine) return;
    let n = 0;
    for (const job of read()) {
      const h = handlers[job.kind]; if (!h) continue;
      try { await h(job.id); outbox.remove(job.kind, job.id); n++; }
      catch (e: any) { if (e instanceof NetError && !e.retryable) outbox.remove(job.kind, job.id); }
    }
    if (n) onDone?.(n);
  },
};
