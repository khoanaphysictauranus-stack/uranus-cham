// staff
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from '../db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from '../grading';
import { detect, read, fileToImageData, template } from '../omr/client';
import { beep, unlockAudio } from '../feedback';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from '../share';
import { app, esc, $, go, toast, sheet, header, copy, FOOTER, keyName, isStandalone, answerGrid, bindGrid, nav, exportExcel, buildExcel } from '../ui';
import { setCtx } from '../errors';
import { session } from '../auth';
import { staffAction } from '../sync';

// Chọn người chấm cho bài (bắt buộc trước khi quét). Trả về người được chọn, hoặc undefined nếu huỷ
export function pickGrader(e: Exam): Promise<Grader | undefined> {
  return new Promise(res => {
    const list = graders.all();
    const s = sheet(`<h2>Chọn người chấm</h2><p class="muted small">Bắt buộc chọn người chấm trước khi quét. Báo cáo sẽ gửi về email người này.</p>
      <label>Người chấm<select id="pg-sel"><option value="">— Chọn —</option>${list.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}</select></label>
      <button class="big primary" id="pg-ok">Tiếp tục quét</button><button class="big" id="pg-add">＋ Thêm người chấm</button>`);
    let done = false; const fin = (g?: Grader) => { if (done) return; done = true; s.remove(); res(g); };
    const apply = async (g: Grader) => { await exams.put({ ...(await exams.get(e.id))!, grader: g.id }); fin(g); };
    $('#pg-ok', s).onclick = () => { const g = graders.get($<HTMLSelectElement>('#pg-sel', s).value); if (!g) return toast('Chọn người chấm'); apply(g); };
    $('#pg-add', s).onclick = () => graderForm(g => apply(g));
    new MutationObserver((_, o) => { if (!s.isConnected) { o.disconnect(); fin(); } }).observe(document.body, { childList: true, subtree: true });
  });
}

export function graderForm(onSaved?: (g: Grader) => void, edit?: Grader) {
  const s = sheet(`<h2>${edit ? 'Sửa người chấm' : 'Thêm người chấm'}</h2>
    <p class="muted small">Báo cáo điểm sẽ gửi về email này.</p>
    <label>Họ tên<input id="g-name" value="${esc(edit?.name ?? '')}" placeholder="VD: Nguyễn Văn A"></label>
    <label>Email<input id="g-mail" type="email" inputmode="email" autocapitalize="off" value="${esc(edit?.email ?? '')}" ${edit ? 'readonly' : ''} placeholder="ten@gmail.com"></label>
    <button class="big primary" id="g-ok">Lưu</button>`);
  $('#g-ok', s).onclick = async ev => {
    const name = $<HTMLInputElement>('#g-name', s).value.trim(), email = $<HTMLInputElement>('#g-mail', s).value.trim().toLowerCase();
    if (!name) return toast('Nhập họ tên');
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return toast('Email chưa đúng');
    const b = ev.currentTarget as HTMLButtonElement; b.disabled = true;
    try { await staffAction({ action: 'add', email, name }); s.remove(); toast('Đã lưu người chấm'); const g = graders.get(email)!; onSaved ? onSaved(g) : nav.route(); }
    catch (err: any) { toast(err.message, 3500); b.disabled = false; }
  };
}
