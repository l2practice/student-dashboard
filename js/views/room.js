// Trang phòng môn học (khóa × môn): Tổng quan · Thông báo · Lịch học · Tài liệu · Hỏi đáp · Sinh viên
import { api, gas, gasReady, notify, uploadFile, MAX_UPLOAD_MB } from '../data/index.js';
import { ctx, loadCtx, invalidateFeeds, byNewest, bySession } from '../ctx.js';
import { state, canManageRoom, isAdmin, isStudent, isReadOnly } from '../state.js';
import { t, lang } from '../i18n.js';
import {
  html, raw, icon, richText, avatar, roomColor, statusPill, empty, on, openModal, confirmBox, formData, toast, showError,
  fmtD, fmtDT, relTime, fmtSize, today, addDays, startOfWeek, dowIdx, placeOf, shownEmail, lecturerName,
} from '../ui.js';
import { calToolbar, bindCalToolbar, calendarView } from './calendar.js';
import { exportAttendance } from '../excel.js';
import { googleCalendarUrl, downloadIcs } from '../ics.js';
import { weeklyScheduleForm } from './weekly.js';
import { SCHOOL_VI, SCHOOL_EN } from '../config.js';

const TABS = ['overview', 'announcements', 'schedule', 'materials', 'qa'];
const calState = { mode: 'week', anchor: today(), room: '' };
const matState = { folder: '', q: '' };

export async function roomPage(view, [roomId, tab = 'overview', sub]) {
  await loadCtx();
  const room = ctx.roomById[roomId] || await api.getRoom(roomId);
  if (!room) { view.innerHTML = String(empty(t('none'))); return; }
  const course = ctx.courseById[room.courseId] || await api.getCourse(room.courseId);
  const manage = canManageRoom(room);
  const edit = isAdmin() || (manage && !isReadOnly(course));
  const tabs = manage ? [...TABS, 'students'] : TABS;
  if (!tabs.includes(tab)) tab = 'overview';
  const c = roomColor(room);
  const lect = room.lecturers || [];

  view.innerHTML = String(html`
    <div class="crumbs"><a href="#/subjects">${icon('arrowL', 14)} ${t('nav_subjects')}</a></div>
    <div class="room-head">
      <span class="subj-ic lg c-${c}">${icon('book', 26)}</span>
      <div class="grow">
        <h1>${room.subjectName}</h1>
        <div class="muted small">${room.subjectCode ? room.subjectCode + ' · ' : ''}${course?.name || room.courseCode} ${course ? statusPill(course.status) : ''}</div>
      </div>
    </div>
    ${isReadOnly(course) ? html`<div class="notice warn">${icon('lock', 16)} ${t('readOnlyNotice')}</div>` : ''}
    <div class="lect-row">
      ${lect.length ? lect.map((l) => html`<div class="row">${avatar(l.name)}<div><b>${t('lecturer')}: ${lecturerName(l)}</b>${l.degree || l.title ? html`<div class="muted xs">${[l.degree, l.title].filter(Boolean).join(' · ')}</div>` : ''}<div class="muted xs">${l.email}</div></div></div>`) : html`<span class="muted">${t('notAssigned')}</span>`}
      <span class="grow"></span>
      ${manage || lect.length ? html`<button type="button" class="btn btn-sm" data-act="email">${icon('mail', 15)} ${manage ? (lang === 'vi' ? 'Email cả lớp' : 'Email the class') : (lang === 'vi' ? 'Email giảng viên' : 'Email lecturer')}</button>` : ''}
      ${isStudent() && !isReadOnly(course) ? html`<a class="btn btn-sm btn-soft" href="#/room/${room.id}/qa/new">${icon('message', 15)} ${t('askLecturer')}</a>` : ''}
    </div>
    <nav class="tabs">${tabs.map((k) => html`<a href="#/room/${room.id}/${k}" class="${k === tab ? 'on' : ''}">${t('tab_' + k)}</a>`)}</nav>
    <div id="tab"></div>`);
  view.querySelector('[data-act=email]')?.addEventListener('click', () => emailDialog(room, manage).catch(showError));
  const box = view.querySelector('#tab');
  const args = { room, course, manage, edit, sub };
  await ({ overview, announcements, schedule, materials, qa, students })[tab](box, args);
}

