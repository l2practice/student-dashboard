// Trang dùng chung cho sinh viên & giảng viên: Dashboard, Môn học, Lịch, Thông báo, Hỏi đáp.
import { api, gas, gasReady } from '../data/index.js';
import { GAS_URL } from '../config.js';
import { ctx, loadCtx, feed, liveRooms, byNewest, bySession } from '../ctx.js';
import { state, isLecturer, isStudent, isAdmin } from '../state.js';
import { t, lang } from '../i18n.js';
import { html, icon, raw, roomColor, statusPill, empty, on, fmtD, fmtDM, relTime, today, addDays, dowIdx, avatar, placeOf, lecturerName, openModal, formData, toast } from '../ui.js';
import { downloadIcs } from '../ics.js';
import { calToolbar, bindCalToolbar, calendarView } from './calendar.js';
import { openSession, sessionForm } from './room.js';
import { weeklyScheduleForm } from './weekly.js';
import { loadInbox, inboxCard, bindInboxCard } from './inbox.js';
import { getSort, sortSelect, curriculumView, subjectMeta, bindSort, currentRooms } from './curriculum.js';

const calState = { mode: 'week', anchor: today(), room: '' };
const firstName = (n = '') => n.replace(/^(TS|ThS|PGS|GS|CN)\.?\s*/i, '').trim().split(/\s+/).pop();

const subjCard = (r, extra = '') => html`<a class="subj-card c-${roomColor(r)}" href="#/room/${r.id}/overview">
  <span class="subj-ic">${icon('book', 20)}</span>
  <div class="grow"><b>${r.subjectName}</b><div class="muted xs">${isStudent() ? subjectMeta(r) : html`${r.courseCode}${r.subjectCode ? ' · ' + r.subjectCode : ''}`}${extra}</div></div></a>`;

const sessionRow = (s) => html`<a class="li" href="#" data-act="session" data-room="${s.room.id}" data-id="${s.id}">
  <div class="date-box"><b>${t('dowShort')[dowIdx(s.date)]}</b><small>${fmtDM(s.date)}</small></div>
  <span class="subj-ic sm c-${roomColor(s.room)}">${icon('book', 16)}</span>
  <div class="grow"><b>${s.room.subjectName}</b><div class="meta"><span>${icon('clock', 13)} ${s.start} – ${s.end}</span><span>${icon(s.mode === 'online' ? 'monitor' : 'pin', 13)} ${placeOf(s) || t('mode_' + (s.mode || 'onsite'))}</span></div></div></a>`;

const annRow = (a) => html`<a class="li" href="#/room/${a.room.id}/announcements">
  ${Date.now() - a.createdAt < 3 * 864e5 ? html`<span class="unread"></span>` : html`<span class="subj-ic sm c-orange">${icon('megaphone', 15)}</span>`}
  <div class="grow"><b>${a.title}</b><div class="meta"><span>${a.room.subjectName}</span><span>${relTime(a.createdAt)}</span></div></div></a>`;

function bindSessions(view, sessions) {
  on(view, 'click', '[data-act=session]', (e, b) => { e.preventDefault(); openSession(b.dataset.room, b.dataset.id, sessions); });
}

// ================= Dashboard sinh viên =================
/** SV chưa được xếp vào môn nào: nói rõ lý do và cho hỏi admin ngay. */
const noSubjects = () => html`<div class="empty no-subjects">${icon('layers', 30)}
  <b>${t('noSubjectsTitle')}</b><span>${t('noSubjectsSub')}</span>
  <button class="btn btn-soft btn-sm" data-act="ask-admin">${icon('message', 15)} ${lang === 'vi' ? 'Gửi câu hỏi cho admin' : 'Ask the admin'}</button></div>`;

const homeCurriculum = (rooms) => curriculumView(rooms, getSort(), (r) => subjCard(r), (items) => html`<div class="subj-grid">${items}</div>`);

