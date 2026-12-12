// Khởi động ứng dụng: đăng nhập → tải hồ sơ → dựng khung (sidebar, topbar) → định tuyến theo hash.
import { api } from './data/index.js';
import { DEMO, APP_NAME, SCHOOL_VI, SCHOOL_EN } from './config.js';
import { state } from './state.js';
import { t, lang, setLang } from './i18n.js';
import { html, icon, raw, avatar, toast, showError, esc, roomColor, openModal } from './ui.js';
import { ctx, loadCtx, invalidate, feed } from './ctx.js';
import { studentHome, lecturerHome, subjectsPage, schedulePage, announcementsPage, qaPage } from './views/pages.js';
import { roomPage } from './views/room.js';
import { accountPage, passwordForm, bindPasswordForm } from './views/account.js';

const root = document.getElementById('app');
const school = () => (lang === 'vi' ? SCHOOL_VI : SCHOOL_EN);

// ---------------- Định tuyến ----------------
const admin = (name) => async (view, params) => (await import('./views/admin.js'))[name](view, params);
const ROUTES = {
  home: { student: studentHome, lecturer: lecturerHome, admin: admin('adminHome') },
  subjects: { student: subjectsPage, lecturer: subjectsPage, admin: admin('roomsPage') },
  schedule: { all: schedulePage },
  announcements: { all: announcementsPage },
  qa: { all: qaPage },
  room: { all: roomPage },
  courses: { admin: (v, p) => (p[0] === 'new' ? admin('courseFormPage')(v, []) : admin('coursesPage')(v, p)) },
  course: { admin: admin('courseDetail') },
  rooms: { admin: admin('roomsPage') },
  assign: { admin: admin('assignPage') },
  lecturers: { admin: admin('lecturersPage') },
  students: { admin: admin('studentsPage') },
  import: { admin: admin('importPage') },
  settings: { admin: admin('settingsPage') },
  account: { all: accountPage },
};
const NAV = {
  student: [['home', 'home', 'nav_home'], ['subjects', 'book', 'nav_subjects'], ['schedule', 'calendar', 'nav_schedule'], ['announcements', 'bell', 'nav_announcements'], ['qa', 'message', 'nav_qa'], ['account', 'lock', 'nav_account']],
  lecturer: [['home', 'home', 'nav_home'], ['subjects', 'book', 'nav_myClasses'], ['schedule', 'calendar', 'nav_schedule'], ['qa', 'message', 'nav_studentQa'], ['announcements', 'megaphone', 'nav_announcements'], ['account', 'lock', 'nav_account']],
  admin: [['home', 'grid', 'nav_overview'], ['courses', 'layers', 'nav_courses'], ['rooms', 'book', 'nav_rooms'], ['assign', 'users', 'nav_assign'],
    ['students', 'cap', 'nav_students'], ['lecturers', 'user', 'nav_lecturers'], ['import', 'upload', 'nav_import'], ['settings', 'sliders', 'nav_settings'],
    '-', ['schedule', 'calendar', 'nav_schedule'], ['qa', 'message', 'nav_qa'], ['announcements', 'megaphone', 'nav_announcements']],
};
const ACTIVE_ALIAS = { course: 'courses', room: null };

let navToken = 0;
async function route() {
  if (!state.profile) return;
  const [name = 'home', ...params] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const r = ROUTES[name];
  const handler = r && (r[state.profile.role] || r.all);
  if (!handler) { location.hash = '#/home'; return; }
  const token = ++navToken;
  const content = document.getElementById('content');
  if (!content) return;
  content.innerHTML = '<div class="spinner"></div>';
  document.querySelector('.shell')?.classList.remove('nav-open');
  markNav(name === 'room' ? roomNavKey() : ACTIVE_ALIAS[name] || name);
  const view = document.createElement('div');
  try {
    await handler(view, params);
    if (token !== navToken) return;
    content.replaceChildren(view);
    window.scrollTo({ top: 0 });
  } catch (e) {
    if (token !== navToken) return;
    showError(e);
    content.innerHTML = String(html`<div class="card"><div class="empty">${icon('alert', 28)}<span>${e.message}</span></div></div>`);
  }
}
const roomNavKey = () => (state.profile.role === 'admin' ? 'rooms' : 'subjects');
function markNav(key) { document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.key === key)); }

