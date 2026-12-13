// Khu vực GV admin: tổng quan, khóa học, môn học, phân công, giảng viên, sinh viên, nhập Excel, cài đặt.
import { api, gas, gasReady } from '../data/index.js';
import { ctx, loadCtx, invalidate, feed, bySession } from '../ctx.js';
import { state } from '../state.js';
import { t, lang } from '../i18n.js';
import { DEMO } from '../config.js';
import {
  html, raw, icon, roomColor, statusPill, empty, on, openModal, confirmBox, formData, toast, showError,
  fmtD, fmtDM, fmtDT, today, addDays, startOfWeek, dowIdx, PALETTE, avatar, fmtSize, placeOf, shownEmail, runWithProgress,
} from '../ui.js';
/** Ô email trong bảng: SV chưa có email thì ghi chú thay vì địa chỉ thay thế. */
const emailCell = (e) => shownEmail(e) || html`<i class="muted">${t('noEmail')}</i>`;
import { weeklyFields, bindWeekly, readWeekly, weeklyError, applyWeekly } from './weekly.js';
import { parseStudentFile, validateRows, downloadTemplate, normPhone, EXTRA_FIELDS, readTable } from '../excel.js';
import { openSession } from './room.js';

const crumbs = (...parts) => html`<div class="crumbs">${parts.map((p, i) => html`${i ? icon('chevR', 12) : ''}${Array.isArray(p) ? html`<a href="${p[1]}">${p[0]}</a>` : html`<span>${p}</span>`}`)}</div>`;
const head = (title, sub, actions = '') => html`<div class="page-head"><div><h1>${title}</h1><div class="muted">${sub}</div></div><div class="actions">${actions}</div></div>`;
const roomsOf = (cid) => ctx.rooms.filter((r) => r.courseId === cid);
const nameOfStatus = (s) => t('st_' + s);

// ---------- Mật khẩu (Apps Script tạo đăng nhập Email/Password với mật khẩu mặc định, không gửi email) ----------
const needsPassword = (u) => !u.passwordIssuedAt;
async function sendPasswords(emails, force = false) {
  if (!gasReady() || !emails.length) return null;
  toast(t('pwSending'));
  const r = await gas('issuePasswords', { emails, force });
  if (r.sent.length || !r.failed.length) toast(t('pwResult', { n: r.sent.length }));
  if (r.failed.length) toast(t('pwFailed', { n: r.failed.length, e: r.failed.slice(0, 2).join('; ') }), 'err');
  return r;
}
const pwButton = (u) => (gasReady() ? html`<button class="icon-btn" data-act="pw" data-id="${u.email}" title="${t('sendPw')}" aria-label="${t('sendPw')}">${icon('key', 16)}</button>` : '');
function bindPwButtons(view, onDone) {
  on(view, 'click', '[data-act=pw]', async (e, b) => {
    const email = b.dataset.id;
    if (!(await confirmBox(t('sendPwConfirm', { email }), { title: t('sendPw'), danger: false, iconName: 'key' }))) return;
    b.disabled = true;
    try { await sendPasswords([email], true); onDone?.(); } catch (err) { showError(err); } finally { b.disabled = false; }
  });
}
function bindPendingButton(view, getUsers, onDone) {
  on(view, 'click', '[data-act=pending-pw]', async (e, b) => {
    const emails = getUsers().filter(needsPassword).map((u) => u.email).slice(0, 200);
    if (!(await confirmBox(t('pendingPwConfirm', { n: emails.length }), { title: t('pendingPwTitle', { n: emails.length }), danger: false, iconName: 'key' }))) return;
    b.disabled = true;
    try { await sendPasswords(emails); onDone?.(); } catch (err) { showError(err); b.disabled = false; }
  });
}
const pendingButton = (users) => {
  const n = users.filter(needsPassword).length;
  return gasReady() && n ? html`<button class="btn" data-act="pending-pw" title="${t('pendingPwTitle', { n })}">${icon('key', 16)} ${t('pendingPw', { n })}</button>` : '';
};

// ================= Tổng quan =================
export async function adminHome(view) {
  await loadCtx(true);
  const [lecturers, students] = await Promise.all([api.listUsers({ role: 'lecturer' }), api.listUsers({ role: 'student' })]);
  const active = ctx.courses.filter((c) => c.status !== 'ended');
  const activeRooms = ctx.rooms.filter((r) => active.some((c) => c.id === r.courseId));
  const sessions = await feed('sessions', activeRooms);
  const mon = startOfWeek(today());
  const week = sessions.filter((s) => s.date >= mon && s.date <= addDays(mon, 6)).sort(bySession);
  const st = ['active', 'upcoming', 'ended'].map((s) => [s, ctx.courses.filter((c) => c.status === s).length]);
  const total = ctx.courses.length || 1;
  const colors = { active: '#22a35a', upcoming: '#2f6fde', ended: '#c7ced9' };
  let acc = 0;
  const conic = st.map(([s, n]) => { const a = acc; acc += (n / total) * 360; return `${colors[s]} ${a}deg ${acc}deg`; }).join(',');
  const bars = [...ctx.courses].sort((a, b) => String(a.startDate).localeCompare(String(b.startDate))).slice(-8);
  const maxS = Math.max(1, ...bars.map((c) => c.studentCount || 0));
  view.innerHTML = String(html`
    ${head(t('sysOverview'), t('sysOverviewSub'), html`<span class="pill pill-orange">${icon('clock', 14)} ${fmtDT(Date.now())}</span>`)}
    <div class="grid g-4">
      ${[['layers', 'orange', t('totalCourses'), ctx.courses.length, `${active.length} ${nameOfStatus('active').toLowerCase()}/${nameOfStatus('upcoming').toLowerCase()}`, '#/courses'],
        ['book', 'amber', t('totalRooms'), ctx.rooms.length, `${activeRooms.length} ${lang === 'vi' ? 'đang tổ chức' : 'running'}`, '#/rooms'],
        ['users', 'green', t('totalStudents'), students.length.toLocaleString('vi-VN'), lang === 'vi' ? 'Trong các khóa' : 'Across courses', '#/students'],
        ['user', 'purple', t('totalLecturers'), lecturers.length, lang === 'vi' ? 'Tham gia giảng dạy' : 'Teaching', '#/lecturers']]
        .map(([ic, c, k, v, s, href]) => html`<a class="card stat" href="${href}"><span class="subj-ic c-${c}">${icon(ic, 24)}</span><div><small>${k}</small><b>${v}</b><small>${s}</small></div></a>`)}
    </div>
    <div class="grid g-2 mt">
      <div class="card"><div class="card-head"><h2>${t('courseStatus')}</h2></div>
        <div class="donut-wrap">
          <div style="width:150px;height:150px;border-radius:50%;background:conic-gradient(${raw(conic || '#eee 0 360deg')});display:grid;place-items:center">
            <div style="width:100px;height:100px;border-radius:50%;background:#fff;display:grid;place-items:center;text-align:center"><div><b style="font-size:26px">${ctx.courses.length}</b><div class="muted xs">${t('totalCourses')}</div></div></div></div>
          <div class="stack">${st.map(([s, n]) => html`<div class="row small"><i style="width:10px;height:10px;border-radius:50%;background:${colors[s]}"></i>${nameOfStatus(s)}: <b>${n}</b> (${Math.round((n / total) * 100)}%)</div>`)}</div>
        </div></div>
      <div class="card"><div class="card-head"><h2>${t('studentsPerCourse')}</h2></div>
        <div class="bars">${bars.map((c) => html`<div class="b"><span>${c.studentCount || 0}</span><div style="height:${Math.round(((c.studentCount || 0) / maxS) * 120) + 3}px"></div></div>`)}</div>
        <div class="bars-x">${bars.map((c) => html`<span>${c.code}</span>`)}</div></div>
    </div>
    <div class="grid g-main mt">
      <div class="card"><div class="card-head"><h2>${icon('calendar')} ${t('thisWeekTeaching')}</h2><span class="muted small">${fmtDM(mon)} – ${fmtDM(addDays(mon, 6))}</span></div>
        <div class="list">${week.map((s) => html`<a class="li" href="#" data-act="session" data-room="${s.room.id}" data-id="${s.id}">
          <div class="date-box"><b>${t('dowShort')[dowIdx(s.date)]}</b><small>${fmtDM(s.date)}</small></div><span class="subj-ic sm c-${roomColor(s.room)}">${icon('book', 15)}</span>
          <div class="grow"><b>${s.room.subjectName} <span class="muted small">(${s.room.courseCode})</span></b><div class="meta"><span>${s.start}–${s.end}</span><span>${placeOf(s)}</span><span>${(s.room.lecturers || []).map((l) => l.name).join(', ')}</span></div></div></a>`)}</div>
        ${week.length ? '' : empty(t('noUpcoming'), 'calendar')}</div>
      <div class="card"><div class="card-head"><h2>${icon('layers')} ${t('courseList')}</h2><a class="link" href="#/courses">${t('viewAll')} ${icon('arrowR', 14)}</a></div>
        <div class="list">${ctx.courses.slice(0, 5).map((c) => html`<a class="li" href="#/course/${c.id}" style="align-items:center"><span class="subj-ic sm c-blue">${icon('cap', 16)}</span>
          <div class="grow"><b>${c.name}</b><div class="meta"><span>${fmtD(c.startDate)} – ${fmtD(c.endDate)}</span><span>${icon('users', 12)} ${c.studentCount || 0}</span></div></div>${statusPill(c.status)}</a>`)}</div></div>
    </div>`);
  on(view, 'click', '[data-act=session]', (e, b) => { e.preventDefault(); openSession(b.dataset.room, b.dataset.id, sessions); });
}