export async function studentHome(view) {
  await loadCtx();
  const rooms = liveRooms().length ? liveRooms() : ctx.rooms;
  const [sessions, anns, mats, qs, inbox] = await Promise.all([feed('sessions', rooms), feed('announcements', rooms), feed('materials', rooms), feed('questions', rooms),
    loadInbox().catch((e) => { console.warn('inbox:', e); return []; })]);
  const upcoming = sessions.filter((s) => s.date >= today()).sort(bySession).slice(0, 5);
  const nowRooms = currentRooms(rooms, sessions, today());
  const course = ctx.courses.find((c) => c.status === 'active') || ctx.courses[0];
  const answered = qs.filter((q) => q.authorEmail === state.profile.email && q.status === 'answered').sort((a, b) => (b.lastReplyAt || 0) - (a.lastReplyAt || 0)).slice(0, 4);
  const p = state.profile;
  view.innerHTML = String(html`
    <section class="hero">
      <span class="hero-ic">${icon('cap', 32)}</span><span class="bar"></span>
      <div><h1>${t('welcome', { name: firstName(p.name) || p.name })} 👋</h1></div>
      ${course ? html`<div class="course-chip"><span class="subj-ic c-blue">${icon('cap', 20)}</span><div><b>${course.code}</b><span class="muted xs">${course.name}</span></div></div>` : ''}
    </section>
    <div class="grid g-main">
      <div class="stack">
        ${nowRooms.length ? html`<div class="card"><div class="card-head"><h2>${icon('book')} ${t('studyingNow')} (${nowRooms.length})</h2></div>
          <div class="subj-grid">${nowRooms.map((r) => subjCard(r))}</div></div>` : ''}
        <div class="card"><div class="card-head"><h2>${icon('layers')} ${t('mySubjects')} (${rooms.length})</h2>${rooms.length ? sortSelect(getSort()) : ''}</div>
          ${rooms.length ? html`<p class="muted small curr-note">${t('mySubjectsNote')}</p><div data-curr>${homeCurriculum(rooms)}</div>` : noSubjects()}</div>
        <div class="grid g-2">
          <div class="card"><div class="card-head"><h2>${icon('folder')} ${t('newMaterials')}</h2></div>
            <div class="list">${mats.sort(byNewest).slice(0, 4).map((m) => html`<a class="li" href="#/room/${m.room.id}/materials"><span class="subj-ic sm c-${roomColor(m.room)}">${icon('file', 15)}</span>
              <div class="grow"><b class="ellipsis" style="white-space:normal">${m.title}</b><div class="meta"><span>${m.room.subjectName}</span><span>${relTime(m.createdAt)}</span></div></div></a>`)}</div>
            ${mats.length ? '' : empty(t('noMaterials'), 'folder')}</div>
          <div class="card"><div class="card-head"><h2>${icon('message')} ${t('answeredQuestions')}</h2><a class="link" href="#/qa">${t('viewAll')} ${icon('arrowR', 14)}</a></div>
            <div class="list">${answered.map((q) => html`<a class="li" href="#/room/${q.room.id}/qa/${q.id}"><span class="subj-ic sm c-green">${icon('check', 15)}</span>
              <div class="grow"><b>${q.title}</b><div class="meta"><span>${q.room.subjectName}</span><span>${relTime(q.lastReplyAt)}</span></div></div></a>`)}</div>
            ${answered.length ? '' : html`<div class="empty">${icon('message', 26)}<span>${t('noQuestions')}</span><a class="btn btn-soft btn-sm" href="#/qa">${t('askQuestion')}</a></div>`}</div>
        </div>
      </div>
      <div class="stack">
        ${inboxCard(inbox)}
        <div class="card"><div class="card-head"><h2>${icon('calendar')} ${t('upcoming')}</h2><a class="link" href="#/schedule">${t('viewSchedule')} ${icon('arrowR', 14)}</a></div>
          <div class="list">${upcoming.map(sessionRow)}</div>${upcoming.length ? '' : empty(t('noUpcoming'), 'calendar')}</div>
        <div class="card"><div class="card-head"><h2>${icon('megaphone')} ${t('newAnnouncements')}</h2><a class="link" href="#/announcements">${t('viewAll')} ${icon('arrowR', 14)}</a></div>
          <div class="list">${anns.sort(byNewest).slice(0, 5).map(annRow)}</div>${anns.length ? '' : empty(t('noAnnouncements'), 'megaphone')}</div>
      </div>
    </div>`);
  bindSessions(view, sessions);
  bindInboxCard(view);
  bindSort(view, () => { view.querySelector('[data-curr]').innerHTML = String(homeCurriculum(rooms)); });
}

