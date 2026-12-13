// Lớp dữ liệu demo: cùng giao diện hàm với firebase.js, lưu trong localStorage.
// Dùng để xem thử khi chưa cấu hình Firebase. KHÔNG có bảo mật — chỉ để trình diễn.
import { state } from '../state.js';
import { today, addDays, startOfWeek } from '../ui.js';
import { EXTRA_FIELDS } from '../excel.js';

const KEY = 'dnu-demo-v1';
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { return seed(); } }
const persist = () => localStorage.setItem(KEY, JSON.stringify(db));
const uid = () => Math.random().toString(36).slice(2, 10);
const clone = (x) => JSON.parse(JSON.stringify(x));
const lower = (e) => String(e || '').trim().toLowerCase();
const wait = (v) => new Promise((r) => setTimeout(() => r(clone(v)), 60));
export function resetDemo() { localStorage.removeItem(KEY); db = seed(); persist(); }

// ---------------- Auth ----------------
let authCb = null;
export function initAuth(onChange) {
  authCb = onChange;
  const e = localStorage.getItem('dnu-demo-user');
  onChange(e ? demoUser(e) : null);
}
const demoUser = (email) => ({ email, name: db.users[email]?.name || email, photo: '', verified: true, providers: ['password'], signInProvider: 'password' });
export function demoLogin(email) {
  localStorage.setItem('dnu-demo-user', email);
  authCb(demoUser(email));
}
export const signInGoogle = async () => { throw new Error('Demo mode'); };
export const signInPassword = signInGoogle;
export const resetPassword = signInGoogle;
export async function changePassword() { if (state.profile) state.profile.mustChangePassword = false; }
export async function signOut() { localStorage.removeItem('dnu-demo-user'); authCb(null); }
export const idToken = async () => 'demo';

// ---------------- Users ----------------
export const getUser = (email) => wait(db.users[lower(email)] ? { id: lower(email), ...db.users[lower(email)] } : null);
export const listUsers = ({ role } = {}) => wait(Object.entries(db.users).filter(([, u]) => !role || u.role === role).map(([id, u]) => ({ id, ...u })));
export async function saveUser(email, data) { const id = lower(email); db.users[id] = { ...(db.users[id] || {}), ...data, email: id }; persist(); }
export async function deleteUser(email) { delete db.users[lower(email)]; persist(); }

// ---------------- Courses ----------------
export function listCourses() {
  const p = state.profile;
  let list = Object.entries(db.courses).map(([id, c]) => ({ id, ...c }));
  if (p.role === 'lecturer') list = list.filter((c) => (c.lecturerEmails || []).includes(p.email));
  if (p.role === 'student') list = list.filter((c) => (p.courseIds || []).includes(c.id));
  return wait(list);
}
export const getCourse = (id) => wait(db.courses[id] ? { id, ...db.courses[id] } : null);
export async function saveCourse(id, data) {
  if (id) db.courses[id] = { ...db.courses[id], ...data };
  else { id = uid(); db.courses[id] = { lecturerEmails: [], studentCount: 0, readOnly: true, ...data, createdAt: Date.now() }; db.students[id] = {}; }
  persist(); return id;
}

// ---------------- Students of a course ----------------
export const listCourseStudents = (courseId) => wait(Object.entries(db.students[courseId] || {}).map(([id, s]) => ({ id, ...s })));
export async function importStudents(courseId, rows) {
  db.students[courseId] ||= {};
  for (const r of rows) {
    const email = lower(r.email);
    const base = { studentId: r.studentId, name: r.name, email, className: r.className || '', dob: r.dob || '', phone: r.phone || '' }
    for (const f of EXTRA_FIELDS) if (r[f]) base[f] = r[f]; // cột trống không xóa thông tin đã có
    const u = db.users[email] || { courseIds: [] };
    db.users[email] = { ...u, ...base, role: 'student', courseIds: [...new Set([...(u.courseIds || []), courseId])] };
    db.students[courseId][email] = { ...base, importedAt: Date.now() };
  }
  db.courses[courseId].studentCount = Object.keys(db.students[courseId]).length;
  persist(); return rows.length;
}
export async function removeStudent(courseId, email) {
  delete db.students[courseId][email];
  if (db.users[email]) db.users[email].courseIds = (db.users[email].courseIds || []).filter((c) => c !== courseId);
  db.courses[courseId].studentCount = Object.keys(db.students[courseId]).length;
  persist();
}
export async function deleteStudent(email) {
  email = lower(email);
  for (const c of db.users[email]?.courseIds || []) {
    if (!db.students[c]?.[email]) continue;
    delete db.students[c][email];
    db.courses[c].studentCount = Object.keys(db.students[c]).length;
  }
  for (const [id, r] of Object.entries(db.rooms)) {
    if (db.roster?.[id]) delete db.roster[id][email];
    r.extraStudentEmails = (r.extraStudentEmails || []).filter((e) => e !== email);
    r.removedStudentEmails = (r.removedStudentEmails || []).filter((e) => e !== email);
  }
  delete db.users[email];
  persist();
}

