// Lớp dữ liệu Firebase (Auth + Firestore). Quyền truy cập thật sự được kiểm tra bởi firestore.rules.
import {
  initializeApp, getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut,
  isSignInWithEmailLink, signInWithEmailLink, connectAuthEmulator, signInWithEmailAndPassword,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword, sendPasswordResetEmail,
  getFirestore, connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  collection, query, where, serverTimestamp, arrayUnion, arrayRemove, writeBatch, increment,
} from '../../vendor/firebase.js';
import { FIREBASE_CONFIG, USE_EMULATOR, GAS_URL } from '../config.js';
import { state } from '../state.js';
import { EXTRA_FIELDS } from '../excel.js';

const app = initializeApp(USE_EMULATOR && !FIREBASE_CONFIG.apiKey ? { ...FIREBASE_CONFIG, apiKey: 'emulator-key' } : FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);
if (USE_EMULATOR) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  // Chỉ dùng cho kiểm thử tự động trên Emulator (tests/e2e) — không có trong bản thật.
  window.__emuSignIn = (email, password) => signInWithEmailAndPassword(auth, email, password);
}

const TS_FIELDS = ['createdAt', 'updatedAt', 'lastReplyAt', 'importedAt', 'addedAt'];
function conv(snap) {
  if (!snap.exists()) return null;
  const d = { id: snap.id, ...snap.data() };
  for (const f of TS_FIELDS) if (d[f]?.toMillis) d[f] = d[f].toMillis();
  return d;
}
const all = async (q) => (await getDocs(q)).docs.map(conv);
const lower = (e) => String(e || '').trim().toLowerCase();

// ---------------- Auth ----------------
export function initAuth(onChange) {
  // Liên kết đăng nhập qua email (cách cũ) — vẫn xử lý để các link đã gửi còn dùng được.
  if (isSignInWithEmailLink(auth, location.href)) {
    let email = localStorage.getItem('emailForSignIn') || prompt('Email:');
    if (email) signInWithEmailLink(auth, email, location.href)
      .then(() => { localStorage.removeItem('emailForSignIn'); history.replaceState(null, '', location.pathname + location.hash); })
      .catch((e) => alert(e.message));
  }
  onAuthStateChanged(auth, async (u) => {
    if (!u) return onChange(null);
    // Cách đăng nhập của phiên này (password | google.com | emailLink) — để biết có bắt đổi mật khẩu không.
    const signInProvider = (await u.getIdTokenResult().catch(() => null))?.signInProvider || '';
    onChange({
      email: lower(u.email), name: u.displayName || '', photo: u.photoURL || '', verified: u.emailVerified,
      providers: u.providerData.map((p) => p.providerId), signInProvider,
    });
  });
}
export const signInGoogle = () => signInWithPopup(auth, new GoogleAuthProvider());

const BAD_LOGIN = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email', 'auth/invalid-login-credentials'];
const loginError = (code, message) => Object.assign(new Error(message || code), { code });
/**
 * Đăng nhập bằng email hoặc MSSV + mật khẩu.
 * MSSV: Apps Script tra email và kiểm tra mật khẩu; chỉ trả email khi đúng cả hai (không lộ danh sách SV).
 */