// ================= Dashboard giảng viên =================
export async function lecturerHome(view) {
  await loadCtx();
  const rooms = liveRooms();
  const [sessions, qs, anns] = await Promise.all([feed('sessions', rooms), feed('questions', rooms), feed('announcements', rooms)]);
  const pending = qs.filter((q) => q.status === 'open').sort(byNewest);
  const upcoming = sessions.filter((s) => s.date >= today()).sort(bySession);
  const week = upcoming.filter((s) => s.date <= addDays(today(), 7));
  const p = state.profile;
  view.innerHTML = String(html`
    <div class="page-head"><div><h1>${t('lecHello', { name: p.name })} 👋</h1><div class="muted">${t('lecSub')}</div></div>
      <div class="actions"><span class="pill pill-orange">${icon('calendar', 14)} ${t('dow')[dowIdx(today())]}, ${fmtD(today())}</span></div></div>
    <div class="grid g-3">
      <a class="card stat" href="#/subjects"><span class="subj-ic c-blue">${icon('book', 24)}</span><div><small>${t('assignedRooms')}</small><b>${rooms.length}</b></div><span class="right muted">${icon('chevR')}</span></a>
      <a class="card stat" href="#/qa"><span class="subj-ic c-orange">${icon('message', 24)}</span><div><small>${t('questionsToAnswer')}</small><b>${pending.length}</b></div><span class="right muted">${icon('chevR')}</span></a>
      <a class="card stat" href="#/schedule"><span class="subj-ic c-purple">${icon('calendar', 24)}</span><div><small>${t('teachingSoon')} (7 ${t('date').toLowerCase()})</small><b>${t('sessionsCount', { n: week.length })}</b></div><span class="right muted">${icon('chevR')}</span></a>
    </div>
    <div class="grid g-main mt">
      <div class="stack">
        <div class="card"><div class="card-head"><h2>${t('assignedRooms')}</h2><a class="link" href="#/subjects">${t('viewAll')} ${icon('arrowR', 14)}</a></div>
          <div class="list">${rooms.map((r) => { const c = ctx.courseById[r.courseId]; const n = pending.filter((q) => q.room.id === r.id).length; return html`
            <a class="li" href="#/room/${r.id}/overview" style="align-items:center"><span class="subj-ic sm c-${roomColor(r)}">${icon('book', 16)}</span>
              <div class="grow"><b>${r.subjectName}</b><div class="meta"><span>${c?.name || r.courseCode}</span>${c ? html`<span>${icon('users', 13)} ${t('studentsCount', { n: c.studentCount || 0 })}</span>` : ''}${n ? html`<span style="color:var(--primary)">${icon('message', 13)} ${n}</span>` : ''}</div></div>
              ${c ? statusPill(c.status) : ''}</a>`; })}</div>${rooms.length ? '' : empty()}</div>
        <div class="card"><div class="card-head"><h2>${icon('message')} ${t('pendingQuestions')}</h2><a class="link" href="#/qa">${t('viewAll')} ${icon('arrowR', 14)}</a></div>
          <div class="list">${pending.slice(0, 5).map((q) => html`<a class="li" href="#/room/${q.room.id}/qa/${q.id}"><span class="unread"></span>
            <div class="grow"><b>${q.title}</b><div class="meta"><span>${q.authorName}</span><span>${q.room.subjectName}</span><span>${relTime(q.createdAt)}</span></div></div></a>`)}</div>
          ${pending.length ? '' : empty(t('noQuestions'), 'message')}</div>
      </div>
      <div class="stack">
        <div class="card"><div class="card-head"><h2>${icon('calendar')} ${t('teachingSoon')}</h2><a class="link" href="#/schedule">${t('viewSchedule')} ${icon('arrowR', 14)}</a></div>
          <div class="list">${upcoming.slice(0, 5).map(sessionRow)}</div>${upcoming.length ? '' : empty(t('noUpcoming'), 'calendar')}</div>
        <div class="card"><div class="card-head"><h2>${icon('megaphone')} ${t('recentAnnouncements')}</h2></div>
          <div class="list">${anns.sort(byNewest).slice(0, 4).map(annRow)}</div>${anns.length ? '' : empty(t('noAnnouncements'), 'megaphone')}</div>
      </div>
    </div>`);
  bindSessions(view, sessions);
}

