// Danh mục học phần theo khối kiến thức + sắp xếp (trang chủ SV, trang Môn học).
// Phòng (môn) có thể mang: block ("KHỐI 1: KIẾN THỨC CHUNG (13 TC)"), group (nhóm trong khối, vd. "Tự chọn (chọn 1/4 môn, 2 TC)"),
// credits (số tín chỉ), hours (số tiết), subjectCode.
import { html, raw, addDays } from '../ui.js';
import { lang } from '../i18n.js';

const L = (vi, en) => (lang === 'vi' ? vi : en);
const KEY = 'subjSort';
export const SORTS = ['block', 'semester', 'code', 'name', 'credits', 'hours'];
const sortLabel = (k) => ({
  block: L('Khối kiến thức', 'Knowledge block'), semester: L('Học kỳ', 'Semester'), code: L('Mã học phần', 'Course code'), name: L('Tên môn', 'Subject name'),
  credits: L('Số tín chỉ', 'Credits'), hours: L('Số tiết', 'Periods'),
})[k];

export const getSort = () => { const s = localStorage.getItem(KEY); return SORTS.includes(s) ? s : 'block'; };
export const setSort = (s) => localStorage.setItem(KEY, SORTS.includes(s) ? s : 'block');

const coll = (a, b) => String(a || '').localeCompare(String(b || ''), 'vi', { numeric: true, sensitivity: 'base' });
const byCode = (a, b) => coll(a.subjectCode || '￿', b.subjectCode || '￿') || coll(a.subjectName, b.subjectName);
const CMP = {
  code: byCode,
  name: (a, b) => coll(a.subjectName, b.subjectName) || byCode(a, b),
  credits: (a, b) => (Number(b.credits) || 0) - (Number(a.credits) || 0) || byCode(a, b),
  hours: (a, b) => (Number(b.hours) || 0) - (Number(a.hours) || 0) || byCode(a, b),
};

/**
 * → [{ block, groups: [{ group, rooms }] }]. Sắp theo khối (KHỐI 1, 2… theo số), trong khối: học phần chính trước,
 * các nhóm (tự chọn…) sau; môn chưa xếp khối để cuối. sort ≠ 'block' → một nhóm duy nhất, sắp theo tiêu chí đó.
 */
/** "1" → "Học kỳ 1"; nhãn khác giữ nguyên. */
export const semesterLabel = (v) => { const s = String(v || '').trim(); return /^\d+$/.test(s) ? `${L('Học kỳ', 'Semester')} ${s}` : s; };

export function arrange(rooms, sort = 'block') {
  if (sort === 'semester') {
    const by = new Map();
    for (const r of rooms) { const k = semesterLabel(r.semester); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    return [...by.keys()].sort((a, b) => (!a) - (!b) || coll(a, b))
      .map((k) => ({ block: k, empty: L('Chưa xếp học kỳ', 'No semester'), groups: [{ group: '', rooms: by.get(k).sort(byCode) }] }));
  }
  if (sort !== 'block') return [{ block: '', groups: [{ group: '', rooms: [...rooms].sort(CMP[sort] || byCode) }] }];
  const blocks = new Map();
  for (const r of rooms) {
    const b = (r.block || '').trim(), g = (r.group || '').trim();
    if (!blocks.has(b)) blocks.set(b, new Map());
    const gs = blocks.get(b);
    if (!gs.has(g)) gs.set(g, []);
    gs.get(g).push(r);
  }
  const keys = [...blocks.keys()].sort((a, b) => (!a) - (!b) || coll(a, b));
  return keys.map((b) => ({
    block: b,
    groups: [...blocks.get(b).entries()].sort(([a], [c]) => (!!a) - (!!c) || coll(a, c)).map(([group, rs]) => ({ group, rooms: rs.sort(byCode) })),
  }));
}

export const sortSelect = (sort) => html`<label class="sort-pick small"><span class="muted">${L('Sắp xếp', 'Sort')}</span>
  <select class="input input-sm" data-subj-sort>${SORTS.map((k) => html`<option value="${k}" ${k === sort ? raw('selected') : ''}>${sortLabel(k)}</option>`)}</select></label>`;

/** Hiển thị danh mục: item(room) → html của một môn; wrap(items) → khung chứa các môn (lưới hoặc danh sách). */
export function curriculumView(rooms, sort, item, wrap) {
  const parts = arrange(rooms, sort);
  const titled = parts.some((p) => p.block);
  return html`${parts.map((p) => html`<section class="curr-block">
    ${titled ? html`<h3 class="curr-title">${p.block || p.empty || L('Chưa xếp khối', 'Unassigned')}</h3>` : ''}
    ${p.groups.map((g) => html`${g.group ? html`<h4 class="curr-group">${g.group}</h4>` : ''}${wrap(g.rooms.map(item))}`)}
  </section>`)}`; // một khối html (String() của mảng sẽ chèn dấu phẩy)
}

/** Dòng phụ dưới tên môn: mã · số tiết · số tín chỉ. */
export const subjectMeta = (r) => [r.subjectCode, r.semester ? semesterLabel(r.semester) : '', r.hours ? `${r.hours} ${L('tiết', 'periods')}` : '', r.credits ? `${r.credits} TC` : ''].filter(Boolean).join(' · ');

/** Đổi tiêu chí: lưu lại rồi vẽ lại. */
export function bindSort(view, redraw) {
  view.addEventListener('change', (e) => { if (e.target.matches('[data-subj-sort]')) { setSort(e.target.value); redraw(); } });
}

/**
 * Môn đang học: có buổi học trong khoảng [buổi đầu − 7 ngày, buổi cuối] chứa hôm nay.
 * sessions: [{ room: { id }, date: 'YYYY-MM-DD' }]
 */
export function currentRooms(rooms, sessions, todayStr) {
  const span = new Map();
  for (const s of sessions) {
    const id = s.room?.id; if (!id) continue;
    const x = span.get(id) || { a: s.date, b: s.date };
    if (s.date < x.a) x.a = s.date; if (s.date > x.b) x.b = s.date;
    span.set(id, x);
  }
  const soon = addDays(todayStr, 7);
  return rooms.filter((r) => { const x = span.get(r.id); return x && x.a <= soon && x.b >= todayStr; }).sort(byCode);
}