// ================= Khóa học =================
export async function coursesPage(view) {
  await loadCtx(true);
  let q = '', st = '';
  const draw = () => {
    const s = q.toLowerCase();
    const list = ctx.courses.filter((c) => (!st || c.status === st) && (!s || `${c.code} ${c.name}`.toLowerCase().includes(s)));
    view.innerHTML = String(html`
      ${crumbs(t('navGroupAdmin'), t('nav_courses'))}
      ${head(t('courseList'), t('courseListSub'), html`<a class="btn btn-primary" href="#/courses/new">${icon('plus', 16)} ${t('newCourse')}</a>`)}
      <div class="card">
        <div class="row wrap" style="margin-bottom:12px">
          <div class="searchbox grow" style="max-width:340px">${icon('search', 16)}<input class="input" data-q value="${q}" placeholder="${t('courseName')}, ${t('courseCode')}…"></div>
          <select class="input" style="width:auto" data-st><option value="">${t('status')}: ${t('all')}</option>${['active', 'upcoming', 'ended'].map((x) => html`<option value="${x}" ${st === x ? raw('selected') : ''}>${nameOfStatus(x)}</option>`)}</select>
        </div>
        ${list.length ? html`<div class="table-wrap"><table class="tbl cards"><thead><tr><th>STT</th><th>${t('courseName')}</th><th>${t('period')}</th><th>${t('subjectsCount')}</th><th>${t('studentsShort')}</th><th>${t('status')}</th><th class="acts">${t('actions')}</th></tr></thead><tbody>
          ${list.map((c, i) => html`<tr><td class="num" data-l="STT">${i + 1}</td>
            <td data-l="${t('courseName')}"><a href="#/course/${c.id}"><b>${c.name}</b></a><div class="muted xs">${t('courseCode')}: ${c.code}</div></td>
            <td data-l="${t('period')}" class="nowrap">${icon('calendar', 14)} ${fmtD(c.startDate)} – ${fmtD(c.endDate)}</td>
            <td data-l="${t('subjectsCount')}">${roomsOf(c.id).length}</td>
            <td data-l="${t('studentsShort')}">${icon('users', 14)} ${c.studentCount || 0}</td>
            <td data-l="${t('status')}">${statusPill(c.status)}</td>
            <td class="acts"><a class="icon-btn" href="#/course/${c.id}" title="${t('open')}">${icon('eye', 17)}</a><a class="icon-btn" href="#/course/${c.id}/edit" title="${t('edit')}">${icon('edit', 16)}</a></td></tr>`)}
        </tbody></table></div>` : empty()}
      </div>`);
  };
  draw();
  view.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value; draw(); const n = view.querySelector('[data-q]'); n.focus(); n.setSelectionRange(q.length, q.length); } });
  view.addEventListener('change', (e) => { if (e.target.matches('[data-st]')) { st = e.target.value; draw(); } });
}

export async function courseFormPage(view, [id]) {
  await loadCtx();
  const c = id ? await api.getCourse(id) : { status: 'upcoming', readOnly: true, startDate: today(), endDate: addDays(today(), 120) };
  view.innerHTML = String(html`
    ${crumbs(t('navGroupAdmin'), [t('nav_courses'), '#/courses'], id ? c.name : t('newCourse'))}
    ${head(id ? t('edit') + ': ' + c.name : t('newCourse'), t('courseListSub'))}
    <form class="grid g-2" novalidate>
      <div class="card"><div class="card-head"><h2>${t('generalInfo')}</h2></div>
        <label class="field"><span>${t('courseName')} <i>*</i></span><input name="name" required data-label="${t('courseName')}" value="${c.name || ''}" placeholder="Khóa 17 – Sư phạm Tiếng Anh (ĐTTX)"></label>
        <label class="field"><span>${t('courseCode')} <i>*</i></span><input name="code" required data-label="${t('courseCode')}" value="${c.code || ''}" placeholder="K17"></label>
        <label class="field"><span>${t('description')}</span><textarea name="description" rows="4">${c.description || ''}</textarea></label>
      </div>
      <div class="card"><div class="card-head"><h2>${t('timeAndStatus')}</h2></div>
        <div class="form-grid">
          <label class="field"><span>${t('startDate')} <i>*</i></span><input type="date" name="startDate" required value="${c.startDate || ''}"></label>
          <label class="field"><span>${t('endDate')} <i>*</i></span><input type="date" name="endDate" required value="${c.endDate || ''}"></label>
        </div>
        <div class="field"><span>${t('status')} <i>*</i></span>${['upcoming', 'active', 'ended'].map((s) => html`<label class="check"><input type="radio" name="status" value="${s}" ${c.status === s ? raw('checked') : ''}> ${nameOfStatus(s)}</label>`)}</div>
        <label class="check" style="margin-top:4px"><input type="checkbox" class="ios ios-input" name="readOnly" ${c.readOnly !== false ? raw('checked') : ''}> ${t('readOnlyWhenEnded')}</label>
      </div>
      <div class="row" style="grid-column:1/-1"><a class="btn" href="${id ? '#/course/' + id : '#/courses'}">${icon('arrowL', 15)} ${t('back')}</a><span class="grow"></span>
        <button class="btn btn-primary" type="submit">${icon('check', 16)} ${id ? t('save') : t('create')}</button></div>
    </form>`);
  view.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, d = formData(f);
    const miss = [...f.querySelectorAll('[required]')].find((i) => !i.value.trim());
    if (miss) { miss.classList.add('invalid'); miss.focus(); return toast(t('required') + ': ' + (miss.dataset.label || miss.name), 'err'); }
    if (d.endDate < d.startDate) return toast(`${t('endDate')} < ${t('startDate')}`, 'err');
    const code = d.code.trim().toUpperCase();
    if (ctx.courses.some((x) => x.code === code && x.id !== id)) return toast(`${t('courseCode')} ${code} ${lang === 'vi' ? 'đã tồn tại' : 'already exists'}`, 'err');
    const data = { name: d.name.trim(), code, description: d.description.trim(), startDate: d.startDate, endDate: d.endDate, status: d.status || 'upcoming', readOnly: !!d.readOnly };
    try {
      const nid = await api.saveCourse(id || null, data);
      if (id) await Promise.all(roomsOf(id).filter((r) => r.courseCode !== code).map((r) => api.saveRoom(r.id, { courseCode: code })));
      invalidate(); toast(t('saved')); location.hash = `#/course/${nid}/subjects`;
    } catch (err) { showError(err); }
  });
}

export async function courseDetail(view, [id, tab = 'info']) {
  if (tab === 'edit') return courseFormPage(view, [id]);
  await loadCtx(true);
  const c = ctx.courseById[id];
  if (!c) { view.innerHTML = String(empty()); return; }
  const tabs = ['info', 'subjects', 'students', 'assign'];
  const label = { info: t('generalInfo'), subjects: `${t('subjectsOfCourse')} (${roomsOf(id).length})`, students: `${t('studentsOfCourse')} (${c.studentCount || 0})`, assign: t('assignTab') };
  view.innerHTML = String(html`
    ${crumbs(t('navGroupAdmin'), [t('nav_courses'), '#/courses'], c.name)}
    <div class="page-head"><div><h1>${t('courseDetail', { name: c.name })}</h1><div class="row" style="margin-top:6px">${c.status === 'ended' ? html`<span class="pill pill-ended">${icon('lock', 13)} ${t('archived')}</span>` : statusPill(c.status)}</div></div></div>
    <nav class="tabs">${tabs.map((k) => html`<a href="#/course/${id}/${k}" class="${k === tab ? 'on' : ''}">${label[k]}</a>`)}</nav>
    <div id="ctab"></div>`);
  const box = view.querySelector('#ctab');
  if (tab === 'info') return courseInfo(box, c);
  if (tab === 'subjects') return roomsTable(box, { courseId: id });
  if (tab === 'students') return courseStudents(box, c);
  if (tab === 'assign') return assignTable(box, c);
}

function courseInfo(box, c) {
  const rows = [['layers', t('courseName'), c.name], ['grid', t('courseCode'), c.code], ['calendar', t('period'), `${fmtD(c.startDate)} – ${fmtD(c.endDate)}`],
    ['book', t('subjectsCount'), roomsOf(c.id).length], ['users', t('studentsShort'), c.studentCount || 0], ['flag', t('status'), c.status === 'ended' ? t('archived') : nameOfStatus(c.status)],
    ['lock', t('readOnlyWhenEnded'), c.readOnly !== false ? t('yes') : t('no')], ['file', t('description'), c.description || '—']];
  box.innerHTML = String(html`<div class="grid g-main">
    <div class="card"><div class="card-head"><h2>${t('generalInfo')}</h2></div>
      <div class="info-list">${rows.map(([ic, k, v]) => html`<div><span class="subj-ic c-blue">${icon(ic, 16)}</span><div><b>${k}</b><span class="muted small">${v}</span></div></div>`)}</div></div>
    <div class="card"><div class="card-head"><h2>${t('actions')}</h2></div><div class="stack">
      <a class="btn" style="width:100%;justify-content:flex-start" href="#/course/${c.id}/edit">${icon('edit', 16)} ${t('edit')}</a>
      <a class="btn" style="width:100%;justify-content:flex-start" href="#/course/${c.id}/subjects">${icon('book', 16)} ${t('subjectsOfCourse')}</a>
      <a class="btn" style="width:100%;justify-content:flex-start" href="#/course/${c.id}/assign">${icon('users', 16)} ${t('assignTab')}</a>
      <a class="btn" style="width:100%;justify-content:flex-start" href="#/import/${c.id}">${icon('upload', 16)} ${t('importStudents')}</a>
      ${c.status === 'ended'
        ? html`<button class="btn btn-soft" style="width:100%;justify-content:flex-start" data-act="reopen">${icon('refresh', 16)} ${t('reopenCourse')}</button>`
        : html`<button class="btn btn-ghost-danger" style="width:100%;justify-content:flex-start" data-act="end">${icon('flag', 16)} ${t('endCourse')}</button>`}
    </div></div></div>`);
  on(box, 'click', '[data-act=end]', async () => {
    const ok = await openModal({ title: t('endCourseQ'), iconName: 'flag', danger: true, submitLabel: t('endConfirm'),
      body: html`<p class="muted">${t('endCourseMsg', { name: c.name })}</p><label class="check"><input type="checkbox" name="ro" class="ios ios-input" ${c.readOnly !== false ? raw('checked') : ''}> ${t('readOnlyWhenEnded')}</label>`,
      onSubmit: async (f) => { await api.saveCourse(c.id, { status: 'ended', readOnly: f.ro.checked }); } });
    if (ok) { invalidate(); toast(t('saved')); location.hash = `#/course/${c.id}/info`; dispatchEvent(new HashChangeEvent('hashchange')); }
  });
  on(box, 'click', '[data-act=reopen]', async () => {
    if (!(await confirmBox(c.name, { title: t('reopenCourse') + '?', danger: false, iconName: 'refresh' }))) return;
    try { await api.saveCourse(c.id, { status: 'active' }); invalidate(); toast(t('saved')); dispatchEvent(new HashChangeEvent('hashchange')); } catch (e) { showError(e); }
  });
}

// ================= Môn học (phòng) =================
export async function roomsPage(view) {
  await loadCtx(true);
  view.innerHTML = String(html`${crumbs(t('navGroupAdmin'), t('nav_rooms'))}${head(t('nav_rooms'), t('courseListSub'))}<div id="rt"></div>`);
  return roomsTable(view.querySelector('#rt'), {});
}