// ================= Môn học =================
// Số tiết: 1 tiết = 50 phút. Mỗi buổi tính round(thời lượng / 50) tiết (vd 07:30–11:00 = 4 tiết), trừ khi buổi có sẵn trường `periods`.
// Đã học = tổng tiết của các buổi đã kết thúc (trước hôm nay, hoặc hôm nay đã qua giờ kết thúc).
// Tổng = "Số tiết" của môn (room.hours); nếu môn chưa nhập thì lấy tổng tiết của mọi buổi trong lịch.
const PERIOD_MIN = 50;
const mins = (hm = '') => { const [h, m] = hm.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const periodsOf = (s) => (Number(s.periods) > 0 ? Number(s.periods) : Math.max(0, Math.round((mins(s.end) - mins(s.start)) / PERIOD_MIN)));
function subjectFacts(r, sessions) {
  const now = new Date(), nowHM = now.getHours() * 60 + now.getMinutes(), d0 = today();
  const done = sessions.filter((s) => s.date < d0 || (s.date === d0 && mins(s.end) <= nowHM)).reduce((n, s) => n + periodsOf(s), 0);
  const total = Number(r.hours) || sessions.reduce((n, s) => n + periodsOf(s), 0);
  // Buổi học trong tuần: ưu tiên lịch cố định (weeklySlots), nếu không có thì suy ra từ các buổi trong lịch.
  const slots = r.weeklySlots || [];
  const days = [...new Set(slots.length ? slots.map((x) => Number(x.dow)) : sessions.map((s) => dowIdx(s.date)))];
  // Cơ sở – Phòng
  const place = (campus, room) => [campus, room].filter(Boolean).join(' – ');
  let places = slots.map((x) => place(x.campus, x.room));
  if (!places.filter(Boolean).length) {
    const cnt = {};
    sessions.filter((s) => s.mode !== 'online').forEach((s) => { const k = place(s.campus, s.location); if (k) cnt[k] = (cnt[k] || 0) + 1; });
    places = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
  }
  places = [...new Set(places.filter(Boolean))];
  if (!places.length) places = [place(r.campus, r.location)].filter(Boolean);
  return { done, total, day: days.length === 1 ? days[0] : null, places };
}
function subjectRow(r, sessions) {
  const L = (vi, en) => (lang === 'vi' ? vi : en);
  const f = subjectFacts(r, sessions);
  const pct = f.total ? Math.min(100, Math.round((f.done / f.total) * 100)) : 0;
  const rows = [
    [L('Mã học phần', 'Course code'), r.subjectCode || '—'],
    r.credits ? [L('Số tín chỉ', 'Credits'), r.credits] : null,
    [t('lecturer'), (r.lecturers || []).map(lecturerName).join(', ') || t('notAssigned')],
    f.day != null ? [L('Buổi học', 'Class day'), t('dow')[f.day]] : null,
    [L('Cơ sở – Phòng', 'Campus – Room'), f.places.join('; ') || '—'],
  ].filter(Boolean);
  return html`<a class="subj-row c-${roomColor(r)}" href="#/room/${r.id}/overview">
    <span class="subj-ic">${icon('book', 20)}</span>
    <div class="grow">
      <b class="subj-name">${r.subjectName}</b>
      <dl class="facts">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}
        <dt>${L('Số tiết đã học', 'Periods done')}</dt>
        <dd><span class="nowrap"><b>${f.done}</b>/${f.total || '—'}</span>${f.total ? html`<span class="meter" title="${pct}%"><i style="width:${pct}%"></i></span>` : ''}</dd>
      </dl>
    </div>
    <span class="muted">${icon('chevR')}</span></a>`;
}

export async function subjectsPage(view) {
  await loadCtx();
  if (isStudent()) return studentSubjects(view);
  const groups = ctx.courses.map((c) => ({ c, rooms: ctx.rooms.filter((r) => r.courseId === c.id) })).filter((g) => g.rooms.length);
  view.innerHTML = String(html`
    <div class="page-head"><div><h1>${isLecturer() ? t('nav_myClasses') : t('nav_subjects')}</h1><div class="muted">${t('appTagline')}</div></div></div>
    ${groups.length ? groups.map(({ c, rooms }) => html`<div class="card" style="margin-bottom:18px">
      <div class="card-head"><h2>${icon('layers')} ${c.name}</h2>${statusPill(c.status)}<span class="muted small right">${fmtD(c.startDate)} – ${fmtD(c.endDate)}</span></div>
      <div class="subj-grid">${rooms.map((r) => subjCard(r, (r.lecturers || []).length ? ' · ' + r.lecturers.map((l) => l.name).join(', ') : ''))}</div>
    </div>`) : html`<div class="card">${empty()}</div>`}`);
}

async function studentSubjects(view) {
  const L = (vi, en) => (lang === 'vi' ? vi : en);
  const sessions = await feed('sessions', ctx.rooms);
  const of = (r) => sessions.filter((s) => s.room.id === r.id);
  const known = ctx.courses.map((c) => ({ c, rooms: ctx.rooms.filter((r) => r.courseId === c.id) })).filter((g) => g.rooms.length);
  const other = ctx.rooms.filter((r) => !ctx.courseById[r.courseId]);
  const groups = other.length ? [...known, { c: null, rooms: other }] : known;
  const nowRooms = currentRooms(ctx.rooms, sessions, today());
  const curr = (rooms) => curriculumView(rooms, getSort(), (r) => subjectRow(r, of(r)), (items) => html`<div class="subj-list">${items}</div>`);
  view.innerHTML = String(html`
    <div class="page-head"><div><h1>${t('nav_subjects')}</h1><div class="muted">${t('mySubjectsNote')}</div></div>${groups.length ? sortSelect(getSort()) : ''}</div>
    ${nowRooms.length ? html`<div class="card" style="margin-bottom:18px"><div class="card-head"><h2>${icon('book')} ${t('studyingNow')} (${nowRooms.length})</h2></div>
      <div class="subj-list">${nowRooms.map((r) => subjectRow(r, of(r)))}</div></div>` : ''}
    ${groups.length ? groups.map(({ c, rooms }) => html`<div class="card" style="margin-bottom:18px">
      <div class="card-head">${c ? html`<h2>${icon('layers')} ${c.name}</h2>${statusPill(c.status)}<span class="muted small right">${fmtD(c.startDate)} – ${fmtD(c.endDate)}</span>` : html`<h2>${icon('layers')} ${L('Môn học khác', 'Other subjects')}</h2>`}</div>
      <div data-curr="${c?.id || ''}">${curr(rooms)}</div>
    </div>`) : html`<div class="card">${noSubjects()}</div>`}
    <p class="muted xs">${L('Số tiết đã học được tính từ lịch học: mỗi buổi đã kết thúc tính theo thời lượng, 1 tiết = 50 phút.', 'Periods done are counted from the schedule: each finished session counts by its length, 1 period = 50 minutes.')}</p>`);
  bindSort(view, () => groups.forEach(({ c, rooms }) => { view.querySelector(`[data-curr="${c?.id || ''}"]`).innerHTML = String(curr(rooms)); }));
  bindInboxCard(view);
}

// ================= Lịch học =================
const SCHEDULE_URL = 'http://online.dnpu.edu.vn/public/tracuuthoikhoabieu';

/** Tải lịch học (.ics) để thêm vào Google Calendar / Apple Calendar / Outlook. */
function exportCalendar(rooms, sessions) {
  const withS = rooms.filter((r) => sessions.some((s) => s.room.id === r.id));
  return openModal({
    title: t('addToCalendar'), iconName: 'calendar', submitLabel: t('downloadIcs'),
    body: html`<div class="card" style="box-shadow:none;background:#f7fbf8;padding:14px;margin-bottom:16px">
        <b>${t('icsSubTitle')}</b><p class="muted small" style="margin:4px 0 10px">${t('icsSubSub')}</p>
        ${gasReady() ? html`<div data-sub><button type="button" class="btn btn-primary btn-sm" data-x="sub">${icon('link', 15)} ${t('icsSubGet')}</button></div>`
          : html`<p class="muted small">${t('icsSubDemo')}</p>`}</div>
      <b class="small">${t('icsOnceTitle')}</b>
      <label class="field" style="margin-top:8px"><span>${t('subjectName')}</span><select name="room">
        <option value="">${t('allSubjects')} (${withS.length})</option>
        ${withS.map((r) => html`<option value="${r.id}" ${calState.room === r.id ? raw('selected') : ''}>${r.subjectName}</option>`)}</select></label>
      <label class="check"><input type="checkbox" name="future" checked> ${t('icsFutureOnly')}</label>
      <div class="notice small mt" style="display:block">${raw(t('icsHelp'))}</div>`,
    onMount: (f) => f.querySelector('[data-x=sub]')?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try {
        const { token } = await gas('icsLink');
        const url = `${GAS_URL}?ics=1&u=${encodeURIComponent(state.profile.email)}&k=${encodeURIComponent(token)}`;
        f.querySelector('[data-sub]').innerHTML = String(html`<div class="row" style="gap:6px"><input class="input grow" readonly value="${url}" data-url style="font-size:12px">
            <button type="button" class="btn btn-sm" data-x="copy">${icon('copy', 15)} ${t('copy')}</button></div>
          <div class="row wrap mt" style="gap:8px">
            <a class="btn btn-sm btn-primary" target="_blank" rel="noopener" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(url)}">${icon('calendar', 15)} ${t('icsOpenGoogle')}</a>
            <a class="btn btn-sm" href="${url.replace(/^https:/, 'webcal:')}">${icon('calendar', 15)} ${t('icsOpenApple')}</a></div>
          <div class="hint">${raw(t('icsSubHelp'))}</div>`);
        f.querySelector('[data-x=copy]').addEventListener('click', () => {
          const i = f.querySelector('[data-url]'); i.select();
          (navigator.clipboard?.writeText(i.value) || Promise.reject()).then(() => toast(t('copied')), () => document.execCommand('copy') && toast(t('copied')));
        });
      } catch (err) { b.disabled = false; toast(err.message, 'err'); }
    }),
    onSubmit: (f) => {
      const d = formData(f);
      const list = sessions.filter((s) => (!d.room || s.room.id === d.room) && (!d.future || s.date >= today())).sort(bySession);
      if (!list.length) { toast(t('icsEmpty'), 'err'); return false; }
      const r = d.room && ctx.roomById[d.room];
      const safe = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^\w-]+/g, '_');
      downloadIcs(list, `Lich_hoc_${safe(r ? r.subjectName : 'tat_ca')}.ics`, r ? `Lịch học – ${r.subjectName}` : 'Lịch học – Learning Dashboard');
      toast(t('icsDone', { n: list.length }));
    },
  });
}

