// Tự báo lỗi về email quản trị + ngữ cảnh người đang dùng
import { graders, type Exam } from './db';
import { senderName } from './share';
// ===== Tự báo lỗi về email quản trị (lọc trùng trong phiên, bỏ qua lỗi vô hại) =====
const reported = new Set<string>();
// Ai đang dùng + đang ở bài nào (để thư báo lỗi ghi rõ người bị lỗi)
let ctx: { user?: string; email?: string; exam?: string } = {};
export function setCtx(e?: Exam) {
  const g = e ? graders.get(e.grader) : undefined;
  if (g) { try { localStorage.setItem('last-grader', g.id); } catch { } }
  const last = g || graders.get((() => { try { return localStorage.getItem('last-grader') || undefined; } catch { return undefined; } })());
  ctx = { user: last?.name || senderName() || '', email: last?.email || '', exam: e?.name || '' };
}
const SCREENS: Record<string, string> = { '': 'Trang chủ', e: 'Trang bài kiểm tra', scan: 'Màn hình quét', r: 'Bảng điểm', s: 'Chi tiết một bài', rep: 'Biên bản báo cáo', settings: 'Cài đặt', debug: 'Kiểm tra nhận diện', join: 'Nhập mã Key' };
const screenName = () => { const p = location.hash.replace(/^#\/?/, '').split('/'); return (p[0] === 'scan' ? (p[2] === 'key' ? 'Màn hình quét Key' : 'Màn hình quét bài') : SCREENS[p[0]] || location.hash) || 'Trang chủ'; };
export function reportError(message: string, stack = '') {
  if (!message || !navigator.onLine) return;
  if (/ResizeObserver loop|Script error\.?$|extension:\/\/|AbortError|NotAllowedError|The user aborted/i.test(message + stack)) return;
  const key = message.slice(0, 120); if (reported.has(key) || reported.size > 20) return; reported.add(key);
  fetch('api/report-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: message.slice(0, 500), stack: stack.slice(0, 2000), url: location.hash || '/', screen: screenName(), user: ctx.user, email: ctx.email, exam: ctx.exam, version: __APP_VERSION__ }), keepalive: true }).catch(() => {});
}
window.addEventListener('error', ev => reportError(String(ev.message || ev.error?.message || 'Lỗi không rõ'), String(ev.error?.stack || `${ev.filename}:${ev.lineno}`)));
window.addEventListener('unhandledrejection', ev => { const r: any = ev.reason; reportError(String(r?.message || r || 'Promise lỗi'), String(r?.stack || '')); });