async function roomsTable(box, { courseId }) {
  let filter = courseId || '';
  const lecturers = (await api.listUsers({ role: 'lecturer' })).concat(await api.listUsers({ role: 'admin' }));
  const draw = () => {
    const list = ctx.rooms.filter((r) => !filter || r.courseId === filter);
    box.innerHTML = String(html`<div class="card">
      <div class="row wrap" style="margin-bottom:12px">
        ${courseId ? html`<h2>${t('subjectsOfCourse')}</h2>` : html`<select class="input" style="width:auto" data-course><option value="">${t('allSubjects')}</option>${ctx.courses.map((c) => html`<option value="${c.id}" ${filter === c.id ? raw('selected') : ''}>${c.name}</option>`)}</select>`}
        <span class="grow"></span><button class="btn btn-sm" data-act="bulk">${icon('layers', 16)} ${t('bulkSubjects')}</button><button class="btn btn-primary btn-sm" data-act="add">${icon('plus', 16)} ${t('addSubject')}</button></div>
      ${list.length ? html`<div class="table-wrap"><table class="tbl cards"><thead><tr><th>STT</th><th>${t('subjectName')}</th>${courseId ? '' : html`<th>${t('courseLabel')}</th>`}<th>${t('lecturers')}</th><th>${t('hours')}</th><th>${t('format')}</th><th class="acts">${t('actions')}</th></tr></thead><tbody>
        ${list.map((r, i) => html`<tr><td class="num" data-l="STT">${i + 1}</td>
          <td data-l="${t('subjectName')}"><div class="row"><span class="subj-ic sm c-${roomColor(r)}">${icon('book', 15)}</span><div><a href="#/room/${r.id}/overview"><b>${r.subjectName}</b></a><div class="muted xs">${r.subjectCode || ''}</div></div></div></td>
          ${courseId ? '' : html`<td data-l="${t('courseLabel')}">${r.courseCode}</td>`}
          <td data-l="${t('lecturers')}">${(r.lecturers || []).length ? r.lecturers.map((l) => html`<div class="small">${l.name}</div>`) : html`<span class="pill pill-open">${t('notAssigned')}</span>`}</td>
          <td data-l="${t('hours')}">${r.hours || '—'}</td><td data-l="${t('format')}">${t('mode_' + (r.format || 'onsite'))}</td>
          <td class="acts"><a class="icon-btn" href="#/room/${r.id}/overview" title="${t('open')}">${icon('eye', 17)}</a><button class="icon-btn" data-act="edit" data-id="${r.id}">${icon('edit', 16)}</button><button class="icon-btn danger" data-act="del" data-id="${r.id}">${icon('trash', 16)}</button></td></tr>`)}
      </tbody></table></div>` : empty()}</div>`);
  };
  draw();
  const reload = async () => { await loadCtx(true); draw(); };
  box.addEventListener('change', (e) => { if (e.target.matches('[data-course]')) { filter = e.target.value; draw(); } });
  on(box, 'click', '[data-act=add]', () => roomForm(null, { courseId: filter, lecturers }, reload));
  on(box, 'click', '[data-act=bulk]', () => bulkSubjectsForm(filter, reload));
  on(box, 'click', '[data-act=edit]', (e, b) => roomForm(ctx.roomById[b.dataset.id], { lecturers }, reload));
  on(box, 'click', '[data-act=del]', async (e, b) => {
    const r = ctx.roomById[b.dataset.id];
    if (!(await confirmBox(`${r.subjectName} (${r.courseCode}) — ${lang === 'vi' ? 'toàn bộ thông báo, lịch, tài liệu, hỏi đáp của môn sẽ không còn truy cập được.' : 'all its content will become inaccessible.'}`))) return;
    try { await api.deleteRoom(r.id); toast(t('deleted')); reload(); } catch (err) { showError(err); }
  });
}

/**
 * Thêm nhanh nhiều môn vào một khóa: mỗi dòng một môn, "Tên môn | Mã môn | Số tiết" (mã và số tiết tùy chọn;
 * dán thẳng từ Excel cũng được vì cột cách nhau bằng Tab). GV, lịch, mô tả… bổ sung sau bằng nút Sửa.
 */
/**
 * Mỗi dòng: Tên môn | Mã | Số tiết | Số TC (Tab hoặc |). Dòng tiêu đề không có dấu phân cách:
 * "KHỐI 1: KIẾN THỨC CHUNG (13 TC)" → khối kiến thức của các dòng sau; dòng kết thúc bằng ":" (vd. "Tự chọn (chọn 1/4 môn, 2 TC):")
 * → nhóm trong khối đó. headed = danh sách có tiêu đề khối (khi đó môn đã có được cập nhật khối/nhóm).
 */