export async function signInPassword(id, password) {
  id = String(id || '').trim();
  let email = id.toLowerCase();
  if (!email.includes('@')) {
    if (!GAS_URL) throw loginError('login/bad');
    const res = await fetch(GAS_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'loginLookup', id, password }) });
    const j = await res.json().catch(() => ({ ok: false, error: 'Apps Script error' }));
    if (!j.ok) throw loginError(j.code === 'bad' ? 'login/bad' : j.code === 'throttled' ? 'login/throttled' : 'login/server', j.error);
    email = j.email;
  }
  try { await signInWithEmailAndPassword(auth, email, password); }
  catch (e) { throw BAD_LOGIN.includes(e.code) ? loginError('login/bad') : e; }
}
/** Đổi mật khẩu: xác thực lại bằng mật khẩu hiện tại rồi đặt mật khẩu mới; gỡ cờ bắt đổi lần đầu. */
export async function changePassword(current, next) {
  const u = auth.currentUser;
  try { await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, current)); }
  catch (e) { throw BAD_LOGIN.includes(e.code) ? loginError('login/badCurrent') : e; }
  await updatePassword(u, next);
  if (state.profile?.mustChangePassword) {
    await updateDoc(doc(db, 'users', lower(u.email)), { mustChangePassword: false });
    state.profile.mustChangePassword = false;
  }
}
/** Firebase gửi email đặt lại mật khẩu (không báo lỗi nếu email không tồn tại — chống dò tài khoản). */
export const resetPassword = (email) => sendPasswordResetEmail(auth, lower(email), { url: location.origin + location.pathname });
export const signOut = () => fbSignOut(auth);
export const idToken = () => auth.currentUser?.getIdToken();

// ---------------- Users ----------------
export const getUser = async (email) => conv(await getDoc(doc(db, 'users', lower(email))));
export async function listUsers({ role } = {}) {
  const c = collection(db, 'users');
  return all(role ? query(c, where('role', '==', role)) : c);
}
export async function saveUser(email, data) {
  const id = lower(email);
  await setDoc(doc(db, 'users', id), { ...data, email: id, updatedAt: serverTimestamp() }, { merge: true });
}
export const deleteUser = (email) => deleteDoc(doc(db, 'users', lower(email)));

// ---------------- Courses ----------------
export async function listCourses() {
  const p = state.profile;
  if (p.role === 'admin') return all(collection(db, 'courses'));
  if (p.role === 'lecturer') return all(query(collection(db, 'courses'), where('lecturerEmails', 'array-contains', p.email)));
  return (await Promise.all((p.courseIds || []).map(getCourse))).filter(Boolean);
}
export async function getCourse(id) {
  try { return conv(await getDoc(doc(db, 'courses', id))); } catch { return null; }
}
export async function saveCourse(id, data) {
  if (id) { await updateDoc(doc(db, 'courses', id), { ...data, updatedAt: serverTimestamp() }); return id; }
  const ref = await addDoc(collection(db, 'courses'), { lecturerEmails: [], studentCount: 0, readOnly: true, ...data, createdAt: serverTimestamp() });
  return ref.id;
}

// ---------------- Students of a course ----------------
export const listCourseStudents = async (courseId) => all(collection(db, 'courses', courseId, 'students'));
/** rows: [{ studentId, name, email, className, dob, phone }] — đã được kiểm tra hợp lệ ở bước xem trước. */
export async function importStudents(courseId, rows) {
  for (let i = 0; i < rows.length; i += 200) {
    const batch = writeBatch(db);
    const chunk = rows.slice(i, i + 200);
    for (const r of chunk) {
      const email = lower(r.email);
      const base = { studentId: r.studentId, name: r.name, email, className: r.className || '', dob: r.dob || '', phone: r.phone || '' }
      for (const f of EXTRA_FIELDS) if (r[f]) base[f] = r[f]; // cột trống không xóa thông tin đã có
      batch.set(doc(db, 'users', email), { ...base, role: 'student', courseIds: arrayUnion(courseId), updatedAt: serverTimestamp() }, { merge: true });
      batch.set(doc(db, 'courses', courseId, 'students', email), { ...base, importedAt: serverTimestamp() });
    }
    batch.update(doc(db, 'courses', courseId), { studentCount: increment(chunk.length) });
    await batch.commit();
  }
  return rows.length;
}
export async function removeStudent(courseId, email) {
  // Hồ sơ users/{email} có thể đã bị xóa trước đó (còn sót bản ghi trong khóa): khi đó chỉ gỡ bản ghi khóa.
  const [user, rec] = await Promise.all([getDoc(doc(db, 'users', email)), getDoc(doc(db, 'courses', courseId, 'students', email))]);
  const batch = writeBatch(db);
  if (rec.exists()) {
    batch.delete(rec.ref);
    batch.update(doc(db, 'courses', courseId), { studentCount: increment(-1) });
  }
  if (user.exists()) batch.update(user.ref, { courseIds: arrayRemove(courseId) });
  await batch.commit();
}
/**
 * Admin xóa hẳn một SV (giống cột xoa của Sheet): hồ sơ users/{email}, bản ghi trong các khóa (giảm sĩ số)
 * và mọi bổ sung riêng theo môn (roster, extraStudentEmails, removedStudentEmails). Một batch: hoặc xong hết, hoặc không gì.
 */