// ---------------- Gửi email ----------------
// Trước đây nút là liên kết mailto: tới chính email GV — GV bấm thì (nếu máy có ứng dụng mail) chỉ tự gửi cho mình,
// còn máy không cài ứng dụng mail mặc định thì mailto: không làm gì cả. Nay: GV/admin gửi cho cả lớp (BCC),
// SV gửi cho GV; mở Gmail trên web (không cần ứng dụng mail), kèm mailto: và nút sao chép địa chỉ để dự phòng.
async function emailDialog(room, manage) {
  const L = (vi, en) => (lang === 'vi' ? vi : en);
  const me = state.profile.email;
  let to;
  if (manage) {
    const removed = new Set(room.removedStudentEmails || []);
    const course = (await api.listCourseStudents(room.courseId)).map((s) => s.email).filter((e) => e && !removed.has(e));
    to = [...new Set([...course, ...(room.extraStudentEmails || [])])];
  } else to = (room.lecturers || []).map((l) => l.email);
  to = to.filter((e) => e && e !== me);
  const subject = `[${room.subjectName}${room.subjectCode ? ' – ' + room.subjectCode : ''}] `;
  const field = manage ? 'bcc' : 'to';
  const gmail = `https://mail.google.com/mail/?view=cm&fs=1&${field}=${encodeURIComponent(to.join(','))}&su=${encodeURIComponent(subject)}`;
  const mailto = manage ? `mailto:?bcc=${encodeURIComponent(to.join(','))}&subject=${encodeURIComponent(subject)}` : `mailto:${to.join(',')}?subject=${encodeURIComponent(subject)}`;
  return openModal({
    title: manage ? L('Email cả lớp', 'Email the class') : L('Email giảng viên', 'Email the lecturer'), iconName: 'mail', hideFooter: true,
    body: to.length ? html`
      <p class="muted small" style="margin-top:0">${manage
        ? L(`Gửi tới ${to.length} sinh viên của môn này. Địa chỉ được đặt ở BCC nên sinh viên không thấy email của nhau.`, `Sends to ${to.length} students of this subject, in BCC so they don't see each other's addresses.`)
        : L('Gửi email trực tiếp cho giảng viên phụ trách môn này.', 'Email the lecturer of this subject directly.')}</p>
      <label class="field"><span>${manage ? 'BCC' : L('Người nhận', 'To')} (${to.length})</span><textarea class="input" rows="${manage ? 4 : 2}" readonly data-to>${to.join(', ')}</textarea></label>
      <div class="row wrap mt">
        <a class="btn btn-primary btn-sm" href="${gmail}" target="_blank" rel="noopener" data-close>${icon('mail', 15)} ${L('Soạn bằng Gmail', 'Compose in Gmail')}</a>
        <a class="btn btn-sm" href="${mailto}" data-close>${L('Mở ứng dụng email', 'Open mail app')}</a>
        <button type="button" class="btn btn-sm" data-copy>${icon('file', 15)} ${L('Sao chép địa chỉ', 'Copy addresses')}</button>
      </div>
      <div class="hint mt">${L('Nếu Gmail không mở đúng tài khoản, hãy sao chép địa chỉ rồi dán vào ô Bcc/Người nhận trong hộp thư của bạn.', 'If Gmail opens the wrong account, copy the addresses and paste them into your mailbox.')}</div>`
      : empty(manage ? L('Môn này chưa có sinh viên có email.', 'No student emails in this subject yet.') : t('notAssigned'), 'mail'),
    onMount: (form) => {
      form.querySelector('[data-copy]')?.addEventListener('click', async () => {
        const ta = form.querySelector('[data-to]');
        try { await navigator.clipboard.writeText(ta.value); } catch { ta.select(); document.execCommand('copy'); }
        toast(L('Đã sao chép địa chỉ email', 'Addresses copied'));
      });
    },
  });
}

// ---------------- Tổng quan ----------------
async function overview(box, args) {
  drawOverview(box, args);
  const { room } = args;
  on(box, 'click', '[data-act=edit-info]', () => openModal({
    title: t('editOverview'), wide: true,
    body: html`<label class="field"><span>${t('description')}</span><textarea name="description" rows="5">${room.description || ''}</textarea></label>
      <label class="field"><span>${t('objectives')}</span><textarea name="objectives" rows="4">${(room.objectives || []).join('\n')}</textarea><div class="hint">${t('objectivesHint')}</div></label>
      <div class="form-grid">
        <label class="field"><span>${t('format')}</span><select name="format">${['onsite', 'online', 'hybrid'].map((m) => html`<option value="${m}" ${room.format === m ? raw('selected') : ''}>${t('mode_' + m)}</option>`)}</select></label>
        <label class="field"><span>${t('hours')}</span><input name="hours" type="number" min="0" value="${room.hours || ''}"></label>
      </div>
      <label class="field"><span>${t('location')}</span><input name="location" value="${room.location || ''}"></label>`,
    onSubmit: async (f) => {
      const d = formData(f);
      const patch = { description: d.description.trim(), objectives: d.objectives.split('\n').map((s) => s.trim()).filter(Boolean), format: d.format, hours: Number(d.hours) || 0, location: d.location.trim() };
      await api.updateRoomInfo(room.id, patch);
      Object.assign(room, patch); toast(t('saved'));
      drawOverview(box, args);
    },
  }));
}

function drawOverview(box, { room, course, manage, edit }) {
  const c = roomColor(room);
  const info = [
    ['monitor', t('format'), t('mode_' + (room.format || 'onsite'))],
    ['clock', t('duration'), room.hours ? t('hoursLabel', { h: room.hours }) : '—'],
    ['pin', t('location'), room.location || '—'],
    ['layers', t('courseLabel'), course?.name || room.courseCode],
    ['calendar', t('period'), course ? `${fmtD(course.startDate)} – ${fmtD(course.endDate)}` : '—'],
  ];
  box.innerHTML = String(html`<div class="grid g-main">
    <div class="card">
      <div class="card-head"><h2>${t('intro')}</h2>
        ${manage && edit ? html`<button class="btn btn-sm right" data-act="edit-info">${icon('edit', 15)} ${t('editOverview')}</button>` : ''}</div>
      <div class="rich muted">${richText(room.description || '—')}</div>
      ${room.objectives?.length ? html`<h3 class="mt" style="font-size:14.5px">${t('objectives')}</h3>
        <ul class="checks">${room.objectives.map((o) => html`<li>${icon('check', 16)}<span>${o}</span></li>`)}</ul>` : ''}
    </div>
    <div class="card"><div class="card-head"><h2>${t('classInfo')}</h2></div>
      <div class="info-list">${info.map(([ic, k, v]) => html`<div><span class="subj-ic c-${c}">${icon(ic, 17)}</span><div><b>${k}</b><span class="muted small">${v}</span></div></div>`)}</div>
    </div>
  </div>`);
}

