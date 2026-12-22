import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { nav } from './ui';
import { setCtx } from './errors';
import { pageHome, joinGate, joinForm } from './pages/home';
import { pageExam } from './pages/exam';
import { pageScan } from './pages/scan';
import { pageResults, pageScanDetail } from './pages/results';
import { pageReport } from './pages/report';
import { pageSettings, pageDebug } from './pages/settings';
import { normCode } from './share';

registerSW({ immediate: true });
navigator.storage?.persist?.();

/* ============ Router ============ */
async function route() {
  nav.cleanup?.(); nav.cleanup = null;
  setCtx();
  document.querySelectorAll('.sheet-wrap').forEach(s => s.remove());
  const p = location.hash.replace(/^#\/?/, '').split('/');
  window.scrollTo(0, 0);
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
window.addEventListener('hashchange', route);
route();
