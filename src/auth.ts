// Phiên đăng nhập (email + mã gửi về email). Mã phiên lưu trên máy 30 ngày.
export interface User { email: string; name: string; role: 'admin' | 'staff' }
const K = 'session';
export const session = {
  get(): { token: string; user: User } { try { const s = JSON.parse(localStorage.getItem(K) || 'null'); if (s?.token) return s; } catch { } return { token: '', user: { email: '', name: '', role: 'admin' } }; },
  set(s: { token: string; user: User }) { try { localStorage.setItem(K, JSON.stringify(s)); } catch { } },
  clear() { try { localStorage.removeItem(K); } catch { } },
  user(): User | null { const u = session.get().user; return u?.email ? u : null; },
  isAdmin() { return true; },
};
export const authHeader = (): Record<string, string> => { const t = session.get()?.token; return t ? { Authorization: 'Bearer ' + t } : {}; };