// ---------------- Khung giao diện ----------------
function langSwitch() {
  return html`<button class="lang-switch" data-lang aria-label="${t('language')}"><span class="${lang === 'vi' ? 'on' : ''}">VI</span><span class="ios ${lang === 'en' ? 'checked' : ''}"></span><span class="${lang === 'en' ? 'on' : ''}">EN</span></button>`;
}

async function renderShell() {
  const p = state.profile;
  await loadCtx();
  const items = NAV[p.role];
  const pending = p.role === 'lecturer' ? (await feed('questions')).filter((q) => q.status === 'open').length : 0;
  const recent = (await feed('announcements')).some((a) => Date.now() - a.createdAt < 3 * 864e5);
  const course = p.role === 'student' ? (ctx.courses.find((c) => c.status === 'active') || ctx.courses[0]) : null;
  root.innerHTML = String(html`<div class="shell">
    <aside class="sidebar" aria-label="${t('menu')}">
      <a class="brand" href="#/home"><span class="brand-logo">${icon('cap', 22)}</span><span><b>${APP_NAME}</b><small>${school()}<br>${lang === 'vi' ? 'Hệ đào tạo thường xuyên' : 'Continuing Education'}</small></span></a>
      <div class="nav-group">${t(p.role === 'admin' ? 'navGroupAdmin' : p.role === 'lecturer' ? 'navGroupTeach' : 'navGroupStudy')}</div>
      <nav class="nav">${items.map((it) => it === '-' ? html`<div class="nav-group">${t('navGroupTeach')}</div>` : html`
        <a href="#/${it[0]}" data-key="${it[0]}">${icon(it[1], 18)}<span>${t(it[2])}</span>${it[0] === 'qa' && pending ? html`<span class="badge">${pending}</span>` : ''}</a>`)}</nav>
      <div class="side-foot">${DEMO ? html`<div class="demo"><b>${t('demoTitle')}</b><br>${lang === 'vi' ? 'Đổi vai trò để xem các giao diện khác.' : 'Switch roles to see other views.'}<button class="btn btn-sm" data-act="switch">${icon('refresh', 14)} ${lang === 'vi' ? 'Đổi vai trò' : 'Switch role'}</button></div>` : ''}</div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn menu-btn" data-act="menu" aria-label="${t('menu')}">${icon('menu', 20)}</button>
        <div class="search" data-search>${icon('search', 16)}<input type="search" placeholder="${t('search')}" aria-label="${t('search')}"><div class="search-results hidden"></div></div>
        <button class="icon-btn search-toggle" data-act="search" aria-label="${t('search')}">${icon('search', 19)}</button>
        <span class="grow"></span>
        ${langSwitch()}
        <a class="icon-btn" href="#/announcements" aria-label="${t('nav_announcements')}">${icon('bell', 20)}${recent ? html`<span class="dot"></span>` : ''}</a>
        <button class="user-chip" data-act="user">${avatar(p.name, 'orange')}<span class="who"><b>${p.name}</b><small>${t('role_' + p.role)}${p.role === 'student' && course ? ` · ${course.code}` : ''}</small></span>${icon('chevD', 16)}</button>
      </header>
      <main class="content" id="content"></main>
    </div></div>`);
  bindShell();
  route();
}

