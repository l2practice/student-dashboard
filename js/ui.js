// Tiện ích giao diện: template an toàn (tự escape), icon, modal, toast, ngày giờ.
import { t, lang } from './i18n.js';

// ---------- HTML an toàn ----------
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s ?? ''));
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v) => v == null || v === false ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(fmt).join('') : esc(v);
/** Mọi giá trị chèn vào đều được escape, trừ khi bọc bằng raw() hoặc là kết quả html`` khác. */
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s + (i < vals.length ? fmt(vals[i]) : ''); });
  return new Raw(out);
}
/** Văn bản nhiều dòng → <p>, tự nhận diện đường link. */
export function richText(text) {
  return raw(String(text || '').split(/\n{2,}/).map((p) =>
    '<p>' + esc(p).replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>') + '</p>').join(''));
}

// ---------- Icon (nét kiểu Lucide) ----------
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  book: 'M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z',
  calendar: 'M8 2v4 M16 2v4 M3 10h18 M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0',
  message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  folder: 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0 M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
  user: 'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2 M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0',
  key: 'm15.5 7.5 2.3 2.3a1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 0 0 0-1.4L19 4 M21 2l-9.6 9.6 M2 15.5a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0',
  sliders: 'M4 21v-7 M4 10V3 M12 21v-9 M12 8V3 M20 21v-5 M20 12V3 M1 14h6 M9 8h6 M17 16h6',
  layers: 'M12 2 2 7l10 5 10-5z M2 17l10 5 10-5 M2 12l10 5 10-5',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z',
  upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M17 8l-5-5-5 5 M12 3v12',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3',
  plus: 'M12 5v14 M5 12h14',
  search: 'M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0 M21 21l-4.35-4.35',
  chevL: 'M15 18l-6-6 6-6', chevR: 'M9 18l6-6-6-6', chevD: 'M6 9l6 6 6-6',
  arrowR: 'M5 12h14 M12 5l7 7-7 7', arrowL: 'M19 12H5 M12 19l-7-7 7-7',
  x: 'M18 6 6 18 M6 6l12 12', check: 'M20 6 9 17l-5-5',
  edit: 'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z',
  trash: 'M3 6h18 M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6 M10 11v6 M14 11v6 M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2',
  megaphone: 'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z M15 9a3 3 0 0 1 0 6 M18 6a7 7 0 0 1 0 12',
  mail: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M22 6l-10 7L2 6',
  clock: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0 M12 6v6l4 2',
  pin: 'M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12z M9 10a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  monitor: 'M3 4h18v12H3z M8 20h8 M12 16v4',
  cap: 'M22 10 12 5 2 10l10 5 10-5z M6 12v5c3 2 9 2 12 0v-5 M22 10v6',
  menu: 'M3 6h18 M3 12h18 M3 18h18',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  send: 'M22 2 11 13 M22 2l-7 20-4-9-9-4z',
  eye: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0',
  flag: 'M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z M4 22v-7',
  database: 'M12 2c5 0 9 1.3 9 3s-4 3-9 3-9-1.3-9-3 4-3 9-3z M21 12c0 1.7-4 3-9 3s-9-1.3-9-3 M3 5v14c0 1.7 4 3 9 3s9-1.3 9-3V5',
  help: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0 M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3 M12 17h.01',
  lock: 'M5 11h14v10H5z M7 11V7a5 5 0 0 1 10 0v4',
  refresh: 'M23 4v6h-6 M1 20v-6h6 M3.5 9a9 9 0 0 1 14.85-3.36L23 10 M1 14l4.64 4.36A9 9 0 0 0 20.49 15',
  alert: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0 M12 8v4 M12 16h.01',
  sheet: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h8 M12 11v8',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2 M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z',
  dots: 'M5 12h.01 M12 12h.01 M19 12h.01',
  copy: 'M9 9h11v11H9z M5 15H4V4h11v1',
  share: 'M15 5a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M3 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M15 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M8.59 13.51l6.83 3.98 M15.41 6.51l-6.82 3.98',
};
export function icon(name, size = 18, cls = '') {
  return raw(`<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[name] || P.file}"/></svg>`);
}

// Màu theo môn học (giống mockup: cam, vàng, xanh lá, tím, xanh dương…)
export const PALETTE = ['orange', 'amber', 'green', 'purple', 'blue', 'teal', 'pink'];
export const roomColor = (room) => room?.color || PALETTE[Math.abs(hash(room?.id || '')) % PALETTE.length];
function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }

