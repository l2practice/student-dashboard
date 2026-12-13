// Tài khoản của tôi: thông tin cá nhân + đổi mật khẩu (mọi vai trò).
import { api } from '../data/index.js';
import { state } from '../state.js';
import { t } from '../i18n.js';
import { html, icon, toast, showError, fmtD, formData, shownEmail } from '../ui.js';

/** Có đăng nhập bằng mật khẩu (Email/Password) không — Google thì không cần đổi mật khẩu ở đây. */
export const hasPassword = () => (state.user?.providers || []).includes('password');

export const passwordForm = () => html`<form class="stack" data-pwform novalidate>
  <label class="field" style="margin:0"><span>${t('currentPw')}</span><input class="input" type="password" name="current" autocomplete="current-password" required></label>
  <label class="field" style="margin:0"><span>${t('newPw')}</span><input class="input" type="password" name="next" autocomplete="new-password" minlength="8" required></label>
  <label class="field" style="margin:0"><span>${t('confirmPw')}</span><input class="input" type="password" name="again" autocomplete="new-password" minlength="8" required></label>
  <div class="hint">${t('pwRule')}</div>
  <button class="btn btn-primary">${icon('lock', 16)} ${t('changePw')}</button>
</form>`;

/** Gắn xử lý cho form đổi mật khẩu; onDone() chạy sau khi đổi thành công. */
export function bindPasswordForm(root, onDone) {
  const form = root.querySelector('[data-pwform]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { current, next, again } = formData(form);
    const err = !current ? t('loginBadCurrent') : next.length < 8 ? t('pwTooShort') : next !== again ? t('pwMismatch') : next === current ? t('pwSame') : '';
    if (err) return toast(err, 'err');
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      await api.changePassword(current, next);
      form.reset();
      toast(t('pwChanged'));
      onDone?.();
    } catch (ex) {
      if (ex.code === 'login/badCurrent') toast(t('loginBadCurrent'), 'err');
      else if (ex.code === 'auth/weak-password') toast(t('pwTooShort'), 'err');
      else showError(ex);
    } finally { btn.disabled = false; }
  });
}

export async function accountPage(view) {
  const p = state.profile;
  const row = (k, v) => (v ? html`<div><span class="subj-ic c-blue">${icon('user', 16)}</span><div><span class="muted small">${k}</span><b>${v}</b></div></div>` : '');
  view.innerHTML = String(html`<div class="page-head"><div><h1>${t('accountTitle')}</h1><div class="muted">${shownEmail(p.email)}</div></div></div>
    <div class="grid g-2">
      <div class="card"><div class="card-head"><h2>${icon('user')} ${t('profile')}</h2></div>
        <div class="info-list">
          ${row(t('fullName'), p.name)}${row('Email', shownEmail(p.email))}${row(t('studentId'), p.studentId)}
          ${row(t('dob'), p.dob ? fmtD(p.dob) : '')}${row(t('className'), p.className)}
          ${['major', 'cohort', 'level', 'classCode'].map((f) => row(t(f), p[f]))}${row(t('roleLabel'), t('role_' + p.role))}
        </div></div>
      <div class="card"><div class="card-head"><h2>${icon('lock')} ${t('changePw')}</h2></div>
        ${hasPassword() ? passwordForm() : html`<p class="muted">${t('pwGoogleOnly')}</p>`}</div>
    </div>`);
  if (hasPassword()) bindPasswordForm(view);
}
