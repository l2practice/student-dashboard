// Ô đăng nhập bằng MSSV/email + mật khẩu (kèm "Quên mật khẩu?"). Tách riêng để trang đăng nhập
// có thể đổi bố cục mà không đụng tới logic: chèn passwordLoginForm() rồi gọi bindPasswordLogin(root).
import { api } from '../data/index.js';
import { t } from '../i18n.js';
import { html, toast, showError, openModal } from '../ui.js';

export const passwordLoginForm = () => html`<form class="stack" data-pw novalidate>
    <input class="input" name="login" autocomplete="username" required placeholder="${t('loginIdPh')}" aria-label="${t('loginIdPh')}">
    <input class="input" type="password" name="password" autocomplete="current-password" required placeholder="${t('loginPwPh')}" aria-label="${t('loginPwPh')}">
    <button class="btn" style="width:100%;height:42px">${t('loginSubmit')}</button>
  </form>
  <div class="row" style="margin-top:8px"><span class="hint grow" style="margin:0">${t('loginHint')}</span>
    <a href="#" class="small" data-act="forgot" style="white-space:nowrap">${t('loginForgot')}</a></div>`;

export function bindPasswordLogin(root) {
  root.querySelector('[data-pw]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button');
    if (!f.login.value.trim() || !f.password.value) return toast(t('loginBad'), 'err');
    btn.disabled = true;
    try { await api.signInPassword(f.login.value, f.password.value); }
    catch (err) {
      if (err.code === 'login/bad') toast(t('loginBad'), 'err');
      else if (err.code === 'login/throttled' || err.code === 'auth/too-many-requests') toast(t('loginThrottled'), 'err');
      else showError(err);
    } finally { btn.disabled = false; }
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