// ---------------- Thông báo ----------------
async function announcements(box, { room, manage, edit }) {
  let list = [];
  const draw = () => {
    box.innerHTML = String(html`<div class="card">
      <div class="card-head"><h2>${icon('megaphone')} ${t('tab_announcements')}</h2>
        ${edit ? html`<button class="btn btn-primary btn-sm right" data-act="new">${icon('plus', 16)} ${t('newAnnouncement')}</button>` : ''}</div>
      <div class="list">${list.length ? list.map((a) => html`<div class="li" id="a-${a.id}">
        <span class="subj-ic sm c-orange">${icon('megaphone', 16)}</span>
        <div class="grow"><b>${a.title}</b><div class="rich muted small" style="margin-top:4px">${richText(a.body)}</div>
          <div class="meta"><span>${icon('user', 13)} ${a.authorName}</span><span>${icon('clock', 13)} ${fmtDT(a.createdAt)}</span></div></div>
        ${edit ? html`<div class="nowrap">
          <button class="icon-btn" data-act="edit" data-id="${a.id}" aria-label="${t('edit')}">${icon('edit', 16)}</button>
          <button class="icon-btn danger" data-act="del" data-id="${a.id}" aria-label="${t('delete')}">${icon('trash', 16)}</button></div>` : ''}
      </div>`) : empty(t('noAnnouncements'), 'megaphone')}</div></div>`);
  };
  const load = async () => { invalidateFeeds(); list = (await api.listItems(room.id, 'announcements')).sort(byNewest); draw(); };
  const form = (a = {}) => openModal({
    title: a.id ? t('edit') : t('newAnnouncement'), submitLabel: a.id ? t('save') : t('postAnnouncement'), iconName: 'megaphone',
    body: html`<label class="field"><span>${t('title')} <i>*</i></span><input name="title" required data-label="${t('title')}" value="${a.title || ''}" maxlength="200"></label>
      <label class="field"><span>${t('content')} <i>*</i></span><textarea name="body" rows="6" required data-label="${t('content')}">${a.body || ''}</textarea></label>`,
    onSubmit: async (f) => {
      const d = formData(f);
      const data = { title: d.title.trim(), body: d.body.trim() };
      if (a.id) await api.updateItem(room.id, 'announcements', a.id, data); else await api.addItem(room.id, 'announcements', data);
      toast(a.id ? t('saved') : t('posted')); load();
    },
  });
  on(box, 'click', '[data-act=new]', () => form());
  on(box, 'click', '[data-act=edit]', (e, b) => form(list.find((x) => x.id === b.dataset.id)));
  on(box, 'click', '[data-act=del]', async (e, b) => {
    if (!(await confirmBox(list.find((x) => x.id === b.dataset.id).title))) return;
    try { await api.deleteItem(room.id, 'announcements', b.dataset.id); toast(t('deleted')); load(); } catch (err) { showError(err); }
  });
  await load();
}

// ---------------- Lịch học ----------------
async function schedule(box, { room, edit }) {
  let sessions = [];
  const draw = () => {
    box.innerHTML = String(html`<div class="card">
      ${calToolbar(calState, { canAdd: edit, showFilter: false })}
      ${calendarView(calState, sessions)}
      <h3 class="mt" style="font-size:14.5px;margin-bottom:10px">${t('tab_schedule')} (${sessions.length})</h3>
      ${sessions.length ? html`<div class="table-wrap"><table class="tbl cards"><thead><tr><th>#</th><th>${t('date')}</th><th>${t('time')}</th><th>${t('location')}</th><th>${t('sessionTopic')}</th>${edit ? html`<th></th>` : ''}</tr></thead><tbody>
        ${sessions.map((s, i) => html`<tr class="${s.date < today() ? 'muted' : ''}"><td class="num" data-l="#">${i + 1}</td>
          <td data-l="${t('date')}" class="nowrap">${t('dowShort')[dowIdx(s.date)]}, ${fmtD(s.date)}</td>
          <td data-l="${t('time')}" class="nowrap">${s.start} – ${s.end}</td>
          <td data-l="${t('location')}">${s.mode === 'online' ? html`<span class="pill pill-upcoming">${t('mode_online')}</span> ` : ''}${placeOf(s)}</td>
          <td data-l="${t('sessionTopic')}">${s.topic || ''}${s.link ? html` <a href="${s.link}" target="_blank" rel="noopener" class="pill pill-orange">${icon('link', 12)} Link</a>` : ''}</td>
          ${edit ? html`<td class="acts"><button class="icon-btn" data-act="edit-s" data-id="${s.id}">${icon('edit', 16)}</button><button class="icon-btn danger" data-act="del-s" data-id="${s.id}">${icon('trash', 16)}</button></td>` : ''}
        </tr>`)}</tbody></table></div>` : empty(t('noUpcoming'), 'calendar')}
    </div>`);
  };
  const load = async () => {
    invalidateFeeds();
    sessions = (await api.listItems(room.id, 'sessions')).map((s) => ({ ...s, room })).sort(bySession);
    draw();
  };
  calState.room = '';
  bindCalToolbar(box, calState, draw);
  on(box, 'click', '[data-act=add-session]', () => sessionForm(room, null, load));
  on(box, 'click', '[data-act=weekly]', () => weeklyScheduleForm(room, load));
  on(box, 'click', '[data-act=edit-s]', (e, b) => sessionForm(room, sessions.find((s) => s.id === b.dataset.id), load));
  on(box, 'click', '[data-act=del-s]', async (e, b) => {
    const s = sessions.find((x) => x.id === b.dataset.id);
    if (!(await confirmBox(`${fmtD(s.date)} ${s.start}–${s.end}`))) return;
    try { await api.deleteItem(room.id, 'sessions', s.id); toast(t('deleted')); load(); } catch (err) { showError(err); }
  });
  on(box, 'click', '[data-act=session]', (e, b) => { e.preventDefault(); openSession(b.dataset.room, b.dataset.id, sessions, { onChange: load }); });
  await load();
  // Lần đầu mở môn: nếu tuần đang xem không có buổi nào, nhảy tới buổi sắp tới gần nhất
  if (calState.autoFor !== room.id) {
    calState.autoFor = room.id;
    const wk = startOfWeek(calState.anchor);
    if (!sessions.some((s) => s.date >= wk && s.date <= addDays(wk, 6))) {
      const next = sessions.find((s) => s.date >= today()) || sessions[sessions.length - 1];
      if (next) { calState.anchor = next.date; draw(); }
    }
  }
}