export async function updateStudent(email, courseIds, patch) {
  Object.assign(db.users[email], patch);
  for (const c of courseIds) if (db.students[c]?.[email]) Object.assign(db.students[c][email], patch);
  persist();
}

// ---------------- Rooms ----------------
export function listRooms(opts = {}) {
  let list = Object.entries(db.rooms).map(([id, r]) => ({ id, ...r }));
  if (opts.courseId) list = list.filter((r) => r.courseId === opts.courseId);
  if (opts.lecturer) list = list.filter((r) => (r.lecturerEmails || []).includes(lower(opts.lecturer)));
  if (opts.student) {
    const me = lower(opts.student);
    list = list.filter((r) => (r.extraStudentEmails || []).includes(me)
      || ((opts.courseIds || []).includes(r.courseId) && !(r.removedStudentEmails || []).includes(me)));
  } else if (opts.courseIds) list = list.filter((r) => opts.courseIds.includes(r.courseId));
  return wait(list);
}
export const getRoom = (id) => wait(db.rooms[id] ? { id, ...db.rooms[id] } : null);
export async function saveRoom(id, data) {
  if (data.lecturers) data.lecturerEmails = data.lecturers.map((l) => lower(l.email));
  if (id) db.rooms[id] = { ...db.rooms[id], ...data };
  else { id = uid(); db.rooms[id] = { lecturers: [], lecturerEmails: [], ...data, createdAt: Date.now() }; db.items[id] = {}; }
  syncCourseLecturers(db.rooms[id].courseId); persist(); return id;
}
export async function deleteRoom(id) { const c = db.rooms[id]?.courseId; delete db.rooms[id]; delete db.items[id]; if (c) syncCourseLecturers(c); persist(); }
function syncCourseLecturers(courseId) {
  db.courses[courseId].lecturerEmails = [...new Set(Object.values(db.rooms).filter((r) => r.courseId === courseId).flatMap((r) => r.lecturerEmails || []))];
}
export async function updateRoomInfo(id, data) { db.rooms[id] = { ...db.rooms[id], ...data }; persist(); }

// ---------------- Danh sách SV riêng của môn ----------------
const roster = (roomId) => ((db.roster ||= {})[roomId] ||= {});
export const listRoomRoster = (roomId) => wait(Object.entries(roster(roomId)).map(([id, s]) => ({ id, ...s })));
export async function addRoomStudent(room, s, { inCourse }) {
  const email = lower(s.email), r = db.rooms[room.id];
  r.removedStudentEmails = (r.removedStudentEmails || []).filter((e) => e !== email);
  if (!inCourse) {
    const base = { email, name: s.name, studentId: s.studentId, className: s.className || '' };
    db.users[email] ||= { ...base, role: 'student', courseIds: [], createdBy: state.profile.email };
    roster(room.id)[email] = { ...base, addedBy: state.profile.email, addedAt: Date.now() };
    r.extraStudentEmails = [...new Set([...(r.extraStudentEmails || []), email])];
  }
  Object.assign(room, { removedStudentEmails: r.removedStudentEmails, extraStudentEmails: r.extraStudentEmails });
  persist();
}
export async function removeRoomStudent(room, email, { extra }) {
  const r = db.rooms[room.id];
  if (extra) { delete roster(room.id)[email]; r.extraStudentEmails = (r.extraStudentEmails || []).filter((e) => e !== email); }
  else r.removedStudentEmails = [...new Set([...(r.removedStudentEmails || []), email])];
  Object.assign(room, { removedStudentEmails: r.removedStudentEmails, extraStudentEmails: r.extraStudentEmails });
  persist();
}

// ---------------- Items ----------------
const bucket = (roomId, kind) => ((db.items[roomId] ||= {})[kind] ||= {});
export const listItems = (roomId, kind) => wait(Object.entries(bucket(roomId, kind)).map(([id, x]) => ({ id, ...x })));
export async function addItem(roomId, kind, data) {
  const p = state.profile, id = uid();
  bucket(roomId, kind)[id] = { ...data, roomId, authorEmail: p.email, authorName: p.name, createdAt: Date.now() };
  persist(); return id;
}
export async function addItems(roomId, kind, list) { for (const d of list) await addItem(roomId, kind, d); return list.length; }
export async function updateItem(roomId, kind, id, data) { Object.assign(bucket(roomId, kind)[id], data, { updatedAt: Date.now() }); persist(); }
export async function deleteItem(roomId, kind, id) { delete bucket(roomId, kind)[id]; persist(); }
export async function deleteQuestion(roomId, qid) { delete bucket(roomId, 'questions')[qid]; delete db.replies[`${roomId}/${qid}`]; persist(); }