function pickRoomForSchedule(rooms, done) {
  const byCourse = ctx.courses.map((c) => ({ c, rs: rooms.filter((r) => r.courseId === c.id) })).filter((g) => g.rs.length);
  return openModal({
    title: t('addSchedule'), iconName: 'calendar', submitLabel: t('next'),
    body: html`<label class="field"><span>${t('subjectName')} <i>*</i></span><select name="room" required data-label="${t('subjectName')}">
        <option value="">—</option>
        ${byCourse.map(({ c, rs }) => html`<optgroup label="${c.name}">${rs.map((r) => html`<option value="${r.id}">${r.subjectName}${r.subjectCode ? ` (${r.subjectCode})` : ''}${(r.lecturers || []).length ? '' : ` — ${t('notAssigned')}`}</option>`)}</optgroup>`)}
      </select></label>
      <div class="field"><span>${t('addScheduleHow')}</span>
        <label class="check"><input type="radio" name="how" value="weekly" checked> ${t('weeklyPlan')}</label>
        <label class="check"><input type="radio" name="how" value="one"> ${t('addSession')}</label></div>`,
    onSubmit: (f) => {
      const d = formData(f);
      const room = ctx.roomById[d.room];
      // Mở form sau khi modal này đóng
      setTimeout(() => (d.how === 'weekly' ? weeklyScheduleForm(room, done) : sessionForm(room, null, done)), 0);
    },
  });
}

