// Lịch Tuần / Tháng dùng chung cho sinh viên, giảng viên, admin.
import { html, icon, raw, roomColor, today, addDays, startOfWeek, parseD, toISO, fmtDM, fmtD, dowIdx, placeOf } from '../ui.js';
import { t, monthTitle } from '../i18n.js';

const HOUR_PX = 46;
const mins = (hhmm) => { const [h, m] = String(hhmm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };

/** Toolbar: điều hướng, tiêu đề, chuyển Tuần/Tháng, lọc môn, nút thêm (tùy chọn). */
export function calToolbar(cs, { rooms = [], canAdd = false, showFilter = true } = {}) {
  const title = cs.mode === 'week'
    ? t('weekRange', { a: fmtDM(startOfWeek(cs.anchor)), b: fmtD(addDays(startOfWeek(cs.anchor), 6)) })
    : monthTitle(parseD(cs.anchor).getFullYear(), parseD(cs.anchor).getMonth());
  return html`<div class="cal-toolbar">
    <button class="icon-btn" data-cal="prev" aria-label="prev">${icon('chevL')}</button>
    <button class="icon-btn" data-cal="next" aria-label="next">${icon('chevR')}</button>
    <span class="title">${title}</span>
    <button class="btn btn-sm" data-cal="today">${t('today')}</button>
    <span class="grow"></span>
    ${showFilter && rooms.length > 1 ? html`<select class="input" style="width:auto;max-width:240px;height:36px" data-cal="filter">
      <option value="">${t('allSubjects')}</option>
      ${rooms.map((r) => html`<option value="${r.id}" ${cs.room === r.id ? raw('selected') : ''}>${r.subjectName}${r.courseCode ? ' · ' + r.courseCode : ''}</option>`)}
    </select>` : ''}
    <div class="seg">
      <button class="${cs.mode === 'week' ? 'on' : ''}" data-cal="week">${icon('calendar', 15)} ${t('week')}</button>
      <button class="${cs.mode === 'month' ? 'on' : ''}" data-cal="month">${icon('grid', 15)} ${t('month')}</button>
    </div>
    ${canAdd ? html`<button class="btn btn-sm" data-act="weekly">${icon('calendar', 16)} ${t('makeSchedule')}</button><button class="btn btn-primary btn-sm" data-act="add-session">${icon('plus', 16)} ${t('addSession')}</button>` : ''}
  </div>`;
}

/** Gắn xử lý toolbar; rerender() được gọi sau mỗi thay đổi. */
export function bindCalToolbar(root, cs, rerender) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cal]');
    if (!b || b.tagName === 'SELECT') return;
    const a = b.dataset.cal;
    if (a === 'today') cs.anchor = today();
    if (a === 'week' || a === 'month') cs.mode = a;
    if (a === 'prev' || a === 'next') {
      const s = a === 'prev' ? -1 : 1;
      if (cs.mode === 'week') cs.anchor = addDays(cs.anchor, 7 * s);
      else { const d = parseD(cs.anchor); d.setDate(1); d.setMonth(d.getMonth() + s); cs.anchor = toISO(d); }
    }
    rerender();
  });
  root.addEventListener('change', (e) => { if (e.target.dataset.cal === 'filter') { cs.room = e.target.value; rerender(); } });
}

/** sessions: [{ id, date, start, end, location, room }] */
export function calendarView(cs, sessions) {
  const list = cs.room ? sessions.filter((s) => s.room?.id === cs.room) : sessions;
  return cs.mode === 'week' ? weekView(cs.anchor, list) : monthView(cs.anchor, list);
}

