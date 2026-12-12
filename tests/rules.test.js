// Kiểm thử Firestore Security Rules trên Emulator:  npm run test:rules
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where, writeBatch, increment, arrayRemove, arrayUnion } from 'firebase/firestore';

let env;
const ADMIN = 'admin@dnu.edu.vn', LEC = 'lec@dnu.edu.vn', LEC2 = 'other@dnu.edu.vn', SV = 'sv1@sv.dnu.edu.vn', SV2 = 'sv2@sv.dnu.edu.vn', SVX = 'svx@sv.dnu.edu.vn';
const as = (email, verified = true) => env.authenticatedContext(email, { email, email_verified: verified }).firestore();

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-dnu', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const set = (p, d) => setDoc(doc(db, p), d);
    await set(`users/${ADMIN}`, { role: 'admin', name: 'Admin' });
    await set(`users/${LEC}`, { role: 'lecturer', name: 'GV' });
    await set(`users/${LEC2}`, { role: 'lecturer', name: 'GV2' });
    await set(`users/${SV}`, { role: 'student', name: 'SV1', courseIds: ['k16'] });
    await set(`users/${SV2}`, { role: 'student', name: 'SV2', courseIds: ['k16'] });
    await set(`users/${SVX}`, { role: 'student', name: 'SVX', courseIds: ['k17'] });
    await set('courses/k16', { code: 'K16', status: 'active', readOnly: true, lecturerEmails: [LEC] });
    await set('courses/k17', { code: 'K17', status: 'upcoming', readOnly: true, lecturerEmails: [] });
    await set('courses/k15', { code: 'K15', status: 'ended', readOnly: true, lecturerEmails: [LEC] });
    await set(`courses/k16/students/${SV}`, { name: 'SV1' });
    await set('rooms/r16', { courseId: 'k16', subjectName: 'PPGD', lecturerEmails: [LEC] });
    await set('rooms/r16b', { courseId: 'k16', subjectName: 'NNH', lecturerEmails: [LEC2] });
    await set('rooms/r17', { courseId: 'k17', subjectName: 'PPGD', lecturerEmails: [] });
    await set('rooms/r15', { courseId: 'k15', subjectName: 'Old', lecturerEmails: [LEC] });
    await set('rooms/r16/announcements/a1', { title: 'x', body: 'y', authorEmail: LEC });
    await set('rooms/r16/questions/q1', { title: 'Q', body: 'B', authorEmail: SV, status: 'open', replyCount: 0 });
    await set('rooms/r15/questions/q1', { title: 'Q', body: 'B', authorEmail: SV, status: 'open', replyCount: 0 });
  });
});

test('chưa đăng nhập / email chưa xác minh: không đọc được gì', async () => {
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'rooms/r16')));
  await assertFails(getDoc(doc(as(SV, false), 'rooms/r16')));
});

test('người lạ (không có hồ sơ) bị chặn', async () => {
  await assertFails(getDoc(doc(as('stranger@gmail.com'), 'rooms/r16')));
  await assertFails(getDocs(collection(as('stranger@gmail.com'), 'rooms/r16/announcements')));
});

test('sinh viên chỉ xem khóa/phòng của mình', async () => {
  const db = as(SV);
  await assertSucceeds(getDoc(doc(db, `users/${SV}`)));
  await assertFails(getDoc(doc(db, `users/${SV2}`)));
  await assertSucceeds(getDoc(doc(db, 'courses/k16')));
  await assertFails(getDoc(doc(db, 'courses/k17')));
  await assertSucceeds(getDocs(query(collection(db, 'rooms'), where('courseId', '==', 'k16'))));
  await assertFails(getDocs(query(collection(db, 'rooms'), where('courseId', '==', 'k17'))));
  await assertFails(getDocs(collection(db, 'rooms')));
  await assertSucceeds(getDocs(collection(db, 'rooms/r16/announcements')));
  await assertFails(getDocs(collection(db, 'rooms/r17/announcements')));
  await assertFails(getDocs(collection(db, 'courses/k16/students')));
});