export function sessionForm(room, s, done) {
  const v = s || { date: today(), start: '08:00', end: '10:30', mode: room.format === 'online' ? 'online' : 'onsite', location: room.location || '' };
  return openModal({
    title: s ? t('edit') : t('addSession'), iconName: 'calendar',
    body: html`<div class="form-grid">
        <label class="field"><span>${t('date')} <i>*</i></span><input type="date" name="date" required value="${v.date}"></label>
        ${s ? '' : html`<label class="field"><span>${lang === 'vi' ? 'Lặp lại hằng tuần (số buổi)' : 'Repeat weekly (sessions)'}</span><input type="number" name="repeat" min="1" max="30" value="1"></label>`}
        <label class="field"><span>${t('from')} <i>*</i></span><input type="time" name="start" required value="${v.start}"></label>
        <label class="field"><span>${t('to')} <i>*</i></span><input type="time" name="end" required value="${v.end}"></label>
        <label class="field"><span>${t('format')}</span><select name="mode">${['onsite', 'online', 'hybrid'].map((m) => html`<option value="${m}" ${v.mode === m ? raw('selected') : ''}>${t('mode_' + m)}</option>`)}</select></label>
        <label class="field"><span>${t('campus')}</span><input name="campus" value="${v.campus || ''}"></label>
        <label class="field"><span>${t('room')}</span><input name="location" value="${v.location || ''}"></label>
      </div>
      <label class="field"><span>${t('sessionTopic')}</span><input name="topic" value="${v.topic || ''}"></label>
      <label class="field"><span>${t('meetLink')}</span><input name="link" type="url" placeholder="https://meet.google.com/…" value="${v.link || ''}"></label>`,
    onSubmit: async (f) => {
      const d = formData(f);
      if (d.end <= d.start) { toast(`${t('to')} > ${t('from')}`, 'err'); return false; }
      const data = { date: d.date, start: d.start, end: d.end, mode: d.mode, campus: d.campus.trim(), location: d.location.trim(), topic: d.topic.trim(), link: d.link.trim() };
      if (s) await api.updateItem(room.id, 'sessions', s.id, data);
      else {
        const n = Math.min(30, Math.max(1, Number(d.repeat) || 1));
        for (let i = 0; i < n; i++) await api.addItem(room.id, 'sessions', { ...data, date: addDays(d.date, 7 * i), topic: n > 1 && !data.topic ? `${lang === 'vi' ? 'Buổi' : 'Session'} ${i + 1}` : data.topic });
      }
      toast(t('saved')); done?.();
    },
  });
}

/** Chi tiết một buổi học (mở từ lịch ở bất kỳ trang nào). */
export function openSession(roomId, id, sessions, { onChange } = {}) {
  const s = sessions.find((x) => x.id === id && x.room?.id === roomId);
  if (!s) return;
  const r = s.room, course = ctx.courseById[r.courseId];
  const edit = isAdmin() || (canManageRoom(r) && !isReadOnly(course));
  return openModal({
    title: r.subjectName, iconName: 'calendar', hideFooter: true,
    body: html`<div class="info-list">
      <div><span class="subj-ic c-${roomColor(r)}">${icon('calendar', 17)}</span><div><b>${t('dow')[dowIdx(s.date)]}, ${fmtD(s.date)}</b><span class="muted small">${s.start} – ${s.end}</span></div></div>
      <div><span class="subj-ic c-${roomColor(r)}">${icon(s.mode === 'online' ? 'monitor' : 'pin', 17)}</span><div><b>${t('mode_' + (s.mode || 'onsite'))}</b><span class="muted small">${placeOf(s) || '—'}</span></div></div>
      ${s.topic ? html`<div><span class="subj-ic c-${roomColor(r)}">${icon('book', 17)}</span><div><b>${t('sessionTopic')}</b><span class="muted small">${s.topic}</span></div></div>` : ''}
      ${s.link ? html`<div><span class="subj-ic c-${roomColor(r)}">${icon('link', 17)}</span><div><b>${t('meetLink')}</b><a class="small" style="color:var(--blue)" href="${s.link}" target="_blank" rel="noopener">${s.link}</a></div></div>` : ''}
    </div>
    <div class="row mt">
      ${edit ? html`<button type="button" class="btn btn-sm" data-x="edit">${icon('edit', 15)} ${t('edit')}</button>` : ''}
      <a class="btn btn-sm" href="${googleCalendarUrl(s)}" target="_blank" rel="noopener" title="${t('addToGoogle')}">${icon('calendar', 15)} Google Calendar</a>
      <button type="button" class="btn btn-sm" data-x="ics" title="${t('icsOneHint')}">${icon('download', 15)} .ics</button>
      <span class="grow"></span>
      <a class="btn btn-primary btn-sm" href="#/room/${r.id}/overview">${t('enterRoom')} ${icon('arrowR', 15)}</a>
    </div>`,
    onMount: (form, close) => {
      form.querySelector('[data-x=edit]')?.addEventListener('click', () => { close(false); sessionForm(r, s, onChange); });
      form.querySelector('a.btn-primary').addEventListener('click', () => close(false));
      form.querySelector('[data-x=ics]').addEventListener('click', () => downloadIcs([s], `${r.subjectName}_${s.date}.ics`, r.subjectName));
    },
  });
}