// ---------------- Replies ----------------
export const listReplies = (roomId, qid) => wait(Object.entries(db.replies[`${roomId}/${qid}`] || {}).map(([id, x]) => ({ id, ...x })));
export async function addReply(roomId, qid, body, { asStaff }) {
  const p = state.profile;
  (db.replies[`${roomId}/${qid}`] ||= {})[uid()] = { body, authorEmail: p.email, authorName: p.name, authorRole: p.role, createdAt: Date.now() };
  const q = bucket(roomId, 'questions')[qid];
  Object.assign(q, { status: asStaff ? 'answered' : 'open', replyCount: (q.replyCount || 0) + 1, lastReplyAt: Date.now() });
  persist();
}

// ---------------- Dữ liệu mẫu ----------------
function seed() {
  const H = 3600e3, D = 24 * H, now = Date.now();
  const mon = startOfWeek(today());
  const users = {
    'admin@dnu.edu.vn': { name: 'Nguyễn Văn Minh', role: 'admin', email: 'admin@dnu.edu.vn' },
    'trang.ltm@dnu.edu.vn': { name: 'TS. Lê Thị Minh Trang', role: 'lecturer', email: 'trang.ltm@dnu.edu.vn', title: 'Khoa Ngoại ngữ' },
    'hung.lq@dnu.edu.vn': { name: 'ThS. Lê Quốc Hùng', role: 'lecturer', email: 'hung.lq@dnu.edu.vn', title: 'Khoa Ngoại ngữ' },
    'hoa.nt@dnu.edu.vn': { name: 'ThS. Nguyễn Thị Hoa', role: 'lecturer', email: 'hoa.nt@dnu.edu.vn', title: 'Khoa Ngoại ngữ' },
    'nam.pv@dnu.edu.vn': { name: 'TS. Phạm Văn Nam', role: 'lecturer', email: 'nam.pv@dnu.edu.vn', title: 'Khoa Ngoại ngữ' },
  };
  const courses = {
    k16: { code: 'K16', name: 'Khóa 16 – Sư phạm Tiếng Anh (ĐTTX)', description: 'Khóa đào tạo thường xuyên ngành Sư phạm Tiếng Anh, dành cho giáo viên đang công tác.', startDate: addDays(mon, -42), endDate: addDays(mon, 70), status: 'active', readOnly: true, createdAt: now - 60 * D },
    k17: { code: 'K17', name: 'Khóa 17 – Sư phạm Tiếng Anh (ĐTTX)', description: 'Khóa mới, đang chuẩn bị.', startDate: addDays(mon, 35), endDate: addDays(mon, 150), status: 'upcoming', readOnly: true, createdAt: now - 5 * D },
    k15: { code: 'K15', name: 'Khóa 15 – Sư phạm Tiếng Anh (ĐTTX)', description: 'Khóa đã hoàn thành.', startDate: addDays(mon, -300), endDate: addDays(mon, -120), status: 'ended', readOnly: true, createdAt: now - 320 * D },
  };
  const L = (e) => ({ email: e, name: users[e].name });
  const roomsDef = [
    ['ppgd', 'k16', 'Phương pháp giảng dạy tiếng Anh', 'ENG416', 'orange', ['trang.ltm@dnu.edu.vn'], 1, '08:00', '10:30', 'B203', 'onsite'],
    ['nnh', 'k16', 'Ngôn ngữ học', 'ENG405', 'purple', ['hung.lq@dnu.edu.vn'], 2, '09:30', '11:30', 'B201', 'onsite'],
    ['nghenoi', 'k16', 'Kỹ năng nghe nói', 'ENG410', 'amber', ['hoa.nt@dnu.edu.vn'], 3, '13:30', '16:00', 'Online', 'online'],
    ['docviet', 'k16', 'Kỹ năng đọc viết', 'ENG411', 'green', ['hoa.nt@dnu.edu.vn', 'trang.ltm@dnu.edu.vn'], 4, '14:00', '16:30', 'B204', 'onsite'],
    ['ktdg', 'k16', 'Kiểm tra đánh giá', 'ENG417', 'blue', ['nam.pv@dnu.edu.vn'], 5, '18:00', '20:30', 'A305', 'onsite'],
    ['k17ppgd', 'k17', 'Phương pháp giảng dạy tiếng Anh', 'ENG416', 'orange', ['trang.ltm@dnu.edu.vn'], 1, '18:00', '20:30', 'A2.305', 'onsite'],
    ['k17nnh', 'k17', 'Ngôn ngữ học', 'ENG405', 'purple', [], 3, '18:00', '20:30', 'A2.304', 'onsite'],
    ['k15ppgd', 'k15', 'Phương pháp giảng dạy tiếng Anh', 'ENG416', 'orange', ['trang.ltm@dnu.edu.vn'], 1, '08:00', '10:30', 'B203', 'onsite'],
  ];
  const rooms = {}, items = {}, replies = {};
  for (const [id, cid, name, code, color, lecs, dow, start, end, loc, mode] of roomsDef) {
    rooms[id] = {
      courseId: cid, courseCode: courses[cid].code, subjectName: name, subjectCode: code, color,
      lecturers: lecs.map(L), lecturerEmails: lecs, hours: 45, format: mode === 'online' ? 'online' : 'onsite', location: loc,
      description: `Học phần ${name.toLowerCase()} trang bị cho người học các cơ sở lý luận và thực tiễn cần thiết, phù hợp với định hướng phát triển năng lực người học trong bối cảnh giáo dục Việt Nam.`,
      objectives: ['Hiểu và vận dụng các kiến thức nền tảng của học phần.', 'Thiết kế và tổ chức hoạt động học tập hiệu quả.', 'Phát triển năng lực sư phạm và xử lý tình huống trong lớp học.'],
      createdAt: now - 50 * D,
    };
    const sessions = {};
    const base = courses[cid].startDate;
    for (let w = 0; w < 12; w++) {
      const d = addDays(startOfWeek(base), w * 7 + dow - 1);
      if (d > courses[cid].endDate) break;
      sessions['s' + w] = { date: d, start, end, location: loc, mode, topic: `Buổi ${w + 1}`, roomId: id, createdAt: now - 50 * D };
    }
    items[id] = { sessions, announcements: {}, materials: {}, questions: {} };
  }
  const ann = (rid, title, body, ago, author = rooms[rid].lecturers[0]) => {
    items[rid].announcements[uid()] = { title, body, roomId: rid, authorEmail: author.email, authorName: author.name, createdAt: now - ago };
  };
  ann('ppgd', 'Thông báo về lịch học điều chỉnh tuần này', 'Buổi học thứ Ba chuyển sang phòng B203, giờ học không thay đổi.', 20 * H);
  ann('ppgd', 'Hướng dẫn nộp bài tập học phần', 'Các nhóm nộp bài tập qua email giảng viên trước 23:59 Chủ Nhật.', 3 * D);
  ann('nnh', 'Tài liệu chuẩn bị cho buổi 5', 'Các em đọc trước chương 3 giáo trình.', 2 * D);
  ann('ktdg', 'Kế hoạch đánh giá học phần', 'Học phần gồm 1 bài kiểm tra giữa kỳ và 1 dự án cuối kỳ.', 5 * D);
  const mat = (rid, title, folder, type, size, ago) => {
    const l = rooms[rid].lecturers[0];
    items[rid].materials[uid()] = { title, folder, type, size, url: 'https://drive.google.com/', roomId: rid, authorEmail: l.email, authorName: l.name, createdAt: now - ago };
  };
  mat('ppgd', 'Bài giảng 01 - Tổng quan về phương pháp giảng dạy tiếng Anh.pdf', 'Bài giảng', 'pdf', 4.2e6, 6 * D);
  mat('ppgd', 'Bài giảng 02 - Các phương pháp dạy học hiện đại.pptx', 'Bài giảng', 'pptx', 8.9e6, 6 * D);
  mat('ppgd', 'Approaches and Methods in ELT.pdf', 'Đọc thêm', 'pdf', 3.6e6, 7 * D);
  mat('ppgd', 'Mẫu kế hoạch bài dạy (Lesson Plan).docx', 'Mẫu biểu', 'docx', 1.1e6, 9 * D);
  mat('nnh', 'Giáo trình Ngôn ngữ học đại cương.pdf', 'Bài giảng', 'pdf', 5.6e6, 1 * D);
  const st = (id, name) => ({ studentId: id, name, email: `${id.toLowerCase()}@sv.dnu.edu.vn`, className: 'ĐTTX-SPA-16' });
  const k16 = [st('K16SV001', 'Nguyễn Thị Mai'), st('K16SV002', 'Trần Thị Bích'), st('K16SV003', 'Lê Văn Dũng'), st('K16SV004', 'Phạm Thu Hà'),
    st('K16SV005', 'Vũ Quốc Huy'), st('K16SV006', 'Đỗ Minh Tâm'), st('K16SV007', 'Hoàng Thanh Tùng'), st('K16SV008', 'Ngô Lan Anh')];
  const students = { k16: {}, k17: {}, k15: {} };
  for (const s of k16) { students.k16[s.email] = { ...s, importedAt: now - 40 * D }; users[s.email] = { ...s, role: 'student', courseIds: ['k16'] }; }
  const k15s = st('K15SV010', 'Bùi Thị Hạnh'); k15s.className = 'ĐTTX-SPA-15';
  students.k15[k15s.email] = k15s; users[k15s.email] = { ...k15s, role: 'student', courseIds: ['k15'] };
  courses.k16.studentCount = k16.length; courses.k17.studentCount = 0; courses.k15.studentCount = 1;
  for (const c of Object.keys(courses)) courses[c].lecturerEmails = [...new Set(Object.values(rooms).filter((r) => r.courseId === c).flatMap((r) => r.lecturerEmails))];
  const q = (rid, sv, title, body, ago, answer) => {
    const qid = uid();
    items[rid].questions[qid] = { title, body, roomId: rid, authorEmail: sv.email, authorName: sv.name, createdAt: now - ago, status: answer ? 'answered' : 'open', replyCount: answer ? 1 : 0, lastReplyAt: answer ? now - ago + 3 * H : null };
    if (answer) { const l = rooms[rid].lecturers[0]; replies[`${rid}/${qid}`] = { r1: { body: answer, authorEmail: l.email, authorName: l.name, authorRole: 'lecturer', createdAt: now - ago + 3 * H } }; }
  };
  q('ppgd', k16[0], 'Lịch học bù tuần này học trực tiếp hay trực tuyến?', 'Em muốn xác nhận lại hình thức buổi học bù ạ.', 26 * H, 'Buổi học bù học trực tiếp tại phòng B203 nhé em.');
  q('ppgd', k16[3], 'Có thể nộp bài tập muộn không ạ?', 'Nhóm em bị trễ 1 ngày, thầy/cô cho phép nộp muộn không ạ?', 4 * H);
  q('nnh', k16[1], 'Tài liệu tham khảo chương 2 ở đâu?', 'Em chưa tìm thấy tài liệu thầy nhắc trên lớp.', 2 * D, 'Tài liệu đã được đăng trong mục Tài liệu > Bài giảng.');
  q('ktdg', k16[6], 'Rubric đánh giá dự án cuối kỳ', 'Thầy có thể chia sẻ rubric chi tiết không ạ?', 7 * H);
  const data = { users, courses, students, rooms, items, replies };
  localStorage.setItem(KEY, JSON.stringify(data));
  return data;
}