test('sinh viên không tự nâng quyền, không đăng thông báo', async () => {
  const db = as(SV);
  await assertFails(updateDoc(doc(db, `users/${SV}`), { role: 'admin' }));
  await assertFails(updateDoc(doc(db, `users/${SV}`), { courseIds: ['k16', 'k17'] }));
  await assertFails(addDoc(collection(db, 'rooms/r16/announcements'), { title: 't', body: 'b', authorEmail: SV }));
  await assertFails(updateDoc(doc(db, 'rooms/r16'), { lecturerEmails: [SV] }));
});

test('sinh viên đặt câu hỏi trong phòng của mình, không giả mạo tác giả', async () => {
  const db = as(SV);
  await assertSucceeds(addDoc(collection(db, 'rooms/r16/questions'), { title: 'T', body: 'B', authorEmail: SV, status: 'open', replyCount: 0 }));
  await assertFails(addDoc(collection(db, 'rooms/r16/questions'), { title: 'T', body: 'B', authorEmail: SV2, status: 'open' }));
  await assertFails(addDoc(collection(db, 'rooms/r16/questions'), { title: 'T', body: 'B', authorEmail: SV, status: 'answered' }));
  await assertFails(addDoc(collection(as(SVX), 'rooms/r16/questions'), { title: 'T', body: 'B', authorEmail: SVX, status: 'open' }));
  // SV khác cùng lớp đọc được (tra cứu), nhưng không trả lời thay
  await assertSucceeds(getDocs(collection(as(SV2), 'rooms/r16/questions')));
  await assertFails(addDoc(collection(as(SV2), 'rooms/r16/questions/q1/replies'), { body: 'x', authorEmail: SV2, authorRole: 'student' }));
  // Người hỏi hỏi thêm được, không tự đánh dấu "đã trả lời"
  await assertSucceeds(addDoc(collection(db, 'rooms/r16/questions/q1/replies'), { body: 'x', authorEmail: SV, authorRole: 'student' }));
  await assertFails(addDoc(collection(db, 'rooms/r16/questions/q1/replies'), { body: 'x', authorEmail: SV, authorRole: 'lecturer' }));
  await assertFails(updateDoc(doc(db, 'rooms/r16/questions/q1'), { status: 'answered' }));
  await assertSucceeds(updateDoc(doc(db, 'rooms/r16/questions/q1'), { status: 'open', replyCount: 1 }));
});

test('giảng viên chỉ quản lý môn được phân công', async () => {
  const db = as(LEC);
  await assertSucceeds(getDocs(query(collection(db, 'rooms'), where('lecturerEmails', 'array-contains', LEC))));
  await assertSucceeds(getDocs(query(collection(db, 'courses'), where('lecturerEmails', 'array-contains', LEC))));
  await assertSucceeds(addDoc(collection(db, 'rooms/r16/announcements'), { title: 't', body: 'b', authorEmail: LEC }));
  await assertSucceeds(addDoc(collection(db, 'rooms/r16/sessions'), { date: '2026-12-14', start: '08:00', end: '10:00', authorEmail: LEC }));
  await assertSucceeds(updateDoc(doc(db, 'rooms/r16'), { description: 'mới' }));
  await assertFails(updateDoc(doc(db, 'rooms/r16'), { lecturerEmails: [LEC, LEC2] }));
  await assertFails(addDoc(collection(db, 'rooms/r16b/announcements'), { title: 't', body: 'b', authorEmail: LEC }));
  await assertFails(getDoc(doc(db, 'rooms/r16b')));
  await assertSucceeds(getDocs(collection(db, 'courses/k16/students')));
  await assertFails(getDocs(collection(db, 'courses/k17/students')));
  await assertSucceeds(addDoc(collection(db, 'rooms/r16/questions/q1/replies'), { body: 'ok', authorEmail: LEC, authorRole: 'lecturer' }));
  await assertSucceeds(updateDoc(doc(db, 'rooms/r16/questions/q1'), { status: 'answered', replyCount: 1 }));
  await assertFails(updateDoc(doc(db, 'rooms/r16/questions/q1'), { title: 'sửa câu hỏi của SV' }));
  await assertFails(addDoc(collection(as(LEC2), 'rooms/r16/questions/q1/replies'), { body: 'x', authorEmail: LEC2, authorRole: 'lecturer' }));
  await assertFails(setDoc(doc(db, 'courses/k18'), { code: 'K18' }));
  await assertFails(setDoc(doc(db, `users/${SVX}`), { role: 'student', courseIds: ['k16'] }));
});

