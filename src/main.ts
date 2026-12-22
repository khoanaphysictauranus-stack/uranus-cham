import './style.css';
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from './db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from './grading';
import { detect, read, fileToImageData, template } from './omr/client';
import { beep, unlockAudio } from './feedback';
// Phần Excel nặng: chỉ tải khi bấm xuất/gửi để app mở nhanh
const exportExcel = async (...a: Parameters<typeof import('./export').exportExcel>) => (await import('./export')).exportExcel(...a);
const buildExcel = async (...a: Parameters<typeof import('./export').buildExcel>) => (await import('./export')).buildExcel(...a);
import { registerSW } from 'virtual:pwa-register';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from './share';

registerSW({ immediate: true });

// ===== Tự báo lỗi về email quản trị (lọc trùng trong phiên, bỏ qua lỗi vô hại) =====
const reported = new Set<string>();
// Ai đang dùng + đang ở bài nào (để thư báo lỗi ghi rõ người bị lỗi)
let ctx: { user?: string; email?: string; exam?: string } = {};
function setCtx(e?: Exam) {
  const g = e ? graders.get(e.grader) : undefined;
  if (g) { try { localStorage.setItem('last-grader', g.id); } catch { } }
  const last = g || graders.get((() => { try { return localStorage.getItem('last-grader') || undefined; } catch { return undefined; } })());
  ctx = { user: last?.name || senderName() || '', email: last?.email || '', exam: e?.name || '' };
}
const SCREENS: Record<string, string> = { '': 'Trang chủ', e: 'Trang bài kiểm tra', scan: 'Màn hình quét', r: 'Bảng điểm', s: 'Chi tiết một bài', rep: 'Biên bản báo cáo', settings: 'Cài đặt', debug: 'Kiểm tra nhận diện', join: 'Nhập mã Key' };
const screenName = () => { const p = location.hash.replace(/^#\/?/, '').split('/'); return (p[0] === 'scan' ? (p[2] === 'key' ? 'Màn hình quét Key' : 'Màn hình quét bài') : SCREENS[p[0]] || location.hash) || 'Trang chủ'; };
function reportError(message: string, stack = '') {
  if (!message || !navigator.onLine) return;
  if (/ResizeObserver loop|Script error\.?$|extension:\/\/|AbortError|NotAllowedError|The user aborted/i.test(message + stack)) return;
  const key = message.slice(0, 120); if (reported.has(key) || reported.size > 20) return; reported.add(key);
  fetch('api/report-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: message.slice(0, 500), stack: stack.slice(0, 2000), url: location.hash || '/', screen: screenName(), user: ctx.user, email: ctx.email, exam: ctx.exam }), keepalive: true }).catch(() => {});
}
window.addEventListener('error', ev => reportError(String(ev.message || ev.error?.message || 'Lỗi không rõ'), String(ev.error?.stack || `${ev.filename}:${ev.lineno}`)));
window.addEventListener('unhandledrejection', ev => { const r: any = ev.reason; reportError(String(r?.message || r || 'Promise lỗi'), String(r?.stack || '')); });
navigator.storage?.persist?.();

const app = document.getElementById('app')!;
const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const go = (h: string) => { location.hash = h; };
let cleanup: (() => void) | null = null;

function toast(msg: string, ms = 2200) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}
function sheet(html: string): HTMLElement {
  const w = document.createElement('div'); w.className = 'sheet-wrap';
  w.innerHTML = `<div class="sheet">${html}</div>`;
  w.addEventListener('click', e => { if (e.target === w) w.remove(); });
  document.body.appendChild(w); return w;
}
const header = (title: string, back?: string, right = '') =>
  `<header class="bar">${back ? `<a class="back" href="${back}">‹</a>` : '<img class="logo-img" src="logo-mark.png" alt="Uranus Scan">'}<h1>${esc(title)}</h1><div class="right">${right}</div></header>`;

/* ============ Trang chủ ============ */
// Hình phiếu thu nhỏ có 6 ô định vị (minh hoạ cách chụp)
const SHEET_SVG = `<svg viewBox="0 0 74 104" class="mini-sheet" aria-hidden="true"><rect x="1" y="1" width="72" height="102" rx="3" fill="#fff" stroke="#d6d3d1"/>
  ${[[5, 5], [63, 5], [5, 48], [63, 48], [5, 93], [63, 93]].map(([x, y]) => `<rect x="${x}" y="${y}" width="6" height="6" fill="#1c1917"/>`).join('')}
  <rect x="18" y="6" width="38" height="4" rx="2" fill="#7a1230"/>${Array.from({ length: 24 }, (_, i) => `<circle cx="${18 + (i % 4) * 6 + Math.floor(i / 12) * 26}" cy="${30 + Math.floor((i % 12) / 4) * 6 + (i % 3 === 0 ? 30 : 0)}" r="2" fill="${i % 5 === 0 ? '#1c1917' : 'none'}" stroke="#a8a29e" stroke-width=".7"/>`).join('')}</svg>`;

async function pageHome() {
  const list = await exams.all();
  const info = await Promise.all(list.map(async e => {
    const all = await scans.byExam(e.id), g = all.map(s => grade(e, s, all));
    const sc = g.filter(x => x.score != null).map(x => x.score! / e.totalScore * 10);
    const bands = BANDS.map(bd => sc.filter(v => band(v) === bd.name).length);
    return { n: all.length, mean: sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null, review: g.filter(needsReview).length, bands, sc: sc.length };
  }));
  const totalN = info.reduce((a, x) => a + x.n, 0);
  const allMeans = info.filter(x => x.mean != null);
  const avg = allMeans.length ? allMeans.reduce((a, x) => a + x.mean! * x.sc, 0) / allMeans.reduce((a, x) => a + x.sc, 0) : null;
  const h = new Date().getHours(), hello = h < 11 ? 'Chào buổi sáng' : h < 14 ? 'Chào buổi trưa' : h < 18 ? 'Chào buổi chiều' : 'Chào buổi tối';
  app.innerHTML = `
  <section class="hero">
    <div class="hero-top"><img class="logo-img" src="logo-mark.png" alt=""><div class="brand"><small>PHẦN MỀM CHẤM TRẮC NGHIỆM</small><b>Uranus Scan</b></div><a href="#/settings" class="icon light">⚙︎</a></div>
    <p class="hello">${hello}, thầy/cô 👋</p>
    <div class="hero-kpi"><div><b>${list.length}</b><small>bài kiểm tra</small></div><div><b>${totalN}</b><small>phiếu đã chấm</small></div><div><b>${fmt(avg)}</b><small>điểm TB chung</small></div></div>
    <div class="row2"><button class="big white" id="new">＋ Bài mới</button><button class="big ghost" id="join">🔑 Nhập mã Key</button></div>
  </section>
  <main class="home">
    ${list.length ? `<h2 class="sec">Bài kiểm tra của tôi</h2>` : ''}
    <div class="cards">${list.map((e, i) => { const x = info[i], tot = x.bands.reduce((a, b) => a + b, 0) || 1; return `
      <a class="card exam" href="#/e/${e.id}">
        <div class="ex-head"><b>${esc(e.name)}</b>${x.review ? `<span class="tag warn-tag">⚠ ${x.review}</span>` : ''}</div>
        <span class="muted">${new Date(e.createdAt).toLocaleDateString('vi-VN')} · ${e.numQuestions} câu${e.className ? ' · Lớp ' + esc(e.className) : ''} · Key: ${Object.keys(e.keys).map(keyName).join(', ') || '<i>chưa có</i>'}</span>
        <div class="ex-kpi"><div><b>${x.n}</b><small>bài</small></div><div><b>${fmt(x.mean)}</b><small>điểm TB</small></div></div>
        ${x.sc ? `<div class="bandbar">${x.bands.map((c, k) => c ? `<span class="b${k}" style="flex:${c / tot}" title="${BANDS[k].name}: ${c}"></span>` : '').join('')}</div>
        <div class="bandlg">${BANDS.map((bd, k) => `<span><i class="b${k}"></i>${bd.name} ${x.bands[k]}</span>`).join('')}</div>` : ''}
      </a>`; }).join('')}</div>
    ${list.length ? '' : `<div class="empty"><div class="empty-ic">📝</div><b>Bắt đầu chấm bài đầu tiên</b><p class="muted">Tạo bài kiểm tra → quét phiếu đáp án (Key) → quét bài học sinh. Điểm và báo cáo có ngay.</p></div>`}
    <h2 class="sec">Mẹo chụp phiếu chính xác</h2>
    <div class="tipcard">${SHEET_SVG}<ul>
      <li>Thấy đủ <b>6 ô vuông đen</b> ở 4 góc và 2 cạnh</li>
      <li>Đủ sáng, không để bóng tay che phiếu</li>
      <li>Giữ yên 1 giây, app tự chụp và kêu <b>bíp</b></li>
      <li>Tô bằng bút chì hoặc bút bi xanh/đen. <b>Không dùng bút đỏ</b></li></ul></div>
    ${isStandalone() ? '' : `<div class="tipcard install"><div class="empty-ic">📲</div><p><b>Cài ra màn hình chính</b> để dùng như app, kể cả khi không có mạng.<br><span class="muted">iPhone: Safari → Chia sẻ → “Thêm vào MH chính”. Android: Chrome → ⋮ → “Cài đặt ứng dụng”.</span></p></div>`}
    ${FOOTER}
  </main>`;
  $('#new').onclick = () => examForm();
  $('#join').onclick = () => joinForm();
}
const FOOTER = `<footer class="credit"><div class="credit-c">© 2026 • Designed &amp; developed by Khoaanhh</div></footer>`;
const keyName = (c: string) => c === KEY_ALL ? 'chung' : c;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone;

// Mở link mã Key ngoài app đã cài: trên iPhone, app trên màn hình chính có dữ liệu riêng với Safari/Zalo
function joinGate(code: string): boolean {
  const ua = navigator.userAgent;
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const inApp = /Zalo|FBAN|FBAV|Instagram|Line\/|Messenger|TikTok/i.test(ua);
  if (isStandalone() || (!ios && !inApp)) return false;
  const s = sheet(`<h2>Nhận mã Key</h2>
    <div class="bigcode">${code.split('').map(c => `<span>${c}</span>`).join('')}</div>
    <p><b>Thầy/cô đã cài Uranus Scan ra màn hình chính?</b> Hãy mở app đó, bấm <b>“🔑 Nhập mã Key”</b> rồi gõ mã trên.${ios ? ' Trên iPhone, app ở màn hình chính không dùng chung dữ liệu với trình duyệt, nên nhận Key ở đây sẽ không thấy trong app.' : ''}</p>
    ${inApp ? '<p class="warn small">Đang mở trong trình duyệt của Zalo/Facebook: camera có thể không dùng được. Hãy mở bằng Safari hoặc Chrome (nút ⋯ → Mở bằng trình duyệt).</p>' : ''}
    <button class="big primary" id="jg-copy">📋 Sao chép mã ${code}</button>
    <button class="big" id="jg-here">Chưa cài app: nhận Key tại đây</button>`);
  $('#jg-copy', s).onclick = () => copy(code);
  $('#jg-here', s).onclick = () => { s.remove(); joinForm(code); };
  return true;
}

// Chọn người chấm cho bài (bắt buộc trước khi quét). Trả về người được chọn, hoặc undefined nếu huỷ
function pickGrader(e: Exam): Promise<Grader | undefined> {
  return new Promise(res => {
    const list = graders.all();
    const s = sheet(`<h2>Ai đang chấm bài này?</h2><p class="muted">Chọn tên người chấm trước khi quét. Báo cáo sẽ gửi về email của người này.</p>
      ${list.map(x => `<button class="big" data-pg="${x.id}">${esc(x.name)}<small class="muted"> · ${esc(x.email)}</small></button>`).join('')}
      <button class="big primary" id="pg-add">＋ Thêm người chấm mới</button>`);
    const done = async (g?: Grader) => { s.remove(); if (g) { await exams.put({ ...(await exams.get(e.id))!, grader: g.id }); toast('Người chấm: ' + g.name); } res(g); };
    s.querySelectorAll<HTMLElement>('[data-pg]').forEach(b => b.onclick = () => done(list.find(x => x.id === b.dataset.pg)));
    $('#pg-add', s).onclick = () => { s.remove(); graderForm(g => done(g)); };
    s.addEventListener('click', ev => { if (ev.target === s) { s.remove(); res(undefined); } });
  });
}

function graderForm(onSaved?: (g: Grader) => void, edit?: Grader) {
  const s = sheet(`<h2>${edit ? 'Sửa người chấm' : 'Thêm người chấm'}</h2>
    <label>Họ tên<input id="g-name" value="${esc(edit?.name ?? '')}" placeholder="VD: Nguyễn Văn A"></label>
    <label>Email nhận báo cáo<input id="g-mail" type="email" inputmode="email" autocapitalize="off" value="${esc(edit?.email ?? '')}" placeholder="ten@gmail.com"></label>
    <button class="big primary" id="g-ok">Lưu</button>`);
  $('#g-ok', s).onclick = () => {
    const name = $<HTMLInputElement>('#g-name', s).value.trim(), email = $<HTMLInputElement>('#g-mail', s).value.trim();
    if (!name) return toast('Nhập họ tên');
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return toast('Email chưa đúng');
    const list = graders.all(), g: Grader = edit ? { ...edit, name, email } : { id: uid(), name, email };
    graders.save(edit ? list.map(x => x.id === g.id ? g : x) : [...list, g]);
    s.remove(); toast('Đã lưu người chấm'); onSaved ? onSaved(g) : route();
  };
}

// Hoàn tất: tạo Excel + tóm tắt, gửi email về người chấm (máy chủ /api/send-report)
async function finishAndSend(e: Exam, g: Graded[]) {
  let gr = graders.get(e.grader);
  if (!gr) {
    const list = graders.all();
    if (!list.length) { toast('Chưa có người chấm. Hãy thêm người chấm trước'); graderForm(async x => { await exams.put({ ...(await exams.get(e.id))!, grader: x.id }); finishAndSend((await exams.get(e.id))!, g); }); return; }
    gr = await new Promise<Grader | undefined>(res => {
      const s = sheet(`<h2>Gửi cho người chấm nào?</h2>${list.map(x => `<button class="big" data-gid="${x.id}">${esc(x.name)}<small class="muted"> · ${esc(x.email)}</small></button>`).join('')}`);
      s.querySelectorAll<HTMLElement>('[data-gid]').forEach(b => b.onclick = () => { s.remove(); res(list.find(x => x.id === b.dataset.gid)); });
      s.addEventListener('click', ev => { if (ev.target === s) res(undefined); });
    });
    if (!gr) return;
    await exams.put({ ...(await exams.get(e.id))!, grader: gr.id });
  }
  const review = g.filter(needsReview).length;
  if (review && !confirm(`Còn ${review} bài cần xem lại. Vẫn hoàn tất và gửi email cho ${gr.name}?`)) return;
  if (!navigator.onLine) return toast('Cần có mạng để gửi email', 3500);
  const btn = document.getElementById('finish') as HTMLButtonElement | null; if (btn) { btn.disabled = true; btn.textContent = 'Đang gửi email…'; }
  try {
    const st = stats(e, g), groups = st ? perCode(e, g) : null;
    const { buf } = await buildExcel(e, g);
    let bin = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    const sig = st ? `${st.n}|${st.mean.toFixed(3)}` : '';
    const body = {
      to: gr.email, grader: gr.name, exam: { name: e.name, className: e.className },
      summary: st ? { n: st.n, mean: st.mean, max: st.max, min: st.min, pass: st.passRate, bands: st.bands, review } : { n: g.length, review },
      comments: st ? (e.note && e.noteSig === sig ? e.note : comments(st, groups)) : '',
      file: { base64: btoa(bin) },
    };
    const r = await fetch('api/send-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Lỗi máy chủ ' + r.status);
    await exams.put({ ...(await exams.get(e.id))!, sentMailAt: Date.now() });
    toast(`Đã gửi báo cáo tới ${gr.email}`, 3500); beep('ok'); route();
  } catch (err: any) { toast('Chưa gửi được: ' + err.message, 5000); if (btn) { btn.disabled = false; btn.textContent = '✅ Hoàn tất & gửi email'; } }
}

function joinForm(prefill = '') {
  const s = sheet(`<h2>Nhập mã Key</h2>
    <p class="muted">Nhập mã 6 ký tự do giáo viên khác gửi. App sẽ tạo sẵn bài kiểm tra với đầy đủ đáp án, chỉ việc quét.</p>
    <input id="j-code" class="codebox" maxlength="7" autocapitalize="characters" autocomplete="off" placeholder="VD: K7M2QX" value="${esc(prefill)}">
    <button class="big primary" id="j-ok">Mở bài</button>`);
  const inp = $<HTMLInputElement>('#j-code', s); setTimeout(() => inp.focus(), 50);
  inp.oninput = () => { inp.value = normCode(inp.value); };
  $('#j-ok', s).onclick = async () => {
    const b = $<HTMLButtonElement>('#j-ok', s); b.disabled = true; b.textContent = 'Đang tải…';
    try { const e = await joinByCode(inp.value); s.remove(); toast('Đã nhận Key: ' + e.name); go('#/e/' + e.id); }
    catch (err: any) { toast(err.message, 3500); b.disabled = false; b.textContent = 'Mở bài'; }
  };
}

function shareSheet(e: Exam) {
  const code = e.share!.code, link = shareLink(code);
  const msg = `🔑 Mã Key: ${code}\nBài: ${e.name}\nCách nhận: mở app Uranus Scan → bấm “Nhập mã Key” → gõ ${code}.\nChưa có app? Mở link: ${link}`;
  const s = sheet(`<h2>Chia sẻ Key</h2>
    <p class="muted">Gửi mã này cho giáo viên cùng chấm đề. Họ bấm <b>“Nhập mã Key”</b> ở trang chủ, hoặc bấm vào link.</p>
    <div class="bigcode">${code.split('').map(c => `<span>${c}</span>`).join('')}</div>
    <div class="row2"><button class="big primary" id="sh-send">📤 Gửi mã</button><button class="big" id="sh-copy">📋 Sao chép</button></div>
    <p class="muted small">Sửa Key sau này, người nhận sẽ được báo cập nhật khi mở app lúc có mạng.</p>`);
  $('#sh-send', s).onclick = async () => { try { if (navigator.share) { await navigator.share({ title: 'Mã Key Uranus Scan', text: msg }); return; } } catch (err: any) { if (err?.name === 'AbortError') return; } await copy(msg); };
  $('#sh-copy', s).onclick = () => copy(msg);
}
async function copy(t: string) { try { await navigator.clipboard.writeText(t); toast('Đã sao chép'); } catch { prompt('Sao chép nội dung này:', t); } }

function examForm(e?: Exam) {
  const s = sheet(`<h2>${e ? 'Sửa bài kiểm tra' : 'Bài kiểm tra mới'}</h2>
    <label>Tên bài<input id="f-name" value="${esc(e?.name ?? 'Kiểm tra ' + new Date().toLocaleDateString('vi-VN'))}"></label>
    <div class="row2"><label>Số câu<input id="f-n" type="number" inputmode="numeric" min="1" max="40" value="${e?.numQuestions ?? 40}"></label>
    <label>Thang điểm<input id="f-t" type="number" inputmode="decimal" value="${e?.totalScore ?? 10}"></label></div>
    <label>Lớp (không bắt buộc)<input id="f-c" value="${esc(e?.className ?? '')}"></label>
    <label class="switch-row">Dùng mã đề<input type="checkbox" id="f-code" class="switch" ${e?.useCode === false ? '' : 'checked'}></label>
    <button class="big primary" id="f-ok">Lưu</button>`);
  $('#f-ok', s).onclick = async () => {
    const n = Math.max(1, Math.min(40, parseInt($<HTMLInputElement>('#f-n', s).value) || 40));
    const ex: Exam = e ? { ...e } : { id: uid(), name: '', numQuestions: 40, totalScore: 10, keys: {}, createdAt: Date.now() };
    ex.name = $<HTMLInputElement>('#f-name', s).value.trim() || 'Bài kiểm tra';
    ex.numQuestions = n; ex.totalScore = parseFloat($<HTMLInputElement>('#f-t', s).value.replace(',', '.')) || 10;
    ex.className = $<HTMLInputElement>('#f-c', s).value.trim();
    const useCode = $<HTMLInputElement>('#f-code', s).checked;
    if (ex.useCode !== false && !useCode) { const ks = Object.keys(ex.keys); if (ks.length) ex.keys = { [KEY_ALL]: ex.keys[ks[0]] }; }
    if (ex.useCode === false && useCode && ex.keys[KEY_ALL]) ex.keys = {};
    ex.useCode = useCode;
    await exams.put(ex); s.remove(); if (e) syncShare(ex.id); e ? route() : go('#/e/' + ex.id);
  };
}

/* ============ Trang bài kiểm tra ============ */
async function pageExam(id: string) {
  const e = await exams.get(id); if (!e) return go('#/');
  setCtx(e);
  const all = await scans.byExam(id), g = all.map(s => grade(e, s, all)), review = g.filter(needsReview).length;
  const codes = Object.keys(e.keys);
  const sc = g.filter(x => x.score != null).map(x => x.score!);
  const mean = sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null;
  const recent = g.slice().sort((a, b) => b.scan.createdAt - a.scan.createdAt).slice(0, 5);
  app.innerHTML = header(e.name, '#/', `<button class="icon" id="edit">✎</button>`) + `
  <main>
    <div class="kpis"><div><b>${all.length}</b><small>bài đã quét</small></div><div><b>${fmt(mean)}</b><small>điểm TB</small></div><div><b>${sc.length ? fmt(Math.max(...sc)) : '—'}</b><small>cao nhất</small></div></div>
    <p class="muted center">${e.numQuestions} câu · thang ${fmt(e.totalScore)} điểm${e.className ? ' · Lớp ' + esc(e.className) : ''}</p>
    ${e.share?.role === 'member' ? `<div class="sharecard"><div><small>Key nhận từ mã</small><b>${e.share.code}</b></div><button class="big primary" id="sh-sendres">📤 Gửi kết quả cho người tạo</button><p class="muted small" id="sh-info">${e.share.sentAt ? `Đã gửi ${e.share.sentCount} bài lúc ${new Date(e.share.sentAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}. Quét thêm thì bấm gửi lại.` : 'Chấm xong bấm gửi để người tạo gom về một bảng điểm chung.'}</p></div><div id="sh-upd"></div>`
      : e.share?.role === 'owner' ? `<div class="sharecard"><div><small>Mã Key đã chia sẻ</small><b>${e.share.code}</b></div><div class="row2"><button class="big" id="sh-show">🔗 Gửi lại mã</button><button class="big primary" id="sh-gather">📥 Gom kết quả</button></div><button class="link danger" id="sh-stop">Ngừng chia sẻ và xoá mã khỏi máy chủ</button>${e.share.pending ? '<p class="warn small">Key vừa sửa chưa gửi lên được (mất mạng). App sẽ thử lại.</p>' : ''}</div>`
      : codes.length ? `<button class="big" id="sh-create">🔗 Chia sẻ Key cho giáo viên khác</button>` : ''}
    <label class="card-row grader-row"><span><b>Người chấm</b><small>${graders.get(e.grader)?.email ? 'Báo cáo sẽ gửi về ' + esc(graders.get(e.grader)!.email) : 'Chọn người chấm để nhận email kết quả'}</small></span>
      <select id="grader-sel"><option value="">— Chọn —</option>${graders.all().map(gr => `<option value="${gr.id}" ${gr.id === e.grader ? 'selected' : ''}>${esc(gr.name)}</option>`).join('')}<option value="__add">＋ Thêm người chấm…</option></select></label>
    <label class="switch-row card-row"><span><b>Dùng mã đề</b><small>${e.useCode === false ? 'Đang tắt: cả lớp dùng chung 1 Key, bỏ qua ô mã đề' : 'Đang bật: mỗi mã đề một Key riêng'}</small></span><input type="checkbox" id="code-use" class="switch" ${e.useCode === false ? '' : 'checked'}></label>
    <a class="step ${codes.length ? 'done' : ''}" href="#/scan/${id}/key"><span class="num">${codes.length ? '✓' : '1'}</span><div><b>Quét Key (đáp án)</b><small>${codes.length ? codes.map(c => `<span class="chip">${c === KEY_ALL ? 'Key chung' : 'Mã ' + c}</span>`).join(' ') : 'Tô 1 phiếu làm đáp án rồi quét.'}</small></div><span class="go">›</span></a>
    <a class="step ${codes.length ? '' : 'disabled'}" href="#/scan/${id}/sheet"><span class="num">2</span><div><b>Quét bài học sinh</b><small>${all.length ? `Đã quét ${all.length} bài. Bấm để quét tiếp` : 'Đưa từng phiếu vào camera'}</small></div><span class="go">›</span></a>
    <a class="step ${all.length ? '' : 'disabled'}" href="#/r/${id}"><span class="num">3</span><div><b>Bảng điểm & Báo cáo</b><small>${review ? `<span class="warn-txt">⚠ ${review} bài cần xem lại</span>` : 'Xuất Excel, biên bản nhận xét'}</small></div><span class="go">›</span></a>
    ${recent.length ? `<h2 class="sec">Vừa quét</h2><div class="recent">${recent.map(x => `<a href="#/s/${x.scan.id}" class="${needsReview(x) ? 'rv' : ''}"><span>${esc(label(x.scan))}</span><small>${new Date(x.scan.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</small><b>${fmt(x.score)}</b></a>`).join('')}</div>` : ''}
    <div class="links">
      <button class="link" id="manual">⌨ Nhập Key bằng tay</button>
      ${codes.map(c => `<button class="link" data-code="${c}">Xem Key ${keyName(c)}</button>`).join('')}
      <button class="link danger" id="del">Xoá bài kiểm tra</button>
    </div>
  </main>`;
  $('#edit').onclick = () => examForm(e);
  $<HTMLSelectElement>('#grader-sel').onchange = async ev => {
    const v = (ev.target as HTMLSelectElement).value;
    if (v === '__add') { graderForm(async gr => { await exams.put({ ...(await exams.get(id))!, grader: gr.id }); route(); }); (ev.target as HTMLSelectElement).value = e.grader || ''; return; }
    await exams.put({ ...(await exams.get(id))!, grader: v || undefined }); route();
  };
  $('#sh-create')?.addEventListener('click', async ev => {
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = 'Đang tạo mã…';
    try { const f = await createShare(e); await route(); shareSheet(f); } catch (err: any) { toast(err.message, 3500); b.disabled = false; b.textContent = '🔗 Chia sẻ Key cho giáo viên khác'; }
  });
  $('#sh-show')?.addEventListener('click', () => shareSheet(e));
  $('#sh-stop')?.addEventListener('click', async () => {
    if (!confirm(`Ngừng chia sẻ mã ${e.share!.code}? Mã sẽ không dùng được nữa và kết quả các giáo viên khác đã gửi (chưa gom) sẽ bị xoá. Bài đã gom về máy này vẫn giữ nguyên.`)) return;
    try { await stopShare(e); toast('Đã ngừng chia sẻ'); route(); } catch (err: any) { toast(err.message, 3500); }
  });
  $('#sh-gather')?.addEventListener('click', async ev => {
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = 'Đang gom…';
    try { const r = await gatherResults(e); toast(r.teachers ? `Đã gom ${r.added + r.updated} bài từ ${r.teachers} giáo viên` : 'Chưa có giáo viên nào gửi kết quả', 3500); route(); }
    catch (err: any) { toast(err.message, 3500); b.disabled = false; b.textContent = '📥 Gom kết quả'; }
  });
  $('#sh-sendres')?.addEventListener('click', async ev => {
    let name = senderName();
    if (!name) { name = (prompt('Tên của thầy/cô (để người tạo biết bài của ai):', '') || '').trim(); if (!name) return; senderName(name); }
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = 'Đang gửi…';
    try { const n = await sendResults(e); toast(`Đã gửi ${n} bài cho người tạo`); route(); } catch (err: any) { toast(err.message, 3500); b.disabled = false; b.textContent = '📤 Gửi kết quả cho người tạo'; }
  });
  if (e.share?.role === 'owner' && e.share.pending) syncShare(id);
  if (e.share?.role === 'member') checkUpdate(e).then(u => {
    const box = document.getElementById('sh-upd'); if (!u || !box) return;
    box.innerHTML = `<div class="warn updbox">🔔 Người tạo vừa cập nhật Key. <button class="big primary" id="sh-apply">Áp dụng Key mới</button></div>`;
    $('#sh-apply').onclick = async () => { await applyUpdate(e, u); toast('Đã cập nhật Key, điểm được chấm lại'); route(); };
  });
  $<HTMLInputElement>('#code-use').onchange = async ev => {
    const on = (ev.target as HTMLInputElement).checked, fresh = (await exams.get(id))!;
    const ks = Object.keys(fresh.keys);
    if (!on && ks.length > 1 && !confirm(`Đang có ${ks.length} Key (mã ${ks.join(', ')}). Tắt mã đề sẽ chỉ giữ Key mã ${ks[0]} làm Key chung. Tiếp tục?`)) { (ev.target as HTMLInputElement).checked = true; return; }
    if (!on && ks.length) fresh.keys = { [KEY_ALL]: fresh.keys[ks[0]] };
    if (on && fresh.keys[KEY_ALL]) { toast('Hãy quét lại Key theo từng mã đề'); fresh.keys = {}; }
    await exams.put({ ...fresh, useCode: on }); syncShare(id); toast(on ? 'Đã bật: dùng mã đề' : 'Đã tắt: dùng chung 1 Key'); route();
  };
  $('#manual').onclick = () => keyEditor(e, '', new Array(e.numQuestions).fill(''));
  app.querySelectorAll<HTMLElement>('[data-code]').forEach(b => b.onclick = () => keyEditor(e, b.dataset.code!, e.keys[b.dataset.code!]));
  $('#del').onclick = async () => { if (confirm(`Xoá "${e.name}" và toàn bộ ${all.length} bài đã quét? Không thể hoàn tác.`)) { await exams.del(id); go('#/'); } };
}

function answerGrid(n: number, answers: string[], opts: { key?: string[]; flags?: string[][]; dbl?: Record<number, string> } = {}) {
  let h = '<div class="agrid">';
  for (let i = 0; i < n; i++) {
    const a = answers[i] || '', k = opts.key?.[i], fl = opts.flags?.[i] || [];
    const cls = fl.includes('unsure') ? 'unsure' : a === '*' ? 'double' : !a ? 'blank' : '';
    h += `<div class="aq ${cls}" data-q="${i}"><span class="qn">${i + 1}</span>${'ABCD'.split('').map(c =>
      `<button data-c="${c}" class="${a === c ? (k ? (k === c ? 'ok' : 'bad') : 'on') : a === '*' && opts.dbl?.[i]?.includes(c) ? 'dbl' : ''} ${k === c ? 'key' : ''}">${c}</button>`).join('')}</div>`;
  }
  return h + '</div>';
}
function bindGrid(root: HTMLElement, answers: string[], onChange?: () => void) {
  root.querySelectorAll<HTMLElement>('.aq').forEach(row => row.querySelectorAll<HTMLButtonElement>('button').forEach(b => b.onclick = () => {
    const q = +row.dataset.q!, c = b.dataset.c!;
    answers[q] = answers[q] === c ? '' : c;
    row.classList.remove('unsure', 'double', 'blank');
    row.querySelectorAll('button').forEach(x => x.classList.remove('on', 'ok', 'bad', 'dbl'));
    if (answers[q]) b.classList.add('on'); onChange?.();
  }));
}

function keyEditor(e: Exam, code: string, answers: string[], flags?: string[][], after?: () => void) {
  const a = answers.slice(0, e.numQuestions);
  const issues = a.map((x, i) => (!x || x === '*' || flags?.[i]?.includes('unsure')) ? i + 1 : 0).filter(Boolean);
  const s = sheet(`<h2>Key đáp án</h2>
    ${e.useCode === false ? '<p class="muted">Không dùng mã đề: Key này dùng chung cho cả lớp.</p>' : `<label>Mã đề<input id="k-code" inputmode="numeric" value="${esc(code.includes('?') || code === KEY_ALL ? '' : code)}" placeholder="VD: 101"></label>`}
    <label>Gõ nhanh (tuỳ chọn): <input id="k-quick" placeholder="ABCDABCD..." autocapitalize="characters"></label>
    ${issues.length ? `<p class="warn">⚠ Kiểm tra lại câu: ${issues.join(', ')}</p>` : ''}
    <div id="k-grid">${answerGrid(e.numQuestions, a, { flags })}</div>
    <button class="big primary" id="k-ok">Lưu Key</button>`);
  bindGrid($('#k-grid', s), a);
  $<HTMLInputElement>('#k-quick', s).oninput = ev => {
    const v = (ev.target as HTMLInputElement).value.toUpperCase().replace(/[^ABCD]/g, '');
    for (let i = 0; i < e.numQuestions; i++) a[i] = v[i] || a[i] || '';
    $('#k-grid', s).innerHTML = answerGrid(e.numQuestions, a); bindGrid($('#k-grid', s), a);
  };
  $('#k-ok', s).onclick = async () => {
    const noCode = e.useCode === false;
    const c = noCode ? KEY_ALL : $<HTMLInputElement>('#k-code', s).value.trim();
    if (!noCode && !/^\d{1,3}$/.test(c)) return toast('Nhập mã đề (số)');
    const miss = a.map((x, i) => !/^[ABCD]$/.test(x) ? i + 1 : 0).filter(Boolean);
    if (miss.length && !confirm(`Câu ${miss.join(', ')} chưa có đáp án. Vẫn lưu?`)) return;
    const fresh = (await exams.get(e.id))!;
    if (code && code !== c && fresh.keys[code] && !flags) delete fresh.keys[code];
    const kc = noCode ? KEY_ALL : c.padStart(3, '0');
    if (noCode) fresh.keys = {};
    fresh.keys[kc] = a.map(x => /^[ABCD]$/.test(x) ? x : '');
    await exams.put(fresh); syncShare(fresh.id); s.remove(); toast(noCode ? 'Đã lưu Key dùng chung' : `Đã lưu Key mã đề ${kc}`);
    after ? after() : route();
  };
  return s;
}

/* ============ Màn hình quét ============ */
async function pageScan(id: string, mode: 'key' | 'sheet') {
  let e = (await exams.get(id))!; if (!e) return go('#/');
  if (!graders.get(e.grader)) {
    // Bắt buộc chọn người chấm trước khi quét
    const chosen = await pickGrader(e);
    if (!chosen) return go('#/e/' + id);
    e = (await exams.get(id))!;
  }
  setCtx(e);
  let count = (await scans.byExam(id)).length;
  app.innerHTML = `<div class="scan">
    <video id="v" playsinline muted autoplay></video><canvas id="ov"></canvas>
    <header class="bar glass"><a class="back" href="#/e/${id}">‹</a><h1>${mode === 'key' ? 'Quét Key' : 'Quét bài'}</h1><div class="right"><span class="pill" id="cnt">${mode === 'key' ? (Object.keys(e.keys).length ? 'Key: ' + Object.keys(e.keys).map(keyName).join(', ') : 'Chưa có Key') : count + ' bài'}</span></div></header>
    <div class="guide"><div></div></div>
    <div class="status" id="st">Đưa phiếu vào khung, thấy đủ 6 ô vuông đen</div>
    <div class="last" id="last"></div>
    <div class="controls">
      <label class="ctl">🖼<input type="file" accept="image/*" id="file" hidden><small>Ảnh</small></label>
      <button class="shutter" id="shot" aria-label="Chụp"></button>
      <button class="ctl" id="torch">🔦<small>Đèn</small></button>
    </div>
    <div class="start" id="start"><button class="big primary">▶ Bắt đầu quét</button><p class="muted">Cho phép dùng camera khi được hỏi</p></div>
  </div>`;
  const v = $<HTMLVideoElement>('#v'), ov = $<HTMLCanvasElement>('#ov'), st = $('#st');
  let stream: MediaStream | null = null, alive = true, busy = false, paused = false;
  let stableN = 0, lastC: any = null, waitRemoval = false, missN = 0, lastDetect = 0;
  const small = document.createElement('canvas'), sctx = small.getContext('2d', { willReadFrequently: true })!;
  const full = document.createElement('canvas'), fctx = full.getContext('2d', { willReadFrequently: true })!;

  async function startCam() {
    unlockAudio();
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      v.srcObject = stream; await v.play();
      $('#start').remove(); loop();
    } catch (err: any) {
      st.textContent = 'Không mở được camera: ' + (err?.name === 'NotAllowedError' ? 'chưa cấp quyền. Vào Cài đặt → Safari/Chrome → Camera → Cho phép.' : err?.message || err) + ' Có thể dùng nút 🖼 Ảnh.';
      $('#start')?.remove();
    }
  }
  $('#start button').onclick = startCam;
  const onVis = () => { if (document.hidden) { stream?.getTracks().forEach(t => t.stop()); stream = null; } else if (alive && !stream && !$('#start')) startCam(); };
  document.addEventListener('visibilitychange', onVis);
  cleanup = () => { alive = false; stream?.getTracks().forEach(t => t.stop()); document.removeEventListener('visibilitychange', onVis); };

  $('#torch').onclick = async () => {
    const tr: any = stream?.getVideoTracks()[0]; if (!tr) return;
    const on = !(tr.getSettings?.().torch);
    try { await tr.applyConstraints({ advanced: [{ torch: on }] }); } catch { toast('Thiết bị không hỗ trợ bật đèn từ trình duyệt'); }
  };
  $('#shot').onclick = () => { if (v.videoWidth) capture(true); };
  $<HTMLInputElement>('#file').onchange = async ev => {
    const f = (ev.target as HTMLInputElement).files?.[0]; if (!f) return;
    st.textContent = 'Đang đọc ảnh…'; handle(await read(await fileToImageData(f)));
    (ev.target as HTMLInputElement).value = '';
  };

  function drawOverlay(c: any, sw: number, sh: number) {
    const W = ov.clientWidth, H = ov.clientHeight, dpr = devicePixelRatio || 1;
    if (ov.width !== W * dpr) { ov.width = W * dpr; ov.height = H * dpr; }
    const x = ov.getContext('2d')!; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
    if (!c) return;
    const s = Math.max(W / sw, H / sh), ox = (W - sw * s) / 2, oy = (H - sh * s) / 2;
    const P = (p: number[]) => [p[0] * s + ox, p[1] * s + oy];
    x.strokeStyle = stableN >= 2 ? '#22c55e' : '#facc15'; x.lineWidth = 4; x.beginPath();
    ['TL', 'TR', 'MR', 'BR', 'BL', 'ML'].forEach((k, i) => { const [px, py] = P(c[k]); i ? x.lineTo(px, py) : x.moveTo(px, py); });
    x.closePath(); x.stroke();
    x.fillStyle = x.strokeStyle; ['TL', 'TR', 'MR', 'BR', 'BL', 'ML'].forEach(k => { const [px, py] = P(c[k]); x.beginPath(); x.arc(px, py, 7, 0, 7); x.fill(); });
  }

  async function loop() {
    while (alive) {
      await new Promise(r => requestAnimationFrame(r));
      if (busy || paused || !v.videoWidth || document.querySelector('.sheet-wrap')) continue;
      const now = performance.now(); if (now - lastDetect < 100) continue; lastDetect = now; // ~10 lần/giây: đỡ nóng máy, tốn pin
      busy = true;
      const vw = v.videoWidth, vh = v.videoHeight, k = 480 / Math.min(vw, vh);
      small.width = Math.round(vw * k); small.height = Math.round(vh * k);
      sctx.drawImage(v, 0, 0, small.width, small.height);
      const r = await detect(sctx.getImageData(0, 0, small.width, small.height));
      if (!alive) return;
      const c = r.corners;
      if (c) {
        missN = 0;
        const diag = Math.hypot(c.TL[0] - c.BR[0], c.TL[1] - c.BR[1]);
        const moved = lastC ? Math.max(...(['TL', 'TR', 'BR', 'BL'] as const).map(k => Math.hypot(c[k][0] - lastC[k][0], c[k][1] - lastC[k][1]))) / diag : 1;
        stableN = moved < 0.02 ? stableN + 1 : 0; lastC = c;
        const tooSmall = diag < Math.min(small.width, small.height) * 0.6;
        if (waitRemoval) st.textContent = '✓ Đã chấm. Đưa phiếu tiếp theo vào';
        else if (tooSmall) st.textContent = 'Đưa điện thoại lại gần hơn';
        else st.textContent = stableN >= 2 ? 'Giữ yên…' : 'Đã thấy phiếu, giữ yên tay';
        drawOverlay(c, small.width, small.height);
        if (!waitRemoval && !tooSmall && stableN >= 3) { busy = false; await capture(false); continue; }
      } else {
        stableN = 0; lastC = null; drawOverlay(null, 1, 1);
        if (++missN >= 4 && waitRemoval) waitRemoval = false;
        if (!waitRemoval) st.textContent = 'Đưa phiếu vào khung, thấy đủ 6 ô vuông đen';
      }
      busy = false;
    }
  }

  async function capture(manual: boolean) {
    busy = true; st.textContent = 'Đang chấm…';
    full.width = v.videoWidth; full.height = v.videoHeight; fctx.drawImage(v, 0, 0);
    const out = await read(fctx.getImageData(0, 0, full.width, full.height));
    busy = false;
    if (out.error) { if (manual) { beep('warn'); st.textContent = out.error; } stableN = 0; return; }
    await handle(out);
  }

  async function handle(out: Awaited<ReturnType<typeof read>>) {
    if (out.error || !out.result) { beep('warn'); st.textContent = out.error || 'Lỗi'; return; }
    const r = out.result;
    waitRemoval = true; stableN = 0;
    if (mode === 'key') {
      paused = true; beep('ok');
      keyEditor(e, r.code, r.answers, r.flags, async () => { e = (await exams.get(id))!; $('#cnt').textContent = 'Key: ' + Object.keys(e.keys).map(keyName).join(', '); st.textContent = 'Đã lưu. Quét Key mã đề khác, hoặc bấm ‹ để quay lại'; });
      const obs = new MutationObserver(() => { if (!document.querySelector('.sheet-wrap')) { paused = false; obs.disconnect(); } });
      obs.observe(document.body, { childList: true });
      return;
    }
    e = (await exams.get(id))!;
    const prev = await scans.byExam(id);
    const same = prev.find(p => p.sbd === r.sbd && p.code === r.code && p.answers.join() === r.answers.join());
    if (same) { beep('dup'); showLast(grade(e, same, prev), 'Phiếu này đã quét rồi'); return; }
    const dupe = r.sbd && !r.sbd.includes('?') ? prev.find(p => p.sbd === r.sbd) : undefined;
    let replaceId: string | undefined;
    if (dupe) {
      beep('dup'); paused = true;
      const old = grade(e, dupe, prev);
      const choice = await new Promise<'replace' | 'keep' | 'skip'>(res => {
        const sh = sheet(`<h2>SBD ${esc(r.sbd)} đã có</h2><p>Bài cũ: <b>${fmt(old.score)} điểm</b>${old.key ? ` (${old.correct}/${e.numQuestions} câu)` : ''}, quét lúc ${new Date(dupe.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}.</p>
          <button class="big primary" id="dp-r">Thay bài cũ bằng bài vừa quét</button><button class="big" id="dp-k">Giữ cả hai (khác học sinh)</button><button class="link" id="dp-s">Bỏ qua bài vừa quét</button>`);
        const done = (v: 'replace' | 'keep' | 'skip') => { sh.remove(); res(v); };
        $('#dp-r', sh).onclick = () => done('replace'); $('#dp-k', sh).onclick = () => done('keep'); $('#dp-s', sh).onclick = () => done('skip');
        sh.addEventListener('click', ev => { if (ev.target === sh) res('skip'); });
      });
      paused = false;
      if (choice === 'skip') { st.textContent = 'Đã bỏ qua. Đưa phiếu tiếp theo vào'; return; }
      if (choice === 'replace') replaceId = dupe.id;
    }
    const warnings = r.digitIssues as string[];
    const dbl: Record<number, string> = {};
    r.answers.forEach((a: string, q: number) => { if (a === '*') dbl[q] = 'ABCD'.split('').filter((_, k) => r.fills[q][k] >= r.threshold).join(''); });
    const no = prev.reduce((m, p) => Math.max(m, p.no ?? 0), 0) + 1;
    const s: Scan = { id: uid(), examId: id, no, sbd: r.sbd, code: r.code, answers: r.answers, flags: r.flags, warnings, dbl, image: out.image, nameImage: out.nameImage, createdAt: Date.now() };
    if (replaceId) { const o = prev.find(p => p.id === replaceId)!; s.id = o.id; s.no = o.no; s.name = o.name; await scans.put(s); }
    else { await scans.put(s); count++; }
    if (replaceId) prev.splice(prev.findIndex(p => p.id === replaceId), 1);
    const g = grade(e, s, [...prev, s]);
    beep(needsReview(g) ? 'warn' : 'ok');
    const cntEl = document.getElementById('cnt'); if (cntEl) cntEl.textContent = count + ' bài';
    showLast(g);
  }
  function showLast(g: Graded, msg = '') {
    const rv = needsReview(g);
    const lastEl = document.getElementById('last'); if (!lastEl) return;
    lastEl.innerHTML = `<a href="#/s/${g.scan.id}" class="lastcard ${rv ? 'rv' : ''}">
      <div><small>${g.scan.sbd ? 'SBD' : 'Không SBD'}</small><b>${esc(label(g.scan))}</b></div>${e.useCode === false ? '' : `<div><small>Mã đề</small><b>${esc(g.scan.code)}</b></div>`}
      <div><small>Đúng</small><b>${g.key ? g.correct + '/' + e.numQuestions : '—'}</b></div><div><small>Điểm</small><b class="score">${fmt(g.score)}</b></div>
      ${msg || g.notes.length ? `<p>${esc(msg || g.notes.join(' · '))}</p>` : ''}</a>`;
  }
}

/* ============ Bảng điểm ============ */
async function pageResults(id: string) {
  const e = await exams.get(id); if (!e) return go('#/');
  setCtx(e);
  const all = await scans.byExam(id);
  const g = all.map(s => grade(e, s, all)).sort((a, b) => bySbd(a.scan, b.scan));
  const filter = sessionStorage.getItem('flt') === '1';
  const rows = filter ? g.filter(needsReview) : g, nrv = g.filter(needsReview).length;
  const sc = g.filter(x => x.score != null).map(x => x.score!);
  app.innerHTML = header('Bảng điểm', `#/e/${id}`) + `
  <main>
    <div class="kpis"><div><b>${g.length}</b><small>bài</small></div><div><b>${fmt(sc.reduce((a, b) => a + b, 0) / (sc.length || 1))}</b><small>điểm TB</small></div><div class="${nrv ? 'warnk' : ''}"><b>${nrv}</b><small>cần xem lại</small></div></div>
    <button class="big primary" id="finish">✅ Hoàn tất & gửi email</button>
    ${e.sentMailAt ? `<p class="muted small center">Đã gửi báo cáo lúc ${new Date(e.sentMailAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}${graders.get(e.grader) ? ' tới ' + esc(graders.get(e.grader)!.email) : ''}</p>` : ''}
    <div class="row2"><button class="big" id="xl">⬇ Xuất Excel</button><a class="big" href="#/rep/${id}">📄 Biên bản</a></div>
    <label class="chk"><input type="checkbox" id="flt" ${filter ? 'checked' : ''}> Chỉ hiện bài cần xem lại</label>
    <table class="tbl"><thead><tr><th>SBD</th>${e.useCode === false ? '' : '<th>Mã</th>'}<th>Đúng</th><th>Điểm</th><th></th></tr></thead><tbody>
    ${rows.map(x => `<tr data-id="${x.scan.id}" class="${needsReview(x) ? 'rv' : ''}"><td>${x.scan.sbd ? esc(x.scan.sbd) : `<span class="nosbd">${esc(label(x.scan))}</span>${x.scan.nameImage ? `<img class="nthumb" data-img="${x.scan.id}">` : ''}`}${needsReview(x) ? `<small class="why">${esc(x.notes.filter(n => /xem lại|Trùng|chưa đọc|Thiếu SBD|Chưa có Key|nhiều ô|khác Key/.test(n)).join(' · '))}</small>` : ''}</td>${e.useCode === false ? '' : `<td>${esc(x.scan.code)}</td>`}<td>${x.key ? x.correct : '—'}</td><td><b>${fmt(x.score)}</b></td><td class="note">${x.scan.edited ? '✓' : needsReview(x) ? '⚠' : ''}</td></tr>`).join('')}
    </tbody></table>
  </main>`;
  app.querySelectorAll<HTMLElement>('tr[data-id]').forEach(r => r.onclick = () => go('#/s/' + r.dataset.id));
  app.querySelectorAll<HTMLImageElement>('img[data-img]').forEach(im => { const sc = all.find(x => x.id === im.dataset.img); if (sc?.nameImage) im.src = URL.createObjectURL(sc.nameImage); });
  $<HTMLInputElement>('#flt').onchange = ev => { sessionStorage.setItem('flt', (ev.target as HTMLInputElement).checked ? '1' : '0'); route(); };
  $('#xl').onclick = () => exportExcel(e, g);
  $('#finish').onclick = () => finishAndSend(e, g);
}

/* ============ Chi tiết một bài ============ */
async function pageScanDetail(sid: string) {
  const s = await scans.get(sid); if (!s) return history.back();
  const e = (await exams.get(s.examId))!, all = await scans.byExam(s.examId);
  setCtx(e);
  const answers = s.answers.slice();
  const g = grade(e, s, all);
  app.innerHTML = header(s.sbd ? 'SBD ' + s.sbd : label(s), `#/r/${e.id}`, `<button class="icon danger" id="del">🗑</button>`) + `
  <main>
    <div class="lastcard static"><div><small>Đúng</small><b>${g.key ? g.correct + '/' + e.numQuestions : '—'}</b></div><div><small>Điểm</small><b class="score" id="sc">${fmt(g.score)}</b></div><div><small>Key</small><b>${g.keyCode ? keyName(g.keyCode) : '—'}</b></div></div>
    ${s.from ? `<p class="muted">📥 Bài do <b>${esc(s.from)}</b> chấm và gửi về</p>` : ''}
    ${g.notes.length ? `<p class="warn">⚠ ${esc(g.notes.join(' · '))}</p>` : ''}
    ${s.nameImage ? `<img class="nameimg" src="${URL.createObjectURL(s.nameImage)}" alt="Họ tên">` : ''}
    <label>Họ tên<input id="d-name" value="${esc(s.name ?? '')}" placeholder="Gõ tên học sinh (nếu cần)"></label>
    <div class="row2"><label>SBD<input id="d-sbd" inputmode="numeric" value="${esc(s.sbd)}" placeholder="Nhập SBD"></label>${e.useCode === false ? `<input type="hidden" id="d-code" value="${esc(s.code)}">` : `<label>Mã đề<input id="d-code" inputmode="numeric" value="${esc(s.code)}"></label>`}</div>
    <p class="muted">Bấm vào ô để sửa. <span class="lg ok">đúng</span> <span class="lg bad">sai</span> <span class="lg key">đáp án</span> <span class="lg unsure">cần xem</span> <span class="lg dbl">tô nhiều ô</span></p>
    <div id="grid">${answerGrid(e.numQuestions, answers, { key: g.key, flags: s.edited ? [] : s.flags, dbl: s.dbl })}</div>
    <button class="big primary" id="save">✓ Lưu & đánh dấu đã kiểm tra</button>
    ${s.image ? `<details><summary>Xem ảnh phiếu</summary><canvas id="img"></canvas></details>` : ''}
  </main>`;
  bindGrid($('#grid'), answers);
  $('#save').onclick = async () => {
    const sbd = $<HTMLInputElement>('#d-sbd').value.trim(), code = $<HTMLInputElement>('#d-code').value.trim();
    const name = $<HTMLInputElement>('#d-name').value.trim();
    await scans.put({ ...s, sbd, code, name, answers, edited: true, warnings: s.warnings.filter(w => !(/SBD/.test(w) && !sbd.includes('?')) && !(/Mã đề/.test(w) && !code.includes('?'))) });
    toast('Đã lưu'); history.back();
  };
  $('#del').onclick = async () => { if (confirm('Xoá bài này?')) { await scans.del(sid); history.back(); } };
  if (s.image) drawReview($<HTMLCanvasElement>('#img'), s, g);
}

async function drawReview(c: HTMLCanvasElement, s: Scan, g: Graded, showFills?: number[][]) {
  const bmp = await createImageBitmap(s.image!);
  c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d')!; x.drawImage(bmp, 0, 0);
  const k = bmp.width / template.width, R = template.bubbleRadius * k;
  let q = 0;
  template.blocks.filter(b => b.type === 'mcq').forEach(b => b.cells.forEach(row => {
    const a = s.answers[q], key = g.key?.[q];
    row.forEach(([bx, by], ci) => {
      const ch = 'ABCD'[ci], X = bx * k, Y = by * k;
      if (key === ch) { x.strokeStyle = '#16a34a'; x.lineWidth = 3; x.beginPath(); x.arc(X, Y, R + 2, 0, 7); x.stroke(); }
      if (a === ch || (a === '*' && showFills)) {
        x.fillStyle = key ? (key === ch ? 'rgba(22,163,74,.45)' : 'rgba(220,38,38,.5)') : 'rgba(37,99,235,.45)';
        x.beginPath(); x.arc(X, Y, R, 0, 7); x.fill();
      }
    });
    q++;
  }));
}

/* ============ Biên bản ============ */
async function pageReport(id: string) {
  const e = await exams.get(id); if (!e) return go('#/');
  setCtx(e);
  const all = await scans.byExam(id), g = all.map(s => grade(e, s, all));
  const st = stats(e, g);
  const groups = st ? perCode(e, g) : null;
  if (!st) { app.innerHTML = header('Biên bản', `#/r/${id}`) + '<main><p class="muted center">Chưa có bài nào chấm được điểm.</p></main>'; return; }
  const sig = `${st.n}|${st.mean.toFixed(3)}`;
  const stale = !!e.note && e.noteSig !== sig;
  const note = e.note && !stale ? e.note : comments(st, groups);
  const maxH = Math.max(...st.hist, 1);
  app.innerHTML = header('Biên bản báo cáo', `#/r/${id}`, `<button class="icon" id="print">🖨</button>`) + `
  <main class="report">
    <h2 class="center">BIÊN BẢN BÁO CÁO KẾT QUẢ KIỂM TRA</h2>
    <p class="center"><b>${esc(e.name)}</b>${e.className ? ' · Lớp ' + esc(e.className) : ''} · ${new Date().toLocaleDateString('vi-VN')}</p>
    <table class="tbl info"><tr><td>Số bài</td><td>${st.n}</td><td>Điểm TB</td><td>${fmt(st.mean)}</td></tr>
      <tr><td>Cao nhất</td><td>${fmt(st.max)}</td><td>Thấp nhất</td><td>${fmt(st.min)}</td></tr>
      <tr><td>Trung vị</td><td>${fmt(st.median)}</td><td>Độ lệch chuẩn</td><td>${fmt(st.sd)}</td></tr>
      <tr><td>Tỉ lệ ≥ 5đ</td><td>${Math.round(st.passRate * 100)}%</td><td>Số câu</td><td>${e.numQuestions}</td></tr></table>
    ${e.totalScore !== 10 ? `<p class="muted">Thống kê quy về thang 10.</p>` : ''}
    <h3>Xếp loại</h3>
    <table class="tbl"><tr>${st.bands.map(b => `<th>${b.name}</th>`).join('')}</tr><tr>${st.bands.map(b => `<td>${b.count} (${Math.round(b.count / st.n * 100)}%)</td>`).join('')}</tr></table>
    <h3>Phổ điểm</h3>
    <svg viewBox="0 0 330 150" class="hist">${st.hist.map((h, i) => `<rect x="${8 + i * 29}" y="${120 - h / maxH * 100}" width="22" height="${h / maxH * 100}" rx="2"/><text x="${19 + i * 29}" y="136">${i}</text>${h ? `<text x="${19 + i * 29}" y="${115 - h / maxH * 100}">${h}</text>` : ''}`).join('')}<text x="165" y="149" class="ax">điểm</text></svg>
    <h3>Nhận xét</h3>
    ${stale ? '<p class="warn noprint">Số liệu đã thay đổi (thêm bài hoặc sửa điểm) nên nhận xét được viết lại theo số liệu mới.</p>' : ''}
    <textarea id="note" rows="12">${esc(note)}</textarea>
    <div class="noprint row2"><button class="big" id="regen">↻ Tạo lại nhận xét</button><button class="big primary" id="xl">⬇ Excel</button></div>
    <h3>Phân tích từng câu${groups ? ' (theo mã đề)' : ''}</h3>
    ${groups ? `<p class="muted small">Các mã đề có đáp án khác nhau (đảo câu) nên mỗi mã đề phân tích riêng.</p><div class="chips noprint">${groups.map((x, i) => `<button class="chipbtn ${i ? '' : 'on'}" data-gc="${i}">Mã ${x.code} · ${x.st.n} bài</button>`).join('')}</div>` : ''}
    ${(groups || [{ code: '', st }]).map((x, i) => `<div class="qtab" data-gi="${i}" ${i ? 'hidden' : ''}>${groups ? `<p class="printonly"><b>Mã đề ${x.code}</b> (${x.st.n} bài)</p>` : ''}<table class="tbl small"><thead><tr><th>Câu</th><th>ĐA</th><th>% đúng</th><th>Độ khó</th><th>Phân biệt</th><th>Hay chọn sai</th></tr></thead><tbody>
    ${x.st.q.map(q => `<tr class="${q.pCorrect < 0.4 ? 'rv' : ''}"><td>${q.q}</td><td>${q.key}</td><td>${Math.round(q.pCorrect * 100)}%</td><td>${difficulty(q.pCorrect)}</td><td>${fmt(q.disc)} ${discLabel(q.disc)}</td><td>${q.topWrong && q.topWrongP > 0 ? `${q.topWrong} (${Math.round(q.topWrongP * 100)}%)` : ''}</td></tr>`).join('')}
    </tbody></table></div>`).join('')}
    <div class="sign"><div>Người lập biểu<br><br><br><br>${esc(e.teacher || '')}</div><div>Tổ trưởng chuyên môn<br><br><br><br></div></div>
  </main>`;
  const ta = $<HTMLTextAreaElement>('#note');
  const fit = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }; fit();
  ta.oninput = async () => { fit(); await exams.put({ ...(await exams.get(id))!, note: ta.value, noteSig: sig }); };
  $('#regen').onclick = async () => { ta.value = comments(st, groups); fit(); await exams.put({ ...(await exams.get(id))!, note: '', noteSig: '' }); };
  $('#print').onclick = () => window.print();
  $('#xl').onclick = async () => exportExcel((await exams.get(id))!, g);
  app.querySelectorAll<HTMLButtonElement>('[data-gc]').forEach(b => b.onclick = () => {
    app.querySelectorAll('[data-gc]').forEach(x => x.classList.toggle('on', x === b));
    app.querySelectorAll<HTMLElement>('.qtab').forEach(t => t.hidden = t.dataset.gi !== b.dataset.gc);
  });
}

/* ============ Cài đặt ============ */
function pageSettings() {
  const gl = graders.all();
  const ini = (n: string) => esc((n.trim().split(/\s+/).pop() || '?').charAt(0).toUpperCase());
  app.innerHTML = `
  <section class="hero hero-sm">
    <div class="hero-top"><a class="back-light" href="#/" aria-label="Quay lại">‹</a><img class="logo-img" src="logo-mark.png" alt=""><div class="brand"><small>PHẦN MỀM CHẤM TRẮC NGHIỆM</small><b>Cài đặt</b></div></div>
    <div class="hero-kpi two"><div><b>${gl.length}</b><small>người chấm</small></div><div><b id="set-n">…</b><small>bài kiểm tra trên máy</small></div></div>
  </section>
  <main class="home">
    <h2 class="sec">👥 Nhân sự chấm bài</h2>
    <div class="group">
      ${gl.map(x => `<div class="grow"><span class="av">${ini(x.name)}</span><div class="gtxt"><b>${esc(x.name)}</b><small>${esc(x.email)}</small></div><button class="link" data-ge="${x.id}">Sửa</button><button class="link danger" data-gd="${x.id}">Xoá</button></div>`).join('') || '<div class="grow empty-row"><span class="av ghost">?</span><div class="gtxt"><b>Chưa có người chấm</b><small>Thêm tên và email để nhận báo cáo khi bấm “Hoàn tất &amp; gửi”</small></div></div>'}
      <button class="grow add" id="g-add"><span class="av plus">＋</span><div class="gtxt"><b>Thêm người chấm</b></div><span class="go">›</span></button>
    </div>
    <h2 class="sec">💾 Dữ liệu</h2>
    <div class="group">
      <button class="grow" id="bk"><span class="ic">⬇</span><div class="gtxt"><b>Sao lưu dữ liệu</b><small>Lưu toàn bộ bài, phiếu và nhân sự ra file .json</small></div><span class="go">›</span></button>
      <label class="grow"><span class="ic">⬆</span><div class="gtxt"><b>Khôi phục từ file</b><small>Nạp lại từ file sao lưu, kể cả từ máy khác</small></div><span class="go">›</span><input type="file" accept=".json,application/json" id="rs" hidden></label>
    </div>
    <div class="tipcard install"><div class="empty-ic">🔒</div><p><b>Dữ liệu chỉ lưu trên máy này.</b> Nên sao lưu sau mỗi đợt chấm.<br><span class="muted">Trên iPhone, hãy cài app ra màn hình chính để Safari không tự xoá dữ liệu.</span></p></div>
    <h2 class="sec">🛠 Công cụ</h2>
    <div class="group">
      <a class="grow" href="#/debug"><span class="ic">🔍</span><div class="gtxt"><b>Kiểm tra nhận diện</b><small>Soi ảnh phiếu sau khi nắn phẳng và độ đậm từng ô</small></div><span class="go">›</span></a>
      <div class="grow"><span class="ic">📄</span><div class="gtxt"><b>Mẫu phiếu</b><small>${esc(template.name)}</small></div></div>
    </div>
    ${FOOTER}
  </main>`;
  exams.all().then(l => { const el = document.getElementById('set-n'); if (el) el.textContent = String(l.length); });
  $('#g-add').onclick = () => graderForm();
  app.querySelectorAll<HTMLElement>('[data-ge]').forEach(b => b.onclick = () => graderForm(undefined, graders.get(b.dataset.ge)));
  app.querySelectorAll<HTMLElement>('[data-gd]').forEach(b => b.onclick = () => { const x = graders.get(b.dataset.gd)!; if (confirm(`Xoá ${x.name}?`)) { graders.save(graders.all().filter(y => y.id !== x.id)); route(); } });
  $('#bk').onclick = async () => {
    const d = new Date(), ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await saveFile(await backup(), `uranus-omr-saoluu-${ds}.json`);
  };
  $<HTMLInputElement>('#rs').onchange = async ev => {
    const f = (ev.target as HTMLInputElement).files?.[0]; if (!f) return;
    try { const r = await restore(f); toast(`Đã khôi phục ${r.exams} bài kiểm tra, ${r.scans} phiếu`); } catch (err: any) { toast('Lỗi: ' + err.message); }
  };
}

/* ============ Debug ============ */
function pageDebug() {
  app.innerHTML = header('Kiểm tra nhận diện', '#/settings') + `
  <main>
    <label class="big primary">Chọn ảnh phiếu<input type="file" accept="image/*" id="df" hidden></label>
    <p class="hint">Hiển thị ảnh sau khi nắn phẳng, khung từng ô và độ đậm (%). Viền xanh lá = máy coi là đã tô; vàng = không chắc; đỏ = tô nhiều ô.</p>
    <div id="dout"></div>
  </main>`;
  $<HTMLInputElement>('#df').onchange = async ev => {
    const f = (ev.target as HTMLInputElement).files?.[0]; if (!f) return;
    const out = $('#dout'); out.innerHTML = '<p>Đang xử lý…</p>';
    const t0 = performance.now(); const r = await read(await fileToImageData(f)); const ms = performance.now() - t0;
    if (r.error) { out.innerHTML = `<p class="warn">${esc(r.error)}</p>`; return; }
    const res = r.result, c = r.canvas!, x = c.getContext('2d')!, k = c.width / template.width, R = template.bubbleRadius * k;
    x.font = `${Math.round(9 * k * 2)}px sans-serif`; x.textAlign = 'center';
    const mark = (bx: number, by: number, v: number, sel: boolean, col: string) => {
      x.strokeStyle = sel ? col : 'rgba(0,120,255,.6)'; x.lineWidth = sel ? 3 : 1;
      x.beginPath(); x.arc(bx * k, by * k, R, 0, 7); x.stroke();
      x.fillStyle = '#0369a1'; x.fillText(String(Math.round(v * 100)), bx * k, by * k - R - 2);
    };
    let q = 0;
    template.blocks.forEach(b => {
      if (b.type === 'mcq') b.cells.forEach(row => { const a = res.answers[q], fl = res.flags[q]; row.forEach(([bx, by], ci) => mark(bx, by, res.fills[q][ci], a === 'ABCD'[ci] || (a === '*' && res.fills[q][ci] >= res.threshold), a === '*' ? '#dc2626' : fl.includes('unsure') ? '#eab308' : '#16a34a')); q++; });
      else { const f = b.id === 'sbd' ? res.sbdFills : res.codeFills, s = b.id === 'sbd' ? res.sbd : res.code; b.cells.forEach((row, d) => row.forEach(([bx, by], ci) => mark(bx, by, f[ci][d], s[ci] === String(d), '#16a34a'))); }
    });
    c.style.width = '100%';
    out.innerHTML = `<p><b>SBD:</b> ${res.sbd} · <b>Mã đề:</b> ${res.code} · <b>Ngưỡng:</b> ${Math.round(res.threshold * 100)}% · <b>Thời gian:</b> ${Math.round(ms)} ms (lõi ${res.ms} ms)</p>
      <p><b>Đáp án:</b> ${res.answers.map((a: string, i: number) => `${i + 1}${a || '–'}`).join(' ')}</p>
      ${res.digitIssues.length ? `<p class="warn">${esc(res.digitIssues.join(' · '))}</p>` : ''}`;
    out.appendChild(c);
  };
}

/* ============ Router ============ */
async function route() {
  cleanup?.(); cleanup = null;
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
window.addEventListener('hashchange', route);
route();
void band;