export async function schedulePage(view) {
  await loadCtx();
  const rooms = ctx.rooms;
  let sessions = await feed('sessions', rooms);
  const draw = () => {
    view.innerHTML = String(html`
      <div class="page-head"><div><h1>${t('nav_schedule')}</h1><div class="muted">${t('appTagline')}</div></div>
        <div class="row right" style="gap:8px">${sessions.length ? html`<button class="btn" data-act="to-cal">${icon('calendar', 16)} ${t('addToCalendar')}</button>` : ''}
        ${isAdmin() ? html`<button class="btn btn-primary" data-act="add-sched">${icon('plus', 16)} ${t('addSchedule')}</button>` : ''}</div></div>
      <div class="notice small" style="margin-bottom:14px">${icon('alert', 16)} <span>${t('scheduleNote')}
        <a href="${SCHEDULE_URL}" target="_blank" rel="noopener" style="color:var(--blue);word-break:break-all">${SCHEDULE_URL}</a></span></div>
      <div class="card">${calToolbar(calState, { rooms })}${calendarView(calState, sessions)}</div>`);
  };
  draw();
  on(view, 'click', '[data-act=to-cal]', () => exportCalendar(rooms, sessions));
  // Admin thêm lịch cho bất kỳ môn nào, kể cả môn chưa phân công GV (vd. môn do khoa khác dạy).
  on(view, 'click', '[data-act=add-sched]', () => pickRoomForSchedule(liveRooms().length ? liveRooms() : rooms, async () => {
    await loadCtx(true); sessions = await feed('sessions', ctx.rooms); draw();
  }));
  bindCalToolbar(view, calState, draw);
  bindSessions(view, sessions);
}