test('khóa đã kết thúc (chỉ xem): GV và SV không ghi được, admin vẫn được', async () => {
  await assertSucceeds(getDocs(collection(as(LEC), 'rooms/r15/questions')));
  await assertFails(addDoc(collection(as(LEC), 'rooms/r15/announcements'), { title: 't', body: 'b', authorEmail: LEC }));
  await assertFails(addDoc(collection(as(LEC), 'rooms/r15/questions/q1/replies'), { body: 'x', authorEmail: LEC, authorRole: 'lecturer' }));
  await assertSucceeds(addDoc(collection(as(ADMIN), 'rooms/r15/announcements'), { title: 't', body: 'b', authorEmail: ADMIN }));
  // Admin tắt chế độ chỉ xem → GV ghi lại được
  await assertSucceeds(updateDoc(doc(as(ADMIN), 'courses/k15'), { readOnly: false }));
  await assertSucceeds(addDoc(collection(as(LEC), 'rooms/r15/announcements'), { title: 't', body: 'b', authorEmail: LEC }));
});

test('admin quản lý toàn bộ', async () => {
  const db = as(ADMIN);
  await assertSucceeds(getDocs(collection(db, 'rooms')));
  await assertSucceeds(getDocs(collection(db, 'users')));
  await assertSucceeds(setDoc(doc(db, 'courses/k18'), { code: 'K18', status: 'upcoming' }));
  await assertSucceeds(setDoc(doc(db, 'rooms/r18'), { courseId: 'k18', lecturerEmails: [LEC2] }));
  await assertSucceeds(setDoc(doc(db, `users/new@sv.dnu.edu.vn`), { role: 'student', courseIds: ['k18'] }));
  await assertSucceeds(setDoc(doc(db, `courses/k18/students/new@sv.dnu.edu.vn`), { name: 'New' }));
  await assertSucceeds(deleteDoc(doc(db, 'rooms/r16/questions/q1')));
});

test('người dùng chỉ được tự gỡ cờ mustChangePassword của mình', async () => {
  await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), `users/${SV}`), { mustChangePassword: true }));
  const db = as(SV);
  await assertSucceeds(updateDoc(doc(db, `users/${SV}`), { mustChangePassword: false }));
  await assertFails(updateDoc(doc(db, `users/${SV}`), { mustChangePassword: true }));
  await assertFails(updateDoc(doc(db, `users/${SV}`), { mustChangePassword: false, role: 'admin' }));
  await assertFails(updateDoc(doc(db, `users/${SV}`), { passwordIssuedAt: null }));
  await assertFails(updateDoc(doc(as(SV2), `users/${SV}`), { mustChangePassword: false }));
  await assertFails(updateDoc(doc(as(SV, false), `users/${SV}`), { mustChangePassword: false }));
});

