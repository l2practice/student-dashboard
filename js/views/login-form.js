// Ô đăng nhập bằng MSSV/email + mật khẩu (kèm "Quên mật khẩu?"). Tách riêng để trang đăng nhập
// có thể đổi bố cục mà không đụng tới logic: chèn passwordLoginForm() rồi gọi bindPasswordLogin(root).
import { api } from '../data/index.js';
import { t } from '../i18n.js';
import { html, icon, toast, showError, openModal } from '../ui.js';

export const passwordLoginForm = () => html`<form data-pw novalidate>
    <label class="auth-label" for="loginId">${t('loginIdLabel')}</label>
    <div class="auth-inp">${icon('user', 20)}<input id="loginId" name="login" autocomplete="username" autocapitalize="none" spellcheck="false" required></div>
    <label class="auth-label" for="loginPw">${t('loginPwPh')}</label>
    <div class="auth-inp">${icon('lock', 20)}<input id="loginPw" type="password" name="password" autocomplete="current-password" required>
      <button type="button" class="auth-eye" data-act="eye" aria-label="${t('loginShowPw')}">${icon('eye', 20)}</button></div>
    <div class="auth-row"><a href="#" data-act="forgot">${t('loginForgot')}</a></div>
    <button class="auth-submit" type="submit">${t('loginSubmit')}</button>
  </form>`;

export function bindPasswordLogin(root) {
  root.querySelector('[data-pw]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('[type=submit]');
    if (!f.login.value.trim() || !f.password.value) return toast(t('loginBad'), 'err');
    btn.disabled = true;
    try { await api.signInPassword(f.login.value, f.password.value); }
    catch (err) {
      if (err.code === 'login/bad') toast(t('loginBad'), 'err');
      else if (err.code === 'login/throttled' || err.code === 'auth/too-many-requests') toast(t('loginThrottled'), 'err');
      else showError(err);
    } finally { btn.disabled = false; }
  });
  root.querySelector('[data-act=eye]')?.addEventListener('click', (e) => {
    const pw = root.querySelector('#loginPw'); pw.type = pw.type === 'password' ? 'text' : 'password';
    e.currentTarget.classList.toggle('on', pw.type === 'text');
  });
  root.querySelector('[data-act=forgot]')?.addEventListener('click', (e) => {
    e.preventDefault();
    const id = root.querySelector('[data-pw] [name=login]').value.trim();
    openModal({
      title: t('forgotTitle'), iconName: 'lock', submitLabel: t('forgotSend'),
      body: html`<p class="muted" style="margin-top:0">${t('forgotSub')}</p><label class="field"><span>Email</span><input class="input" type="email" name="email" required value="${id.includes('@') ? id : ''}"></label>`,
      onSubmit: async (f) => { await api.resetPassword(f.email.value.trim()); toast(t('forgotSent')); },
    });
  });
}