export function parseSubjectLines(text) {
  const seen = new Set();
  let block = '', group = '', semester = '', headed = false;
  const num = (v) => { const n = Number(String(v || '').replace(/[^\d.]/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
  const rows = [];
  for (const line of String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    if (!/\t|\|/.test(line)) {
      if (/^(khối|khoi|block)\b/i.test(line)) { block = line.replace(/:\s*$/, ''); group = ''; headed = true; continue; }
      const hk = line.match(/^(học kỳ|học kì|hoc ky|hk|semester)\s*(\S*?)\s*:?\s*$/i);
      if (hk) { semester = hk[2] || ''; continue; }
      if (/:\s*$/.test(line)) { group = line.replace(/:\s*$/, ''); headed = true; continue; }
    }
    const [name = '', code = '', hours = '', credits = '', sem = ''] = line.split(/\t|\|/).map((x) => x.trim());
    const subjectName = name.replace(/^\d+[.)]\s+/, '');
    if (!subjectName || seen.has(subjectName.toLowerCase())) continue;
    seen.add(subjectName.toLowerCase());
    rows.push({ subjectName, subjectCode: code, hours: num(hours), credits: num(credits), block, group, semester: (sem.replace(/^(học kỳ|học kì|hoc ky|hk)\s*/i, '') || semester) });
  }
  rows.headed = headed;
  return rows;
}
/** Thay đổi sẽ ghi vào môn đã có (từ một dòng danh sách) — {} nếu không có gì khác. */
function subjectPatch(room, x, headed) {
  const p = {};
  if (headed) { if ((room.block || '') !== x.block) p.block = x.block; if ((room.group || '') !== x.group) p.group = x.group; }
  if (x.subjectCode && x.subjectCode !== room.subjectCode) p.subjectCode = x.subjectCode;
  if (x.hours && x.hours !== room.hours) p.hours = x.hours;
  if (x.credits && x.credits !== room.credits) p.credits = x.credits;
  if (x.semester && x.semester !== String(room.semester || '')) p.semester = x.semester;
  return p;
}

function bulkSubjectsForm(courseId, done) {
  if (!ctx.courses.length) { toast(t('bulkNeedCourse'), 'err'); return; }
  const cid0 = courseId || ctx.courses.find((c) => c.status !== 'ended')?.id || ctx.courses[0].id;
  return openModal({
    title: t('bulkSubjects'), wide: true, iconName: 'layers', submitLabel: t('bulkAddBtn'),
    body: html`<label class="field"><span>${t('courseLabel')} <i>*</i></span><select name="courseId" required>${ctx.courses.map((c) => html`<option value="${c.id}" ${c.id === cid0 ? raw('selected') : ''}>${c.name}</option>`)}</select></label>
      <label class="field"><span>${t('bulkLines')} <i>*</i></span><textarea name="lines" rows="9" required data-label="${t('bulkLines')}" placeholder="${t('bulkPh')}"></textarea></label>
      <div class="hint" style="margin-top:-4px">${t('bulkHint')}</div>
      <div class="mt" data-preview></div>`,
    onMount: (f) => {
      const draw = () => {
        const cid = f.courseId.value;
        const have = new Map(ctx.rooms.filter((r) => r.courseId === cid).map((r) => [r.subjectName.toLowerCase(), r]));
        const rows = parseSubjectLines(f.lines.value);
        let lastBlock = null, lastGroup = null;
        const head = (x) => { const out = []; if (x.block !== lastBlock) { out.push(html`<tr><td colspan="7"><b class="small">${x.block || '—'}</b></td></tr>`); lastBlock = x.block; lastGroup = ''; }
          if (x.group !== lastGroup) { out.push(html`<tr><td colspan="7"><i class="small muted">${x.group}</i></td></tr>`); lastGroup = x.group; } return out; };
        f.querySelector('[data-preview]').innerHTML = rows.length ? String(html`<div class="table-wrap" style="max-height:360px;overflow:auto"><table class="tbl"><thead><tr><th>STT</th><th>${t('subjectName')}</th><th>${t('subjectCode')}</th><th>${t('hours')}</th><th>TC</th><th>HK</th><th></th></tr></thead><tbody>
          ${rows.map((x, i) => { const r = have.get(x.subjectName.toLowerCase()); const upd = r && Object.keys(subjectPatch(r, x, rows.headed)).length;
            return html`${rows.headed ? head(x) : ''}<tr><td class="num">${i + 1}</td><td><b>${x.subjectName}</b></td><td>${x.subjectCode || '—'}</td><td>${x.hours || '—'}</td><td>${x.credits || '—'}</td><td>${x.semester || '—'}</td>
            <td>${!r ? html`<span class="pill pill-answered">${t('bulkNew')}</span>` : upd ? html`<span class="pill pill-upcoming">${t('bulkUpdate')}</span>` : html`<span class="pill pill-open">${t('bulkExists')}</span>`}</td></tr>`; })}
          </tbody></table></div>`) : '';
      };
      f.addEventListener('input', draw); f.addEventListener('change', draw);
    },
    onSubmit: async (f) => {
      const cid = f.courseId.value, course = ctx.courseById[cid];
      const have = new Map(ctx.rooms.filter((r) => r.courseId === cid).map((r) => [r.subjectName.toLowerCase(), r]));
      const all = parseSubjectLines(f.lines.value);
      const rows = all.filter((x) => !have.has(x.subjectName.toLowerCase()));
      const updates = all.map((x) => [have.get(x.subjectName.toLowerCase()), x]).filter(([r]) => r)
        .map(([r, x]) => [r, subjectPatch(r, x, all.headed)]).filter(([, p]) => Object.keys(p).length);
      if (!rows.length && !updates.length) { toast(t('bulkNothing'), 'err'); return false; }
      let i = ctx.rooms.length;
      const jobs = [...updates.map(([r, p]) => () => api.saveRoom(r.id, p)), ...rows.map((x) => () => {
        // Môn trùng tên ở khóa trước → dùng lại mã, số tiết, mô tả, mục tiêu
        const prev = ctx.rooms.find((r) => r.subjectName.toLowerCase() === x.subjectName.toLowerCase());
        return api.saveRoom(null, {
          courseId: cid, courseCode: course.code, subjectName: x.subjectName,
          subjectCode: x.subjectCode || prev?.subjectCode || '', hours: x.hours || prev?.hours || 0,
          credits: x.credits || prev?.credits || 0, block: x.block, group: x.group, semester: x.semester, // khối/nhóm theo danh sách của khóa này, không chép từ khóa trước
          format: prev?.format || 'onsite', location: '', description: prev?.description || '', objectives: prev?.objectives || [],
          color: PALETTE[i++ % PALETTE.length], lecturers: [],
        });
      })];
      const errors = await runWithProgress(f, jobs, (job) => job(), { label: t('saving') });
      if (errors.length) toast(`${t('bulkFailed', { n: errors.length })}: ${errors[0].error.message}`, 'err');
      toast(updates.length ? t('bulkDoneUpd', { n: rows.length, u: updates.length }) : t('bulkDone', { n: rows.length }));
      done();
    },
  });
}

function lecturerChecks(lecturers, selected = []) {
  return html`<div style="max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:6px 12px">
    ${lecturers.length ? lecturers.map((l) => html`<label class="check"><input type="checkbox" name="lec" value="${l.email}" ${selected.includes(l.email) ? raw('checked') : ''}> ${l.name} <span class="muted xs">${l.email}</span></label>`) : html`<div class="muted small">${t('none')} — <a href="#/lecturers" style="color:var(--blue)">${t('addLecturer')}</a></div>`}</div>`;
}
const pickedLecturers = (f, lecturers) => [...f.querySelectorAll('[name=lec]:checked')].map((i) => publicLecturer(lecturers.find((x) => x.email === i.value)));
/**
 * Thông tin GV chép vào phòng (SV đọc được): tên, email, khoa, học vị, giới tính (để xưng Thầy/Cô).
 * Điện thoại, số năm công tác, cơ hữu/thỉnh giảng, ghi chú chỉ nằm trong hồ sơ users/{email} (chỉ admin đọc).
 */
const publicLecturer = (u) => ({ email: u.email, name: u.name, title: u.title || '', degree: u.degree || '', gender: u.gender || '' });
/** Sửa hồ sơ GV → cập nhật bản chép trong các phòng được phân công. */
async function syncRoomLecturers(profiles) {
  const by = new Map(profiles.map((u) => [u.email, u]));
  const rooms = ctx.rooms.filter((r) => (r.lecturerEmails || []).some((e) => by.has(e)));
  for (const r of rooms) await api.saveRoom(r.id, { lecturers: r.lecturers.map((l) => (by.has(l.email) ? publicLecturer({ ...l, ...by.get(l.email) }) : l)) });
  if (rooms.length) await loadCtx(true);
}

function roomForm(r, { courseId, lecturers }, done) {
  const v = r || { courseId: courseId || ctx.courses.find((c) => c.status !== 'ended')?.id, hours: 45, format: 'onsite', color: PALETTE[ctx.rooms.length % PALETTE.length] };
  return openModal({
    title: r ? t('edit') : t('addSubject'), wide: true, iconName: 'book',
    body: html`<div class="form-grid">
        <label class="field"><span>${t('courseLabel')} <i>*</i></span><select name="courseId" required ${r ? raw('disabled') : ''}>${ctx.courses.map((c) => html`<option value="${c.id}" ${v.courseId === c.id ? raw('selected') : ''}>${c.name}</option>`)}</select></label>
        <label class="field"><span>${t('subjectName')} <i>*</i></span><input name="subjectName" required data-label="${t('subjectName')}" value="${v.subjectName || ''}" list="subj-names"></label>
        <label class="field"><span>${t('subjectCode')}</span><input name="subjectCode" value="${v.subjectCode || ''}"></label>
        <label class="field"><span>${t('hours')}</span><input name="hours" type="number" min="0" value="${v.hours || ''}"></label>
        <label class="field"><span>${t('credits')}</span><input name="credits" type="number" min="0" step="0.5" value="${v.credits || ''}"></label>
        <label class="field"><span>${t('semester')}</span><input name="semester" value="${v.semester || ''}" placeholder="1"></label>
        <label class="field"><span>${t('knowledgeBlock')}</span><input name="block" value="${v.block || ''}" list="block-names" placeholder="KHỐI 1: KIẾN THỨC CHUNG"></label>
        <label class="field"><span>${t('subjectGroup')}</span><input name="group" value="${v.group || ''}" list="group-names" placeholder="${t('subjectGroupPh')}"></label>
        <label class="field"><span>${t('format')}</span><select name="format">${['onsite', 'online', 'hybrid'].map((m) => html`<option value="${m}" ${v.format === m ? raw('selected') : ''}>${t('mode_' + m)}</option>`)}</select></label>
        <label class="field"><span>${t('location')}</span><input name="location" value="${v.location || ''}"></label>
      </div>
      <datalist id="block-names">${[...new Set(ctx.rooms.map((x) => x.block).filter(Boolean))].map((n) => html`<option value="${n}">`)}</datalist>
      <datalist id="group-names">${[...new Set(ctx.rooms.map((x) => x.group).filter(Boolean))].map((n) => html`<option value="${n}">`)}</datalist>
      <datalist id="subj-names">${[...new Set(ctx.rooms.map((x) => x.subjectName))].map((n) => html`<option value="${n}">`)}</datalist>
      <div class="field"><span>Màu / Color</span><div class="row wrap">${PALETTE.map((c) => html`<label class="c-${c}" style="cursor:pointer"><input type="radio" name="color" value="${c}" class="sr-only" ${v.color === c ? raw('checked') : ''}><span class="subj-ic sm" style="outline-offset:2px">${icon('book', 14)}</span></label>`)}</div></div>
      <label class="field"><span>${t('description')}</span><textarea name="description" rows="3">${v.description || ''}</textarea></label>
      <div class="field"><span>${t('lecturers')}</span>${lecturerChecks(lecturers, v.lecturerEmails)}</div>
      ${r ? '' : html`<div class="field"><span>${t('weeklyPlan')}</span><div class="hint" style="margin:0 0 8px">${t('weeklyPlanSub')}</div>${weeklyFields({ slots: [], weeks: 4, startDate: ctx.courseById[v.courseId]?.startDate || '' })}</div>`}`,
    onMount: (f) => {
      if (!r) bindWeekly(f, v);
      const mark = () => f.querySelectorAll('[name=color]').forEach((i) => { i.nextElementSibling.style.outline = i.checked ? '2px solid var(--c)' : 'none'; });
      f.addEventListener('change', mark); mark();
      // Gợi ý: chọn tên môn đã có → điền sẵn mô tả/mã môn từ khóa trước
      f.subjectName.addEventListener('change', () => {
        const prev = ctx.rooms.find((x) => x.subjectName === f.subjectName.value);
        if (prev && !r) { f.subjectCode.value ||= prev.subjectCode || ''; f.description.value ||= prev.description || ''; f.hours.value = prev.hours || f.hours.value; }
      });
    },
    onSubmit: async (f) => {
      const d = formData(f);
      const cid = r ? r.courseId : d.courseId;
      const course = ctx.courseById[cid];
      const data = {
        subjectName: d.subjectName.trim(), subjectCode: d.subjectCode.trim(), hours: Number(d.hours) || 0, format: d.format, location: d.location.trim(),
        credits: Number(d.credits) || 0, block: d.block.trim(), group: d.group.trim(), semester: d.semester.trim().replace(/^(học kỳ|học kì|hk)\s*/i, ''),
        color: d.color || v.color, description: d.description.trim(), lecturers: pickedLecturers(f, lecturers),
      };
      if (!r) Object.assign(data, { courseId: cid, courseCode: course.code, objectives: ctx.rooms.find((x) => x.subjectName === data.subjectName)?.objectives || [] });
      // Lịch tuần (chỉ khi tạo môn): có dòng nào thì phải có ngày bắt đầu và giờ hợp lệ
      const w = r ? null : readWeekly(f);
      if (w?.slots.length) {
        const err = !w.startDate ? `${t('startDate')}: ${t('required')}` : weeklyError(w);
        if (err) { toast(err, 'err'); return false; }
      }
      const id = await api.saveRoom(r?.id || null, data);
      if (w?.slots.length) { const n = await applyWeekly({ id, ...data }, w); toast(t('sessionsCreated', { n })); } else toast(t('saved'));
      done();
    },
  });
}

// ================= Phân công giảng dạy =================
export async function assignPage(view, [courseId]) {
  await loadCtx(true);
  const cid = courseId || ctx.courses.find((c) => c.status === 'active')?.id || ctx.courses[0]?.id;
  view.innerHTML = String(html`${crumbs(t('navGroupAdmin'), t('nav_assign'))}
    ${head(t('assignTitle'), t('assignSub'))}
    <div class="row" style="margin-bottom:14px"><b>${t('courseLabel')} <span style="color:var(--red)">*</span></b>
      <select class="input" style="width:auto;min-width:280px" data-course>${ctx.courses.map((c) => html`<option value="${c.id}" ${c.id === cid ? raw('selected') : ''}>${c.name} — ${nameOfStatus(c.status)}</option>`)}</select></div>
    <div id="at"></div>`);
  view.querySelector('[data-course]').addEventListener('change', (e) => { location.hash = `#/assign/${e.target.value}`; });
  if (cid) await assignTable(view.querySelector('#at'), ctx.courseById[cid]);
}

async function assignTable(box, course) {
  const lecturers = (await api.listUsers({ role: 'lecturer' })).concat(await api.listUsers({ role: 'admin' }));
  let q = '';
  const draw = () => {
    const s = q.toLowerCase();
    const list = roomsOf(course.id).filter((r) => !s || (r.subjectName + ' ' + (r.lecturers || []).map((l) => l.name).join(' ')).toLowerCase().includes(s));
    box.innerHTML = String(html`<div class="card">
      <div class="row wrap" style="margin-bottom:12px"><div class="searchbox grow" style="max-width:360px">${icon('search', 16)}<input class="input" data-q value="${q}" placeholder="${t('subjectName')}, ${t('lecturer')}…"></div>
        <span class="grow"></span><a class="btn btn-sm" href="#/course/${course.id}/subjects">${icon('plus', 15)} ${t('addSubject')}</a></div>
      ${list.length ? html`<div class="table-wrap"><table class="tbl cards"><thead><tr><th>STT</th><th>${t('subjectName')}</th><th>${t('hours')}</th><th>${t('lecturers')}</th><th>${t('format')}</th><th>${t('status')}</th><th class="acts">${t('actions')}</th></tr></thead><tbody>
        ${list.map((r, i) => html`<tr><td class="num" data-l="STT">${i + 1}</td><td data-l="${t('subjectName')}"><b>${r.subjectName}</b></td><td data-l="${t('hours')}">${r.hours || '—'}</td>
          <td data-l="${t('lecturers')}">${(r.lecturers || []).map((l) => html`<div class="row small" style="gap:6px;margin:2px 0">${avatar(l.name, 'sm')} ${l.name}</div>`)}</td>
          <td data-l="${t('format')}">${t('mode_' + (r.format || 'onsite'))}</td>
          <td data-l="${t('status')}">${(r.lecturers || []).length ? html`<span class="pill pill-ok">${icon('check', 12)} ${t('assigned')}</span>` : html`<span class="pill pill-open">${t('notAssigned')}</span>`}</td>
          <td class="acts"><button class="btn btn-sm" data-act="assign" data-id="${r.id}">${icon('edit', 14)} ${t('pickLecturers')}</button></td></tr>`)}
      </tbody></table></div>` : empty()}</div>`);
  };
  draw();
  box.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value; draw(); const n = box.querySelector('[data-q]'); n.focus(); n.setSelectionRange(q.length, q.length); } });
  on(box, 'click', '[data-act=assign]', (e, b) => {
    const r = ctx.roomById[b.dataset.id];
    openModal({
      title: `${t('pickLecturers')} — ${r.subjectName}`, iconName: 'users', submitLabel: t('saveAssign'),
      body: html`<div class="searchbox" style="margin-bottom:8px">${icon('search', 16)}<input class="input" data-lq placeholder="${t('lecturer')}…"></div>${lecturerChecks(lecturers, r.lecturerEmails)}`,
      onMount: (f) => f.querySelector('[data-lq]').addEventListener('input', (ev) => {
        const s = ev.target.value.toLowerCase();
        f.querySelectorAll('[name=lec]').forEach((i) => { i.parentElement.style.display = i.parentElement.textContent.toLowerCase().includes(s) ? '' : 'none'; });
      }),
      onSubmit: async (f) => {
        await api.saveRoom(r.id, { lecturers: pickedLecturers(f, lecturers) });
        await loadCtx(true); toast(t('saved')); draw();
      },
    });
  });
}

