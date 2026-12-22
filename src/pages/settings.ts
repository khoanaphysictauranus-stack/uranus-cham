// settings
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from '../db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from '../grading';
import { detect, read, fileToImageData, template } from '../omr/client';
import { beep, unlockAudio } from '../feedback';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from '../share';
import { app, esc, $, go, toast, sheet, header, copy, FOOTER, keyName, isStandalone, answerGrid, bindGrid, nav, exportExcel, buildExcel } from '../ui';
import { setCtx } from '../errors';
import { graderForm } from './staff';
import { session } from '../auth';
import { syncNow, syncState, pendingCount, logout, refreshStaff, staffAction } from '../sync';

/* ============ Cài đặt ============ */
export function pageSettings() {
  const gl = graders.all(), me = session.user()!, admin = session.isAdmin();
  const ini = (n: string) => esc((n.trim().split(/\s+/).pop() || '?').charAt(0).toUpperCase());
  const ago = (t: number) => !t ? 'chưa' : Date.now() - t < 60e3 ? 'vừa xong' : Math.round((Date.now() - t) / 60e3) + ' phút trước';
  app.innerHTML = `
  <section class="hero hero-sm">
    <div class="hero-top"><a class="back-light" href="#/" aria-label="Quay lại">‹</a><img class="logo-img" src="logo-mark.png" alt=""><div class="brand"><small>PHẦN MỀM CHẤM TRẮC NGHIỆM</small><b>Cài đặt</b></div></div>
    <div class="hero-kpi two"><div><b>${gl.length}</b><small>nhân sự</small></div><div><b id="set-n">…</b><small>bài kiểm tra</small></div></div>
  </section>
  <main class="home">
    <h2 class="sec">👤 Tài khoản</h2>
    <div class="group">
      <div class="grow"><span class="av">${ini(me.name)}</span><div class="gtxt"><b>${esc(me.name)}</b><small>${esc(me.email)} · ${admin ? 'Quản trị' : 'Người chấm'}</small></div></div>
      <button class="grow" id="sync-now"><span class="ic">🔄</span><div class="gtxt"><b>Đồng bộ ngay</b><small id="sync-st">${pendingCount() ? `⏳ ${pendingCount()} thay đổi chờ đẩy lên` : '✓ Đã đồng bộ ' + ago(syncState.lastOk)}${syncState.error ? ' · ' + esc(syncState.error) : ''}</small></div><span class="go">›</span></button>
      <button class="grow" id="logout"><span class="ic">🚪</span><div class="gtxt"><b class="danger">Đăng xuất</b><small>Xoá dữ liệu tạm trên máy này (dữ liệu chung vẫn còn trên kho)</small></div></button>
    </div>
    <h2 class="sec">👥 Nhân sự chấm bài ${admin ? '' : '<small class="muted">(quản trị quản lý)</small>'}</h2>
    <div class="group">
      ${gl.map(x => `<div class="grow"><span class="av">${ini(x.name)}</span><div class="gtxt"><b>${esc(x.name)}${x.role === 'admin' ? ' <small class="chip">Quản trị</small>' : ''}</b><small>${esc(x.email)}</small></div>${admin && x.role !== 'admin' ? `<button class="link" data-ge="${esc(x.email)}">Sửa</button><button class="link danger" data-gd="${esc(x.email)}">Xoá</button>` : ''}</div>`).join('') || '<div class="grow"><div class="gtxt"><small>Đang tải danh sách…</small></div></div>'}
      ${admin ? '<button class="grow add" id="g-add"><span class="av plus">＋</span><div class="gtxt"><b>Thêm người chấm</b><small>Người được thêm đăng nhập bằng email của họ</small></div><span class="go">›</span></button>' : ''}
    </div>
    <h2 class="sec">💾 Dữ liệu</h2>
    <div class="group">
      <div class="grow"><span class="ic">☁</span><div class="gtxt"><b>Dữ liệu dùng chung</b><small>Bài kiểm tra, Key, điểm và tên học sinh tự đồng bộ trên mọi máy. Ảnh phiếu chỉ lưu ở máy đã quét.</small></div></div>
      <button class="grow" id="bk"><span class="ic">⬇</span><div class="gtxt"><b>Xuất file sao lưu</b><small>Lưu toàn bộ dữ liệu trên máy này ra file .json (kèm ảnh phiếu)</small></div><span class="go">›</span></button>
      <label class="grow"><span class="ic">⬆</span><div class="gtxt"><b>Nạp từ file sao lưu</b><small>Đưa dữ liệu từ file vào kho chung</small></div><span class="go">›</span><input type="file" accept=".json,application/json" id="rs" hidden></label>
    </div>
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
  refreshStaff().then(l => { if (JSON.stringify(l.map((x: any) => x.email + x.name)) !== JSON.stringify(gl.map(x => x.email + x.name)) && location.hash === '#/settings') nav.route(); });
  $('#sync-now').onclick = async () => { const el = $('#sync-st'); el.textContent = 'Đang đồng bộ…'; await syncNow(); el.textContent = syncState.error ? '⚠ ' + syncState.error : (pendingCount() ? `⏳ ${pendingCount()} thay đổi chờ đẩy lên` : '✓ Đã đồng bộ vừa xong'); };
  $('#logout').onclick = async () => {
    const p = pendingCount();
    if (!confirm(p && !navigator.onLine ? `Còn ${p} thay đổi CHƯA đẩy lên vì đang mất mạng. Đăng xuất bây giờ sẽ MẤT các thay đổi này. Vẫn đăng xuất?` : 'Đăng xuất khỏi máy này?')) return;
    await logout(); go('#/login');
  };
  $('#g-add')?.addEventListener('click', () => graderForm());
  app.querySelectorAll<HTMLElement>('[data-ge]').forEach(b => b.onclick = () => graderForm(undefined, graders.get(b.dataset.ge)));
  app.querySelectorAll<HTMLElement>('[data-gd]').forEach(b => b.onclick = async () => { const x = graders.get(b.dataset.gd)!; if (!confirm(`Xoá ${x.name} khỏi nhân sự? Người này sẽ không đăng nhập được nữa.`)) return; try { await staffAction({ action: 'remove', email: x.email }); nav.route(); } catch (err: any) { toast(err.message, 3500); } });
  $('#bk').onclick = async () => {
    const d = new Date(), ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await saveFile(await backup(), `uranus-scan-saoluu-${ds}.json`);
  };
  $<HTMLInputElement>('#rs').onchange = async ev => {
    const f = (ev.target as HTMLInputElement).files?.[0]; if (!f) return;
    try { const r = await restore(f); toast(`Đã nạp ${r.exams} bài kiểm tra, ${r.scans} phiếu. Đang đẩy lên kho chung…`, 4000); syncNow(); } catch (err: any) { toast('Lỗi: ' + err.message); }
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