test('GV thêm/gỡ SV trong môn mình dạy (danh sách riêng của môn)', async () => {
  const lec = as(LEC), NEW = 'moi@gmail.com';
  // Gỡ SV của khóa khỏi môn r16 → SV mất quyền xem nội dung môn, môn khác của khóa vẫn xem được
  await assertSucceeds(updateDoc(doc(lec, 'rooms/r16'), { removedStudentEmails: [SV] }));
  await assertFails(getDocs(collection(as(SV), 'rooms/r16/announcements')));
  await assertSucceeds(getDocs(collection(as(SV2), 'rooms/r16/announcements')));
  // Thêm SV của khóa khác (SVX, khóa k17) vào r16
  await assertSucceeds(setDoc(doc(lec, `rooms/r16/roster/${SVX}`), { email: SVX, name: 'SVX', studentId: '9', className: '', addedBy: LEC }));
  await assertSucceeds(updateDoc(doc(lec, 'rooms/r16'), { extraStudentEmails: [SVX] }));
  await assertSucceeds(getDocs(query(collection(as(SVX), 'rooms'), where('extraStudentEmails', 'array-contains', SVX))));
  await assertSucceeds(getDocs(collection(as(SVX), 'rooms/r16/announcements')));
  await assertSucceeds(addDoc(collection(as(SVX), 'rooms/r16/questions'), { title: 'Q', body: 'B', authorEmail: SVX, status: 'open' }));
  await assertFails(getDocs(collection(as(SVX), 'rooms/r16/roster')));
  // Tạo hồ sơ SV mới: chỉ vai trò student, không gán khóa, không ghi đè hồ sơ có sẵn
  await assertSucceeds(setDoc(doc(lec, `users/${NEW}`), { email: NEW, name: 'Mới', studentId: '1', className: '', role: 'student', courseIds: [], createdBy: LEC }));
  await assertFails(setDoc(doc(lec, 'users/x@gmail.com'), { email: 'x@gmail.com', name: 'X', role: 'lecturer', courseIds: [], createdBy: LEC }));
  await assertFails(setDoc(doc(lec, 'users/y@gmail.com'), { email: 'y@gmail.com', name: 'Y', role: 'student', courseIds: ['k16'], createdBy: LEC }));
  await assertFails(setDoc(doc(lec, 'users/z@gmail.com'), { email: 'z@gmail.com', name: 'Z', role: 'admin', courseIds: [], createdBy: LEC }));
  await assertFails(setDoc(doc(lec, `users/${SV2}`), { email: SV2, name: 'X', studentId: '1', className: '', role: 'student', courseIds: [], createdBy: LEC }));
  await assertFails(updateDoc(doc(lec, `users/${SV2}`), { role: 'admin' }));
  // SV không tự tạo hồ sơ / không tự thêm mình vào môn
  await assertFails(setDoc(doc(as('ai@gmail.com'), 'users/ai@gmail.com'), { email: 'ai@gmail.com', name: 'A', studentId: '1', className: '', role: 'student', courseIds: [], createdBy: 'ai@gmail.com' }));
  await assertFails(updateDoc(doc(as(SV2), 'rooms/r16'), { extraStudentEmails: [SV2, SVX] }));
  // GV không sửa môn của người khác, không đổi GV phụ trách
  await assertFails(updateDoc(doc(lec, 'rooms/r16b'), { removedStudentEmails: [SV] }));
  await assertFails(setDoc(doc(lec, `rooms/r16b/roster/${SVX}`), { email: SVX, name: 'SVX' }));
  await assertFails(updateDoc(doc(lec, 'rooms/r16'), { lecturerEmails: [LEC, LEC2] }));
  // Khóa đã kết thúc (chỉ xem): GV không đổi danh sách
  await assertFails(updateDoc(doc(lec, 'rooms/r15'), { removedStudentEmails: [SV] }));
});

