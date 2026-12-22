// Màn hình đăng nhập: email -> mã 6 số gửi về email
import { app, esc, $, go, toast, FOOTER } from '../ui';
import { session } from '../auth';
import { apiFetch } from '../net';
import { migrateLocal, startSync, syncNow, refreshStaff } from '../sync';

export function pageLogin(next = '#/') {
  const last = (() => { try { return localStorage.getItem('last-email') || ''; } catch { return ''; } })();
  app.innerHTML = `
  <section class="hero login-hero">
    <div class="hero-top"><img class="logo-img" src="logo-mark.png" alt=""><div class="brand"><small>PHẦN MỀM CHẤM TRẮC NGHIỆM</small><b>Uranus Scan</b></div></div>
    <p class="hello">Đăng nhập</p>
    <p class="login-sub">Dữ liệu chấm bài được đồng bộ trên mọi máy của trung tâm.</p>
  </section>
  <main class="home">
    <div class="group login-box">
      <label>Email của bạn<input id="lg-mail" type="email" inputmode="email" autocapitalize="off" autocomplete="email" value="${esc(last)}" placeholder="ten@gmail.com"></label>
      <button class="big primary" id="lg-send">📧 Gửi mã đăng nhập</button>
      <div id="lg-step2" hidden>
        <label>Mã 6 số trong email<input id="lg-code" class="codebox" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••••"></label>
        <button class="big primary" id="lg-ok">Đăng nhập</button>
        <p class="muted small">Không thấy thư? Xem mục Spam/Quảng cáo, hoặc bấm gửi lại mã.</p>
      </div>
    </div>
    <div class="tipcard install"><div class="empty-ic">🔐</div><p><b>Chỉ nhân sự của trung tâm mới đăng nhập được.</b><br><span class="muted">Chưa có tài khoản? Nhờ quản trị thêm email của bạn trong Cài đặt → Nhân sự.</span></p></div>
    ${FOOTER}
  </main>`;
  const mail = () => $<HTMLInputElement>('#lg-mail').value.trim().toLowerCase();
  const post = (body: any) => apiFetch('api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, { retries: 1 });
  $('#lg-send').onclick = async ev => {
    const b = ev.currentTarget as HTMLButtonElement;
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(mail())) return toast('Email chưa đúng');
    b.disabled = true; b.textContent = 'Đang gửi…';
    try { await post({ action: 'otp', email: mail() }); try { localStorage.setItem('last-email', mail()); } catch { } toast('Đã gửi mã tới ' + mail(), 3500); $('#lg-step2').hidden = false; b.textContent = '📧 Gửi lại mã'; setTimeout(() => $<HTMLInputElement>('#lg-code').focus(), 50); }
    catch (err: any) { toast(err.message, 5000); b.textContent = '📧 Gửi mã đăng nhập'; }
    b.disabled = false;
  };
  $<HTMLInputElement>('#lg-code').oninput = ev => { const i = ev.target as HTMLInputElement; i.value = i.value.replace(/\D/g, ''); if (i.value.length === 6) $<HTMLButtonElement>('#lg-ok').click(); };
  $('#lg-ok').onclick = async ev => {
    const b = ev.currentTarget as HTMLButtonElement; if (b.disabled) return; b.disabled = true; b.textContent = 'Đang đăng nhập…';
    try {
      const j = await post({ action: 'verify', email: mail(), code: $<HTMLInputElement>('#lg-code').value });
      session.set({ token: j.token, user: j.user });
      await refreshStaff();
      const n = await migrateLocal();
      if (n) toast(`Đang đưa ${n} bài kiểm tra có sẵn trên máy lên kho chung…`, 4000);
      startSync(); await syncNow();
      toast('Xin chào ' + j.user.name, 2500); go(next.startsWith('#/login') ? '#/' : next);
    } catch (err: any) { toast(err.message, 5000); b.disabled = false; b.textContent = 'Đăng nhập'; }
  };
}
