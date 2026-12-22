// staff
import { exams, scans, uid, backup, restore, saveFile, graders, type Exam, type Scan, type Grader } from '../db';
import { grade, needsReview, fmt, stats, comments, perCode, difficulty, discLabel, band, label, bySbd, BANDS, KEY_ALL, type Graded } from '../grading';
import { detect, read, fileToImageData, template } from '../omr/client';
import { beep, unlockAudio } from '../feedback';
import { createShare, stopShare, syncShare, joinByCode, checkUpdate, applyUpdate, sendResults, gatherResults, senderName, shareLink, normCode } from '../share';
import { app, esc, $, go, toast, sheet, header, copy, FOOTER, keyName, isStandalone, answerGrid, bindGrid, nav, exportExcel, buildExcel } from '../ui';
import { setCtx } from '../errors';

// Chọn người chấm cho bài (bắt buộc trước khi quét). Trả về người được chọn, hoặc undefined nếu huỷ
export function pickGrader(e: Exam): Promise<Grader | undefined> {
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

export function graderForm(onSaved?: (g: Grader) => void, edit?: Grader) {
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
    s.remove(); toast('Đã lưu người chấm'); onSaved ? onSaved(g) : nav.route();
  };
}