test('GV lưu lịch học theo tuần và tạo nhiều buổi', async () => {
  const lec = as(LEC);
  await assertSucceeds(updateDoc(doc(lec, 'rooms/r16'), { weeklySlots: [{ dow: 0, start: '18:00', end: '21:00', campus: 'CS1', room: 'P.201' }], startDate: '2027-01-04', weeks: 8 }));
  await assertSucceeds(addDoc(collection(lec, 'rooms/r16/sessions'), { date: '2027-01-04', start: '18:00', end: '21:00', campus: 'CS1', location: 'P.201', authorEmail: LEC }));
  await assertFails(updateDoc(doc(as(LEC2), 'rooms/r16'), { weeks: 2 }));
});

test('câu hỏi chung (inbox): SV gửi admin, chỉ người hỏi và admin xem được', async () => {
  const sv = as(SV), sv2 = as(SV2), lec = as(LEC), adm = as(ADMIN);
  const q = { title: 'Học phí', body: 'Hạn đóng?', authorEmail: SV, status: 'open', replyCount: 0 };
  await assertSucceeds(setDoc(doc(sv, 'inbox/g1'), q));
  await assertFails(setDoc(doc(sv, 'inbox/g2'), { ...q, authorEmail: SV2 }));
  await assertFails(setDoc(doc(sv, 'inbox/g3'), { ...q, status: 'answered' }));
  await assertFails(setDoc(doc(lec, 'inbox/g4'), { ...q, authorEmail: LEC }));
  // Đọc: người hỏi + admin; SV khác và GV không xem được
  await assertSucceeds(getDoc(doc(sv, 'inbox/g1')));
  await assertSucceeds(getDocs(query(collection(sv, 'inbox'), where('authorEmail', '==', SV))));
  await assertFails(getDocs(collection(sv, 'inbox')));
  await assertFails(getDoc(doc(sv2, 'inbox/g1')));
  await assertFails(getDoc(doc(lec, 'inbox/g1')));
  await assertSucceeds(getDocs(collection(adm, 'inbox')));
  // Trả lời: admin trả lời; GV/SV khác không trả lời thay; người hỏi hỏi thêm
  await assertSucceeds(addDoc(collection(adm, 'inbox/g1/replies'), { body: 'Trước 30/12', authorEmail: ADMIN, authorRole: 'admin' }));
  await assertSucceeds(updateDoc(doc(adm, 'inbox/g1'), { status: 'answered', replyCount: 1 }));
  await assertFails(updateDoc(doc(adm, 'inbox/g1'), { body: 'sửa' }));
  await assertFails(addDoc(collection(lec, 'inbox/g1/replies'), { body: 'x', authorEmail: LEC, authorRole: 'lecturer' }));
  await assertFails(addDoc(collection(sv2, 'inbox/g1/replies'), { body: 'x', authorEmail: SV2, authorRole: 'student' }));
  await assertFails(addDoc(collection(sv, 'inbox/g1/replies'), { body: 'x', authorEmail: SV, authorRole: 'admin' }));
  await assertSucceeds(addDoc(collection(sv, 'inbox/g1/replies'), { body: 'Cảm ơn', authorEmail: SV, authorRole: 'student' }));
  await assertSucceeds(getDocs(collection(sv, 'inbox/g1/replies')));
  await assertFails(getDocs(collection(sv2, 'inbox/g1/replies')));
  await assertFails(updateDoc(doc(sv, 'inbox/g1'), { status: 'answered' }));
  await assertSucceeds(updateDoc(doc(sv, 'inbox/g1'), { status: 'open', replyCount: 2 }));
  // Đã có trả lời thì SV không xóa được; admin xóa được
  await assertFails(deleteDoc(doc(sv, 'inbox/g1')));
  await assertSucceeds(deleteDoc(doc(adm, 'inbox/g1')));
});

