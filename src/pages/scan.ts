// scan
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from '../db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from '../grading';
import { detect, read, fileToImageData, template } from '../omr/client';
import { beep, unlockAudio } from '../feedback';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from '../share';
import { app, esc, $, go, toast, sheet, header, copy, FOOTER, keyName, isStandalone, answerGrid, bindGrid, nav, exportExcel, buildExcel } from '../ui';
import { setCtx } from '../errors';
import { keyEditor } from './exam';
import { pickGrader } from './staff';
import { queueImage } from '../images';

/* ============ Màn hình quét ============ */
export async function pageScan(id: string, mode: 'key' | 'sheet') {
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
  let lastId = '', lastScanAt = 0, stableN = 0, lastC: any = null, waitRemoval = false, missN = 0, lastDetect = 0;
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
  nav.cleanup = () => { alive = false; stream?.getTracks().forEach(t => t.stop()); document.removeEventListener('visibilitychange', onVis); };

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
    x.strokeStyle = stableN >= 1 ? '#22c55e' : '#facc15'; x.lineWidth = 4; x.beginPath();
    ['TL', 'TR', 'MR', 'BR', 'BL', 'ML'].forEach((k, i) => { const [px, py] = P(c[k]); i ? x.lineTo(px, py) : x.moveTo(px, py); });
    x.closePath(); x.stroke();
    x.fillStyle = x.strokeStyle; ['TL', 'TR', 'MR', 'BR', 'BL', 'ML'].forEach(k => { const [px, py] = P(c[k]); x.beginPath(); x.arc(px, py, 7, 0, 7); x.fill(); });
  }

  async function loop() {
    while (alive) {
      await new Promise(r => requestAnimationFrame(r));
      if (busy || paused || !v.videoWidth || document.querySelector('.sheet-wrap')) continue;
      const now = performance.now(); if (now - lastDetect < 60) continue; lastDetect = now; // ~15 lần/giây: đỡ nóng máy, tốn pin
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
        stableN = moved < 0.035 ? stableN + 1 : 0; lastC = c;
        const tooSmall = diag < Math.min(small.width, small.height) * 0.45;
        if (waitRemoval && now - lastScanAt > 1500) waitRemoval = false; // hiện điểm ~1,5 giây rồi quét tờ kế tiếp
        if (waitRemoval) st.textContent = '✓ Đã chấm. Đưa phiếu tiếp theo vào';
        else if (tooSmall) st.textContent = 'Đưa điện thoại lại gần hơn';
        else st.textContent = 'Đã thấy phiếu…';
        drawOverlay(c, small.width, small.height);
        if (!waitRemoval && !tooSmall && stableN >= 2) { busy = false; await capture(false); continue; }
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
    if (same && same.id === lastId) { lastScanAt = performance.now(); return; } // tờ vừa chấm vẫn còn trong khung: im lặng
    if (same) { lastId = same.id; lastScanAt = performance.now(); beep('dup'); showLast(grade(e, same, prev), 'Phiếu này đã quét rồi'); return; }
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
    queueImage(s.id);
    if (replaceId) prev.splice(prev.findIndex(p => p.id === replaceId), 1);
    const g = grade(e, s, [...prev, s]);
    lastId = s.id; lastScanAt = performance.now();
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
