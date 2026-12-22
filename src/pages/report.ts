// report
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from '../db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from '../grading';
import { detect, read, fileToImageData, template } from '../omr/client';
import { beep, unlockAudio } from '../feedback';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from '../share';
import { app, esc, $, go, toast, sheet, header, copy, FOOTER, keyName, isStandalone, answerGrid, bindGrid, nav, exportExcel, buildExcel } from '../ui';
import { setCtx } from '../errors';

/* ============ Biên bản ============ */
export async function pageReport(id: string) {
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

