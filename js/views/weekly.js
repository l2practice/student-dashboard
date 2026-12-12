// Lịch học theo tuần: nhiều buổi/tuần (thứ, giờ, cơ sở, phòng) + ngày bắt đầu + số tuần → sinh các buổi học.
// Dùng khi admin tạo môn (admin.js) và trong tab Lịch học của môn (room.js).
import { api } from '../data/index.js';
import { ctx, invalidateFeeds, bySession } from '../ctx.js';
import { t, lang } from '../i18n.js';
import { html, raw, icon, openModal, formData, toast, fmtD, today, addDays, dowIdx } from '../ui.js';

export const MAX_SLOTS = 10, MAX_WEEKS = 52, PERIOD_MIN = 50;
const mins = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
/** Số tiết của một buổi (1 tiết = 50 phút). */
export const periodsOf = (s) => Math.max(0, Math.round((mins(s.end) - mins(s.start)) / PERIOD_MIN));

/** Các buổi học sinh ra từ lịch tuần, sắp theo thời gian, đánh số "Buổi n". */
export function planSessions({ slots, startDate, weeks }, room) {
  if (!startDate || !slots.length) return [];
  const d0 = dowIdx(startDate), out = [];
  for (let w = 0; w < weeks; w++) {
    for (const s of slots) {
      out.push({
        date: addDays(startDate, ((s.dow - d0 + 7) % 7) + 7 * w), start: s.start, end: s.end,
        mode: room?.format === 'online' ? 'online' : 'onsite', campus: s.campus, location: s.room, link: '',
      });
    }
  }
  out.sort(bySession);
  return out.map((s, i) => ({ ...s, topic: `${lang === 'vi' ? 'Buổi' : 'Session'} ${i + 1}` }));
}

// ---------- Trình soạn các buổi trong tuần ----------
function slotRow(s) {
  return html`<div class="slot-row" data-slot>
    <label class="field"><span>${t('weekday')}</span><select data-k="dow">${t('dow').map((d, i) => html`<option value="${i}" ${s.dow === i ? raw('selected') : ''}>${d}</option>`)}</select></label>
    <label class="field"><span>${t('from')}</span><input type="time" data-k="start" required data-label="${t('from')}" value="${s.start}"></label>
    <label class="field"><span>${t('to')}</span><input type="time" data-k="end" required data-label="${t('to')}" value="${s.end}"></label>
    <label class="field"><span>${t('campus')}</span><input data-k="campus" list="campus-list" value="${s.campus || ''}" placeholder="${lang === 'vi' ? 'VD: Cơ sở 1' : 'e.g. Campus 1'}"></label>
    <label class="field"><span>${t('room')}</span><input data-k="room" value="${s.room || ''}" placeholder="${lang === 'vi' ? 'VD: P.201' : 'e.g. R.201'}"></label>
    <button type="button" class="icon-btn danger" data-x="rm-slot" aria-label="${t('delete')}">${icon('trash', 16)}</button>
  </div>`;
}
const knownCampuses = () => [...new Set(ctx.rooms.flatMap((r) => (r.weeklySlots || []).map((s) => s.campus)).filter(Boolean))];

/** Khối nhập lịch tuần để chèn vào form. v: { slots, startDate, weeks } */
export function weeklyFields(v = {}) {
  const slots = v.slots?.length ? v.slots : [];
  return html`<div class="weekly">
    <div class="form-grid">
      <label class="field"><span>${t('startDate')}</span><input type="date" name="wStart" value="${v.startDate || ''}"></label>
      <label class="field"><span>${t('weeksCount')}</span><input type="number" name="wWeeks" min="1" max="${MAX_WEEKS}" value="${v.weeks || 4}"></label>
    </div>
    <div data-slots>${slots.map(slotRow)}</div>
    <button type="button" class="btn btn-sm" data-x="add-slot">${icon('plus', 15)} ${t('addSlot')}</button>
    <div class="hint" data-preview></div>
    <datalist id="campus-list">${knownCampuses().map((c) => html`<option value="${c}">`)}</datalist>
  </div>`;
}