function bindShell() {
  const shell = root.querySelector('.shell');
  root.querySelector('[data-act=menu]').onclick = () => shell.classList.toggle('nav-open');
  shell.addEventListener('click', (e) => { if (e.target === shell) shell.classList.remove('nav-open'); });
  root.querySelector('[data-lang]').onclick = () => { setLang(lang === 'vi' ? 'en' : 'vi'); renderShell(); };
  root.querySelector('[data-act=switch]')?.addEventListener('click', () => api.signOut());
  root.querySelector('[data-act=search]').onclick = () => { const s = root.querySelector('[data-search]'); s.classList.toggle('open'); s.querySelector('input').focus(); };
  // Menu người dùng
  const chip = root.querySelector('[data-act=user]');
  chip.onclick = (e) => {
    e.stopPropagation();
    if (chip.querySelector('.dropdown')) return chip.querySelector('.dropdown').remove();
    const d = document.createElement('div');
    d.className = 'dropdown';
    d.innerHTML = String(html`<div style="padding:8px 10px"><b>${state.profile.name}</b><div class="muted xs">${state.profile.email}</div>
      ${state.profile.studentId ? html`<div class="muted xs">${t('studentId')}: ${state.profile.studentId}</div>` : ''}</div>
      <button data-x="account">${icon('lock', 16)} ${t('nav_account')}</button>
      <button data-x="out">${icon('logout', 16)} ${t('signOut')}</button>`);
    chip.append(d);
    d.querySelector('[data-x=out]').onclick = () => api.signOut();
    d.querySelector('[data-x=account]').onclick = () => { location.hash = '#/account'; };
    setTimeout(() => document.addEventListener('click', () => d.remove(), { once: true }));
  };
  // Tìm kiếm toàn cục: môn học, thông báo, tài liệu
  const box = root.querySelector('[data-search]'), input = box.querySelector('input'), res = box.querySelector('.search-results');
  let data = null;
  input.addEventListener('focus', async () => {
    if (data) return;
    const [anns, mats] = await Promise.all([feed('announcements'), feed('materials')]);
    data = [
      ...ctx.rooms.map((r) => ({ ic: 'book', c: roomColor(r), title: r.subjectName, sub: r.courseCode, href: `#/room/${r.id}/overview` })),
      ...anns.map((a) => ({ ic: 'megaphone', c: 'orange', title: a.title, sub: a.room.subjectName, href: `#/room/${a.room.id}/announcements` })),
      ...mats.map((m) => ({ ic: 'file', c: roomColor(m.room), title: m.title, sub: m.room.subjectName, href: `#/room/${m.room.id}/materials` })),
    ];
  });
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
  input.addEventListener('input', () => {
    const q = norm(input.value.trim());
    if (!q || !data) { res.classList.add('hidden'); return; }
    const hits = data.filter((d) => norm(d.title + ' ' + d.sub).includes(q)).slice(0, 12);
    res.innerHTML = String(hits.length ? html`${hits.map((h) => html`<a href="${h.href}"><span class="subj-ic sm c-${h.c}">${icon(h.ic, 15)}</span><span class="grow"><b class="small">${h.title}</b><div class="muted xs">${h.sub}</div></span></a>`)}` : html`<div class="empty">${t('none')}</div>`);
    res.classList.remove('hidden');
  });
  res.addEventListener('click', () => { res.classList.add('hidden'); input.value = ''; box.classList.remove('open'); });
  input.addEventListener('blur', () => setTimeout(() => res.classList.add('hidden'), 200));
}

