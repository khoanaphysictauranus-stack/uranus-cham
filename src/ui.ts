// Tiện ích giao diện dùng chung
import { KEY_ALL } from './grading';
export const app = document.getElementById('app')!;
export const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const go = (h: string) => { location.hash = h; };


export function toast(msg: string, ms = 2200) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
export function sheet(html: string): HTMLElement {
  const w = document.createElement('div'); w.className = 'sheet-wrap';
  w.innerHTML = `<div class="sheet">${html}</div>`;
  w.addEventListener('click', e => { if (e.target === w) w.remove(); });
  document.body.appendChild(w); return w;
}
export const header = (title: string, back?: string, right = '') =>
  `<header class="bar">${back ? `<a class="back" href="${back}">‹</a>` : '<img class="logo-img" src="logo-mark.png" alt="Uranus Scan">'}<h1>${esc(title)}</h1><div class="right">${right}</div></header>`;
export const FOOTER = `<footer class="credit"><div class="credit-c">© 2026 • Designed &amp; developed by Khoaanhh</div></footer>`;
export const keyName = (c: string) => c === KEY_ALL ? 'chung' : c;
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;
export async function copy(t: string) { try { await navigator.clipboard.writeText(t); toast('Đã sao chép'); } catch { prompt('Sao chép nội dung này:', t); } }

export function answerGrid(n: number, answers: string[], opts: { key?: string[]; flags?: string[][]; dbl?: Record<number, string> } = {}) {
  let h = '<div class="agrid">';
  for (let i = 0; i < n; i++) {
    const a = answers[i] || '', k = opts.key?.[i], fl = opts.flags?.[i] || [];
    const cls = fl.includes('unsure') ? 'unsure' : a === '*' ? 'double' : !a ? 'blank' : '';
    h += `<div class="aq ${cls}" data-q="${i}"><span class="qn">${i + 1}</span>${'ABCD'.split('').map(c =>
      `<button data-c="${c}" class="${a === c ? (k ? (k === c ? 'ok' : 'bad') : 'on') : a === '*' && opts.dbl?.[i]?.includes(c) ? 'dbl' : ''} ${k === c ? 'key' : ''}">${c}</button>`).join('')}</div>`;
  }
  return h + '</div>';
}
export function bindGrid(root: HTMLElement, answers: string[], onChange?: () => void) {
  root.querySelectorAll<HTMLElement>('.aq').forEach(row => row.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.onclick = () => {
    const q = +row.dataset.q!, c = b.dataset.c!;
    answers[q] = answers[q] === c ? '' : c;
    row.classList.remove('unsure', 'double', 'blank');
    row.querySelectorAll('button').forEach(x => x.classList.remove('on', 'ok', 'bad', 'dbl'));
    if (answers[q]) b.classList.add('on'); onChange?.();
  }));
}

// Điều hướng dùng chung giữa các màn hình (main.ts gán route thật)
export const nav: { route: () => Promise<void> | void; cleanup: (() => void) | null } = { route: () => {}, cleanup: null };
// Phần Excel nặng: chỉ tải khi bấm xuất/gửi để app mở nhanh
export const exportExcel = async (...a: Parameters<typeof import('./export').exportExcel>) => (await import('./export')).exportExcel(...a);
export const buildExcel = async (...a: Parameters<typeof import('./export').buildExcel>) => (await import('./export')).buildExcel(...a);
