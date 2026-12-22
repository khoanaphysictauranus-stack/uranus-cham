import { exams, scans } from './db';
import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { nav, go } from './ui';
import { setCtx } from './errors';
import { pageHome, joinGate, joinForm } from './pages/home';
import { pageExam } from './pages/exam';
import { pageScan } from './pages/scan';
import { pageResults, pageScanDetail } from './pages/results';
import { pageReport } from './pages/report';
import { pageSettings, pageDebug } from './pages/settings';
import { normCode } from './share';
import { pageLogin } from './pages/login';
import { session } from './auth';
import { startSync, syncState, syncNow, migrateLocal, refreshStaff } from './sync';

import { outbox } from './net';
import { toast } from './ui';
import './pages/results'; // đăng ký việc gửi lại báo cáo
import './pages/exam';

// ===== Bản mới: không tự tải lại giữa chừng. Ở trang chủ thì cập nhật luôn, nơi khác hiện thanh nhắc =====
let needUpdate = false;
const updateSW = registerSW({ immediate: true, onNeedRefresh() { needUpdate = true; maybeUpdate(); } });
const atHome = () => /^#?\/?$/.test(location.hash) && !document.querySelector('.sheet-wrap');
function maybeUpdate() {
  if (!needUpdate) return;
  if (atHome()) { updateSW(true); return; }
  if (document.getElementById('upd-bar') || location.hash.startsWith('#/scan')) return; // không che màn hình quét
  const b = document.createElement('div'); b.id = 'upd-bar'; b.className = 'upd-bar';
  b.innerHTML = '<span>✨ Có bản mới của Uranus Scan</span><button>Cập nhật</button><button class="x" aria-label="Để sau">✕</button>';
  b.querySelector('button')!.onclick = () => updateSW(true);
  (b.querySelector('.x') as HTMLElement).onclick = () => b.remove();
  document.body.appendChild(b);
}
window.addEventListener('hashchange', () => setTimeout(maybeUpdate, 300));
// Hàng đợi: gửi lại khi có mạng
const flush = () => outbox.flush(n => toast(`Đã tự gửi ${n} mục đang chờ mạng`, 3500));
window.addEventListener('online', flush);
setTimeout(flush, 3000);
navigator.storage?.persist?.();

/* ============ Router ============ */
async function route() {
  nav.cleanup?.(); nav.cleanup = null;
  setCtx();
  document.querySelectorAll('.sheet-wrap').forEach(s => s.remove());
  const p = location.hash.replace(/^#\/?/, '').split('/');
  window.scrollTo(0, 0);
  if (!session.get()) return pageLogin(p[0] === 'login' ? '#/' : location.hash || '#/');
  if (p[0] === 'login') { go('#/'); return; }
  switch (p[0]) {
    case 'e': return pageExam(p[1]);
    case 'scan': return pageScan(p[1], p[2] === 'key' ? 'key' : 'sheet');
    case 'r': return pageResults(p[1]);
    case 's': return pageScanDetail(p[1]);
    case 'rep': return pageReport(p[1]);
    case 'settings': return pageSettings();
    case 'debug': return pageDebug();
    case 'join': { const c = normCode(p[1] || ''); pageHome().then(() => joinGate(c) || joinForm(c)); return; }
    default: return pageHome();
  }
}
nav.route = route;
// Có thay đổi từ máy khác: vẽ lại màn hình (trừ khi đang quét hoặc đang mở bảng sửa)
let refreshLater = false;
syncState.onRemoteChange = () => {
  if (location.hash.startsWith('#/scan') || document.querySelector('.sheet-wrap') || document.activeElement?.tagName === 'TEXTAREA' || document.activeElement?.tagName === 'INPUT') { refreshLater = true; return; }
  route();
};
window.addEventListener('hashchange', () => { refreshLater = false; });
// Không cần đăng nhập: lần đầu mở thì đưa dữ liệu cũ trên máy lên kho chung, rồi đồng bộ
// Ảnh phiếu quá 2 ngày: xoá khỏi máy (điểm vẫn giữ)
import('./images').then(async m => { for (const ex of await exams.all()) await m.pruneImages(await scans.byExam(ex.id)); }).catch(() => {});
refreshStaff().then(() => migrateLocal()).catch(() => {}).finally(() => { startSync(); syncNow(); });
window.addEventListener('hashchange', route);
route();