// ---------------- Đăng nhập ----------------
async function renderLogin() {
  let demoUsers = [];
  if (DEMO) demoUsers = (await api.listUsers()).filter((u) => u.role !== 'student' || ['k16sv001@sv.dnu.edu.vn', 'k16sv004@sv.dnu.edu.vn'].includes(u.email));
  root.innerHTML = String(html`<div class="login">
    <div class="login-art">
      <a class="brand" style="padding:0"><span class="brand-logo">${icon('cap', 22)}</span><span><b>${APP_NAME}</b><small>${school()}</small></span></a>
      <div><h2>${lang === 'vi' ? 'Không gian học tập cho giáo viên tiếng Anh tương lai' : 'A learning space for future English teachers'}</h2>
        <p>${t('appTagline')}. ${lang === 'vi' ? 'Lịch học, thông báo, tài liệu và hỏi đáp với giảng viên — tất cả ở một nơi.' : 'Schedules, announcements, materials and Q&A with lecturers — all in one place.'}</p></div>
      <small style="color:var(--side-muted)">© ${new Date().getFullYear()} ${school()}</small>
      <span class="big-cap">${icon('cap', 360)}</span>
    </div>
    <div class="login-box"><div class="card">
      <div class="row" style="margin-bottom:6px"><h2 class="grow" style="font-size:21px">${DEMO ? t('demoTitle') : t('loginTitle')}</h2>${langSwitch()}</div>
      <p class="muted" style="margin-top:0">${DEMO ? t('demoSub') : t('loginSub')}</p>
      ${DEMO ? html`<div class="role-pick">${demoUsers.map((u) => html`<button data-demo="${u.email}">${avatar(u.name, u.role === 'student' ? '' : 'orange')}<span class="grow"><b>${u.name}</b><div class="muted xs">${t('role_' + u.role)} · ${u.email}</div></span>${icon('arrowR', 16)}</button>`)}</div>`
        : html`<button class="btn btn-primary" style="width:100%;height:44px" data-act="google">
            <svg width="18" height="18" viewBox="0 0 48 48"><path fill="#fff" d="M44.5 20H24v8.5h11.8C34.7 33.9 30.1 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 11.8 2 2 11.8 2 24s9.8 22 22 22c11 0 21-8 21-22 0-1.3-.2-2.7-.5-4z"/></svg>
            ${t('loginGoogle')}</button>
          <div class="divider">${t('loginOr')}</div>
          <form class="stack" data-pw novalidate>
            <input class="input" name="login" autocomplete="username" required placeholder="${t('loginIdPh')}" aria-label="${t('loginIdPh')}">
            <input class="input" type="password" name="password" autocomplete="current-password" required placeholder="${t('loginPwPh')}" aria-label="${t('loginPwPh')}">
            <button class="btn" style="width:100%;height:42px">${t('loginSubmit')}</button>
          </form>
          <div class="row" style="margin-top:8px"><span class="hint grow" style="margin:0">${t('loginHint')}</span>
            <a href="#" class="small" data-act="forgot" style="white-space:nowrap">${t('loginForgot')}</a></div>`}
    </div></div></div>`);
  root.querySelector('[data-lang]').onclick = () => { setLang(lang === 'vi' ? 'en' : 'vi'); renderLogin(); };
  root.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', () => api.demoLogin(b.dataset.demo)));
  root.querySelector('[data-act=google]')?.addEventListener('click', () => api.signInGoogle().catch((e) => { if (e.code !== 'auth/popup-closed-by-user') showError(e); }));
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

/** Lần đầu đăng nhập bằng mật khẩu do hệ thống cấp → bắt đổi mật khẩu trước khi vào ứng dụng. */
function renderForceChange() {
  root.innerHTML = String(html`<div class="login-box" style="min-height:100vh"><div class="card" style="max-width:420px;width:100%">
    <div class="row" style="margin-bottom:6px"><h2 class="grow" style="font-size:21px">${t('forceTitle')}</h2>${langSwitch()}</div>
    <p class="muted" style="margin-top:0">${t('forceSub')}</p>
    <p class="small"><b>${state.profile.name || ''}</b> · ${state.profile.email}</p>
    ${passwordForm()}
    <button class="btn" style="width:100%;margin-top:10px" data-act="out">${icon('logout', 16)} ${t('signOut')}</button></div></div>`);
  root.querySelector('[data-lang]').onclick = () => { setLang(lang === 'vi' ? 'en' : 'vi'); renderForceChange(); };
  root.querySelector('[data-act=out]').onclick = () => api.signOut();
  bindPasswordForm(root, () => { if (!location.hash || location.hash === '#/') location.hash = '#/home'; renderShell(); });
}

function renderNoAccess(email) {
  root.innerHTML = String(html`<div class="login-box" style="min-height:100vh"><div class="card" style="text-align:center">
    <span class="modal-icon danger" style="margin:0 auto 12px;width:56px;height:56px">${icon('lock', 26)}</span>
    <h2>${t('noAccess')}</h2><p class="muted">${t('noAccessSub', { email })}</p>
    <button class="btn" data-act="out">${icon('logout', 16)} ${t('signOut')}</button></div></div>`);
  root.querySelector('[data-act=out]').onclick = () => api.signOut();
}

// ---------------- Khởi động ----------------
api.initAuth(async (user) => {
  state.user = user;
  state.profile = null;
  invalidate();
  if (!user) return renderLogin();
  root.innerHTML = '<div class="spinner"></div>';
  try {
    const profile = await api.getUser(user.email);
    if (!profile || !profile.role) return renderNoAccess(user.email);
    state.profile = { ...profile, email: user.email };
    if (profile.mustChangePassword && user.signInProvider === 'password') return renderForceChange();
    if (!location.hash || location.hash === '#/') location.hash = '#/home';
    await renderShell();
  } catch (e) {
    showError(e);
    renderNoAccess(user.email);
  }
});
window.addEventListener('hashchange', route);