export async function deleteStudent(email) {
  email = lower(email);
  const u = await getUser(email);
  if (u && u.role !== 'student') throw new Error(`${email}: not a student`);
  const rooms = collection(db, 'rooms');
  const [extra, removed, enrolled] = await Promise.all([
    all(query(rooms, where('extraStudentEmails', 'array-contains', email))),
    all(query(rooms, where('removedStudentEmails', 'array-contains', email))),
    // Dò mọi khóa chứ không chỉ courseIds trong hồ sơ: courseIds có thể lệch với danh sách của khóa,
    // để sót bản ghi thì SV đã xóa vẫn hiện lại trong khóa.
    getDocs(collection(db, 'courses')).then((cs) => Promise.all(cs.docs.map((c) => getDoc(doc(db, 'courses', c.id, 'students', email))))),
  ]);
  const batch = writeBatch(db);
  for (const s of enrolled.filter((x) => x.exists())) {
    batch.delete(s.ref);
    batch.update(s.ref.parent.parent, { studentCount: increment(-1) });
  }
  for (const id of new Set([...extra, ...removed].map((r) => r.id))) {
    batch.delete(doc(db, 'rooms', id, 'roster', email));
    batch.update(doc(db, 'rooms', id), { extraStudentEmails: arrayRemove(email), removedStudentEmails: arrayRemove(email) });
  }
  batch.delete(doc(db, 'users', email));
  await batch.commit();
}

// ---------------- Rooms (khóa × môn) ----------------
export async function listRooms(opts = {}) {
  const c = collection(db, 'rooms');
  if (opts.courseId) return all(query(c, where('courseId', '==', opts.courseId)));
  if (opts.lecturer) return all(query(c, where('lecturerEmails', 'array-contains', lower(opts.lecturer))));
  if (opts.student) {
    // SV thấy môn qua khóa của mình (trừ môn GV đã gỡ SV ra) + môn GV thêm riêng SV vào.
    const me = lower(opts.student);
    const [byCourse, extra] = await Promise.all([
      Promise.all((opts.courseIds || []).map((id) => all(query(c, where('courseId', '==', id))))).then((a) => a.flat()),
      all(query(c, where('extraStudentEmails', 'array-contains', me))),
    ]);
    const seen = new Set();
    return [...byCourse, ...extra].filter((r) => !seen.has(r.id) && seen.add(r.id)
      && ((r.extraStudentEmails || []).includes(me) || !(r.removedStudentEmails || []).includes(me)));
  }
  if (opts.courseIds) return (await Promise.all(opts.courseIds.map((id) => all(query(c, where('courseId', '==', id)))))).flat();
  return all(c);
}
export async function getRoom(id) {
  try { return conv(await getDoc(doc(db, 'rooms', id))); } catch { return null; }
}
/** Admin tạo/sửa phòng; đồng bộ lại danh sách GV của khóa (dùng cho quyền xem danh sách SV). */
export async function saveRoom(id, data) {
  if (data.lecturers) data.lecturerEmails = data.lecturers.map((l) => lower(l.email));
  if (id) await updateDoc(doc(db, 'rooms', id), { ...data, updatedAt: serverTimestamp() });
  else id = (await addDoc(collection(db, 'rooms'), { lecturers: [], lecturerEmails: [], ...data, createdAt: serverTimestamp() })).id;
  const courseId = data.courseId || (await getRoom(id)).courseId;
  await syncCourseLecturers(courseId);
  return id;
}
export async function deleteRoom(id) {
  const room = await getRoom(id);
  await deleteDoc(doc(db, 'rooms', id));
  if (room) await syncCourseLecturers(room.courseId);
}
async function syncCourseLecturers(courseId) {
  const rooms = await listRooms({ courseId });
  const emails = [...new Set(rooms.flatMap((r) => r.lecturerEmails || []))];
  await updateDoc(doc(db, 'courses', courseId), { lecturerEmails: emails });
}
/** GV cập nhật phần giới thiệu môn (rules chỉ cho phép các trường này). */
export const updateRoomInfo = (id, data) => updateDoc(doc(db, 'rooms', id), data);