let db = load();

// ---------------- Câu hỏi chung gửi Ban quản lý (admin) ----------------
const inbox = () => (db.inbox ||= {});
const inboxReplies = (id) => ((db.inboxReplies ||= {})[id] ||= {});
export const listInbox = ({ mine, shared } = {}) => wait(Object.entries(inbox()).map(([id, x]) => ({ id, ...x }))
  .filter((x) => (!mine || x.authorEmail === state.profile.email) && (!shared || (x.sharedWith || []).includes(state.profile.email))));
export async function shareInbox(id, emails) {
  const q = inbox()[id];
  q.sharedWith = [...new Set([...(q.sharedWith || []), ...emails])];
  persist();
}
export async function addInbox({ title, body }) {
  const p = state.profile, id = uid();
  inbox()[id] = { title, body, authorEmail: p.email, authorName: p.name, studentId: p.studentId || '', status: 'open', replyCount: 0, lastReplyAt: null, createdAt: Date.now() };
  persist(); return id;
}
export const listInboxReplies = (id) => wait(Object.entries(inboxReplies(id)).map(([rid, x]) => ({ id: rid, ...x })));
export async function addInboxReply(id, body, { asStaff }) {
  const p = state.profile;
  inboxReplies(id)[uid()] = { body, authorEmail: p.email, authorName: p.name, authorRole: p.role, createdAt: Date.now() };
  Object.assign(inbox()[id], { status: asStaff ? 'answered' : 'open', replyCount: (inbox()[id].replyCount || 0) + 1, lastReplyAt: Date.now() });
  persist();
}
export async function deleteInbox(id) { delete inbox()[id]; delete (db.inboxReplies || {})[id]; persist(); }
