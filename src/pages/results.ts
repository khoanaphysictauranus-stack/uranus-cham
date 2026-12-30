// results
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from '../db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from '../grading';
import { detect, read, fileToImageData, template } from '../omr/client';
import { beep, unlockAudio } from '../feedback';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from '../share';
import { app, esc, $, go, toast, sheet, header, copy, FOOTER, keyName, isStandalone, answerGrid, bindGrid, nav, exportExcel, buildExcel , loadBitmap } from '../ui';
import { setCtx } from '../errors';
import { session } from '../auth';
import { ensureImage } from '../images';
import { graderForm } from './staff';
import { apiFetch, NetError, outbox } from '../net';

// Hoàn tất: tạo Excel + tóm tắt, gửi email về người chấm (máy chủ /api/send-report)
export async function finishAndSend(e: Exam, g: Graded[]) {
  let gr = graders.get(e.grader);
  if (!gr && session.user()) { const me = session.user()!; gr = graders.get(me.email) || { id: me.email, name: me.name, email: me.email }; await exams.put({ ...(await exams.get(e.id))!, grader: me.email }); }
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
    await sendReport(e.id);
    outbox.remove('report', e.id);
    toast(`Đã gửi báo cáo tới ${gr.email}`, 3500); beep('ok'); nav.route();
  } catch (err: any) {
    if (err instanceof NetError && err.retryable) { outbox.add('report', e.id); toast('Mạng chập chờn: báo cáo sẽ tự gửi khi có mạng ổn định', 4500); nav.route(); }
    else { toast('Chưa gửi được: ' + err.message, 5000); if (btn) { btn.disabled = false; btn.textContent = '✅ Hoàn tất & gửi email'; } }
  }
}

// Gửi báo cáo (không hỏi gì) — dùng cho nút Hoàn tất và cho hàng đợi gửi lại
export async function sendReport(examId: string) {
  const e = (await exams.get(examId))!; const me = session.user(); const gr = graders.get(e.grader) || (e.grader && me && e.grader === me.email ? { id: me.email, name: me.name, email: me.email } : undefined);
  if (!e || !gr) throw new NetError('Chưa chọn người chấm', false);
  const all = await scans.byExam(e.id), g = all.map(s => grade(e, s, all));
  const review = g.filter(needsReview).length;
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
  await apiFetch('api/send-report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { timeout: 45000 });
  await exams.put({ ...(await exams.get(e.id))!, sentMailAt: Date.now() });
}
outbox.on('report', id => sendReport(id));

/* ============ Bảng điểm ============ */
export async function pageResults(id: string) {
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
    ${outbox.has('report', e.id) ? `<p class="warn small center">⏳ Báo cáo đang chờ mạng để tự gửi</p>` : ''}
    ${e.sentMailAt ? `<p class="muted small center">Đã gửi báo cáo lúc ${new Date(e.sentMailAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}${graders.get(e.grader) ? ' tới ' + esc(graders.get(e.grader)!.email) : ''}</p>` : ''}
    <div class="row2"><button class="big" id="xl">⬇ Xuất Excel</button><a class="big" href="#/rep/${id}">📄 Biên bản</a></div>
    <label class="chk"><input type="checkbox" id="flt" ${filter ? 'checked' : ''}> Chỉ hiện bài cần xem lại</label>
    <table class="tbl"><thead><tr><th>SBD</th>${e.useCode === false ? '' : '<th>Mã</th>'}<th>Đúng</th><th>Điểm</th><th></th></tr></thead><tbody>
    ${rows.map(x => `<tr data-id="${x.scan.id}" class="${needsReview(x) ? 'rv' : ''}"><td>${x.scan.sbd ? esc(x.scan.sbd) : `<span class="nosbd">${esc(label(x.scan))}</span>${x.scan.nameImage ? `<img class="nthumb" data-img="${x.scan.id}">` : ''}`}${needsReview(x) ? `<small class="why">${esc(x.notes.filter(n => /xem lại|Trùng|chưa đọc|Thiếu SBD|Chưa có Key|nhiều ô|khác Key/.test(n)).join(' · '))}</small>` : ''}</td>${e.useCode === false ? '' : `<td>${esc(x.scan.code)}</td>`}<td>${x.key ? x.correct : '—'}</td><td><b>${fmt(x.score)}</b></td><td class="note">${x.scan.edited ? '✓' : needsReview(x) ? '⚠' : ''}</td></tr>`).join('')}
    </tbody></table>
  </main>`;
  app.querySelectorAll<HTMLElement>('tr[data-id]').forEach(r => r.onclick = () => go('#/s/' + r.dataset.id));
  app.querySelectorAll<HTMLImageElement>('img[data-img]').forEach(im => { const sc = all.find(x => x.id === im.dataset.img); if (sc?.nameImage) im.src = URL.createObjectURL(sc.nameImage); });
  $<HTMLInputElement>('#flt').onchange = ev => { sessionStorage.setItem('flt', (ev.target as HTMLInputElement).checked ? '1' : '0'); nav.route(); };
  $('#xl').onclick = () => exportExcel(e, g);
  $('#finish').onclick = () => finishAndSend(e, g);
}

/* ============ Chi tiết một bài ============ */
export async function pageScanDetail(sid: string) {
  const s0 = await scans.get(sid); if (!s0) return history.back();
  const s = await ensureImage(s0);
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

export async function drawReview(c: HTMLCanvasElement, s: Scan, g: Graded, showFills?: number[][]) {
  let bmp = s.image ? await loadBitmap(s.image) : null;
  if (!bmp) { // ảnh trên máy bị hỏng: tải lại bản trên kho (trong 2 ngày)
    const s2 = await ensureImage({ ...s, image: undefined });
    if (s2.image) bmp = await loadBitmap(s2.image);
  }
  if (!bmp) { c.replaceWith(Object.assign(document.createElement('p'), { className: 'muted small', textContent: 'Không mở được ảnh phiếu trên trình duyệt này (điểm và đáp án vẫn đúng). Thử mở web bằng Safari hoặc Chrome.' })); return; }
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