export function readWeekly(f) {
  const slots = [...f.querySelectorAll('[data-slot]')].map((row) => {
    const g = (k) => row.querySelector(`[data-k=${k}]`).value.trim();
    return { dow: Number(g('dow')), start: g('start'), end: g('end'), campus: g('campus'), room: g('room') };
  });
  return { slots, startDate: f.wStart.value, weeks: Math.min(MAX_WEEKS, Math.max(1, Number(f.wWeeks.value) || 1)) };
}
export const weeklyError = (w) => (w.slots.some((s) => !s.start || !s.end || s.end <= s.start) ? t('slotTimeErr') : '');

/** Gắn sự kiện thêm/xóa dòng và cập nhật dòng xem trước. */
export function bindWeekly(f, room) {
  const box = f.querySelector('[data-slots]');
  const preview = () => {
    const w = readWeekly(f), list = planSessions(w, room);
    f.querySelector('[data-preview]').textContent = !w.slots.length ? t('noSlots')
      : weeklyError(w) || (!w.startDate ? '' : t('previewSessions', { n: list.length, p: list.reduce((a, s) => a + periodsOf(s), 0), a: fmtD(list[0].date), b: fmtD(list[list.length - 1].date) }));
    f.querySelector('[data-x=add-slot]').disabled = w.slots.length >= MAX_SLOTS;
  };
  f.addEventListener('click', (e) => {
    if (e.target.closest('[data-x=add-slot]')) {
      const rows = readWeekly(f).slots, last = rows[rows.length - 1];
      const next = last ? { ...last, dow: (last.dow + 1) % 7 } : { dow: 0, start: '18:00', end: '21:00', campus: '', room: room?.location || '' };
      box.insertAdjacentHTML('beforeend', String(slotRow(next)));
      preview();
    }
    const rm = e.target.closest('[data-x=rm-slot]');
    if (rm) { rm.closest('[data-slot]').remove(); preview(); }
  });
  f.addEventListener('input', preview);
  f.addEventListener('change', preview);
  preview();
}

/** Lưu lịch tuần vào môn và tạo các buổi học. replaceFrom: xóa các buổi từ ngày này trở đi trước khi tạo. */
export async function applyWeekly(room, w, { replace = false } = {}) {
  const list = planSessions(w, room);
  if (replace) {
    const old = await api.listItems(room.id, 'sessions');
    const from = w.startDate > today() ? w.startDate : today();
    await Promise.all(old.filter((s) => s.date >= from).map((s) => api.deleteItem(room.id, 'sessions', s.id)));
  }
  await api.updateRoomInfo(room.id, { weeklySlots: w.slots, startDate: w.startDate, weeks: w.weeks });
  Object.assign(room, { weeklySlots: w.slots, startDate: w.startDate, weeks: w.weeks });
  await api.addItems(room.id, 'sessions', list);
  invalidateFeeds();
  return list.length;
}

/** Hộp thoại "Tạo lịch theo tuần" trong tab Lịch học. */
export function weeklyScheduleForm(room, done) {
  const v = { slots: room.weeklySlots || [], startDate: room.startDate || today(), weeks: room.weeks || 4 };
  if (!v.slots.length) v.slots = [{ dow: dowIdx(v.startDate), start: '18:00', end: '21:00', campus: '', room: room.location || '' }];
  return openModal({
    title: t('weeklyPlan'), wide: true, iconName: 'calendar', submitLabel: t('create'),
    body: html`<p class="muted" style="margin-top:0">${t('weeklyPlanSub')}</p>${weeklyFields(v)}
      <label class="check mt"><input type="checkbox" name="replace"> ${t('replaceFuture')}</label>`,
    onMount: (f) => bindWeekly(f, room),
    onSubmit: async (f) => {
      const w = readWeekly(f), err = !w.slots.length ? t('noSlots') : !w.startDate ? `${t('startDate')}: ${t('required')}` : weeklyError(w);
      if (err) { toast(err, 'err'); return false; }
      const n = await applyWeekly(room, w, { replace: !!formData(f).replace });
      toast(t('sessionsCreated', { n })); done?.();
    },
  });
}