// ================= Giảng viên =================
export async function lecturersPage(view) {
  await loadCtx(true);
  let users = [];
  const load = async () => { users = [...await api.listUsers({ role: 'lecturer' }), ...await api.listUsers({ role: 'admin' })].sort((a, b) => a.name.localeCompare(b.name, 'vi')); draw(); };
  const draw = () => {
    view.innerHTML = String(html`${crumbs(t('navGroupAdmin'), t('nav_lecturers'))}
      ${head(t('lecturerList'), lang === 'vi' ? 'Tài khoản giảng viên và GV admin (đăng nhập bằng email này)' : 'Lecturer and admin accounts (sign in with this email)',
        html`${pendingButton(users)}<button class="btn" data-act="bulk">${icon('upload', 16)} ${t('bulkLecturers')}</button><button class="btn btn-primary" data-act="add">${icon('plus', 16)} ${t('addLecturer')}</button>`)}
      <div class="card">${users.length ? html`<div class="table-wrap"><table class="tbl cards"><thead><tr><th>STT</th><th>${t('fullName')}</th><th>Email</th><th>${t('roleLabel')}</th><th>${t('assignedRooms')}</th><th class="acts">${t('actions')}</th></tr></thead><tbody>
        ${users.map((u, i) => { const rs = ctx.rooms.filter((r) => (r.lecturerEmails || []).includes(u.email)); return html`<tr><td class="num" data-l="STT">${i + 1}</td>
          <td data-l="${t('fullName')}"><div class="row">${avatar(u.name, 'sm')}<div><b>${u.name}</b><div class="muted xs">${[u.degree, u.title].filter(Boolean).join(' · ')}</div></div></div></td>
          <td data-l="Email">${u.email}${u.phone ? html`<div class="muted xs">${u.phone}</div>` : ''}${u.employment ? html`<div class="muted xs">${u.employment}${u.years ? ` · ${u.years} ${lang === 'vi' ? 'năm' : 'yrs'}` : ''}</div>` : ''}</td><td data-l="${t('roleLabel')}"><span class="pill ${u.role === 'admin' ? 'pill-orange' : 'pill-upcoming'}">${t('role_' + u.role)}</span></td>
          <td data-l="${t('assignedRooms')}">${rs.length ? rs.map((r) => html`<div class="small">${r.subjectName} <span class="muted">(${r.courseCode})</span></div>`) : html`<span class="muted">—</span>`}</td>
          <td class="acts">${pwButton(u)}<button class="icon-btn" data-act="edit" data-id="${u.email}">${icon('edit', 16)}</button>${u.email !== state.profile.email ? html`<button class="icon-btn danger" data-act="del" data-id="${u.email}">${icon('trash', 16)}</button>` : ''}</td></tr>`; })}
      </tbody></table></div>` : empty()}</div>`);
  };
  const form = (u) => openModal({
    title: u ? t('edit') : t('addLecturer'), iconName: 'user',
    body: html`<label class="field"><span>${t('fullName')} <i>*</i></span><input name="name" required data-label="${t('fullName')}" value="${u?.name || ''}" placeholder="TS. Nguyễn Văn A"></label>
      <label class="field"><span>Email <i>*</i></span><input name="email" type="email" required data-label="Email" value="${u?.email || ''}" ${u ? raw('readonly') : ''}></label>
      <div class="form-grid">
        <label class="field"><span>${t('lecDept')}</span><input name="title" value="${u?.title || ''}" placeholder="Khoa Ngoại ngữ"></label>
        <label class="field"><span>${t('lecDegree')}</span><input name="degree" value="${u?.degree || ''}" list="lec-degrees" placeholder="Thạc sĩ"></label>
        <label class="field"><span>${t('gender')}</span><select name="gender">${['', 'Nam', 'Nữ'].map((g) => html`<option value="${g}" ${(u?.gender || '') === g ? raw('selected') : ''}>${g || '—'}</option>`)}</select></label>
        <label class="field"><span>${t('lecEmployment')}</span><select name="employment">${['', 'Cơ hữu', 'Thỉnh giảng'].map((g) => html`<option value="${g}" ${(u?.employment || '') === g ? raw('selected') : ''}>${g || '—'}</option>`)}</select></label>
        <label class="field"><span>${t('lecYears')}</span><input name="years" type="number" min="0" max="70" value="${u?.years || ''}"></label>
        <label class="field"><span>${t('phone')}</span><input name="phone" type="tel" value="${u?.phone || ''}"></label>
      </div>
      <datalist id="lec-degrees">${['Cử nhân', 'Thạc sĩ', 'Tiến sĩ', 'Phó Giáo sư', 'Giáo sư'].map((x) => html`<option value="${x}">`)}</datalist>
      <label class="field"><span>${t('lecNote')}</span><input name="note" value="${u?.note || ''}"></label>
      <p class="hint" style="margin-top:-4px">${t('lecPrivacy')}</p>
      <label class="field"><span>${t('roleLabel')}</span><select name="role">${['lecturer', 'admin'].map((r) => html`<option value="${r}" ${u?.role === r ? raw('selected') : ''}>${t('role_' + r)}</option>`)}</select></label>`,
    onSubmit: async (f) => {
      const d = formData(f);
      const email = d.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast(t('err_email'), 'err'); return false; }
      const existing = await api.getUser(email);
      if (!u && existing) { toast(`${email}: ${t('role_' + existing.role)} ${lang === 'vi' ? 'đã tồn tại' : 'already exists'}`, 'err'); return false; }
      const phone = normPhone(d.phone);
      if (phone === null) { toast(t('err_phone'), 'err'); return false; }
      const data = { name: d.name.trim(), title: d.title.trim(), degree: d.degree.trim(), gender: d.gender, employment: d.employment,
        years: Number(d.years) || 0, phone, note: d.note.trim(), role: d.role };
      await api.saveUser(email, data);
      // Cập nhật thông tin GV hiển thị trong các phòng được phân công
      if (u) await syncRoomLecturers([{ email, ...data }]);
      toast(t('saved')); load();
      if (!u) sendPasswords([email]).then((r) => r && load()).catch(showError);
    },
  });
  bindPwButtons(view, load);
  bindPendingButton(view, () => users, load);
  on(view, 'click', '[data-act=add]', () => form());
  on(view, 'click', '[data-act=bulk]', () => bulkLecturersForm(load));
  on(view, 'click', '[data-act=edit]', (e, b) => form(users.find((u) => u.email === b.dataset.id)));
  on(view, 'click', '[data-act=del]', async (e, b) => {
    const u = users.find((x) => x.email === b.dataset.id);
    if (ctx.rooms.some((r) => (r.lecturerEmails || []).includes(u.email))) return toast(lang === 'vi' ? 'Hãy gỡ phân công trước khi xóa.' : 'Remove assignments first.', 'err');
    if (!(await confirmBox(`${u.name} (${u.email})`))) return;
    try { await api.deleteUser(u.email); toast(t('deleted')); load(); } catch (err) { showError(err); }
  });
  await load();
}

/** Các cột của một GV, theo thứ tự dùng khi chuyển file Excel thành dòng chữ. */
const LEC_COLS = ['name', 'email', 'title', 'degree', 'gender', 'years', 'employment', 'phone', 'note'];
const DEGREE_RE = /^((p?gs)\.?\s*)?(ts|ths|tiến sĩ|thạc sĩ|cử nhân|cn|giáo sư|phó giáo sư|ncs|nghiên cứu sinh)\.?$/i;
const DEPT_RE = /^(khoa|bộ môn|phòng|trung tâm|viện|trường)\b/i;
/**
 * Danh sách GV dán từ Excel/Word hoặc gõ tay (Tab hoặc | giữa các cột). Hai dạng:
 * - "Họ tên | Email | Khoa | Học vị | Giới tính | Số năm | Cơ hữu/Thỉnh giảng | Điện thoại | Ghi chú" (cột 2 là email, theo đúng thứ tự);
 * - bảng bất kỳ: nhận theo nội dung ô — có @ là email, Nam/Nữ là giới tính, Thạc sĩ/Tiến sĩ… là học vị, Cơ hữu/Thỉnh giảng,
 *   số điện thoại, số nhỏ là số năm công tác, ô bắt đầu bằng Khoa/Bộ môn… là khoa; ô chữ còn lại: đầu tiên là họ tên,
 *   sau đó là khoa (nếu chưa có) rồi ghi chú. Cột STT và dòng không có email (tiêu đề) bị bỏ qua. Trùng email: giữ dòng đầu.
 */
export function parseLecturerLines(text) {
  const seen = new Set();
  const out = [];
  for (const line of String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const raw = line.split(/\t|\|/).map((x) => x.trim());
    if (!raw.some((c) => c.includes('@'))) continue;
    let x;
    if (raw.length >= 3 && raw[1].includes('@')) x = Object.fromEntries(LEC_COLS.map((k, i) => [k, raw[i] || '']));
    else {
      x = Object.fromEntries(LEC_COLS.map((k) => [k, '']));
      const free = [];
      raw.forEach((c, i) => {
        if (!c) return;
        const digits = c.replace(/[\s.\-()+]/g, '');
        if (c.includes('@') && !x.email) x.email = c;
        else if (/^\d{1,3}[.)]?$/.test(c) && i === 0) { /* STT */ }
        else if (/^(nam|nữ|nu|male|female)$/i.test(c) && !x.gender) x.gender = c;
        else if (/cơ hữu|thỉnh giảng/i.test(c) && !x.employment) x.employment = c;
        else if (DEGREE_RE.test(c) && !x.degree) x.degree = c;
        else if (/^\d{9,12}$/.test(digits) && !x.phone) x.phone = c;
        else if (/^\d{1,2}$/.test(c) && !x.years) x.years = c;
        else if (DEPT_RE.test(c) && !x.title) x.title = c;
        else free.push(c);
      });
      x.name = free.shift() || '';
      if (!x.title && free.length > 1) x.title = free.shift();
      x.note = free.join(', ');
    }
    x.email = x.email.toLowerCase().replace(/^mailto:/, '');
    x.name = x.name.replace(/^\d+[.)]\s+/, '');
    const g = x.gender.toLowerCase();
    x.gender = /^(nữ|nu|female)$/.test(g) ? 'Nữ' : /^(nam|male)$/.test(g) ? 'Nam' : '';
    x.employment = /thỉnh|thinh/i.test(x.employment) ? 'Thỉnh giảng' : /hữu|huu/i.test(x.employment) ? 'Cơ hữu' : x.employment;
    x.years = Number(String(x.years).replace(/[^\d]/g, '')) || 0;
    const ph = normPhone(x.phone);
    x.phone = ph === null ? x.phone : ph;
    x.phoneBad = ph === null;
    if (!seen.has(x.email)) { seen.add(x.email); out.push(x); }
  }
  return out;
}