// ================= Thông báo (tất cả môn) =================
export async function announcementsPage(view) {
  await loadCtx();
  const anns = (await feed('announcements')).sort(byNewest);
  let room = '';
  const draw = () => {
    const list = anns.filter((a) => !room || a.room.id === room);
    view.innerHTML = String(html`
      <div class="page-head"><div><h1>${t('nav_announcements')}</h1><div class="muted">${t('newAnnouncements')}</div></div>
        <div class="actions"><select class="input" style="width:auto" data-room><option value="">${t('allSubjects')}</option>
          ${ctx.rooms.map((r) => html`<option value="${r.id}" ${room === r.id ? raw('selected') : ''}>${r.subjectName} · ${r.courseCode}</option>`)}</select></div></div>
      <div class="card"><div class="list">${list.map((a) => html`<a class="li" href="#/room/${a.room.id}/announcements">
        <span class="subj-ic sm c-${roomColor(a.room)}">${icon('megaphone', 16)}</span>
        <div class="grow"><b>${a.title}</b><div class="muted small ellipsis" style="margin-top:3px">${a.body}</div>
          <div class="meta"><span class="pill pill-orange" style="padding:1px 8px">${a.room.subjectName}</span><span>${a.authorName}</span><span>${relTime(a.createdAt)}</span></div></div></a>`)}</div>
        ${list.length ? '' : empty(t('noAnnouncements'), 'megaphone')}</div>`);
  };
  draw();
  view.addEventListener('change', (e) => { if (e.target.matches('[data-room]')) { room = e.target.value; draw(); } });
}

