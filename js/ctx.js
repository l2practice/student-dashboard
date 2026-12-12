// Ngữ cảnh dữ liệu của người dùng đang đăng nhập: các khóa và phòng (khóa × môn) được phép thấy.
import { api } from './data/index.js';
import { state } from './state.js';

export const ctx = { courses: [], rooms: [], courseById: {}, roomById: {}, loaded: false };
const feeds = new Map();

export async function loadCtx(force = false) {
  if (ctx.loaded && !force) return ctx;
  const p = state.profile;
  const [courses, rooms] = await Promise.all([
    api.listCourses(),
    p.role === 'admin' ? api.listRooms()
      : p.role === 'lecturer' ? api.listRooms({ lecturer: p.email })
      : api.listRooms({ student: p.email, courseIds: p.courseIds || [] }),
  ]);
  // SV được GV thêm riêng vào môn của khóa khác không đọc được hồ sơ khóa đó → dùng thông tin tối thiểu từ môn.
  const known = new Set(courses.map((c) => c.id));
  for (const r of rooms) {
    if (known.has(r.courseId)) continue;
    known.add(r.courseId);
    courses.push({ id: r.courseId, code: r.courseCode, name: r.courseCode || '', status: 'active', partial: true });
  }
  ctx.courses = courses.sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
  ctx.courseById = Object.fromEntries(courses.map((c) => [c.id, c]));
  ctx.rooms = rooms.sort((a, b) => (a.subjectName || '').localeCompare(b.subjectName || '', 'vi'));
  ctx.roomById = Object.fromEntries(rooms.map((r) => [r.id, r]));
  ctx.loaded = true;
  return ctx;
}
export function invalidate() { ctx.loaded = false; feeds.clear(); }
export const invalidateFeeds = () => feeds.clear();

/** Gom một loại nội dung (announcements|sessions|materials|questions) từ nhiều phòng, kèm room. */
export async function feed(kind, rooms = ctx.rooms) {
  const key = kind + ':' + rooms.map((r) => r.id).join(',');
  if (!feeds.has(key)) {
    feeds.set(key, Promise.all(rooms.map(async (r) => (await api.listItems(r.id, kind)).map((x) => ({ ...x, room: r }))))
      .then((arr) => arr.flat())
      .catch((e) => { feeds.delete(key); throw e; }));
  }
  return feeds.get(key);
}
/** Phòng thuộc các khóa chưa kết thúc (dùng cho dashboard). */
export const liveRooms = () => ctx.rooms.filter((r) => ctx.courseById[r.courseId]?.status !== 'ended');
export const byNewest = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);
export const bySession = (a, b) => (a.date + a.start).localeCompare(b.date + b.start);
