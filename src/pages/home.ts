// home
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from '../db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from '../grading';
import { detect, read, fileToImageData, template } from '../omr/client';
import { beep, unlockAudio } from '../feedback';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from '../share';
import { app, esc, $, go, toast, sheet, header, copy, FOOTER, keyName, isStandalone, answerGrid, bindGrid, nav, exportExcel, buildExcel } from '../ui';
import { setCtx } from '../errors';
import { graderForm } from './staff';

/* ============ Trang chủ ============ */
// Hình phiếu thu nhỏ có 6 ô định vị (minh hoạ cách chụp)
const SHEET_SVG = `<svg viewBox="0 0 74 104" class="mini-sheet" aria-hidden="true"><rect x="1" y="1" width="72" height="102" rx="3" fill="#fff" stroke="#d6d3d1"/>
  ${[[5, 5], [63, 5], [5, 48], [63, 48], [5, 93], [63, 93]].map(([x, y]) => `<rect x="${x}" y="${y}" width="6" height="6" fill="#1c1917"/>`).join('')}
  <rect x="18" y="6" width="38" height="4" rx="2" fill="#7a1230"/>${Array.from({ length: 24 }, (_, i) => `<circle cx="${18 + (i % 4) * 6 + Math.floor(i / 12) * 26}" cy="${30 + Math.floor((i % 12) / 4) * 6 + (i % 3 === 0 ? 30 : 0)}" r="2" fill="${i % 5 === 0 ? '#1c1917' : 'none'}" stroke="#a8a29e" stroke-width=".7"/>`).join('')}</svg>`;

export async function pageHome() {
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
      <li>Vừa thấy đủ 6 ô là app tự chấm và kêu <b>bíp</b>, đưa tờ kế tiếp vào ngay</li>
      <li>Tô bằng bút chì hoặc bút bi xanh/đen. <b>Không dùng bút đỏ</b></li></ul></div>
    ${isStandalone() ? '' : `<div class="tipcard install"><div class="empty-ic">📲</div><p><b>Cài ra màn hình chính</b> để dùng như app, kể cả khi không có mạng.<br><span class="muted">iPhone: Safari → Chia sẻ → “Thêm vào MH chính”. Android: Chrome → ⋮ → “Cài đặt ứng dụng”.</span></p></div>`}
    ${FOOTER}
  </main>`;
  import('./settings').then(m => m.storageInfo()).then(t => {
    if (t.ratio > 0.8) { const w = document.createElement('div'); w.className = 'warn'; w.textContent = '⚠ Bộ nhớ app gần đầy (' + t.text + '). Vào Cài đặt để sao lưu, rồi xoá bài kiểm tra cũ.'; document.querySelector('main')?.prepend(w); }
  });
  $('#new').onclick = () => examForm();
  $('#join').onclick = () => joinForm();
}

// Mở link mã Key ngoài app đã cài: trên iPhone, app trên màn hình chính có dữ liệu riêng với Safari/Zalo
export function joinGate(code: string): boolean {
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

export function joinForm(prefill = '') {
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

export function examForm(e?: Exam) {
  const s = sheet(`<h2>${e ? 'Sửa bài kiểm tra' : 'Bài kiểm tra mới'}</h2>
    <label>Tên bài<input id="f-name" value="${esc(e?.name ?? 'Kiểm tra ' + new Date().toLocaleDateString('vi-VN'))}"></label>
    <div class="row2"><label>Số câu<input id="f-n" type="number" inputmode="numeric" min="1" max="40" value="${e?.numQuestions ?? 40}"></label>
    <label>Thang điểm<input id="f-t" type="number" inputmode="decimal" value="${e?.totalScore ?? 10}"></label></div>
    <label>Lớp (không bắt buộc)<input id="f-c" value="${esc(e?.className ?? '')}"></label>
    <label>Người chấm <span class="danger">*</span><select id="f-g"><option value="">— Chọn người chấm —</option>${graders.all().map(g => `<option value="${esc(g.id)}" ${g.id === e?.grader ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}<option value="__add">＋ Thêm người chấm…</option></select></label>
    <p class="muted small" id="f-gerr" hidden style="color:#b3123d">Chọn người chấm để quét bài và nhận email báo cáo.</p>
    <label class="switch-row">Dùng mã đề<input type="checkbox" id="f-code" class="switch" ${e?.useCode === false ? '' : 'checked'}></label>
    <button class="big primary" id="f-ok">Lưu</button>`);
  const gsel = $<HTMLSelectElement>('#f-g', s);
  gsel.onchange = () => { if (gsel.value === '__add') { gsel.value = ''; graderForm(g => { gsel.insertAdjacentHTML('afterbegin', ''); const o = new Option(g.name, g.id, true, true); gsel.add(o, gsel.options.length - 1); }); } $('#f-gerr', s).hidden = true; gsel.style.borderColor = ''; };
  $('#f-ok', s).onclick = async () => {
    if (!gsel.value) { $('#f-gerr', s).hidden = false; gsel.style.borderColor = '#b3123d'; gsel.focus(); return; }
    const n = Math.max(1, Math.min(40, parseInt($<HTMLInputElement>('#f-n', s).value) || 40));
    const ex: Exam = e ? { ...e } : { id: uid(), name: '', numQuestions: 40, totalScore: 10, keys: {}, createdAt: Date.now() };
    ex.name = $<HTMLInputElement>('#f-name', s).value.trim() || 'Bài kiểm tra';
    ex.numQuestions = n; ex.totalScore = parseFloat($<HTMLInputElement>('#f-t', s).value.replace(',', '.')) || 10;
    ex.className = $<HTMLInputElement>('#f-c', s).value.trim();
    const useCode = $<HTMLInputElement>('#f-code', s).checked;
    if (ex.useCode !== false && !useCode) { const ks = Object.keys(ex.keys); if (ks.length) ex.keys = { [KEY_ALL]: ex.keys[ks[0]] }; }
    if (ex.useCode === false && useCode && ex.keys[KEY_ALL]) ex.keys = {};
    ex.useCode = useCode; ex.grader = gsel.value;
    await exams.put(ex); s.remove(); if (e) syncShare(ex.id); e ? nav.route() : go('#/e/' + ex.id);
  };
}