// ================= Hỏi đáp (tổng hợp) =================
export async function qaPage(view) {
  await loadCtx();
  const qs = await feed('questions');
  const f = { room: '', status: isStudent() ? 'all' : 'open', mine: false, q: '' };
  const draw = () => {
    const s = f.q.toLowerCase();
    const list = qs.filter((q) => (!f.room || q.room.id === f.room) && (f.status === 'all' || q.status === f.status)
      && (!f.mine || q.authorEmail === state.profile.email) && (!s || (q.title + ' ' + q.body).toLowerCase().includes(s)))
      .sort((a, b) => (b.lastReplyAt || b.createdAt) - (a.lastReplyAt || a.createdAt));
    const cnt = (st) => qs.filter((q) => st === 'all' || q.status === st).length;
    view.innerHTML = String(html`
      <div class="page-head"><div><h1>${isStudent() ? t('nav_qa') : t('nav_studentQa')}</h1><div class="muted">${isStudent() ? t('searchFirst') : t('pendingQuestions')}</div></div></div>
      <div class="card">
        <div class="row wrap" style="margin-bottom:12px">
          <div class="seg">${['all', 'open', 'answered'].map((st) => html`<button data-st="${st}" class="${f.status === st ? 'on' : ''}">${st === 'all' ? t('all') : t('q_' + st)} (${cnt(st)})</button>`)}</div>
          ${isStudent() ? html`<label class="check small"><input type="checkbox" data-mine ${f.mine ? raw('checked') : ''}> ${t('myQuestions')}</label>` : ''}
          <span class="grow"></span>
          <select class="input" style="width:auto;height:36px" data-room><option value="">${t('allSubjects')}</option>${ctx.rooms.map((r) => html`<option value="${r.id}" ${f.room === r.id ? raw('selected') : ''}>${r.subjectName} · ${r.courseCode}</option>`)}</select>
          <div class="searchbox" style="width:240px">${icon('search', 16)}<input class="input" style="height:36px" data-q value="${f.q}" placeholder="${t('searchQuestions')}"></div>
        </div>
        <div class="list">${list.map((q) => html`<a class="li" href="#/room/${q.room.id}/qa/${q.id}">${avatar(q.authorName, 'sm')}
          <div class="grow"><b>${q.title}</b><div class="muted small ellipsis">${q.body}</div>
            <div class="meta"><span>${q.authorName}</span><span>${q.room.subjectName} · ${q.room.courseCode}</span><span>${relTime(q.createdAt)}</span>${q.replyCount ? html`<span>${icon('message', 12)} ${q.replyCount}</span>` : ''}</div></div>
          <span class="pill pill-${q.status}">${t('q_' + q.status)}</span></a>`)}</div>
        ${list.length ? '' : empty(t('noQuestions'), 'message')}
        ${isStudent() && ctx.rooms.length ? html`<div class="row wrap mt"><span class="muted small">${t('askQuestion')}:</span>${liveRooms().map((r) => html`<a class="btn btn-sm" href="#/room/${r.id}/qa/new">${r.subjectName}</a>`)}</div>` : ''}
      </div>`);
  };
  draw();
  view.addEventListener('click', (e) => { const b = e.target.closest('[data-st]'); if (b) { f.status = b.dataset.st; draw(); } });
  view.addEventListener('change', (e) => {
    if (e.target.matches('[data-room]')) { f.room = e.target.value; draw(); }
    if (e.target.matches('[data-mine]')) { f.mine = e.target.checked; draw(); }
  });
  view.addEventListener('input', (e) => {
    if (!e.target.matches('[data-q]')) return;
    f.q = e.target.value; draw(); const n = view.querySelector('[data-q]'); n.focus(); n.setSelectionRange(f.q.length, f.q.length);
  });
}
