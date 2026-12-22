// Phiên đăng nhập (email + mã gửi về email). Mã phiên lưu trên máy 30 ngày.
export interface User { email: string; name: string; role: 'admin' | 'staff' }
const K = 'session';
export const session = {
  get(): { token: string; user: User } | null { try { return JSON.parse(localStorage.getItem(K) || 'null'); } catch { return null; } },
  set(s: { token: string; user: User }) { try { localStorage.setItem(K, JSON.stringify(s)); } catch { } },
  clear() { try { localStorage.removeItem(K); } catch { } },
  user(): User | null { return session.get()?.user || null; },
  isAdmin() { return session.user()?.role === 'admin'; },
};
export const authHeader = (): Record<string, string> => { const t = session.get()?.token; return t ? { Authorization: 'Bearer ' + t } : {}; };
