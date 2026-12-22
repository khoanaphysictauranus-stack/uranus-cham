// settings
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from '../db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from '../grading';
import { detect, read, fileToImageData, template } from '../omr/client';
import { beep, unlockAudio } from '../feedback';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from '../share';
import { app, esc, $, go, toast, sheet, header, copy, FOOTER, keyName, isStandalone, answerGrid, bindGrid, nav, exportExcel, buildExcel } from '../ui';
import { setCtx } from '../errors';
import { graderForm } from './staff';
import { requestCode, fetchBackups, importBackups } from '../cloud';

/* ============ Cài đặt ============ */
export function pageSettings() {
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
      <button class="grow" id="cloud-rs"><span class="ic">☁</span><div class="gtxt"><b>Khôi phục từ kho</b><small>Lấy lại bài đã chấm khi đổi máy: nhập email người chấm, nhận mã qua email</small></div><span class="go">›</span></button>
      <label class="grow"><span class="ic">⬆</span><div class="gtxt"><b>Khôi phục từ file</b><small>Nạp lại từ file sao lưu, kể cả từ máy khác</small></div><span class="go">›</span><input type="file" accept=".json,application/json" id="rs" hidden></label>
    </div>
    <div class="tipcard install"><div class="empty-ic">🔒</div><p><b>Dữ liệu chỉ lưu trên máy này.</b> Nên sao lưu sau mỗi đợt chấm.<br><span class="muted">Trên iPhone, hãy cài app ra màn hình chính để Safari không tự xoá dữ liệu.</span></p></div>
    <h2 class="sec">🛠 Công cụ</h2>
    <div class="group">
      <a class="grow" href="#/debug"><span class="ic">🔍</span><div class="gtxt"><b>Kiểm tra nhận diện</b><small>Soi ảnh phiếu sau khi nắn phẳng và độ đậm từng ô</small></div><span class="go">›</span></a>
      <div class="grow"><span class="ic">📄</span><div class="gtxt"><b>Mẫu phiếu</b><small>${esc(template.name)}</small></div></div>
      <div class="grow"><span class="ic">📦</span><div class="gtxt"><b>Bộ nhớ app đang dùng</b><small id="set-storage">Đang tính…</small></div></div>
      <div class="grow"><span class="ic">🏷</span><div class="gtxt"><b>Phiên bản</b><small>${__APP_VERSION__}</small></div></div>
    </div>
    ${FOOTER}
  </main>`;
  storageInfo().then(t => { const el = document.getElementById('set-storage'); if (el) el.textContent = t.text; });
  exams.all().then(l => { const el = document.getElementById('set-n'); if (el) el.textContent = String(l.length); });
  $('#g-add').onclick = () => graderForm();
  $('#cloud-rs').onclick = () => cloudRestore();
  app.querySelectorAll<HTMLElement>('[data-ge]').forEach(b => b.onclick = () => graderForm(undefined, graders.get(b.dataset.ge)));
  app.querySelectorAll<HTMLElement>('[data-gd]').forEach(b => b.onclick = () => { const x = graders.get(b.dataset.gd)!; if (confirm(`Xoá ${x.name}?`)) { graders.save(graders.all().filter(y => y.id !== x.id)); nav.route(); } });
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
export function pageDebug() {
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


// Dung lượng app đang dùng trên máy
export async function storageInfo() {
  try {
    const est = await navigator.storage?.estimate?.();
    if (!est?.usage || !est.quota) return { text: 'Không xác định', ratio: 0 };
    const mb = (b: number) => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(0.1, b / 1e6).toFixed(1) + ' MB';
    const ratio = est.usage / est.quota;
    return { text: `${mb(est.usage)} / ${mb(est.quota)} (${Math.round(ratio * 100)}%)${ratio > 0.8 ? ' · gần đầy, nên sao lưu và xoá bài cũ' : ''}`, ratio };
  } catch { return { text: 'Không xác định', ratio: 0 }; }
}

// Khôi phục bảng điểm từ kho: email -> mã 6 số gửi về email -> chọn bài -> nạp vào máy
function cloudRestore() {
  const gl = graders.all();
  const s = sheet(`<h2>☁ Khôi phục từ kho</h2>
    <p class="muted">Bài được tự sao lưu mỗi lần bấm “Hoàn tất &amp; gửi”. Nhập email người chấm, web sẽ gửi mã 6 số về email đó.</p>
    <label>Email người chấm<input id="cr-mail" type="email" inputmode="email" autocapitalize="off" value="${esc(gl.length === 1 ? gl[0].email : '')}" placeholder="ten@gmail.com" list="cr-list"></label>
    <datalist id="cr-list">${gl.map(x => `<option value="${esc(x.email)}">${esc(x.name)}</option>`).join('')}</datalist>
    <button class="big primary" id="cr-send">📧 Gửi mã về email</button>
    <div id="cr-step2" hidden>
      <label>Mã 6 số trong email<input id="cr-code" class="codebox" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••••"></label>
      <button class="big primary" id="cr-ok">Xem các bài đã sao lưu</button>
    </div>
    <div id="cr-list-out"></div>`);
  const mail = () => $<HTMLInputElement>('#cr-mail', s).value.trim();
  $('#cr-send', s).onclick = async ev => {
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = 'Đang gửi…';
    try { await requestCode(mail()); toast('Đã gửi mã. Kiểm tra hộp thư (cả mục Spam)', 4000); $('#cr-step2', s).hidden = false; b.textContent = '📧 Gửi lại mã'; setTimeout(() => $<HTMLInputElement>('#cr-code', s).focus(), 50); }
    catch (err: any) { toast(err.message, 4000); b.textContent = '📧 Gửi mã về email'; }
    b.disabled = false;
  };
  $('#cr-ok', s).onclick = async ev => {
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true;
    try {
      const items = await fetchBackups(mail(), $<HTMLInputElement>('#cr-code', s).value);
      const out = $('#cr-list-out', s);
      if (!items.length) { out.innerHTML = '<p class="warn">Chưa có bài nào được sao lưu với email này.</p>'; b.disabled = false; return; }
      items.sort((a, b2) => b2.at - a.at);
      out.innerHTML = `<p><b>${items.length} bài đã sao lưu:</b></p>${items.map((it, i) => `<label class="chk"><input type="checkbox" data-bi="${i}" checked> ${esc(it.exam.name)} · ${it.scans.length} bài · ${new Date(it.at).toLocaleDateString('vi-VN')}</label>`).join('')}
        <button class="big primary" id="cr-import">⬇ Khôi phục các bài đã chọn</button><p class="muted small">Ảnh phiếu không được sao lưu; điểm, đáp án và tên vẫn đầy đủ.</p>`;
      $('#cr-step2', s).hidden = true;
      $('#cr-import', s).onclick = async () => {
        const pick = items.filter((_, i) => (s.querySelector(`[data-bi="${i}"]`) as HTMLInputElement).checked);
        const r = await importBackups(pick, mail()); s.remove(); toast(`Đã khôi phục ${r.exams} bài kiểm tra, ${r.scans} phiếu`, 4000); nav.route();
      };
    } catch (err: any) { toast(err.message, 4000); b.disabled = false; }
  };
}