// ---------------- Tài liệu ----------------
const extOf = (m) => m.type || (m.title.match(/\.(\w+)$/)?.[1] || 'link').toLowerCase();
const fileBadge = (ext) => html`<span class="ftype ${['pdf', 'ppt', 'pptx', 'doc', 'docx', 'xls', 'xlsx', 'link'].includes(ext) ? ext : 'other'}">${ext.slice(0, 4)}</span>`;

async function materials(box, { room, edit }) {
  let list = [], folders = [];
  const draw = () => {
    const q = matState.q.toLowerCase();
    const shown = list.filter((m) => (!matState.folder || m.folder === matState.folder) && (!q || m.title.toLowerCase().includes(q)));
    const count = (f) => list.filter((m) => m.folder === f).length;
    box.innerHTML = String(html`<div class="grid g-side">
      <div class="card"><div class="card-head"><h2>${t('folders')}</h2></div>
        <nav class="folder-list">
          <a href="#" data-folder="" class="${!matState.folder ? 'on' : ''}">${icon('folder', 17)} ${t('allMaterials')}<span class="cnt">${list.length}</span></a>
          ${folders.map((f) => html`<a href="#" data-folder="${f}" class="${matState.folder === f ? 'on' : ''}">${icon('folder', 17)} ${f}<span class="cnt">${count(f)}</span></a>`)}
        </nav></div>
      <div class="card">
        <div class="card-head wrap"><h2>${matState.folder || t('allMaterials')} (${shown.length})</h2>
          <span class="grow"></span>
          <div class="searchbox" style="width:220px">${icon('search', 16)}<input class="input" style="height:36px" data-q placeholder="${t('title')}…" value="${matState.q}"></div>
          ${edit ? html`<button class="btn btn-primary btn-sm" data-act="add">${icon('upload', 16)} ${t('addMaterial')}</button>` : ''}
        </div>
        ${shown.length ? html`<div class="list">${shown.map((m) => { const ext = extOf(m); return html`<div class="li" style="align-items:center">
          ${fileBadge(ext)}
          <div class="grow"><a href="${m.url}" target="_blank" rel="noopener"><b>${m.title}</b></a>
            <div class="meta"><span>${ext.toUpperCase()}</span>${m.size ? html`<span>${fmtSize(m.size)}</span>` : ''}${m.folder ? html`<span>${icon('folder', 12)} ${m.folder}</span>` : ''}<span>${t('updated')}: ${fmtDT(m.createdAt).split(',')[0]}</span></div></div>
          <a class="icon-btn" href="${m.url}" target="_blank" rel="noopener" title="${t('download')}">${icon(ext === 'link' ? 'link' : 'download', 17)}</a>
          ${edit ? html`<button class="icon-btn" data-act="edit" data-id="${m.id}">${icon('edit', 16)}</button><button class="icon-btn danger" data-act="del" data-id="${m.id}">${icon('trash', 16)}</button>` : ''}
        </div>`; })}</div>` : empty(t('noMaterials'), 'folder')}
      </div></div>`);
  };
  const load = async () => {
    invalidateFeeds();
    list = (await api.listItems(room.id, 'materials')).sort(byNewest);
    folders = [...new Set([...list.map((m) => m.folder || ''), ...(edit ? t('folderPresets') : [])].filter(Boolean))];
    if (matState.room !== room.id) { matState.room = room.id; matState.folder = ''; matState.q = ''; }
    draw();
  };
  box.addEventListener('input', (e) => {
    if (!e.target.matches('[data-q]')) return;
    matState.q = e.target.value; const pos = e.target.selectionStart; draw();
    const n = box.querySelector('[data-q]'); n.focus(); n.setSelectionRange(pos, pos);
  });
  on(box, 'click', '[data-folder]', (e, a) => { e.preventDefault(); matState.folder = a.dataset.folder; draw(); });
  on(box, 'click', '[data-act=add]', () => materialForm(room, null, folders, load));
  on(box, 'click', '[data-act=edit]', (e, b) => materialForm(room, list.find((m) => m.id === b.dataset.id), folders, load));
  on(box, 'click', '[data-act=del]', async (e, b) => {
    const m = list.find((x) => x.id === b.dataset.id);
    if (!(await confirmBox(m.title))) return;
    try { await api.deleteItem(room.id, 'materials', m.id); toast(t('deleted')); load(); } catch (err) { showError(err); }
  });
  await load();
}

function materialForm(room, m, folders, done) {
  const canUpload = gasReady();
  return openModal({
    title: m ? t('edit') : t('addMaterial'), iconName: 'folder', submitLabel: m ? t('save') : t('add'),
    body: html`
      ${!m ? html`${canUpload ? html`<label class="dropzone" style="margin-bottom:10px">${icon('upload', 26)}<div><b>${t('uploadFile')}</b></div>
          <div class="muted small" data-fname>PDF, PPTX, DOCX, XLSX… ≤ ${MAX_UPLOAD_MB} MB</div><input type="file" name="file" class="sr-only"></label>`
        : html`<div class="notice warn">${icon('alert', 16)} ${t('uploadNeedsGas')}</div>`}
        <label class="field"><span>${canUpload ? t('orLink') : t('link')}</span><input name="url" type="url" placeholder="https://"></label>` : ''}
      <label class="field"><span>${t('title')}</span><input name="title" value="${m?.title || ''}" placeholder="${!m ? (lang === 'vi' ? 'Để trống = dùng tên tệp' : 'Empty = use file name') : ''}"></label>
      <label class="field"><span>${t('folder')}</span><input name="folder" list="folders" value="${m?.folder || matState.folder || folders[0] || ''}">
        <datalist id="folders">${folders.map((f) => html`<option value="${f}">`)}</datalist></label>`,
    onMount: (form) => {
      const fi = form.querySelector('input[type=file]');
      fi?.addEventListener('change', () => { form.querySelector('[data-fname]').textContent = fi.files[0] ? `${fi.files[0].name} · ${fmtSize(fi.files[0].size)}` : ''; });
    },
    onSubmit: async (f) => {
      const d = formData(f);
      const folder = d.folder.trim();
      if (m) { await api.updateItem(room.id, 'materials', m.id, { title: d.title.trim() || m.title, folder }); toast(t('saved')); return done(); }
      const file = f.querySelector('input[type=file]')?.files[0];
      let rec;
      if (file) {
        if (file.size > MAX_UPLOAD_MB * 1048576) { toast(t('fileTooLarge', { mb: MAX_UPLOAD_MB }), 'err'); return false; }
        toast(t('uploading'));
        const up = await uploadFile(room.id, file);
        rec = { title: d.title.trim() || file.name, url: up.url, fileId: up.fileId, size: file.size, type: (file.name.match(/\.(\w+)$/)?.[1] || 'file').toLowerCase() };
      } else if (d.url.trim()) {
        rec = { title: d.title.trim() || d.url.trim(), url: d.url.trim(), size: 0, type: 'link' };
      } else { toast(t('required') + ': ' + t('uploadFile'), 'err'); return false; }
      await api.addItem(room.id, 'materials', { ...rec, folder });
      toast(t('saved')); done();
    },
  });
}