export function initials(name = '') {
  const parts = name.trim().split(/\s+/);
  return ((parts.length > 1 ? parts[parts.length - 2][0] : '') + (parts[parts.length - 1]?.[0] || '')).toUpperCase() || '?';
}
export const avatar = (name, cls = '') => html`<span class="avatar ${cls}">${initials(name)}</span>`;

// ---------- Ngày giờ (chuỗi 'YYYY-MM-DD' theo giờ địa phương) ----------
const pad = (n) => String(n).padStart(2, '0');
export const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => toISO(new Date());
export const parseD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseD(s); d.setDate(d.getDate() + n); return toISO(d); };
export const dowIdx = (s) => (parseD(s).getDay() + 6) % 7; // 0 = Thứ Hai
export const startOfWeek = (s) => addDays(s, -dowIdx(s));
export const fmtD = (s) => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${d}/${m}/${y}`; };
/** SV nhập từ danh sách không có email được gán địa chỉ thay thế MSSV@noemail.invalid (không nhận thư được). */
export const NO_EMAIL_DOMAIN = 'noemail.invalid';
export const hasRealEmail = (e) => !!e && !String(e).toLowerCase().endsWith('@' + NO_EMAIL_DOMAIN);
/** Email để hiển thị: '' với địa chỉ thay thế. */
export const shownEmail = (e) => (hasRealEmail(e) ? e : '');
/** Tên GV kèm danh xưng theo giới tính (Thầy/Cô) nếu có. */
export const lecturerName = (l) => [l?.gender === 'Nữ' ? t('honorF') : l?.gender === 'Nam' ? t('honorM') : '', l?.name].filter(Boolean).join(' ');
export const fmtDM = (s) => { const [, m, d] = s.split('-'); return `${d}/${m}`; };
export function fmtDT(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function relTime(ms) {
  if (!ms) return '';
  const diff = (Date.now() - ms) / 1000;
  const vi = lang === 'vi';
  if (diff < 60) return vi ? 'Vừa xong' : 'Just now';
  if (diff < 3600) return vi ? `${Math.floor(diff / 60)} phút trước` : `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return vi ? `${Math.floor(diff / 3600)} giờ trước` : `${Math.floor(diff / 3600)} h ago`;
  if (diff < 86400 * 7) return vi ? `${Math.floor(diff / 86400)} ngày trước` : `${Math.floor(diff / 86400)} days ago`;
  return fmtDT(ms).split(',')[0];
}
/** Cơ sở – phòng của một buổi học (buổi cũ chỉ có location). */
export const placeOf = (s) => [s?.campus, s?.location].filter(Boolean).join(' – ');
export const fmtSize = (b) => !b ? '—' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`;

// ---------- Toast ----------
export function toast(msg, kind = 'ok') {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.append(box); }
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  el.textContent = msg;
  box.append(el);
  setTimeout(() => el.classList.add('out'), 3800);
  setTimeout(() => el.remove(), 4300);
}
export function showError(e) { console.error(e); toast(e?.userMessage || e?.message || t('error'), 'err'); }

// ---------- Modal ----------
/**
 * openModal({ title, body, wide, submitLabel, danger, onSubmit(form) }) → Promise<boolean>
 * onSubmit nhận <form>; trả về false để giữ modal mở. Ném lỗi → toast lỗi, giữ modal.
 */
export function openModal({ title, body, wide = false, submitLabel, danger = false, onSubmit, onMount, hideFooter = false, iconName }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-back';
    wrap.innerHTML = String(html`
      <form class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" novalidate>
        <div class="modal-head">
          ${iconName ? html`<span class="modal-icon ${danger ? 'danger' : ''}">${icon(iconName, 22)}</span>` : ''}
          <h3>${title}</h3>
          <button type="button" class="icon-btn" data-close aria-label="${t('close')}">${icon('x')}</button>
        </div>
        <div class="modal-body">${body}</div>
        ${hideFooter ? '' : html`<div class="modal-foot">
          <button type="button" class="btn" data-close>${t('cancel')}</button>
          ${onSubmit ? html`<button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${submitLabel || t('save')}</button>` : ''}
        </div>`}
      </form>`);
    document.body.append(wrap);
    const form = wrap.querySelector('form');
    const close = (v) => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(false); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(false); });
    wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => close(false)));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!onSubmit) return close(true);
      const missing = [...form.querySelectorAll('[required]')].find((i) => !String(i.value).trim());
      if (missing) { missing.focus(); missing.classList.add('invalid'); toast(t('required') + ': ' + (missing.dataset.label || missing.name), 'err'); return; }
      const btn = form.querySelector('[type=submit]');
      btn.disabled = true;
      try { const r = await onSubmit(form); if (r !== false) close(true); }
      catch (err) { showError(err); }
      finally { btn.disabled = false; }
    });
    onMount?.(form, close);
    setTimeout(() => form.querySelector('input:not([type=hidden]):not([type=checkbox]),textarea,select')?.focus(), 30);
  });
}
export function confirmBox(message, { title = t('areYouSure'), okLabel = t('confirm'), danger = true, iconName = 'alert' } = {}) {
  return openModal({ title, body: html`<p class="muted">${message}</p>`, submitLabel: okLabel, danger, iconName, onSubmit: () => true });
}
/**
 * Chạy fn(item) cho từng phần tử (song song tối đa `concurrency`), hiện thanh tiến độ "label n/N (x%)" ở chân modal.
 * Trong lúc chạy khóa các nút đóng. Lỗi ở một phần tử không dừng phần còn lại; trả về danh sách lỗi [{ item, error }].
 */
export async function runWithProgress(form, items, fn, { label = '', concurrency = 6 } = {}) {
  const foot = form.querySelector('.modal-foot') || form;
  const box = document.createElement('div');
  box.className = 'progress-line';
  box.innerHTML = '<span class="pbar"><i></i></span><span class="ptext small"></span>';
  foot.prepend(box);
  const closers = [...form.closest('.modal-back')?.querySelectorAll('[data-close]') || []];
  closers.forEach((b) => { b.disabled = true; });
  let done = 0;
  const errors = [];
  const paint = () => {
    const pct = items.length ? Math.round((done / items.length) * 100) : 100;
    box.querySelector('i').style.width = pct + '%';
    box.querySelector('.ptext').textContent = `${label} ${done}/${items.length} (${pct}%)`;
  };
  paint();
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      try { await fn(item); } catch (error) { errors.push({ item, error }); }
      done++; paint();
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker)); }
  finally { closers.forEach((b) => { b.disabled = false; }); }
  return errors;
}
export const formData = (form) => Object.fromEntries(new FormData(form).entries());

// ---------- Sự kiện ủy quyền ----------
export function on(root, type, selector, fn) {
  root.addEventListener(type, (e) => {
    const el = e.target.closest(selector);
    if (el && root.contains(el)) fn(e, el);
  });
}

export const statusPill = (st) => html`<span class="pill pill-${st}">${t('st_' + st)}</span>`;
export const empty = (msg = t('none'), ic = 'inbox') => html`<div class="empty">${icon(ic, 28)}<span>${msg}</span></div>`;
export function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