// ---------------- Danh sách SV riêng của môn ----------------
/** SV được GV thêm riêng vào môn (rooms/{id}/roster). */
export const listRoomRoster = (roomId) => all(collection(db, 'rooms', roomId, 'roster'));
/**
 * Thêm SV vào môn. Nếu SV đã thuộc khóa nhưng từng bị gỡ → chỉ gỡ khỏi removedStudentEmails.
 * Nếu email chưa có hồ sơ → tạo hồ sơ sinh viên (rules chỉ cho GV tạo mới, không ghi đè).
 */
export async function addRoomStudent(room, s, { inCourse }) {
  const email = lower(s.email);
  if (inCourse) { await updateDoc(doc(db, 'rooms', room.id), { removedStudentEmails: arrayRemove(email) }); return; }
  const p = state.profile;
  const base = { email, name: s.name, studentId: s.studentId, className: s.className || '' };
  if (p.role === 'lecturer') {
    // Hồ sơ đã tồn tại → rules từ chối (đó là "update"); bỏ qua, SV vẫn vào được môn qua extraStudentEmails.
    await setDoc(doc(db, 'users', email), { ...base, role: 'student', courseIds: [], createdBy: p.email, updatedAt: serverTimestamp() })
      .catch((e) => { if (e.code !== 'permission-denied') throw e; });
  } else if (!(await getUser(email))) {
    await setDoc(doc(db, 'users', email), { ...base, role: 'student', courseIds: [], createdBy: p.email, updatedAt: serverTimestamp() });
  }
  const batch = writeBatch(db);
  batch.set(doc(db, 'rooms', room.id, 'roster', email), { ...base, addedBy: p.email, addedAt: serverTimestamp() });
  batch.update(doc(db, 'rooms', room.id), { extraStudentEmails: arrayUnion(email), removedStudentEmails: arrayRemove(email) });
  await batch.commit();
}
/** Gỡ SV khỏi môn: SV thêm riêng → xóa hẳn; SV của khóa → đánh dấu đã gỡ (khôi phục được). */
export async function removeRoomStudent(room, email, { extra }) {
  email = lower(email);
  const batch = writeBatch(db);
  if (extra) {
    batch.delete(doc(db, 'rooms', room.id, 'roster', email));
    batch.update(doc(db, 'rooms', room.id), { extraStudentEmails: arrayRemove(email) });
  } else batch.update(doc(db, 'rooms', room.id), { removedStudentEmails: arrayUnion(email) });
  await batch.commit();
}

// ---------------- Items trong phòng: announcements | sessions | materials | questions ----------------
export async function listItems(roomId, kind) {
  return all(collection(db, 'rooms', roomId, kind));
}
export async function addItem(roomId, kind, data) {
  const p = state.profile;
  const ref = await addDoc(collection(db, 'rooms', roomId, kind), {
    ...data, roomId, authorEmail: p.email, authorName: p.name || p.email, createdAt: serverTimestamp(),
  });
  return ref.id;
}
/** Thêm nhiều mục một lần (vd. sinh lịch học cả học phần). */
export async function addItems(roomId, kind, list) {
  const p = state.profile;
  for (let i = 0; i < list.length; i += 400) {
    const batch = writeBatch(db);
    for (const data of list.slice(i, i + 400)) {
      batch.set(doc(collection(db, 'rooms', roomId, kind)), { ...data, roomId, authorEmail: p.email, authorName: p.name || p.email, createdAt: serverTimestamp() });
    }
    await batch.commit();
  }
  return list.length;
}
export const updateItem = (roomId, kind, id, data) => updateDoc(doc(db, 'rooms', roomId, kind, id), { ...data, updatedAt: serverTimestamp() });
export const deleteItem = (roomId, kind, id) => deleteDoc(doc(db, 'rooms', roomId, kind, id));