// ---------------- Hỏi đáp ----------------
async function qa(box, { room, course, manage, edit, sub }) {
  const list = (await api.listItems(room.id, 'questions')).sort((a, b) => (b.lastReplyAt || b.createdAt) - (a.lastReplyAt || a.createdAt));
  const canAsk = isStudent() && !isReadOnly(course);
  let q = '';
  const cur = list.find((x) => x.id === sub);
  box.innerHTML = String(html`<div class="qa">
    <div class="card">
      ${canAsk ? html`<button class="btn btn-primary" style="width:100%;margin-bottom:12px" data-act="ask">${icon('edit', 16)} ${t('askQuestion')}</button>` : ''}
      <div class="searchbox" style="margin-bottom:10px">${icon('search', 16)}<input class="input" data-q placeholder="${t('searchQuestions')}"></div>
      <div data-list></div>
    </div>
    <div class="card" data-thread>${cur ? '' : empty(t('selectQuestion'), 'message')}</div>
  </div>`);
  const drawList = () => {
    const s = q.toLowerCase();
    const shown = list.filter((x) => !s || (x.title + ' ' + x.body).toLowerCase().includes(s));
    box.querySelector('[data-list]').innerHTML = String(shown.length ? html`${shown.map((x) => html`
      <a class="q-item ${x.id === sub ? 'on' : ''}" href="#/room/${room.id}/qa/${x.id}">
        <div class="row" style="align-items:flex-start"><b class="grow">${x.title}</b><span class="pill pill-${x.status}">${t('q_' + x.status)}</span></div>
        <div class="meta"><span>${x.authorName}</span><span>${relTime(x.createdAt)}</span>${x.replyCount ? html`<span>${icon('message', 12)} ${x.replyCount}</span>` : ''}</div>
      </a>`)}` : empty(t('noQuestions'), 'message'));
  };
  drawList();
  box.querySelector('[data-q]').addEventListener('input', (e) => { q = e.target.value; drawList(); });
  const ask = () => openModal({
    title: t('askQuestion'), iconName: 'message', submitLabel: t('send'),
    body: html`<div class="notice">${icon('search', 16)} ${t('searchFirst')}</div>
      <label class="field"><span>${t('title')} <i>*</i></span><input name="title" required maxlength="200" data-label="${t('title')}"></label>
      <div data-similar></div>
      <label class="field"><span>${t('content')} <i>*</i></span><textarea name="body" rows="5" required data-label="${t('content')}"></textarea></label>`,
    onMount: (form) => {
      const ti = form.querySelector('[name=title]'), simBox = form.querySelector('[data-similar]');
      ti.addEventListener('input', () => {
        const words = ti.value.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
        const sim = words.length ? list.filter((x) => words.filter((w) => x.title.toLowerCase().includes(w)).length >= Math.min(2, words.length)).slice(0, 4) : [];
        simBox.innerHTML = String(sim.length ? html`<div class="notice warn" style="display:block">${lang === 'vi' ? 'Câu hỏi tương tự:' : 'Similar questions:'}
          ${sim.map((x) => html`<div><a style="text-decoration:underline" href="#/room/${room.id}/qa/${x.id}" data-close>${x.title}</a> — ${t('q_' + x.status)}</div>`)}</div>` : '');
        simBox.querySelectorAll('[data-close]').forEach((a) => a.addEventListener('click', () => form.parentElement.remove()));
      });
    },
    onSubmit: async (f) => {
      const d = formData(f);
      const id = await api.addItem(room.id, 'questions', { title: d.title.trim(), body: d.body.trim(), status: 'open', replyCount: 0, lastReplyAt: null });
      notify('notifyQuestion', room.id, id);
      toast(t('questionSent')); invalidateFeeds();
      location.hash = `#/room/${room.id}/qa/${id}`;
    },
  });
  on(box, 'click', '[data-act=ask]', ask);
  if (sub === 'new' && canAsk) { ask(); history.replaceState(null, '', `#/room/${room.id}/qa`); }
  if (cur) await thread(box.querySelector('[data-thread]'), { room, course, manage, edit, question: cur });
}