test('câu hỏi chung: admin chia sẻ cho GV, GV chỉ xem (không trả lời, không tự chia sẻ)', async () => {
  const sv = as(SV), lec = as(LEC), lec2 = as(LEC2), adm = as(ADMIN);
  await assertSucceeds(setDoc(doc(sv, 'inbox/s1'), { title: 'Lịch thi', body: 'Khi nào thi?', authorEmail: SV, status: 'open', replyCount: 0 }));
  await assertSucceeds(addDoc(collection(adm, 'inbox/s1/replies'), { body: 'Tuần 12', authorEmail: ADMIN, authorRole: 'admin' }));
  await assertFails(getDoc(doc(lec, 'inbox/s1')));
  // Chỉ admin được chia sẻ; SV/GV không tự thêm mình
  await assertFails(updateDoc(doc(sv, 'inbox/s1'), { sharedWith: arrayUnion(LEC) }));
  await assertFails(updateDoc(doc(lec, 'inbox/s1'), { sharedWith: arrayUnion(LEC) }));
  await assertSucceeds(updateDoc(doc(adm, 'inbox/s1'), { sharedWith: arrayUnion(LEC) }));
  // GV được chia sẻ: xem câu hỏi + trả lời, truy vấn array-contains; GV khác thì không
  await assertSucceeds(getDoc(doc(lec, 'inbox/s1')));
  await assertSucceeds(getDocs(query(collection(lec, 'inbox'), where('sharedWith', 'array-contains', LEC))));
  await assertSucceeds(getDocs(collection(lec, 'inbox/s1/replies')));
  await assertFails(getDocs(collection(lec, 'inbox')));
  await assertFails(getDoc(doc(lec2, 'inbox/s1')));
  await assertFails(getDocs(collection(lec2, 'inbox/s1/replies')));
  // Chỉ xem: không trả lời, không sửa
  await assertFails(addDoc(collection(lec, 'inbox/s1/replies'), { body: 'x', authorEmail: LEC, authorRole: 'admin' }));
  await assertFails(updateDoc(doc(lec, 'inbox/s1'), { status: 'answered' }));
  // sharedWith phải là danh sách
  await assertFails(updateDoc(doc(adm, 'inbox/s1'), { sharedWith: LEC }));
});

test('xóa hẳn sinh viên (nút Xóa ở trang Sinh viên): chỉ admin', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await updateDoc(doc(db, 'rooms/r16b'), { extraStudentEmails: [SVX], removedStudentEmails: [SV] });
    await setDoc(doc(db, `rooms/r16b/roster/${SVX}`), { email: SVX, name: 'SVX' });
  });
  // Cùng các thao tác như api.deleteStudent trong js/data/firebase.js
  const del = (db, email, courses) => {
    const b = writeBatch(db);
    for (const c of courses) {
      b.delete(doc(db, `courses/${c}/students/${email}`));
      b.update(doc(db, `courses/${c}`), { studentCount: increment(-1) });
    }
    b.delete(doc(db, `rooms/r16b/roster/${email}`));
    b.update(doc(db, 'rooms/r16b'), { extraStudentEmails: arrayRemove(email), removedStudentEmails: arrayRemove(email) });
    b.delete(doc(db, `users/${email}`));
    return b.commit();
  };
  await assertFails(del(as(LEC), SV, ['k16']));
  await assertFails(del(as(LEC2), SVX, []));
  await assertFails(del(as(SV2), SV, ['k16']));
  await assertFails(deleteDoc(doc(as(SV), `users/${SV}`)));
  await assertFails(deleteDoc(doc(as(LEC), `users/${SV}`)));
  await assertSucceeds(del(as(ADMIN), SV, ['k16']));
  await assertSucceeds(del(as(ADMIN), SVX, []));
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    if ((await getDoc(doc(db, `users/${SV}`))).exists()) throw new Error('users doc còn');
    if ((await getDoc(doc(db, `rooms/r16b/roster/${SVX}`))).exists()) throw new Error('roster còn');
    const r = (await getDoc(doc(db, 'rooms/r16b'))).data();
    if (r.extraStudentEmails.length || r.removedStudentEmails.length) throw new Error('mảng môn còn email');
  });
});
