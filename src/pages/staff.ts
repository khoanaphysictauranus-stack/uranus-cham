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
export async function pickGrader(e: Exam): Promise<Grader | undefined> {
  // Người đang đăng nhập là người chấm mặc định
  const me = session.user(); if (!me) return undefined;
  await exams.put({ ...(await exams.get(e.id))!, grader: me.email });
  return graders.get(me.email) || { id: me.email, name: me.name, email: me.email };
}

export function graderForm(onSaved?: (g: Grader) => void, edit?: Grader) {
  if (!session.isAdmin()) { toast('Chỉ quản trị được thêm hoặc sửa nhân sự'); return; }
  const s = sheet(`<h2>${edit ? 'Sửa người chấm' : 'Thêm người chấm'}</h2>
    <p class="muted small">Người được thêm sẽ đăng nhập bằng email này (nhận mã 6 số qua email).</p>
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