async function thread(el, { room, course, manage, edit, question }) {
  const replies = (await api.listReplies(room.id, question.id)).sort((a, b) => a.createdAt - b.createdAt);
  const mine = question.authorEmail === state.profile.email;
  const canReply = (manage && edit) || (mine && !isReadOnly(course));
  const canDelete = isAdmin() || manage || (mine && !question.replyCount);
  const msg = (who, role, ms, body, staff) => html`<div class="msg ${staff ? 'staff' : ''}">${avatar(who, staff ? 'orange' : '')}
    <div class="bubble"><div class="who"><b>${who}</b>${staff ? html`<span class="pill pill-orange">${t('role_' + role)}</span>` : ''}<small>${fmtDT(ms)}</small></div><div class="rich">${richText(body)}</div></div></div>`;
  el.innerHTML = String(html`
    <div class="card-head" style="align-items:flex-start"><h2 class="grow">${question.title}</h2>
      <span class="pill pill-${question.status}">${t('q_' + question.status)}</span>
      ${canDelete ? html`<button class="icon-btn danger" data-act="del-q" title="${t('delete')}">${icon('trash', 16)}</button>` : ''}</div>
    <div class="thread">
      ${msg(question.authorName, 'student', question.createdAt, question.body, false)}
      ${replies.map((r) => msg(r.authorName, r.authorRole, r.createdAt, r.body, r.authorRole !== 'student'))}
    </div>
    ${canReply ? html`<form data-reply class="mt">
      <textarea class="input" name="body" rows="4" required placeholder="${manage ? t('replyPh') : t('followUpPh')}"></textarea>
      <div class="row mt" style="justify-content:flex-end"><button class="btn btn-primary">${icon('send', 15)} ${manage ? t('sendReply') : t('send')}</button></div>
    </form>` : ''}`);
  el.querySelector('[data-reply]')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = e.target.body.value.trim();
    if (!body) return;
    e.target.querySelector('button').disabled = true;
    try {
      const asStaff = manage;
      await api.addReply(room.id, question.id, body, { asStaff });
      notify('notifyReply', room.id, question.id);
      toast(asStaff ? t('replySent') : t('saved'));
      Object.assign(question, { status: asStaff ? 'answered' : 'open', replyCount: (question.replyCount || 0) + 1 });
      invalidateFeeds();
      thread(el, { room, course, manage, edit, question });
    } catch (err) { showError(err); e.target.querySelector('button').disabled = false; }
  });
  el.querySelector('[data-act=del-q]')?.addEventListener('click', async () => {
    if (!(await confirmBox(question.title))) return;
    try { await api.deleteQuestion(room.id, question.id); toast(t('deleted')); invalidateFeeds(); location.hash = `#/room/${room.id}/qa`; }
    catch (e) { showError(e); }
  });
}