function weekView(anchor, sessions) {
  const mon = startOfWeek(anchor), sun = addDays(mon, 6), td = today();
  const days = [...Array(7)].map((_, i) => addDays(mon, i));
  const inWeek = sessions.filter((s) => s.date >= mon && s.date <= sun);
  let minH = 7, maxH = 18;
  for (const s of inWeek) { minH = Math.min(minH, Math.floor(mins(s.start) / 60)); maxH = Math.max(maxH, Math.ceil(mins(s.end) / 60)); }
  const H = (maxH - minH) * HOUR_PX;
  const dows = t('dow');
  const col = (d) => {
    const evs = inWeek.filter((s) => s.date === d).sort((a, b) => mins(a.start) - mins(b.start));
    // Xếp làn khi các buổi trùng giờ
    const lanes = [];
    for (const e of evs) { let i = lanes.findIndex((end) => end <= mins(e.start)); if (i < 0) { i = lanes.length; lanes.push(0); } lanes[i] = mins(e.end); e._lane = i; }
    const n = Math.max(1, lanes.length);
    return html`<div class="cal-col ${d === td ? 'today' : ''}" style="height:${H}px;background-size:100% ${HOUR_PX}px">
      ${evs.map((e) => {
        const top = ((mins(e.start) - minH * 60) / 60) * HOUR_PX, h = Math.max(30, ((mins(e.end) - mins(e.start)) / 60) * HOUR_PX - 3);
        const w = 100 / n;
        return html`<a href="#" class="ev c-${roomColor(e.room)}" data-act="session" data-room="${e.room.id}" data-id="${e.id}"
          style="top:${top}px;height:${h}px;left:calc(${e._lane * w}% + 3px);right:auto;width:calc(${w}% - 6px)">
          <b>${e.room.subjectName}</b>${e.start} – ${e.end}<br>${placeOf(e)}</a>`;
      })}
    </div>`;
  };
  const agenda = days.map((d, i) => {
    const evs = inWeek.filter((s) => s.date === d).sort((a, b) => mins(a.start) - mins(b.start));
    if (!evs.length) return '';
    return html`<div class="li"><div class="date-box"><b>${t('dowShort')[i]}</b><small>${fmtDM(d)}</small></div>
      <div class="grow">${evs.map((e) => html`<a href="#" class="chip-ev c-${roomColor(e.room)}" style="font-size:12.5px;height:auto;padding:6px 8px;border-radius:8px;background:var(--cb);white-space:normal" data-act="session" data-room="${e.room.id}" data-id="${e.id}">
        ${e.start}–${e.end} · ${e.room.subjectName}${placeOf(e) ? ' · ' + placeOf(e) : ''}</a>`)}</div></div>`;
  });
  const hasAgenda = agenda.some(Boolean);
  return html`<div class="cal-scroll"><div class="cal-week">
      <div class="hd"></div>
      ${days.map((d, i) => html`<div class="hd ${d === td ? 'today' : ''}">${dows[i]}<small>${fmtDM(d)}</small></div>`)}
      <div class="cal-times" style="height:${H}px">${[...Array(maxH - minH)].map((_, i) => i === 0 ? '' : html`<div style="top:${i * HOUR_PX}px">${String(minH + i).padStart(2, '0')}:00</div>`)}</div>
      ${days.map(col)}
    </div></div>
    <div class="agenda card list">${hasAgenda ? agenda : html`<div class="empty">${t('noUpcoming')}</div>`}</div>`;
}

function monthView(anchor, sessions) {
  const d0 = parseD(anchor); d0.setDate(1);
  const month = d0.getMonth();
  const first = startOfWeek(toISO(d0));
  const weeks = Math.ceil((dowIdx(toISO(d0)) + new Date(d0.getFullYear(), month + 1, 0).getDate()) / 7);
  const td = today();
  const cells = [...Array(weeks * 7)].map((_, i) => {
    const d = addDays(first, i), out = parseD(d).getMonth() !== month;
    const evs = sessions.filter((s) => s.date === d).sort((a, b) => mins(a.start) - mins(b.start));
    return html`<div class="day ${out ? 'out' : ''} ${d === td ? 'today' : ''}">
      <span class="n">${parseD(d).getDate()}</span>
      ${evs.map((e) => html`<a href="#" class="chip-ev c-${roomColor(e.room)}" title="${e.start}–${e.end} ${e.room.subjectName}" data-act="session" data-room="${e.room.id}" data-id="${e.id}">${e.start} ${e.room.subjectName}</a>`)}
    </div>`;
  });
  return html`<div class="cal-month">${t('dowShort').map((d) => html`<div class="hd">${d}</div>`)}${cells}</div>`;
}

export function legend(rooms) {
  return html`<div class="legend">${rooms.map((r) => html`<span class="c-${roomColor(r)}"><i></i>${r.subjectName}</span>`)}</div>`;
}