const LECTURER_HEADERS = {
  name: ['hoten', 'hovaten', 'fullname', 'name', 'hotengiangvien', 'giangvien', 'tengiangvien'],
  lastName: ['ho', 'hodem', 'holot'],
  firstName: ['ten'],
  email: ['email', 'mail', 'diachiemail', 'thudientu'],
  title: ['donvi', 'khoabomon', 'bomon', 'khoa', 'department', 'donvicongtac', 'chucdanh', 'donvichucdanh', 'title'],
  degree: ['hochamhocvi', 'hocvi', 'hocham', 'trinhdo', 'degree'],
  gender: ['gioitinh', 'phai', 'gender'],
  years: ['sonamcongtactaitruong', 'sonamcongtac', 'thamnien', 'sonam'],
  employment: ['cohuuthinhgiang', 'cohuu', 'loaihinh', 'hinhthuc'],
  phone: ['dienthoai', 'sodienthoai', 'sdt', 'phone', 'didong'],
  note: ['ghichu', 'note'],
};
/** Đọc file Excel danh sách GV → các dòng theo thứ tự LEC_COLS để đưa vào ô danh sách (sửa được trước khi thêm). */
async function lecturerFileToLines(file) {
  const { rows, map } = await readTable(file, LECTURER_HEADERS);
  if (!map.email) throw new Error(lang === 'vi' ? 'Không tìm thấy cột Email trong file' : 'No Email column found');
  return rows.filter((r) => r.email).map((r) => {
    const name = r.name || (map.firstName && !map.lastName ? r.firstName : [r.lastName, r.firstName].filter(Boolean).join(' '));
    return LEC_COLS.map((k) => (k === 'name' ? name : r[k])).map((x) => String(x || '').replace(/[|\t]/g, ' ').replace(/\s+/g, ' ').trim()).join(' | ');
  }).join('\n');
}
/** Trường sẽ ghi cho GV đã có (chỉ trường có giá trị và khác hiện tại). */
function lecturerPatch(u, x) {
  const p = {};
  for (const k of ['name', 'title', 'degree', 'gender', 'years', 'employment', 'phone', 'note']) if (x[k] && x[k] !== u[k]) p[k] = x[k];
  return p;
}

function bulkLecturersForm(done) {
  let existing = new Map();
  Promise.all(['student', 'lecturer', 'admin'].map((role) => api.listUsers({ role })))
    .then((all) => { existing = new Map(all.flat().map((u) => [u.email, u])); document.querySelector('.modal [name=lines]')?.dispatchEvent(new Event('input', { bubbles: true })); })
    .catch(showError);
  const check = (x) => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email)) return ['err', t('err_email')];
    if (!x.name) return ['err', t('err_missing', { f: t('fullName') })];
    const u = existing.get(x.email);
    if (u?.role === 'student') return ['err', t('bulkLecIsStudent')];
    if (x.phoneBad) return ['err', t('err_phone')];
    if (u) return Object.keys(lecturerPatch(u, x)).length ? ['upd', t('bulkUpdate')] : ['skip', t('bulkExists')];
    return ['new', t('bulkNew')];
  };
  return openModal({
    title: t('bulkLecturers'), wide: true, iconName: 'user', submitLabel: t('bulkLecAddBtn'),
    body: html`<div class="row wrap" style="gap:10px;margin-bottom:10px">
        <label class="btn btn-sm">${icon('sheet', 15)} ${t('chooseFile')}<input type="file" accept=".xlsx" class="sr-only" data-file></label>
        <span class="muted small">${t('bulkLecFileHint')}</span></div>
      <label class="field"><span>${t('bulkLecLines')} <i>*</i></span><textarea name="lines" rows="8" required data-label="${t('bulkLecLines')}" placeholder="${t('bulkLecPh')}"></textarea></label>
      <div class="hint" style="margin-top:-4px">${t('bulkLecHint')}</div>
      <label class="field mt"><span>${t('roleLabel')}</span><select name="role">${['lecturer', 'admin'].map((r) => html`<option value="${r}">${t('role_' + r)}</option>`)}</select></label>
      <div class="mt" data-preview></div>`,
    onMount: (f) => {
      const draw = () => {
        const rows = parseLecturerLines(f.lines.value);
        f.querySelector('[data-preview]').innerHTML = rows.length ? String(html`<div class="table-wrap" style="max-height:300px;overflow:auto"><table class="tbl"><thead><tr><th>STT</th><th>${t('fullName')}</th><th>Email</th><th>${t('lecDept')}</th><th>${t('lecDegree')}</th><th>${t('gender')}</th><th>${t('lecYearsShort')}</th><th>${t('lecEmployment')}</th><th>${t('phone')}</th><th>${t('lecNote')}</th><th></th></tr></thead><tbody>
          ${rows.map((x, i) => { const [k, msg] = check(x); return html`<tr class="${k === 'err' ? 'err' : ''}"><td class="num">${i + 1}</td><td><b>${x.name}</b></td><td>${x.email}</td><td>${x.title}</td>
            <td>${x.degree}</td><td>${x.gender}</td><td>${x.years || ''}</td><td>${x.employment}</td><td>${x.phone}</td><td>${x.note}</td>
            <td><span class="pill ${k === 'new' ? 'pill-answered' : k === 'upd' ? 'pill-upcoming' : k === 'skip' ? 'pill-open' : 'pill-err'}">${msg}</span></td></tr>`; })}
          </tbody></table></div>`) : '';
      };
      f.addEventListener('input', draw);
      f.addEventListener('change', async (e) => {
        if (!e.target.matches('[data-file]') || !e.target.files[0]) return draw();
        try { f.lines.value = await lecturerFileToLines(e.target.files[0]); } catch (err) { showError(err); }
        e.target.value = '';
        draw();
      });
    },
    onSubmit: async (f) => {
      const all = parseLecturerLines(f.lines.value);
      const rows = all.filter((x) => check(x)[0] === 'new');
      const upd = all.filter((x) => check(x)[0] === 'upd').map((x) => [x, lecturerPatch(existing.get(x.email), x)]);
      if (!rows.length && !upd.length) { toast(t('bulkLecNothing'), 'err'); return false; }
      const pick = (x) => ({ name: x.name, title: x.title, degree: x.degree, gender: x.gender, years: x.years, employment: x.employment, phone: x.phone, note: x.note });
      const jobs = [...rows.map((x) => () => api.saveUser(x.email, { ...pick(x), role: f.role.value })), ...upd.map(([x, p]) => () => api.saveUser(x.email, p))];
      const errors = await runWithProgress(f, jobs, (job) => job(), { label: t('saving') });
      if (errors.length) toast(`${t('bulkFailed', { n: errors.length })}: ${errors[0].error.message}`, 'err');
      await syncRoomLecturers(upd.map(([x, p]) => ({ ...existing.get(x.email), ...p })));
      toast(upd.length ? t('bulkLecDoneUpd', { n: rows.length, u: upd.length }) : t('bulkLecDone', { n: rows.length }));
      done();
      sendPasswords(rows.map((x) => x.email).slice(0, 200)).then((r) => r && done()).catch(showError);
    },
  });
}

/**
 * Quản lý lớp: các lớp = nhóm SV cùng (mã lớp, tên lớp). Đổi mã/tên một lớp → cập nhật mọi SV của lớp đó
 * (hồ sơ và danh sách trong khóa). Một khóa có thể có nhiều lớp.
 */
function classesForm(users, done) {
  const groups = new Map();
  for (const u of users) {
    const k = `${u.classCode || ''}\u0001${u.className || ''}`;
    if (!groups.has(k)) groups.set(k, { classCode: u.classCode || '', className: u.className || '', users: [] });
    groups.get(k).users.push(u);
  }
  const list = [...groups.values()].sort((a, b) => (a.classCode || a.className).localeCompare(b.classCode || b.className, 'vi'));
  return openModal({
    title: t('manageClasses'), wide: true, iconName: 'users', submitLabel: t('save'),
    body: html`<p class="muted small" style="margin-top:0">${t('classesHint')}</p>
      ${list.length ? html`<div class="table-wrap"><table class="tbl"><thead><tr><th>${t('classCode')}</th><th>${t('className')}</th><th>${t('students')}</th><th>${t('courseLabel')}</th><th></th></tr></thead><tbody>
        ${list.map((g, i) => html`<tr><td><input class="input" data-code="${i}" value="${g.classCode}" style="min-width:120px"></td>
          <td><input class="input" data-name="${i}" value="${g.className}" style="min-width:220px"></td>
          <td class="num">${g.users.length}</td>
          <td class="small">${[...new Set(g.users.flatMap((u) => u.courseIds || []))].map((c) => ctx.courseById[c]?.code || c).join(', ')}</td>
          <td><button type="button" class="btn btn-sm" data-same="${i}" title="${t('classUseCode')}">${t('classUseCode')}</button></td></tr>`)}
      </tbody></table></div>
      <button type="button" class="btn btn-sm mt" data-all-same>${t('classAllUseCode')}</button>` : empty()}`,
    onMount: (f) => {
      f.addEventListener('click', (e) => {
        const b = e.target.closest('[data-same]');
        if (b) { const c = f.querySelector(`[data-code="${b.dataset.same}"]`).value.trim(); if (c) f.querySelector(`[data-name="${b.dataset.same}"]`).value = c; }
        if (e.target.closest('[data-all-same]')) list.forEach((g, i) => { const c = f.querySelector(`[data-code="${i}"]`).value.trim(); if (c) f.querySelector(`[data-name="${i}"]`).value = c; });
      });
    },
    onSubmit: async (f) => {
      const jobs = [];
      list.forEach((g, i) => {
        const classCode = f.querySelector(`[data-code="${i}"]`).value.trim(), className = f.querySelector(`[data-name="${i}"]`).value.trim();
        if (classCode === g.classCode && className === g.className) return;
        for (const u of g.users) jobs.push(() => api.updateStudent(u.email, u.courseIds || [], { classCode, className }));
      });
      if (!jobs.length) return;
      const errors = await runWithProgress(f, jobs, (job) => job(), { label: t('saving') });
      if (errors.length) toast(`${t('bulkFailed', { n: errors.length })}: ${errors[0].error.message}`, 'err');
      else toast(t('saved'));
      await done();
    },
  });
}

