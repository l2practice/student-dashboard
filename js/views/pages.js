// Trang dùng chung cho sinh viên & giảng viên: Dashboard, Môn học, Lịch, Thông báo, Hỏi đáp.
import { api } from '../data/index.js';
import { ctx, loadCtx, feed, liveRooms, byNewest, bySession } from '../ctx.js';
import { state, isLecturer, isStudent, isAdmin } from '../state.js';
import { t } from '../i18n.js';
import { html, icon, raw, roomColor, statusPill, empty, on, fmtD, fmtDM, relTime, today, addDays, dowIdx, avatar } from '../ui.js';
import { calToolbar, bindCalToolbar, calendarView, legend } from './calendar.js';
import { openSession } from './room.js';

const calState = { mode: 'week', anchor: today(), room: '' };
const firstName = (n = '') => n.replace(/^(TS|ThS|PGS|GS|CN)\.?\s*/i, '').trim().split(/\s+/).pop();

const subjCard = (r, extra = '') => html`<a class="subj-card c-${roomColor(r)}" href="#/room/${r.id}/overview">
  <span class="subj-ic">${icon('book', 20)}</span>
  <div class="grow"><b>${r.subjectName}</b><div class="muted xs">${r.courseCode}${r.subjectCode ? ' · ' + r.subjectCode : ''}${extra}</div></div></a>`;

const sessionRow = (s) => html`<a class="li" href="#" data-act="session" data-room="${s.room.id}" data-id="${s.id}">
  <div class="date-box"><b>${t('dowShort')[dowIdx(s.date)]}</b><small>${fmtDM(s.date)}</small></div>
  <span class="subj-ic sm c-${roomColor(s.room)}">${icon('book', 16)}</span>
  <div class="grow"><b>${s.room.subjectName}</b><div class="meta"><span>${icon('clock', 13)} ${s.start} – ${s.end}</span><span>${icon(s.mode === 'online' ? 'monitor' : 'pin', 13)} ${s.location || t('mode_' + (s.mode || 'onsite'))}</span></div></div></a>`;

const annRow = (a) => html`<a class="li" href="#/room/${a.room.id}/announcements">
  ${Date.now() - a.createdAt < 3 * 864e5 ? html`<span class="unread"></span>` : html`<span class="subj-ic sm c-orange">${icon('megaphone', 15)}</span>`}
  <div class="grow"><b>${a.title}</b><div class="meta"><span>${a.room.subjectName}</span><span>${relTime(a.createdAt)}</span></div></div></a>`;

function bindSessions(view, sessions) {
  on(view, 'click', '[data-act=session]', (e, b) => { e.preventDefault(); openSession(b.dataset.room, b.dataset.id, sessions); });
}

// ================= Dashboard sinh viên =================
export async function studentHome(view) {
  await loadCtx();
  const rooms = liveRooms().length ? liveRooms() : ctx.rooms;
  const [sessions, anns, mats, qs] = await Promise.all([feed('sessions', rooms), feed('announcements', rooms), feed('materials', rooms), feed('questions', rooms)]);
  const upcoming = sessions.filter((s) => s.date >= today()).sort(bySession).slice(0, 5);
  const course = ctx.courses.find((c) => c.status === 'active') || ctx.courses[0];
  const answered = qs.filter((q) => q.authorEmail === state.profile.email && q.status === 'answered').sort((a, b) => (b.lastReplyAt || 0) - (a.lastReplyAt || 0)).slice(0, 4);
  const p = state.profile;
  view.innerHTML = String(html`
    <section class="hero">
      <span class="hero-ic">${icon('cap', 32)}</span><span class="bar"></span>
      <div><h1>${t('welcome', { name: firstName(p.name) || p.name })} 👋</h1><div class="muted">${t('welcomeSub')}</div></div>
      ${course ? html`<div class="course-chip"><span class="subj-ic c-blue">${icon('cap', 20)}</span><div><b>${course.code}</b><span class="muted xs">${course.name}</span></div></div>` : ''}
    </section>
    <div class="grid g-main">
      <div class="stack">
        <div class="card"><div class="card-head"><h2>${icon('layers')} ${t('mySubjects')} (${rooms.length})</h2><a class="link" href="#/subjects">${t('viewAll')} ${icon('arrowR', 14)}</a></div>
          ${rooms.length ? html`<div class="subj-grid">${rooms.map((r) => subjCard(r))}</div>` : empty()}</div>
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
        <div class="card"><div class="card-head"><h2>${icon('calendar')} ${t('upcoming')}</h2><a class="link" href="#/schedule">${t('viewSchedule')} ${icon('arrowR', 14)}</a></div>
          <div class="list">${upcoming.map(sessionRow)}</div>${upcoming.length ? '' : empty(t('noUpcoming'), 'calendar')}</div>
        <div class="card"><div class="card-head"><h2>${icon('megaphone')} ${t('newAnnouncements')}</h2><a class="link" href="#/announcements">${t('viewAll')} ${icon('arrowR', 14)}</a></div>
          <div class="list">${anns.sort(byNewest).slice(0, 5).map(annRow)}</div>${anns.length ? '' : empty(t('noAnnouncements'), 'megaphone')}</div>
      </div>
    </div>`);
  bindSessions(view, sessions);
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
export async function subjectsPage(view) {
  await loadCtx();
  const groups = ctx.courses.map((c) => ({ c, rooms: ctx.rooms.filter((r) => r.courseId === c.id) })).filter((g) => g.rooms.length);
  view.innerHTML = String(html`
    <div class="page-head"><div><h1>${isLecturer() ? t('nav_myClasses') : t('nav_subjects')}</h1><div class="muted">${t('appTagline')}</div></div></div>
    ${groups.length ? groups.map(({ c, rooms }) => html`<div class="card" style="margin-bottom:18px">
      <div class="card-head"><h2>${icon('layers')} ${c.name}</h2>${statusPill(c.status)}<span class="muted small right">${fmtD(c.startDate)} – ${fmtD(c.endDate)}</span></div>
      <div class="subj-grid">${rooms.map((r) => subjCard(r, (r.lecturers || []).length ? ' · ' + r.lecturers.map((l) => l.name).join(', ') : ''))}</div>
    </div>`) : html`<div class="card">${empty()}</div>`}`);
}

// ================= Lịch học =================
export async function schedulePage(view) {
  await loadCtx();
  const rooms = ctx.rooms;
  let sessions = await feed('sessions', rooms);
  const draw = () => {
    view.innerHTML = String(html`
      <div class="page-head"><div><h1>${t('nav_schedule')}</h1><div class="muted">${t('appTagline')}</div></div></div>
      <div class="card">${calToolbar(calState, { rooms })}${calendarView(calState, sessions)}${legend(calState.room ? rooms.filter((r) => r.id === calState.room) : liveRooms())}</div>`);
  };
  draw();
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
