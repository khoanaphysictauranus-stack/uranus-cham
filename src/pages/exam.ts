// exam
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from '../db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from '../grading';
import { detect, read, fileToImageData, template } from '../omr/client';
import { beep, unlockAudio } from '../feedback';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from '../share';
import { app, esc, $, go, toast, sheet, header, copy, FOOTER, keyName, isStandalone, answerGrid, bindGrid, nav, exportExcel, buildExcel } from '../ui';
import { setCtx } from '../errors';
import { session } from '../auth';
import { ensureImage, KEEP_MS } from '../images';
import { examForm } from './home';
import { graderForm, pickGrader } from './staff';
import { NetError, outbox } from '../net';
outbox.on('results', async id => { const e = await exams.get(id); if (e?.share) await sendResults(e); });

export function shareSheet(e: Exam) {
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

/* ============ Trang bài kiểm tra ============ */
export async function pageExam(id: string) {
  const e = await exams.get(id); if (!e) return go('#/');
  setCtx(e);
  const all = await scans.byExam(id), g = all.map(s => grade(e, s, all)), review = g.filter(needsReview).length;
  const codes = Object.keys(e.keys);
  const sc = g.filter(x => x.score != null).map(x => x.score!);
  const mean = sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : null;
  const fresh = g.filter(x => Date.now() - x.scan.createdAt < KEEP_MS).sort((a, b) => b.scan.createdAt - a.scan.createdAt).slice(0, 80);
  const recent = g.slice().sort((a, b) => b.scan.createdAt - a.scan.createdAt).slice(0, 5);
  app.innerHTML = header(e.name, '#/', `<button class="icon" id="edit">✎</button>`) + `
  <main>
    <div class="kpis"><div><b>${all.length}</b><small>bài đã quét</small></div><div><b>${fmt(mean)}</b><small>điểm TB</small></div><div><b>${sc.length ? fmt(Math.max(...sc)) : '—'}</b><small>cao nhất</small></div></div>
    <p class="muted center">${e.numQuestions} câu · thang ${fmt(e.totalScore)} điểm${e.className ? ' · Lớp ' + esc(e.className) : ''}</p>
    ${e.share?.role === 'member' ? `<div class="sharecard"><div><small>Key nhận từ mã</small><b>${e.share.code}</b></div><button class="big primary" id="sh-sendres">📤 Gửi kết quả cho người tạo</button><p class="muted small" id="sh-info">${e.share.sentAt ? `Đã gửi ${e.share.sentCount} bài lúc ${new Date(e.share.sentAt).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}. Quét thêm thì bấm gửi lại.` : 'Chấm xong bấm gửi để người tạo gom về một bảng điểm chung.'}</p></div><div id="sh-upd"></div>`
      : e.share?.role === 'owner' ? `<div class="sharecard"><div><small>Mã Key đã chia sẻ</small><b>${e.share.code}</b></div><div class="row2"><button class="big" id="sh-show">🔗 Gửi lại mã</button><button class="big primary" id="sh-gather">📥 Gom kết quả</button></div><button class="link danger" id="sh-stop">Ngừng chia sẻ và xoá mã khỏi máy chủ</button>${e.share.pending ? '<p class="warn small">Key vừa sửa chưa gửi lên được (mất mạng). App sẽ thử lại.</p>' : ''}</div>`
      : codes.length ? `<button class="big" id="sh-create">🔗 Chia sẻ Key cho giáo viên khác</button>` : ''}
    <label class="card-row grader-row"><span><b>Người chấm</b><small>${graders.get(e.grader)?.email ? 'Báo cáo sẽ gửi về ' + esc(graders.get(e.grader)!.email) : 'Chọn người chấm để nhận email kết quả'}</small></span>
      <select id="grader-sel"><option value="">— Chọn —</option>${graders.all().map(gr => `<option value="${gr.id}" ${gr.id === e.grader ? 'selected' : ''}>${esc(gr.name)}</option>`).join('')}${session.isAdmin() ? '<option value="__add">＋ Thêm người chấm…</option>' : ''}</select></label>
    <label class="switch-row card-row"><span><b>Dùng mã đề</b><small>${e.useCode === false ? 'Đang tắt: cả lớp dùng chung 1 Key, bỏ qua ô mã đề' : 'Đang bật: mỗi mã đề một Key riêng'}</small></span><input type="checkbox" id="code-use" class="switch" ${e.useCode === false ? '' : 'checked'}></label>
    <a class="step ${codes.length ? 'done' : ''}" href="#/scan/${id}/key"><span class="num">${codes.length ? '✓' : '1'}</span><div><b>Quét Key (đáp án)</b><small>${codes.length ? codes.map(c => `<span class="chip">${c === KEY_ALL ? 'Key chung' : 'Mã ' + c}</span>`).join(' ') : 'Tô 1 phiếu làm đáp án rồi quét.'}</small></div><span class="go">›</span></a>
    <a class="step ${codes.length ? '' : 'disabled'}" href="#/scan/${id}/sheet"><span class="num">2</span><div><b>Quét bài học sinh</b><small>${all.length ? `Đã quét ${all.length} bài. Bấm để quét tiếp` : 'Đưa từng phiếu vào camera'}</small></div><span class="go">›</span></a>
    <a class="step ${all.length ? '' : 'disabled'}" href="#/r/${id}"><span class="num">3</span><div><b>Bảng điểm & Báo cáo</b><small>${review ? `<span class="warn-txt">⚠ ${review} bài cần xem lại</span>` : 'Xuất Excel, biên bản nhận xét'}</small></div><span class="go">›</span></a>
    ${recent.length ? `<h2 class="sec">Vừa quét</h2><div class="recent">${recent.map(x => `<a href="#/s/${x.scan.id}" class="${needsReview(x) ? 'rv' : ''}"><span>${esc(label(x.scan))}</span><small>${new Date(x.scan.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</small><b>${fmt(x.score)}</b></a>`).join('')}</div>` : ''}
    ${fresh.length ? `<h2 class="sec">🖼 Bản scan <small class="muted">(giữ 2 ngày, máy nào cũng xem được)</small></h2><div class="scangrid">${fresh.map(x => `<a href="#/s/${x.scan.id}" class="${needsReview(x) ? 'rv' : ''}"><div class="thumb" data-img="${x.scan.id}"></div><span>${esc(label(x.scan))}</span><b>${fmt(x.score)}</b></a>`).join('')}</div>` : ''}
    <div class="links">
      <button class="link" id="manual">⌨ Nhập Key bằng tay</button>
      ${codes.map(c => `<button class="link" data-code="${c}">Xem Key ${keyName(c)}</button>`).join('')}
      <button class="link danger" id="del">Xoá bài kiểm tra</button>
    </div>
  </main>`;
  $('#edit').onclick = () => examForm(e);
  // Ảnh thu nhỏ: lấy trên máy, không có thì tải từ kho (lần lượt, khi cuộn tới)
  const io = new IntersectionObserver(async ents => {
    for (const en of ents) {
      if (!en.isIntersecting) continue; const el = en.target as HTMLElement; io.unobserve(el);
      const s0 = all.find(s => s.id === el.dataset.img); if (!s0) continue;
      const s1 = await ensureImage(s0);
      if (s1.image && el.isConnected) { el.style.backgroundImage = `url(${URL.createObjectURL(s1.image)})`; el.classList.add('ok'); } else el.textContent = 'Chưa có ảnh';
    }
  }, { rootMargin: '200px' });
  app.querySelectorAll<HTMLElement>('[data-img]').forEach(el => io.observe(el));
  $<HTMLSelectElement>('#grader-sel').onchange = async ev => {
    const v = (ev.target as HTMLSelectElement).value;
    if (v === '__add') { graderForm(async gr => { await exams.put({ ...(await exams.get(id))!, grader: gr.id }); nav.route(); }); (ev.target as HTMLSelectElement).value = e.grader || ''; return; }
    await exams.put({ ...(await exams.get(id))!, grader: v || undefined }); nav.route();
  };
  $('#sh-create')?.addEventListener('click', async ev => {
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = 'Đang tạo mã…';
    try { const f = await createShare(e); await nav.route(); shareSheet(f); } catch (err: any) { toast(err.message, 3500); b.disabled = false; b.textContent = '🔗 Chia sẻ Key cho giáo viên khác'; }
  });
  $('#sh-show')?.addEventListener('click', () => shareSheet(e));
  $('#sh-stop')?.addEventListener('click', async () => {
    if (!confirm(`Ngừng chia sẻ mã ${e.share!.code}? Mã sẽ không dùng được nữa và kết quả các giáo viên khác đã gửi (chưa gom) sẽ bị xoá. Bài đã gom về máy này vẫn giữ nguyên.`)) return;
    try { await stopShare(e); toast('Đã ngừng chia sẻ'); nav.route(); } catch (err: any) { toast(err.message, 3500); }
  });
  $('#sh-gather')?.addEventListener('click', async ev => {
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = 'Đang gom…';
    try { const r = await gatherResults(e); toast(r.teachers ? `Đã gom ${r.added + r.updated} bài từ ${r.teachers} giáo viên` : 'Chưa có giáo viên nào gửi kết quả', 3500); nav.route(); }
    catch (err: any) { toast(err.message, 3500); b.disabled = false; b.textContent = '📥 Gom kết quả'; }
  });
  $('#sh-sendres')?.addEventListener('click', async ev => {
    let name = senderName();
    if (!name) { name = (prompt('Tên của thầy/cô (để người tạo biết bài của ai):', '') || '').trim(); if (!name) return; senderName(name); }
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = 'Đang gửi…';
    try { const n = await sendResults(e); outbox.remove('results', e.id); toast(`Đã gửi ${n} bài cho người tạo`); nav.route(); } catch (err: any) { if (err instanceof NetError && err.retryable) { outbox.add('results', e.id); toast('Mạng chập chờn: kết quả sẽ tự gửi khi có mạng ổn định', 4500); nav.route(); } else { toast(err.message, 3500); b.disabled = false; b.textContent = '📤 Gửi kết quả cho người tạo'; } }
  });
  if (e.share?.role === 'owner' && e.share.pending) syncShare(id);
  if (e.share?.role === 'member') checkUpdate(e).then(u => {
    const box = document.getElementById('sh-upd'); if (!u || !box) return;
    box.innerHTML = `<div class="warn updbox">🔔 Người tạo vừa cập nhật Key. <button class="big primary" id="sh-apply">Áp dụng Key mới</button></div>`;
    $('#sh-apply').onclick = async () => { await applyUpdate(e, u); toast('Đã cập nhật Key, điểm được chấm lại'); nav.route(); };
  });
  $<HTMLInputElement>('#code-use').onchange = async ev => {
    const on = (ev.target as HTMLInputElement).checked, fresh = (await exams.get(id))!;
    const ks = Object.keys(fresh.keys);
    if (!on && ks.length > 1 && !confirm(`Đang có ${ks.length} Key (mã ${ks.join(', ')}). Tắt mã đề sẽ chỉ giữ Key mã ${ks[0]} làm Key chung. Tiếp tục?`)) { (ev.target as HTMLInputElement).checked = true; return; }
    if (!on && ks.length) fresh.keys = { [KEY_ALL]: fresh.keys[ks[0]] };
    if (on && fresh.keys[KEY_ALL]) { toast('Hãy quét lại Key theo từng mã đề'); fresh.keys = {}; }
    await exams.put({ ...fresh, useCode: on }); syncShare(id); toast(on ? 'Đã bật: dùng mã đề' : 'Đã tắt: dùng chung 1 Key'); nav.route();
  };
  $('#manual').onclick = () => keyEditor(e, '', new Array(e.numQuestions).fill(''));
  app.querySelectorAll<HTMLElement>('[data-code]').forEach(b => b.onclick = () => keyEditor(e, b.dataset.code!, e.keys[b.dataset.code!]));
  $('#del').onclick = async () => { if (confirm(`Xoá "${e.name}" và toàn bộ ${all.length} bài đã quét? Không thể hoàn tác.`)) { await exams.del(id); go('#/'); } };
}

export function keyEditor(e: Exam, code: string, answers: string[], flags?: string[][], after?: () => void) {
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
    after ? after() : nav.route();
  };
  return s;
}