// ================= Sinh viên =================
export async function studentsPage(view) {
  await loadCtx(true);
  let users = [];
  const reload = async () => { users = (await api.listUsers({ role: 'student' })).sort((a, b) => String(a.studentId).localeCompare(String(b.studentId))); };
  await reload();
  let q = '', course = '', cls = '', page = 0;
  const PER = 50;
  const draw = () => {
    const s = q.toLowerCase();
    const classes = [...new Set(users.filter((u) => !course || (u.courseIds || []).includes(course)).map((u) => u.className || ''))].sort((a, b) => a.localeCompare(b, 'vi'));
    if (cls && !classes.includes(cls)) cls = '';
    const list = users.filter((u) => (!course || (u.courseIds || []).includes(course)) && (!cls || (u.className || '') === cls) && (!s || `${u.studentId} ${u.name} ${shownEmail(u.email)} ${u.phone || ''} ${u.classCode || ''} ${u.className || ''} ${u.major || ''}`.toLowerCase().includes(s)));
    const pages = Math.max(1, Math.ceil(list.length / PER)); page = Math.min(page, pages - 1);
    view.innerHTML = String(html`${crumbs(t('navGroupAdmin'), t('nav_students'))}
      ${head(t('allStudents'), `${t('total')}: ${list.length}`, html`${pendingButton(users)}<button class="btn" data-act="classes">${icon('users', 16)} ${t('manageClasses')}</button><a class="btn btn-primary" href="#/import">${icon('upload', 16)} ${t('importStudents')}</a>`)}
      <div class="card"><div class="row wrap" style="margin-bottom:12px">
        <div class="searchbox grow" style="max-width:340px">${icon('search', 16)}<input class="input" data-q value="${q}" placeholder="${t('studentId')}, ${t('fullName')}, Email…"></div>
        <select class="input" style="width:auto" data-course><option value="">${t('courseLabel')}: ${t('all')}</option>${ctx.courses.map((c) => html`<option value="${c.id}" ${course === c.id ? raw('selected') : ''}>${c.name}</option>`)}</select>
        ${classes.length > 1 ? html`<select class="input" style="width:auto" data-cls><option value="">${t('className')}: ${t('all')}</option>${classes.map((c) => html`<option value="${c}" ${cls === c ? raw('selected') : ''}>${c || '—'}</option>`)}</select>` : ''}</div>
      ${list.length ? html`<div class="table-wrap"><table class="tbl cards"><thead><tr><th>STT</th><th>${t('studentId')}</th><th>${t('fullName')}</th><th>${t('dob')}</th><th>Email</th><th>${t('phone')}</th><th>${t('className')}</th><th>${t('enrolledCourses')}</th><th class="acts"></th></tr></thead><tbody>
        ${list.slice(page * PER, page * PER + PER).map((u, i) => html`<tr><td class="num" data-l="STT">${page * PER + i + 1}</td><td data-l="${t('studentId')}">${u.studentId}</td><td data-l="${t('fullName')}"><b>${u.name}</b></td><td data-l="${t('dob')}">${fmtD(u.dob)}</td>
          <td data-l="Email" class="muted">${emailCell(u.email)}</td><td data-l="${t('phone')}">${u.phone || ''}</td><td data-l="${t('className')}">${u.className || ''}</td>
          <td data-l="${t('enrolledCourses')}">${(u.courseIds || []).map((c) => html`<span class="pill pill-upcoming" style="margin:1px">${ctx.courseById[c]?.code || c}</span>`)}</td>
          <td class="acts">${pwButton(u)}<button class="icon-btn" data-act="edit" data-id="${u.email}" title="${t('edit')}">${icon('edit', 16)}</button><button class="icon-btn danger" data-act="del" data-id="${u.email}" title="${t('deleteStudent')}" aria-label="${t('deleteStudent')}">${icon('trash', 16)}</button></td></tr>`)}
      </tbody></table></div>
      ${pages > 1 ? html`<div class="row mt" style="justify-content:flex-end">${[...Array(pages)].map((_, i) => html`<button class="btn btn-sm ${i === page ? 'btn-primary' : ''}" data-page="${i}">${i + 1}</button>`)}</div>` : ''}` : empty()}</div>`);
  };
  draw();
  view.addEventListener('input', (e) => { if (e.target.matches('[data-q]')) { q = e.target.value; page = 0; draw(); const n = view.querySelector('[data-q]'); n.focus(); n.setSelectionRange(q.length, q.length); } });
  view.addEventListener('change', (e) => {
    if (e.target.matches('[data-course]')) { course = e.target.value; page = 0; draw(); }
    if (e.target.matches('[data-cls]')) { cls = e.target.value; page = 0; draw(); }
  });
  on(view, 'click', '[data-act=classes]', () => classesForm(users, async () => { await reload(); invalidate(); draw(); }));
  on(view, 'click', '[data-page]', (e, b) => { page = Number(b.dataset.page); draw(); });
  const refresh = async () => { await reload(); draw(); };
  bindPwButtons(view, refresh);
  bindPendingButton(view, () => users, refresh);
  on(view, 'click', '[data-act=del]', async (e, b) => {
    const u = users.find((x) => x.email === b.dataset.id);
    const msg = html`<b>${u.name}</b> — ${t('studentId')}: <b>${u.studentId || '—'}</b><br><span class="xs">${shownEmail(u.email)}</span><br><br>${t('deleteStudentMsg')}`;
    if (!(await confirmBox(msg, { title: t('deleteStudentQ'), okLabel: t('deleteStudent'), iconName: 'trash' }))) return;
    b.disabled = true;
    // Xóa tài khoản đăng nhập trước (Apps Script cần hồ sơ còn đó để kiểm tra vai trò). Lỗi ở bước này không chặn
    // việc xóa hồ sơ: không còn hồ sơ thì tài khoản đăng nhập không truy cập được gì.
    let authErr = null;
    if (gasReady()) await gas('deleteStudentAuth', { email: u.email }).catch((err) => { authErr = err; });
    try {
      await api.deleteStudent(u.email);
      users = users.filter((x) => x !== u); invalidate(); draw();
      toast(t('deleted'));
      // Bản Apps Script cũ chưa có thao tác này → nhắc triển khai lại Code.gs.
      if (authErr) toast(t('authDeleteFailed', { e: authErr.message === 'Thao tác không hợp lệ' ? 'Apps Script cần triển khai lại (Code.gs mới)' : authErr.message }), 'err');
    } catch (err) { b.disabled = false; showError(err); }
  });
  on(view, 'click', '[data-act=edit]', (e, b) => {
    const u = users.find((x) => x.email === b.dataset.id);
    openModal({
      title: t('edit'), iconName: 'user',
      body: html`<div class="form-grid"><label class="field"><span>${t('studentId')}</span><input name="studentId" required value="${u.studentId || ''}"></label>
        <label class="field"><span>${t('className')}</span><input name="className" value="${u.className || ''}"></label></div>
        <label class="field"><span>${t('fullName')}</span><input name="name" required value="${u.name || ''}"></label>
        <div class="form-grid"><label class="field"><span>${t('dob')}</span><input type="date" name="dob" value="${u.dob || ''}"></label>
        <label class="field"><span>${t('phone')}</span><input type="tel" name="phone" value="${u.phone || ''}" placeholder="09xxxxxxxx"></label></div>
        <label class="field"><span>Email</span><input value="${shownEmail(u.email)}" placeholder="${t('noEmail')}" readonly></label>
        <details class="field"${EXTRA_FIELDS.some((f) => u[f]) ? raw(' open') : ''}><summary class="small"><b>${t('moreInfo')}</b></summary>
          <div class="form-grid" style="margin-top:8px">${EXTRA_FIELDS.map((f) => html`<label class="field"><span>${t(f)}</span><input name="${f}" value="${u[f] || ''}"></label>`)}</div></details>
        <div class="field"><span>${t('enrolledCourses')}</span>${(u.courseIds || []).map((c) => html`<div class="row small">${ctx.courseById[c]?.name || c}<span class="grow"></span><button type="button" class="btn btn-sm btn-ghost-danger" data-rm="${c}">${t('removeFromCourse')}</button></div>`)}</div>`,
      onMount: (f, close) => f.querySelectorAll('[data-rm]').forEach((btn) => btn.addEventListener('click', async () => {
        try { await api.removeStudent(btn.dataset.rm, u.email); u.courseIds = u.courseIds.filter((c) => c !== btn.dataset.rm); toast(t('deleted')); close(false); draw(); } catch (err) { showError(err); }
      })),
      onSubmit: async (f) => {
        const d = formData(f);
        const phone = normPhone(d.phone);
        if (phone === null) throw new Error(t('err_phone'));
        const patch = { studentId: d.studentId.trim(), name: d.name.trim(), className: d.className.trim(), dob: d.dob || '', phone };
        for (const f of EXTRA_FIELDS) patch[f] = (d[f] || '').trim();
        await api.updateStudent(u.email, u.courseIds || [], patch);
        Object.assign(u, patch); toast(t('saved')); draw();
      },
    });
  });
}

async function courseStudents(box, c) {
  const list = (await api.listCourseStudents(c.id)).sort((a, b) => String(a.studentId).localeCompare(String(b.studentId)));
  box.innerHTML = String(html`<div class="card"><div class="card-head"><h2>${t('studentsOfCourse')} (${list.length})</h2>
      <a class="btn btn-primary btn-sm right" href="#/import/${c.id}">${icon('upload', 16)} ${t('importStudents')}</a></div>
    ${list.length ? html`<div class="table-wrap"><table class="tbl cards"><thead><tr><th>STT</th><th>${t('studentId')}</th><th>${t('fullName')}</th><th>${t('dob')}</th><th>Email</th><th>${t('phone')}</th><th>${t('className')}</th><th class="acts"></th></tr></thead><tbody>
      ${list.map((s, i) => html`<tr><td class="num" data-l="STT">${i + 1}</td><td data-l="${t('studentId')}">${s.studentId}</td><td data-l="${t('fullName')}"><b>${s.name}</b></td><td data-l="${t('dob')}">${fmtD(s.dob)}</td><td data-l="Email" class="muted">${emailCell(s.email)}</td><td data-l="${t('phone')}">${s.phone || ''}</td><td data-l="${t('className')}">${s.className}</td>
        <td class="acts"><button class="icon-btn danger" data-rm="${s.email}" title="${t('removeFromCourse')}">${icon('trash', 16)}</button></td></tr>`)}
    </tbody></table></div>` : empty()}</div>`);
  on(box, 'click', '[data-rm]', async (e, b) => {
    const s = list.find((x) => x.email === b.dataset.rm);
    if (!(await confirmBox(`${t('removeFromCourse')}: ${s.name} (${s.studentId})`))) return;
    try { await api.removeStudent(c.id, s.email); toast(t('deleted')); invalidate(); dispatchEvent(new HashChangeEvent('hashchange')); } catch (err) { showError(err); }
  });
}

