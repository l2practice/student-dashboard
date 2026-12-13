// Thêm lịch học vào lịch cá nhân: file .ics (Google Calendar, Apple Calendar, Outlook) và link Google Calendar cho từng buổi.
// Giờ trong app là giờ Việt Nam (UTC+7, không đổi giờ mùa hè) → đổi sang UTC cho chắc chắn đúng ở mọi ứng dụng lịch.
import { placeOf, download } from './ui.js';

const pad = (n) => String(n).padStart(2, '0');
/** '2026-12-14' + '18:00' (giờ VN) → '20261214T110000Z' */
export function utcStamp(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = String(time || '00:00').split(':').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d, h - 7, mi));
  return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}T${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}00Z`;
}

const appUrl = (s) => `${location.origin}${location.pathname}#/room/${s.room.id}/overview`;
function details(s) {
  const lect = (s.room.lecturers || []).map((l) => l.name).join(', ');
  return [s.topic && `Nội dung: ${s.topic}`, lect && `Giảng viên: ${lect}`, s.link && `Link học: ${s.link}`, `Learning Dashboard: ${appUrl(s)}`].filter(Boolean).join('\n');
}
const where = (s) => placeOf(s) || (s.mode === 'online' ? (s.link || 'Online') : '');

/** Link mở Google Calendar với buổi học điền sẵn. */
export function googleCalendarUrl(s) {
  const q = new URLSearchParams({
    action: 'TEMPLATE', text: s.room.subjectName, dates: `${utcStamp(s.date, s.start)}/${utcStamp(s.date, s.end)}`,
    details: details(s), location: where(s), ctz: 'Asia/Ho_Chi_Minh',
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

// RFC 5545: thoát ký tự đặc biệt và gập dòng dài (75 byte).
const esc = (v) => String(v || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = '', len = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/** Nội dung file .ics cho danh sách buổi học. */
export function buildIcs(sessions, calName = 'Lịch học') {
  const n = new Date();
  const now = `${n.getUTCFullYear()}${pad(n.getUTCMonth() + 1)}${pad(n.getUTCDate())}T${pad(n.getUTCHours())}${pad(n.getUTCMinutes())}00Z`;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DNU//Learning Dashboard//VI', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(calName)}`, 'X-WR-TIMEZONE:Asia/Ho_Chi_Minh'];
  for (const s of sessions) {
    lines.push('BEGIN:VEVENT', `UID:${s.room.id}-${s.id}@learning-dashboard`, `DTSTAMP:${now}`,
      `DTSTART:${utcStamp(s.date, s.start)}`, `DTEND:${utcStamp(s.date, s.end)}`,
      `SUMMARY:${esc(s.room.subjectName)}`, `DESCRIPTION:${esc(details(s))}`);
    if (where(s)) lines.push(`LOCATION:${esc(where(s))}`);
    lines.push(`URL:${appUrl(s)}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

export function downloadIcs(sessions, filename, calName) {
  download(new Blob([buildIcs(sessions, calName)], { type: 'text/calendar;charset=utf-8' }), filename);
}