// ---------------- Danh sách sinh viên & xuất Excel ----------------
// Danh sách SV của môn = SV của khóa − SV bị gỡ khỏi môn (removedStudentEmails) + SV GV thêm riêng (roster).
async function students(box, { room, course, edit }) {
  let list = [], removed = [], q = '';
  const byId = (a, b) => String(a.studentId).localeCompare(String(b.studentId));
  const load = async () => {
    const fresh = await api.getRoom(room.id);
    if (fresh) { Object.assign(room, fresh); if (ctx.roomById[room.id]) Object.assign(ctx.roomById[room.id], fresh); }
    const [base, extra] = await Promise.all([api.listCourseStudents(room.courseId), api.listRoomRoster(room.id)]);
    const out = new Set(room.removedStudentEmails || []), extraSet = new Set(extra.map((x) => x.email));
    list = [...base.filter((x) => !out.has(x.email) && !extraSet.has(x.email)), ...extra.map((x) => ({ ...x, extra: true }))].sort(byId);
    removed = base.filter((x) => out.has(x.email)).sort(byId);
    return base;
  };
  let base = await load();
  box.innerHTML = String(html`<div class="card">
    <div class="card-head wrap"><h2>${t('studentList')}</h2><span class="pill pill-orange" data-count></span>
      <span class="grow"></span>
      <div class="searchbox" style="width:240px">${icon('search', 16)}<input class="input" style="height:36px" data-q placeholder="${t('studentId')}, ${t('fullName')}…"></div>
      ${edit ? html`<button class="btn btn-sm" data-act="add-st">${icon('plus', 16)} ${t('addStudentToRoom')}</button>` : ''}
      <button class="btn btn-primary btn-sm" data-act="export">${icon('download', 16)} ${t('exportList')}</button></div>
    <div data-tbl></div><div data-removed></div></div>`);
  const draw = () => {
    const s = q.toLowerCase();
    const shown = list.filter((x) => !s || `${x.studentId} ${x.name} ${x.email}`.toLowerCase().includes(s));
    box.querySelector('[data-count]').textContent = `${t('total')}: ${list.length}`;
    box.querySelector('[data-tbl]').innerHTML = String(shown.length ? html`<div class="table-wrap"><table class="tbl cards"><thead><tr><th>STT</th><th>${t('studentId')}</th><th>${t('fullName')}</th><th>${t('className')}</th><th>Email</th>${edit ? html`<th class="acts"></th>` : ''}</tr></thead><tbody>
      ${shown.map((x, i) => html`<tr><td class="num" data-l="STT">${i + 1}</td><td data-l="${t('studentId')}">${x.studentId}</td><td data-l="${t('fullName')}"><b>${x.name}</b>${x.extra ? html` <span class="pill pill-extra">${t('addedByLecturer')}</span>` : ''}</td><td data-l="${t('className')}">${x.className}</td><td data-l="Email">${shownEmail(x.email) ? html`<a href="mailto:${x.email}" class="muted">${x.email}</a>` : ''}</td>
        ${edit ? html`<td class="acts"><button class="icon-btn danger" data-act="rm-st" data-email="${x.email}" title="${t('removeFromRoom')}" aria-label="${t('removeFromRoom')}">${icon('trash', 16)}</button></td>` : ''}</tr>`)}
    </tbody></table></div>` : empty());
    box.querySelector('[data-removed]').innerHTML = String(removed.length ? html`<details class="mt"><summary class="muted">${t('removedFromRoom')} (${removed.length})</summary>
      <div class="list">${removed.map((x) => html`<div class="li" style="align-items:center"><div class="grow"><b>${x.name}</b><div class="muted xs">${[x.studentId, shownEmail(x.email)].filter(Boolean).join(' · ')}</div></div>
        ${edit ? html`<button class="btn btn-sm" data-act="restore-st" data-email="${x.email}">${t('restore')}</button>` : ''}</div>`)}</div></details>` : '');
  };
  const reload = async () => { base = await load(); draw(); };
  draw();
  box.querySelector('[data-q]').addEventListener('input', (e) => { q = e.target.value; draw(); });
  on(box, 'click', '[data-act=rm-st]', async (e, b) => {
    const x = list.find((y) => y.email === b.dataset.email);
    if (!x || !(await confirmBox(t('removeFromRoomConfirm', { name: `${x.name} (${x.studentId})` })))) return;
    try { await api.removeRoomStudent(room, x.email, { extra: !!x.extra }); toast(t('deleted')); reload(); } catch (err) { showError(err); }
  });
  on(box, 'click', '[data-act=restore-st]', async (e, b) => {
    try { await api.addRoomStudent(room, { email: b.dataset.email }, { inCourse: true }); toast(t('saved')); reload(); } catch (err) { showError(err); }
  });
  on(box, 'click', '[data-act=add-st]', () => openModal({
    title: t('addStudentToRoom'), iconName: 'users', submitLabel: t('add'),
    body: html`<p class="muted" style="margin-top:0">${t('addStudentSub')}</p>
      <div class="form-grid">
        <label class="field"><span>${t('studentId')} <i>*</i></span><input name="studentId" required data-label="${t('studentId')}"></label>
        <label class="field"><span>${t('fullName')} <i>*</i></span><input name="name" required data-label="${t('fullName')}"></label>
        <label class="field"><span>Email <i>*</i></span><input name="email" type="email" required data-label="Email"></label>
        <label class="field"><span>${t('className')}</span><input name="className"></label>
      </div><div class="hint">${t('newStudentNote')}</div>`,
    onSubmit: async (f) => {
      const d = formData(f), email = d.email.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast(`${t('email')}: ${email}?`, 'err'); return false; }
      if (list.some((x) => x.email === email)) { toast(t('alreadyInRoom'), 'err'); return false; }
      const inCourse = base.some((x) => x.email === email);
      await api.addRoomStudent(room, { email, studentId: d.studentId.trim(), name: d.name.trim(), className: d.className.trim() }, { inCourse });
      toast(t('saved')); reload();
      // SV mới (chưa có mật khẩu) → Apps Script tạo đăng nhập bằng mật khẩu mặc định; đã có thì bỏ qua.
      if (!inCourse) gas('issuePasswords', { emails: [email] }).catch((e) => console.warn('issuePasswords:', e));
    },
  }));
  on(box, 'click', '[data-act=export]', async () => {
    const sessions = (await api.listItems(room.id, 'sessions')).sort(bySession);
    const nextIdx = sessions.findIndex((s) => s.date >= today());
    const cols = ['present', 'absent', 'late', 'note'];
    openModal({
      title: t('exportTitle'), wide: true, iconName: 'sheet', submitLabel: t('downloadExcel'),
      body: html`<p class="muted" style="margin-top:0">${t('exportSub')}</p>
        <div class="form-grid">
          <label class="field"><span>${t('pickSession')}</span><select name="session"><option value="">${t('noSessionPick')}</option>
            ${sessions.map((s, i) => html`<option value="${s.id}" ${i === nextIdx ? raw('selected') : ''}>${fmtD(s.date)} · ${s.start}–${s.end}${s.topic ? ' · ' + s.topic : ''}</option>`)}</select></label>
          <label class="field"><span>${t('customDate')}</span><input type="date" name="date"></label>
        </div>
        <div class="field"><span>${t('colsInFile')}</span><div class="row wrap" style="gap:18px">
          <label class="check"><input type="checkbox" checked disabled> ${t('studentId')}</label>
          <label class="check"><input type="checkbox" checked disabled> ${t('fullName')}</label>
          <label class="check"><input type="checkbox" checked disabled> ${t('className')}</label>
          ${cols.map((c) => html`<label class="check"><input type="checkbox" name="col_${c}" checked> ${t('col_' + c)}</label>`)}
        </div></div>
        <div class="field"><span>${t('previewFile')}</span><div class="table-wrap"><table class="tbl"><thead><tr><th>${t('studentId')}</th><th>${t('fullName')}</th><th>${t('className')}</th>${cols.map((c) => html`<th>${t('col_' + c)}</th>`)}</tr></thead>
          <tbody>${list.slice(0, 3).map((x) => html`<tr><td>${x.studentId}</td><td>${x.name}</td><td>${x.className}</td>${cols.map(() => html`<td>☐</td>`)}</tr>`)}</tbody></table></div></div>`,
      onSubmit: async (f) => {
        const d = formData(f);
        const session = sessions.find((s) => s.id === d.session) || null;
        await exportAttendance({
          room, course, students: list, session, date: d.date,
          cols: Object.fromEntries(cols.map((c) => [c, !!d['col_' + c]])),
          school: lang === 'vi' ? SCHOOL_VI : SCHOOL_EN,
          labels: {
            title: lang === 'vi' ? 'DANH SÁCH ĐIỂM DANH' : 'ATTENDANCE SHEET', studentId: t('studentId'), fullName: t('fullName'), className: t('className'),
            present: t('col_present'), absent: t('col_absent'), late: t('col_late'), note: t('col_note'), date: t('date'), lecturer: t('lecturer'), total: t('total'),
          },
        });
      },
    });
  });
}