// ---------------- Replies ----------------
export const listReplies = (roomId, qid) => all(collection(db, 'rooms', roomId, 'questions', qid, 'replies'));
export async function addReply(roomId, qid, body, { asStaff }) {
  const p = state.profile;
  await addDoc(collection(db, 'rooms', roomId, 'questions', qid, 'replies'), {
    body, authorEmail: p.email, authorName: p.name || p.email, authorRole: p.role, createdAt: serverTimestamp(),
  });
  await updateDoc(doc(db, 'rooms', roomId, 'questions', qid), {
    status: asStaff ? 'answered' : 'open', replyCount: increment(1), lastReplyAt: serverTimestamp(),
  });
}
export async function deleteQuestion(roomId, qid) {
  const replies = await listReplies(roomId, qid);
  await Promise.all(replies.map((r) => deleteDoc(doc(db, 'rooms', roomId, 'questions', qid, 'replies', r.id))));
  await deleteDoc(doc(db, 'rooms', roomId, 'questions', qid));
}
/** Sửa thông tin SV: cập nhật hồ sơ và bản sao trong từng khóa. */
export async function updateStudent(email, courseIds, patch) {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', email), { ...patch, updatedAt: serverTimestamp() });
  for (const c of courseIds) batch.update(doc(db, 'courses', c, 'students', email), patch);
  await batch.commit();
}

// ---------------- Câu hỏi chung gửi Ban quản lý (admin) ----------------
// inbox/{id}: { title, body, authorEmail, authorName, studentId, status, replyCount, lastReplyAt, createdAt, sharedWith[] }
// mine: câu hỏi SV tự gửi · shared: câu hỏi admin chia sẻ cho GV · không có: tất cả (admin)
export async function listInbox({ mine, shared } = {}) {
  const c = collection(db, 'inbox');
  if (mine) return all(query(c, where('authorEmail', '==', state.profile.email)));
  if (shared) return all(query(c, where('sharedWith', 'array-contains', state.profile.email)));
  return all(c);
}
export async function addInbox({ title, body }) {
  const p = state.profile;
  const ref = await addDoc(collection(db, 'inbox'), {
    title, body, authorEmail: p.email, authorName: p.name || p.email, studentId: p.studentId || '',
    status: 'open', replyCount: 0, lastReplyAt: null, createdAt: serverTimestamp(),
  });
  return ref.id;
}
export const listInboxReplies = (id) => all(collection(db, 'inbox', id, 'replies'));
export async function addInboxReply(id, body, { asStaff }) {
  const p = state.profile;
  await addDoc(collection(db, 'inbox', id, 'replies'), {
    body, authorEmail: p.email, authorName: p.name || p.email, authorRole: p.role, createdAt: serverTimestamp(),
  });
  await updateDoc(doc(db, 'inbox', id), { status: asStaff ? 'answered' : 'open', replyCount: increment(1), lastReplyAt: serverTimestamp() });
}
/** Admin chia sẻ câu hỏi chung cho giảng viên (chỉ thêm, không gỡ người đã nhận email). */
export const shareInbox = (id, emails) => updateDoc(doc(db, 'inbox', id), { sharedWith: arrayUnion(...emails) });
export async function deleteInbox(id) {
  const replies = await listInboxReplies(id);
  await Promise.all(replies.map((r) => deleteDoc(doc(db, 'inbox', id, 'replies', r.id))));
  await deleteDoc(doc(db, 'inbox', id));
}