// ================= Nhập sinh viên từ Excel =================
export async function importPage(view, [courseId]) {
  await loadCtx(true);
  const st = { courseId: courseId || ctx.courses.find((c) => c.status !== 'ended')?.id || '', file: null, rows: null, missingCols: [], extras: [], step: 1, busy: false };
  const draw = () => {
    const rows = st.rows || [];
    const ok = rows.filter((r) => !r.errors.length), bad = rows.filter((r) => r.errors.length), warn = ok.filter((r) => r.warnings.length);
    const stepCls = (n) => (st.step > n ? 'done' : st.step === n ? 'on' : '');
    view.innerHTML = String(html`${crumbs(t('navGroupAdmin'), [t('nav_import'), '#/import'], t('importTitle'))}
      ${head(t('importTitle'), t('importSub'), html`<button class="btn" data-act="tpl">${icon('download', 16)} ${t('downloadTemplate')}</button>`)}
      <div class="steps"><span class="st ${stepCls(1)}"><i>${st.step > 1 ? icon('check', 14) : 1}</i>${t('step1')}</span><span class="sep"></span>
        <span class="st ${stepCls(2)}"><i>${st.step > 2 ? icon('check', 14) : 2}</i>${t('step2')}</span><span class="sep"></span>
        <span class="st ${stepCls(3)}"><i>3</i>${t('step3')}</span></div>
      <div class="grid g-side" style="grid-template-columns:300px minmax(0,1fr)">
        <div class="card stack">
          <label class="field" style="margin:0"><span>1. ${t('pickCourse')} <i>*</i></span><select data-course>${ctx.courses.map((c) => html`<option value="${c.id}" ${st.courseId === c.id ? raw('selected') : ''}>${c.name} — ${nameOfStatus(c.status)}</option>`)}</select></label>
          <div><b style="font-size:13px">2. ${t('chooseFile')}</b>
            <label class="dropzone" style="margin-top:8px" data-drop>${icon('sheet', 34)}
              ${st.file ? html`<div><b>${st.file.name}</b></div><div class="muted small">${fmtSize(st.file.size)}${st.rows ? ` · ${rows.length} ${t('row').toLowerCase()}` : ''}</div>
                <span class="btn btn-sm" style="margin-top:10px">${icon('upload', 14)} ${t('chooseOther')}</span>`
                : html`<div><b>${t('chooseFile')}</b></div><div class="muted small">${lang === 'vi' ? 'Kéo thả hoặc bấm để chọn' : 'Drop or click to choose'}</div>`}
              <input type="file" accept=".xlsx" class="sr-only" data-file></label>
            <div class="hint">${t('fileFormat')}</div></div>
        </div>
        <div class="card">
          ${!st.rows ? html`<div class="empty" style="padding:60px 10px">${icon('sheet', 36)}<span>${t('fileFormat')}</span></div>` : html`
          <div class="row wrap" style="align-items:flex-start;margin-bottom:12px">
            <h2 class="grow">${t('step2')}</h2>
            <div class="card" style="padding:10px 14px;box-shadow:none;background:#f7fbf8">
              <b class="small">${t('checkResult')}</b>
              <div class="row small" style="gap:14px;margin-top:4px"><span style="color:var(--green)">${icon('check', 14)} ${t('validRows')}: <b>${ok.length}</b></span>
                <span style="color:var(--red)">${icon('x', 14)} ${t('errorRows')}: <b>${bad.length}</b></span>
                ${warn.length ? html`<span style="color:var(--amber)">${icon('alert', 14)} ${t('warnRows')}: <b>${warn.length}</b></span>` : ''}</div></div>
          </div>
          ${st.missingCols.length ? html`<div class="notice err">${icon('alert', 16)} ${t('err_missing', { f: st.missingCols.map((c) => ({ studentId: t('studentId'), name: t('fullName'), email: 'Email' })[c]).join(', ') })} (${lang === 'vi' ? 'không tìm thấy cột' : 'column not found'})</div>` : ''}
          <div class="table-wrap" style="max-height:420px;overflow:auto"><table class="tbl" style="white-space:nowrap"><thead><tr><th>${t('row')}</th><th>${t('studentId')}</th><th>${t('fullName')}</th><th>${t('dob')}</th><th>Email</th><th>${t('phone')}</th><th>${t('className')}</th>${st.extras.map((f) => html`<th>${t(f)}</th>`)}<th>${t('status')}</th></tr></thead><tbody>
            ${rows.map((r) => html`<tr class="${r.errors.length ? 'err' : ''}"><td class="num">${r._row}</td><td>${r.studentId}</td><td>${r.name}</td><td>${r.dob ? fmtD(r.dob) : String(r.dobRaw || '')}</td><td>${emailCell(r.email)}</td><td>${r.phone || r.phoneRaw}</td><td>${r.className}</td>${st.extras.map((f) => html`<td>${r[f]}</td>`)}
              <td>${r.errors.length ? html`<span class="pill pill-err">${icon('x', 12)} ${r.errors.join('; ')}</span>` : r.warnings.length ? html`<span class="pill pill-warn" title="${r.warnings.join('; ')}">${icon('alert', 12)} ${r.warnings[0]}</span>` : html`<span class="pill pill-ok">${icon('check', 12)} ${t('ok')}</span>`}</td></tr>`)}
          </tbody></table></div>
          ${bad.length ? html`<div class="notice err mt" style="display:block"><b>${t('rowErrors')} (${bad.length})</b>${bad.slice(0, 8).map((r) => html`<div class="small">• ${t('row')} ${r._row}: ${r.errors.join('; ')}</div>`)}${bad.length > 8 ? html`<div class="small">…</div>` : ''}</div>` : ''}
          <div class="row mt"><button class="btn" data-act="reset">${icon('arrowL', 15)} ${t('back')}</button><span class="grow"></span>
            <button class="btn btn-primary" data-act="import" ${!ok.length || st.busy ? raw('disabled') : ''}>${icon('upload', 16)} ${t('importN', { n: ok.length })}</button></div>`}
        </div>
      </div>`);
  };
  const analyse = async () => {
    if (!st.file || !st.courseId) return;
    try {
      const [{ rows, missingCols, extras }, all, enrolled] = await Promise.all([parseStudentFile(st.file), Promise.all(['student', 'lecturer', 'admin'].map((role) => api.listUsers({ role }))), api.listCourseStudents(st.courseId)]);
      st.missingCols = missingCols; st.extras = extras;
      st.rows = validateRows(rows, { existing: new Map(all.flat().map((u) => [u.email, u])), enrolled: new Set(enrolled.map((s) => s.email)), t });
      st.step = 2;
    } catch (e) { showError(e); st.rows = null; }
    draw();
  };
  draw();
  view.addEventListener('change', (e) => {
    if (e.target.matches('[data-course]')) { st.courseId = e.target.value; analyse(); }
    if (e.target.matches('[data-file]') && e.target.files[0]) { st.file = e.target.files[0]; analyse(); }
  });
  view.addEventListener('dragover', (e) => { const z = e.target.closest('[data-drop]'); if (z) { e.preventDefault(); z.classList.add('drag'); } });
  view.addEventListener('drop', (e) => { const z = e.target.closest('[data-drop]'); if (z) { e.preventDefault(); st.file = e.dataTransfer.files[0]; analyse(); } });
  on(view, 'click', '[data-act=tpl]', () => downloadTemplate().catch(showError));
  on(view, 'click', '[data-act=reset]', () => { Object.assign(st, { file: null, rows: null, step: 1 }); draw(); });
  on(view, 'click', '[data-act=import]', async () => {
    const ok = st.rows.filter((r) => !r.errors.length);
    const c = ctx.courseById[st.courseId];
    if (!(await confirmBox(t('importN', { n: ok.length }) + ' → ' + c.name, { title: t('step3'), danger: false, iconName: 'upload' }))) return;
    st.busy = true; st.step = 3; draw();
    try {
      const n = await api.importStudents(st.courseId, ok);
      invalidate();
      toast(t('importDone', { n, course: c.name }));
      // Tạo đăng nhập bằng mật khẩu mặc định cho SV mới (chạy nền, có thông báo kết quả).
      const existing = new Map((await api.listUsers({ role: 'student' })).map((u) => [u.email, u]));
      const pending = ok.map((r) => existing.get(r.email.toLowerCase())).filter((u) => u && needsPassword(u)).map((u) => u.email);
      sendPasswords(pending.slice(0, 200)).then(() => gas('backup')).catch(showError);
      location.hash = `#/course/${st.courseId}/students`;
    } catch (e) { showError(e); st.busy = false; st.step = 2; draw(); }
  });
}

// ================= Cài đặt =================
export async function settingsPage(view) {
  view.innerHTML = String(html`${crumbs(t('navGroupAdmin'), t('nav_settings'))}${head(t('settings'), '')}
    <div class="grid g-2">
      <div class="card"><div class="card-head"><h2>${icon('database')} ${t('firebaseStatus')}</h2></div>
        <div class="info-list">
          <div><span class="subj-ic c-${DEMO ? 'amber' : 'green'}">${icon(DEMO ? 'alert' : 'check', 16)}</span><div><b>${DEMO ? t('demoTitle') : 'Firebase'}</b><span class="muted small">${DEMO ? t('demoSub') : 'Firestore · Authentication'}</span></div></div>
          <div><span class="subj-ic c-${gasReady() ? 'green' : 'amber'}">${icon(gasReady() ? 'check' : 'alert', 16)}</span><div><b>${t('gasStatus')}</b><span class="muted small">${gasReady() ? t('gasSet') : t('gasNotSet')}</span></div></div>
        </div>
        ${DEMO ? html`<button class="btn mt" data-act="reset-demo">${icon('refresh', 16)} ${t('demoReset')}</button>` : ''}</div>
      <div class="card"><div class="card-head"><h2>${icon('sheet')} ${t('backupTitle')}</h2></div>
        <p class="muted">${t('backupSub')}</p>
        <button class="btn btn-primary" data-act="backup" ${gasReady() ? '' : raw('disabled')}>${icon('database', 16)} ${t('backupNow')}</button>
        <div class="hint" data-out></div></div>
      <div class="card"><div class="card-head"><h2>${icon('send')} ${t('mailTestTitle')}</h2></div>
        <p class="muted">${t('mailTestSub', { email: state.profile.email })}</p>
        <button class="btn" data-act="test-mail" ${gasReady() ? '' : raw('disabled')}>${icon('send', 16)} ${t('mailTestBtn')}</button>
        <div class="hint" data-mail-out style="white-space:pre-line"></div></div>
    </div>`);
  on(view, 'click', '[data-act=test-mail]', async (e, b) => {
    const out = view.querySelector('[data-mail-out]');
    b.disabled = true; out.textContent = '…';
    try {
      const r = await gas('testMail');
      out.textContent = t('mailTestOk', { to: r.to, sender: r.sender, admins: r.admins.join(', ') || '—', quota: r.quota })
        + (r.sender === r.to ? '\n' + t('mailTestSelf') : '');
      toast(t('mailTestSent'));
    } catch (err) {
      out.textContent = t('mailTestFail') + ' ' + (err.message === 'Failed to fetch' ? t('mailTestNoReach') : err.message);
      showError(err);
    } finally { b.disabled = false; }
  });
  on(view, 'click', '[data-act=backup]', async (e, b) => {
    b.disabled = true;
    try { const r = await gas('backup'); toast(t('backupDone', { n: r.count })); view.querySelector('[data-out]').textContent = `${fmtDT(Date.now())} — ${r.count}`; }
    catch (err) { showError(err); } finally { b.disabled = false; }
  });
  on(view, 'click', '[data-act=reset-demo]', async () => {
    if (!(await confirmBox(t('demoReset')))) return;
    (await import('../data/demo.js')).resetDemo(); location.reload();
  });
}
