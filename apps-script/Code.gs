/**
 * Learning Dashboard – Backend Google Apps Script
 * ----------------------------------------------------------------------------
 * 1) Gửi email: có câu hỏi mới (→ GV phụ trách) / có câu trả lời (→ SV hỏi);
 *    câu hỏi chung (→ admin, hoặc ADMIN_EMAILS nếu đặt) / admin trả lời (→ SV hỏi).
 * 2) Tải tài liệu lên Google Drive (GV phụ trách hoặc admin).
 * 3) Sao lưu toàn bộ Firestore sang Google Sheet này (thủ công + hằng ngày).
 * 4) Nhập tài khoản GV/SV từ tab GiangVien/SinhVien của Sheet này lên Firestore (menu Learning Dashboard).
 * 6) Lịch học dạng link đăng ký (.ics) để Google Calendar / Apple Calendar tự cập nhật theo app (doGet ?ics=…).
 * 5) Đăng nhập bằng mật khẩu: tạo đăng nhập Email/Password với mật khẩu mặc định (knn2026) cho mọi tài khoản;
 *    tra MSSV → email khi đăng nhập (chỉ trả email khi MSSV + mật khẩu đúng).
 *
 * Mọi yêu cầu từ web app phải kèm Firebase ID token; script xác minh token,
 * đọc hồ sơ users/{email} và kiểm tra quyền trước khi làm bất cứ việc gì.
 * Script đọc/ghi Firestore bằng quyền của tài khoản triển khai (chủ dự án Firebase).
 *
 * Script Properties cần đặt (Project Settings → Script Properties):
 *   FIREBASE_API_KEY  – apiKey trong cấu hình web Firebase (bắt buộc)
 *   APP_URL           – địa chỉ web app, vd https://l2practice.github.io/student-dashboard/
 *   DEFAULT_PASSWORD  – (tùy chọn) mật khẩu mặc định cho tài khoản mới, mặc định knn2026
 *   DRIVE_FOLDER_ID   – (tùy chọn) thư mục Drive chứa tài liệu; để trống sẽ tự tạo
 *   ADMIN_EMAILS      – (tùy chọn) email nhận câu hỏi chung, phân cách bằng dấu phẩy; để trống = mọi admin
 * Xem docs/SETUP.md để biết các bước triển khai.
 */
const PROJECT_ID = 'student-dashboard-21394';
const FS_ROOT = 'projects/' + PROJECT_ID + '/databases/(default)/documents';
const FS_URL = 'https://firestore.googleapis.com/v1/' + FS_ROOT;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const prop_ = (k, d) => PropertiesService.getScriptProperties().getProperty(k) || d || '';
const appUrl_ = () => { const u = prop_('APP_URL', 'https://l2practice.github.io/student-dashboard/'); return u.endsWith('/') ? u : u + '/'; };

// ============================ Web App ============================
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.ics) {
    try { return ContentService.createTextOutput(icsFeed_(p.u, p.k)).setMimeType(ContentService.MimeType.ICAL); }
    catch (err) { console.error(err); return ContentService.createTextOutput('ERROR: ' + (err && err.message || err)).setMimeType(ContentService.MimeType.TEXT); }
  }
  return json_({ ok: true, service: 'Learning Dashboard backend' });
}

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    // Thao tác duy nhất không cần đăng nhập trước: đăng nhập bằng MSSV.
    if (req.action === 'loginLookup') return json_(Object.assign({ ok: true }, loginLookup_(req)));
    const email = verifyIdToken_(req.idToken);
    const user = fsGet_('users/' + email);
    if (!user || !user.role) throw new Error('Tài khoản chưa được cấp quyền');
    let out;
    switch (req.action) {
      case 'notifyQuestion': out = notifyQuestion_(email, user, req); break;
      case 'notifyReply': out = notifyReply_(email, user, req); break;
      case 'notifyInbox': out = notifyInbox_(email, user, req); break;
      case 'notifyInboxReply': out = notifyInboxReply_(email, user, req); break;
      case 'notifyInboxShare': out = notifyInboxShare_(email, user, req); break;
      case 'upload': out = upload_(email, user, req); break;
      case 'backup':
        if (user.role !== 'admin') throw new Error('Chỉ GV admin được sao lưu');
        out = { count: backupAll() }; break;
      case 'issuePasswords': out = issuePasswords_(user, req); break;
      case 'deleteStudentAuth':
        if (user.role !== 'admin') throw new Error('Chỉ GV admin được xóa sinh viên');
        out = deleteStudentAuth_(req.email); break;
      case 'ping': out = { email: email, role: user.role }; break;
      case 'icsLink': out = { token: icsToken_(email, user) }; break;
      case 'testMail':
        if (user.role !== 'admin') throw new Error('Chỉ admin được gửi email thử');
        out = testMail_(email, user); break;
      default: throw new Error('Thao tác không hợp lệ');
    }
    return json_(Object.assign({ ok: true }, out));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err && err.message || err), code: (err && err.code) || '' });
  }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ============================ Xác thực ============================
/** Xác minh Firebase ID token qua Identity Toolkit → email (chữ thường). */
function verifyIdToken_(idToken) {
  if (!idToken) throw new Error('Thiếu token đăng nhập');
  const cache = CacheService.getScriptCache();
  const key = 'tok_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken));
  const hit = cache.get(key);
  if (hit) return hit;
  const res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey_()), {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: idToken }), muteHttpExceptions: true,
  });
  const body = JSON.parse(res.getContentText() || '{}');
  const u = body.users && body.users[0];
  if (res.getResponseCode() !== 200 || !u || !u.email) throw new Error('Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
  if (!u.emailVerified) throw new Error('Email chưa được xác minh');
  const email = String(u.email).toLowerCase();
  cache.put(key, email, 300);
  return email;
}

function apiKey_() {
  const k = prop_('FIREBASE_API_KEY');
  if (!k) throw new Error('Chưa đặt FIREBASE_API_KEY trong Script Properties');
  return k;
}

// ============================ Đăng nhập bằng mật khẩu ============================
/*
 * - Mỗi tài khoản trong users/ được tạo thêm đăng nhập Email/Password trong Firebase Authentication với
 *   MẬT KHẨU MẶC ĐỊNH chung (Script Property DEFAULT_PASSWORD, mặc định "knn2026"). Không gửi email.
 *   Hồ sơ users/{email} được đánh dấu mustChangePassword = true → web app bắt đổi mật khẩu lần đầu.
 * - Gmail vẫn đăng nhập bằng Google được như cũ; mật khẩu chỉ là cách thứ hai.
 * - Gọi Admin API của Identity Toolkit bằng OAuth token của tài khoản chạy script → tài khoản đó cần
 *   vai trò IAM "Firebase Authentication Admin" (roles/firebaseauth.admin) trên project Firebase.
 * - Đăng nhập bằng MSSV: client gửi MSSV + mật khẩu; script tìm email theo MSSV rồi thử mật khẩu với
 *   Firebase. Chỉ khi đúng cả hai mới trả về email (client đăng nhập lại bằng email đó). Sai MSSV hay sai
 *   mật khẩu đều trả cùng một thông báo.
 */
const defaultPassword_ = () => prop_('DEFAULT_PASSWORD', 'knn2026');
const AUTH_ADMIN_URL = 'https://identitytoolkit.googleapis.com/v1/projects/' + PROJECT_ID;
const LOGIN_MAX_FAILS = 10;      // số lần sai tối đa cho một MSSV …
const LOGIN_LOCK_SECONDS = 900;  // … trong 15 phút

function loginLookup_(req) {
  const id = String(req.id || '').trim();
  const pw = String(req.password || '');
  const bad = () => {
    Utilities.sleep(300 + Math.floor(Math.random() * 400)); // làm mờ chênh lệch thời gian giữa "sai MSSV" và "sai mật khẩu"
    const e = new Error('MSSV hoặc mật khẩu không đúng'); e.code = 'bad'; return e;
  };
  if (!/^[A-Za-z0-9._-]{2,30}$/.test(id) || !pw || pw.length > 128) throw bad();
  const cache = CacheService.getScriptCache();
  const key = 'login_' + id.toLowerCase();
  const fails = Number(cache.get(key) || 0);
  if (fails >= LOGIN_MAX_FAILS) { const e = new Error('Sai quá nhiều lần. Vui lòng thử lại sau 15 phút.'); e.code = 'throttled'; throw e; }
  const hits = fsQueryEq_('users', 'studentId', id).filter((u) => u.role === 'student');
  const email = hits.length === 1 ? hits[0]._path.split('/')[1] : '';
  if (email && passwordOk_(email, pw)) { cache.remove(key); return { email: email }; }
  cache.put(key, String(fails + 1), LOGIN_LOCK_SECONDS);
  throw bad();
}

function passwordOk_(email, password) {
  const res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(apiKey_()), {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ email: email, password: password, returnSecureToken: true }),
  });
  return res.getResponseCode() === 200;
}

/** Web app (admin): tạo tài khoản mật khẩu mặc định. force = đặt lại về mật khẩu mặc định kể cả khi đã có. */
function issuePasswords_(user, req) {
  if (user.role === 'lecturer') return issueForNewStudents_(req);
  if (user.role !== 'admin') throw new Error('Chỉ GV admin được đặt lại mật khẩu');
  const emails = [];
  (req.emails || []).forEach((x) => {
    const e = String(x || '').trim().toLowerCase();
    if (EMAIL_RE_.test(e) && emails.indexOf(e) < 0) emails.push(e);
  });
  if (emails.length > 200) throw new Error('Tối đa 200 email mỗi lần');
  return issuePasswordsFor_(emails, !!req.force);
}

/**
 * GV thêm SV mới vào môn → tạo mật khẩu mặc định cho SV đó. Chỉ cho hồ sơ vai trò student CHƯA có mật khẩu
 * (không đặt lại được mật khẩu người khác), tối đa 50 email mỗi lần.
 */
function issueForNewStudents_(req) {
  const emails = (req.emails || []).map((x) => String(x || '').trim().toLowerCase()).filter((e) => EMAIL_RE_.test(e)).slice(0, 50);
  const ok = emails.filter((e) => { const u = fsGet_('users/' + e); return u && u.role === 'student' && !u.passwordIssuedAt; });
  return issuePasswordsFor_(ok, false);
}

/** Menu Sheet: tạo đăng nhập mật khẩu mặc định cho mọi tài khoản chưa có. */
function issuePendingPasswords() {
  const pending = fsList_('users').filter(needsPassword_).map((u) => u._path.split('/')[1]);
  const r = issuePasswordsFor_(pending, false);
  alert_(passwordSummary_(r));
  return r;
}
const needsPassword_ = (u) => !!u.role && !u.passwordIssuedAt;
function passwordSummary_(r) {
  return 'Mật khẩu mặc định: đã tạo ' + r.sent.length +
    (r.failed.length ? ', lỗi ' + r.failed.length + ' (' + r.failed.slice(0, 3).join('; ') + (r.failed.length > 3 ? '…' : '') + ')' : '') + '.';
}

function issuePasswordsFor_(emails, force) {
  const out = { sent: [], skipped: [], failed: [] };
  const pw = defaultPassword_();
  const started = Date.now();
  emails.forEach((email) => {
    try {
      if (Date.now() - started > 4.5 * 60 * 1000) throw new Error('hết thời gian chạy, hãy chạy lại');
      const u = fsGet_('users/' + email);
      if (!u || !u.role) throw new Error('chưa có trong hệ thống');
      if (!force && u.passwordIssuedAt) { out.skipped.push(email); return; }
      setAuthPassword_(email, pw, u.name);
      fsPatch_('users/' + email, { mustChangePassword: true, passwordIssuedAt: new Date() });
      out.sent.push(email);
    } catch (e) { out.failed.push(email + ': ' + e.message); }
  });
  return out;
}

function authAdmin_(path, body) {
  const res = UrlFetchApp.fetch(AUTH_ADMIN_URL + path, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT_ID },
  });
  const code = res.getResponseCode();
  if (code === 403) throw new Error('Firebase Auth 403: tài khoản chạy script (' + runnerEmail_() + ') thiếu vai trò IAM "Firebase Authentication Admin"');
  if (code >= 300) throw new Error('Firebase Auth ' + code + ': ' + res.getContentText().slice(0, 200));
  return JSON.parse(res.getContentText() || '{}');
}
function runnerEmail_() { try { return Session.getEffectiveUser().getEmail() || '?'; } catch (e) { return '?'; } }

/** Tạo tài khoản Email/Password, hoặc đặt lại mật khẩu nếu email đã có tài khoản (vd. từng đăng nhập bằng link). */
function setAuthPassword_(email, password, name) {
  const found = authAdmin_('/accounts:lookup', { email: [email] }).users || [];
  // emailVerified = true: email do admin nhập (rules yêu cầu email_verified). Mật khẩu mặc định phải đổi ở lần đăng nhập đầu.
  if (found.length) authAdmin_('/accounts:update', { localId: found[0].localId, password: password, emailVerified: true });
  else authAdmin_('/accounts', { email: email, password: password, emailVerified: true, displayName: name || undefined });
}

/**
 * Web app (admin) xóa sinh viên: web app xóa dữ liệu Firestore (rules chỉ cho admin), script xóa tài khoản
 * đăng nhập trong Firebase Authentication. Gọi TRƯỚC khi xóa hồ sơ để còn kiểm tra được vai trò.
 */
function deleteStudentAuth_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE_.test(email)) throw new Error('Email không hợp lệ');
  const u = fsGet_('users/' + email);
  if (u && u.role !== 'student') throw new Error('Chỉ xóa được tài khoản sinh viên');
  return { authDeleted: deleteAuthAccount_(email) };
}

/** Xóa tài khoản Firebase Auth theo email (mật khẩu và/hoặc Google). true nếu có tài khoản để xóa. */
function deleteAuthAccount_(email) {
  const found = authAdmin_('/accounts:lookup', { email: [email] }).users || [];
  found.forEach((a) => authAdmin_('/accounts:delete', { localId: a.localId }));
  return found.length > 0;
}

/** Gỡ SV khỏi danh sách riêng của mọi môn (rooms/{id}/roster, extraStudentEmails, removedStudentEmails). */
function removeFromRooms_(email) {
  const rooms = {};
  ['extraStudentEmails', 'removedStudentEmails'].forEach((f) => fsRoomsWith_(f, email).forEach((r) => { rooms[r._path.split('/')[1]] = r; }));
  Object.keys(rooms).forEach((id) => {
    const r = rooms[id];
    const drop = (a) => (a || []).filter((e) => e !== email);
    fsDelete_('rooms/' + id + '/roster/' + email);
    fsPatch_('rooms/' + id, { extraStudentEmails: drop(r.extraStudentEmails), removedStudentEmails: drop(r.removedStudentEmails) });
  });
}

// ============================ Email ============================
// Mọi email chỉ để báo tin (kèm trích đoạn); nội dung đầy đủ nằm trong ứng dụng.
function notifyQuestion_(email, user, req) {
  const room = mustRoom_(req.roomId);
  const qPath = 'rooms/' + req.roomId + '/questions/' + req.questionId;
  const q = fsGet_(qPath);
  if (!q) throw new Error('Không tìm thấy câu hỏi');
  if (q.authorEmail !== email) throw new Error('Không có quyền');
  if (q.notifiedAt) return { skipped: 'already' };
  const to = (room.lecturerEmails || []).filter(Boolean);
  if (to.length) mail_(to, '[Learning Dashboard] Câu hỏi mới – ' + room.subjectName + ': ' + q.title, {
    heading: 'Câu hỏi mới', badge: room.subjectName + (room.courseCode ? ' · ' + room.courseCode : ''),
    intro: 'Sinh viên vừa đặt câu hỏi trong môn bạn phụ trách.',
    blocks: [{ who: studentLabel_(q), title: q.title, body: q.body, kind: 'student' }],
    url: link_(req.roomId, req.questionId), cta: 'Mở câu hỏi và trả lời',
  });
  fsPatch_(qPath, { notifiedAt: new Date() });
  return { sent: to.length };
}

function notifyReply_(email, user, req) {
  const room = mustRoom_(req.roomId);
  const qPath = 'rooms/' + req.roomId + '/questions/' + req.questionId;
  const q = fsGet_(qPath);
  if (!q) throw new Error('Không tìm thấy câu hỏi');
  const count = Number(q.replyCount || 0);
  if (Number(q.notifiedReplies || 0) >= count) return { skipped: 'already' };
  const replies = fsList_(qPath + '/replies').sort((a, b) => toMs_(a.createdAt) - toMs_(b.createdAt));
  const last = replies[replies.length - 1];
  if (!last || last.authorEmail !== email) throw new Error('Không có quyền');
  const isStaff = user.role === 'admin' || (room.lecturerEmails || []).indexOf(email) >= 0;
  const badge = room.subjectName + (room.courseCode ? ' · ' + room.courseCode : '');
  const asked = { who: studentLabel_(q), title: q.title, body: q.body, kind: 'quote' };
  let to;
  if (isStaff) {
    to = [q.authorEmail];
    mail_(to, '[Learning Dashboard] Giảng viên đã trả lời: ' + q.title, {
      heading: 'Câu hỏi của bạn đã có trả lời', badge: badge, intro: 'Chào ' + (q.authorName || 'bạn') + ', giảng viên đã trả lời câu hỏi của bạn.',
      blocks: [asked, { who: last.authorName + ' · Giảng viên', body: last.body, kind: 'staff' }],
      url: link_(req.roomId, req.questionId), cta: 'Xem câu trả lời',
    });
  } else if (email === q.authorEmail) {
    to = (room.lecturerEmails || []).filter(Boolean);
    if (to.length) mail_(to, '[Learning Dashboard] Sinh viên hỏi thêm: ' + q.title, {
      heading: 'Sinh viên hỏi thêm', badge: badge, intro: 'Sinh viên vừa hỏi thêm trong một câu hỏi của môn bạn phụ trách.',
      blocks: [asked, { who: studentLabel_(q), body: last.body, kind: 'student' }],
      url: link_(req.roomId, req.questionId), cta: 'Mở câu hỏi',
    });
  } else throw new Error('Không có quyền');
  fsPatch_(qPath, { notifiedReplies: count });
  return { sent: to.length };
}

// ---- Câu hỏi chung (inbox/{id}) gửi Ban quản lý ----
/** Email các tài khoản admin; có thể đặt Script Property ADMIN_EMAILS (phân cách bằng dấu phẩy) để chỉ định người nhận. */
function adminEmails_() {
  const fixed = prop_('ADMIN_EMAILS').split(/[,;\s]+/).filter(Boolean);
  if (fixed.length) return fixed;
  const q = { from: [{ collectionId: 'users' }], where: { fieldFilter: { field: { fieldPath: 'role' }, op: 'EQUAL', value: { stringValue: 'admin' } } } };
  const res = fsFetch_(FS_URL + ':runQuery', { method: 'post', payload: JSON.stringify({ structuredQuery: q }) }) || [];
  return res.filter((r) => r.document).map((r) => r.document.name.split('/').pop());
}
const inboxLink_ = (id) => appUrl_() + '#/inbox/' + encodeURIComponent(id);
const studentLabel_ = (q) => (q.authorName || q.authorEmail) + (q.studentId ? ' · ' + q.studentId : '');

function notifyInbox_(email, user, req) {
  const path = 'inbox/' + req.inboxId;
  const q = req.inboxId && fsGet_(path);
  if (!q) throw new Error('Không tìm thấy câu hỏi');
  if (q.authorEmail !== email) throw new Error('Không có quyền');
  if (q.notifiedAt) return { skipped: 'already' };
  const to = adminEmails_();
  if (to.length) mail_(to, '[Learning Dashboard] Câu hỏi gửi admin: ' + q.title, {
    heading: 'Câu hỏi mới gửi admin', badge: 'Gửi Ban quản lý',
    intro: 'Sinh viên vừa gửi câu hỏi chung cho Ban quản lý chương trình.',
    blocks: [{ who: studentLabel_(q) + ' · ' + q.authorEmail, title: q.title, body: q.body, kind: 'student' }],
    url: inboxLink_(req.inboxId), cta: 'Mở câu hỏi và trả lời',
  });
  fsPatch_(path, { notifiedAt: new Date() });
  return { sent: to.length };
}

function notifyInboxReply_(email, user, req) {
  const path = 'inbox/' + req.inboxId;
  const q = req.inboxId && fsGet_(path);
  if (!q) throw new Error('Không tìm thấy câu hỏi');
  const count = Number(q.replyCount || 0);
  if (Number(q.notifiedReplies || 0) >= count) return { skipped: 'already' };
  const replies = fsList_(path + '/replies').sort((a, b) => toMs_(a.createdAt) - toMs_(b.createdAt));
  const last = replies[replies.length - 1];
  if (!last || last.authorEmail !== email) throw new Error('Không có quyền');
  const asked = { who: studentLabel_(q), title: q.title, body: q.body, kind: 'quote' };
  let to;
  if (user.role === 'admin') {
    to = [q.authorEmail];
    mail_(to, '[Learning Dashboard] Ban quản lý đã trả lời: ' + q.title, {
      heading: 'Câu hỏi của bạn đã có trả lời', badge: 'Câu hỏi gửi admin',
      intro: 'Chào ' + (q.authorName || 'bạn') + ', Ban quản lý chương trình đã trả lời câu hỏi của bạn.',
      blocks: [asked, { who: last.authorName + ' · Ban quản lý', body: last.body, kind: 'staff' }],
      url: inboxLink_(req.inboxId), cta: 'Xem câu trả lời',
    });
  } else if (email === q.authorEmail) {
    to = adminEmails_();
    if (to.length) mail_(to, '[Learning Dashboard] Sinh viên hỏi thêm: ' + q.title, {
      heading: 'Sinh viên hỏi thêm', badge: 'Câu hỏi gửi admin', intro: 'Sinh viên vừa hỏi thêm trong một câu hỏi gửi admin.',
      blocks: [asked, { who: studentLabel_(q), body: last.body, kind: 'student' }],
      url: inboxLink_(req.inboxId), cta: 'Mở câu hỏi',
    });
  } else throw new Error('Không có quyền');
  fsPatch_(path, { notifiedReplies: count });
  return { sent: (to || []).length };
}

/**
 * Admin chia sẻ câu hỏi chung cho giảng viên (để nắm thông tin, không cần trả lời).
 * Web app ghi inbox.sharedWith (rules chỉ cho admin); ở đây gửi email cho người mới được thêm
 * (sharedWith − sharedNotified), chỉ gửi cho tài khoản giảng viên/admin có thật.
 */
function notifyInboxShare_(email, user, req) {
  if (user.role !== 'admin') throw new Error('Chỉ admin được chia sẻ câu hỏi chung');
  const path = 'inbox/' + req.inboxId;
  const q = req.inboxId && fsGet_(path);
  if (!q) throw new Error('Không tìm thấy câu hỏi');
  const done = q.sharedNotified || [];
  const fresh = (q.sharedWith || []).filter((e) => done.indexOf(e) < 0);
  if (!fresh.length) return { skipped: 'already' };
  const staff = fresh.filter((e) => { const u = fsGet_('users/' + e); return u && (u.role === 'lecturer' || u.role === 'admin'); });
  const replies = fsList_(path + '/replies').sort((a, b) => toMs_(a.createdAt) - toMs_(b.createdAt));
  const lastStaff = replies.filter((r) => r.authorRole === 'admin').pop();
  const blocks = [{ who: studentLabel_(q), title: q.title, body: q.body, kind: lastStaff ? 'quote' : 'student' }];
  if (lastStaff) blocks.push({ who: lastStaff.authorName + ' · Ban quản lý', body: lastStaff.body, kind: 'staff' });
  if (staff.length) mail_(staff, '[Learning Dashboard] Chia sẻ để nắm thông tin: ' + q.title, {
    heading: 'Ban quản lý chia sẻ một câu hỏi', badge: 'Để biết · không cần trả lời',
    intro: (user.name || email) + ' chia sẻ câu hỏi chung của sinh viên' + (lastStaff ? ' và câu trả lời' : '') +
      ' để thầy/cô nắm thông tin.',
    note: req.note ? String(req.note).slice(0, 1000) : '',
    blocks: blocks, url: inboxLink_(req.inboxId), cta: 'Xem trên Learning Dashboard',
  });
  fsPatch_(path, { sharedNotified: done.concat(fresh) });
  return { sent: staff.length };
}

/** Nút "Kiểm tra email" (Cài đặt): gửi một email thử cho admin đang bấm và báo cấu hình liên quan. */
// ---------------- Lịch học dạng đăng ký (.ics) ----------------
// Link riêng cho từng người: ?ics=1&u=<email>&k=<mã>. Mã = HMAC(email, ICS_SECRET) nên không đoán được; đổi
// hồ sơ users/{email}.icsVersion (tăng 1) để vô hiệu link cũ. ICS_SECRET tự tạo lần đầu và lưu trong Script Properties.
function icsSecret_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('ICS_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); props.setProperty('ICS_SECRET', s); }
  return s;
}
function icsToken_(email, user) {
  const sig = Utilities.computeHmacSha256Signature(email + ':' + (user.icsVersion || 0), icsSecret_());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, '').slice(0, 32);
}

function icsFeed_(u, k) {
  const email = String(u || '').trim().toLowerCase();
  if (!EMAIL_RE_.test(email) || !k) throw new Error('Link lịch không hợp lệ');
  const cache = CacheService.getScriptCache();
  const key = 'ics_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, email + k));
  const hit = cache.get(key);
  if (hit) return hit;
  const user = fsGet_('users/' + email);
  if (!user || !user.role || icsToken_(email, user) !== k) throw new Error('Link lịch không hợp lệ hoặc đã bị thu hồi');
  const rooms = icsRooms_(email, user);
  const byId = {};
  rooms.forEach((r) => { byId[r._path.split('/')[1]] = r; });
  // Lấy buổi học của mọi phòng bằng một truy vấn nhóm, giữ các buổi từ 60 ngày trước trở đi.
  const from = Utilities.formatDate(new Date(Date.now() - 60 * 864e5), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
  const sessions = fsGroup_('sessions').filter((x) => {
    const rid = x._path.split('/')[1];
    return byId[rid] && x.date >= from;
  }).map((x) => Object.assign(x, { _room: byId[x._path.split('/')[1]], _id: x._path.split('/')[3] }));
  const text = icsText_(sessions, 'Lịch học – ' + (user.name || email));
  if (text.length < 90000) cache.put(key, text, 900); // 15 phút
  return text;
}

/** Phòng của người dùng: SV theo khóa (+ môn được GV thêm riêng, − môn bị gỡ); GV theo phân công; admin mọi khóa chưa kết thúc. */
function icsRooms_(email, user) {
  if (user.role === 'lecturer') return fsRoomsOfLecturer_(email);
  const all = fsList_('rooms');
  if (user.role === 'admin') {
    const ended = {};
    fsList_('courses').forEach((c) => { if (c.status === 'ended') ended[c._path.split('/')[1]] = 1; });
    return all.filter((r) => !ended[r.courseId]);
  }
  const mine = user.courseIds || [];
  return all.filter((r) => {
    if ((r.removedStudentEmails || []).indexOf(email) >= 0) return false;
    return mine.indexOf(r.courseId) >= 0 || (r.extraStudentEmails || []).indexOf(email) >= 0;
  });
}

function icsStamp_(date, time) {
  const d = String(date).split('-').map(Number), t = String(time || '00:00').split(':').map(Number);
  const x = new Date(Date.UTC(d[0], d[1] - 1, d[2], t[0] - 7, t[1])); // giờ Việt Nam (UTC+7) → UTC
  return Utilities.formatDate(x, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
}
const icsEsc_ = (v) => String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function icsFold_(line) {
  const bytes = (c) => unescape(encodeURIComponent(c)).length;
  const out = []; let cur = '', len = 0;
  for (const ch of line) {
    const n = bytes(ch);
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}
function icsText_(sessions, calName) {
  const now = Utilities.formatDate(new Date(), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DNU//Learning Dashboard//VI', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:' + icsEsc_(calName), 'X-WR-TIMEZONE:Asia/Ho_Chi_Minh', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H'];
  sessions.forEach((s) => {
    const r = s._room, rid = r._path.split('/')[1];
    const url = appUrl_() + '#/room/' + encodeURIComponent(rid) + '/overview';
    const lect = (r.lecturers || []).map((l) => l.name).join(', ');
    const where = [s.campus, s.location].filter(Boolean).join(' – ') || (s.mode === 'online' ? (s.link || 'Online') : '');
    const desc = [s.topic && 'Nội dung: ' + s.topic, lect && 'Giảng viên: ' + lect, s.link && 'Link học: ' + s.link, 'Learning Dashboard: ' + url].filter(Boolean).join('\n');
    lines.push('BEGIN:VEVENT', 'UID:' + rid + '-' + s._id + '@learning-dashboard', 'DTSTAMP:' + now,
      'DTSTART:' + icsStamp_(s.date, s.start), 'DTEND:' + icsStamp_(s.date, s.end || s.start),
      'SUMMARY:' + icsEsc_(r.subjectName), 'DESCRIPTION:' + icsEsc_(desc));
    if (where) lines.push('LOCATION:' + icsEsc_(where));
    lines.push('URL:' + url, 'END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.map(icsFold_).join('\r\n') + '\r\n';
}

function testMail_(email, user) {
  const sender = runnerEmail_();
  const admins = adminEmails_();
  mail_([email], '[Learning Dashboard] Email thử', {
    heading: 'Email thử thành công', badge: 'Kiểm tra cấu hình',
    intro: 'Nếu bạn đọc được email này, Apps Script đã gửi email được. Email thông báo hỏi đáp sẽ gửi từ tài khoản ' + sender + '.',
    blocks: [{ who: 'Cấu hình hiện tại', body: 'Người gửi: ' + sender + '\nAdmin nhận câu hỏi chung: ' + (admins.join(', ') || '(chưa có)') + '\nĐịa chỉ ứng dụng: ' + appUrl_(), kind: 'quote' }],
    url: appUrl_(), cta: 'Mở Learning Dashboard',
  });
  return { to: email, sender: sender, admins: admins, quota: MailApp.getRemainingDailyQuota(), appUrl: appUrl_() };
}

function link_(roomId, qid) { return appUrl_() + '#/room/' + encodeURIComponent(roomId) + '/qa/' + encodeURIComponent(qid); }

/**
 * Dựng và gửi email HTML (bảng + style inline để hiển thị đúng trên Gmail/Outlook/điện thoại).
 * o = { heading, badge, intro, note, blocks: [{ who, title?, body, kind: student|staff|quote }], url, cta }
 */
function mail_(to, subject, o) {
  // SV nhập không có email mang địa chỉ thay thế …@noemail.invalid: không gửi tới đó.
  to = to.filter((e) => !/@noemail\.invalid$/i.test(e));
  if (!to.length) return;
  MailApp.sendEmail({ to: to.join(','), subject: subject, htmlBody: mailHtml_(o), body: mailText_(o), name: 'Learning Dashboard' });
}
function mailHtml_(o) {
  const clip = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n) + '…' : s; };
  const para = (s) => esc_(s).replace(/\n/g, '<br>');
  const color = { student: '#f26a35', staff: '#2f9e6b', quote: '#c4cdd9' };
  const block = (b) =>
    '<tr><td style="padding:0 0 14px">' +
    '<div style="font-size:12px;color:#667085;margin:0 0 6px">' + esc_(b.who) + '</div>' +
    '<div style="background:' + (b.kind === 'quote' ? '#f7f9fc' : b.kind === 'staff' ? '#eefaf4' : '#fff6f1') +
    ';border-left:4px solid ' + color[b.kind || 'student'] + ';border-radius:10px;padding:14px 16px;color:' + (b.kind === 'quote' ? '#475467' : '#1d2939') + ';font-size:14px;line-height:1.55">' +
    (b.title ? '<div style="font-weight:bold;font-size:15px;margin:0 0 6px;color:#1d2939">' + esc_(b.title) + '</div>' : '') +
    para(clip(b.body, b.kind === 'quote' ? 300 : 1500)) + '</div></td></tr>';
  return '<!doctype html><html><body style="margin:0;padding:0;background:#eef2f7">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7;padding:24px 12px;font-family:\'Segoe UI\',Arial,sans-serif">' +
    '<tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">' +
    // Đầu thư
    '<tr><td style="background:#3a5372;border-radius:14px 14px 0 0;padding:18px 24px">' +
    '<table role="presentation" width="100%"><tr><td style="color:#fff;font-size:18px;font-weight:bold">' +
    '<img src="' + appUrl_() + 'assets/img/dnu-logo.png" width="34" height="34" alt="DNU" style="vertical-align:middle;border-radius:50%;background:#fff;margin-right:10px">Learning Dashboard</td>' +
    '<td align="right" style="color:#c9d6e6;font-size:12px">Trường Đại học Đồng Nai</td></tr></table></td></tr>' +
    // Thân thư
    '<tr><td style="background:#fff;padding:24px 24px 8px">' +
    (o.badge ? '<div style="display:inline-block;background:#fff1ea;color:#c2410c;font-size:12px;font-weight:bold;padding:4px 10px;border-radius:999px;margin-bottom:10px">' + esc_(o.badge) + '</div>' : '') +
    '<div style="font-size:21px;font-weight:bold;color:#1d2939;margin:0 0 6px">' + esc_(o.heading) + '</div>' +
    '<div style="font-size:14px;color:#475467;line-height:1.55;margin:0 0 18px">' + esc_(o.intro) + '</div>' +
    (o.note ? '<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:10px 14px;font-size:13px;color:#92400e;margin:0 0 16px"><b>Ghi chú:</b> ' + para(o.note) + '</div>' : '') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + o.blocks.map(block).join('') + '</table>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 22px"><tr><td style="background:#f26a35;border-radius:10px">' +
    '<a href="' + esc_(o.url) + '" style="display:inline-block;padding:12px 22px;color:#fff;font-weight:bold;font-size:14px;text-decoration:none">' + esc_(o.cta) + ' →</a></td></tr></table>' +
    '</td></tr>' +
    // Chân thư
    '<tr><td style="background:#f7f9fc;border-radius:0 0 14px 14px;border-top:1px solid #e5eaf1;padding:14px 24px;font-size:12px;color:#98a2b3;line-height:1.5">' +
    'Email tự động từ Learning Dashboard — vui lòng không trả lời email này. Hãy trả lời trực tiếp trên ứng dụng.<br>' +
    'Chương trình Đào tạo thường xuyên · Sư phạm Tiếng Anh</td></tr>' +
    '</table></td></tr></table></body></html>';
}
/** Bản văn bản thuần cho ứng dụng mail không hiển thị HTML. */
function mailText_(o) {
  return [o.heading, o.intro, o.note ? 'Ghi chú: ' + o.note : '']
    .concat(o.blocks.map((b) => '— ' + b.who + '\n' + (b.title ? b.title + '\n' : '') + b.body))
    .concat([o.cta + ': ' + o.url, '', 'Email tự động từ Learning Dashboard — vui lòng không trả lời email này.'])
    .filter((x) => x !== '').join('\n\n');
}
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// ============================ Tải tài liệu ============================
function upload_(email, user, req) {
  const room = mustRoom_(req.roomId);
  const isStaff = user.role === 'admin' || (room.lecturerEmails || []).indexOf(email) >= 0;
  if (!isStaff) throw new Error('Chỉ giảng viên phụ trách được tải tài liệu');
  const course = fsGet_('courses/' + room.courseId) || {};
  if (user.role !== 'admin' && course.status === 'ended' && course.readOnly !== false) throw new Error('Khóa học đã kết thúc (chỉ xem)');
  const bytes = Utilities.base64Decode(req.data || '');
  if (!bytes.length) throw new Error('Tệp rỗng');
  if (bytes.length > MAX_UPLOAD_BYTES) throw new Error('Tệp vượt quá 20 MB');
  const name = String(req.filename || 'tai-lieu').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 180);
  const folder = roomFolder_(room, req.roomId);
  const file = folder.createFile(Utilities.newBlob(bytes, req.mimeType || 'application/octet-stream', name));
  file.setDescription('Tải lên bởi ' + email + ' qua Learning Dashboard');
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { url: file.getUrl(), fileId: file.getId(), size: bytes.length };
}

function roomFolder_(room, roomId) {
  const props = PropertiesService.getScriptProperties();
  let rootId = props.getProperty('DRIVE_FOLDER_ID');
  let root;
  try { root = rootId ? DriveApp.getFolderById(rootId) : null; } catch (e) { root = null; }
  if (!root) { root = DriveApp.createFolder('Learning Dashboard – Tài liệu'); props.setProperty('DRIVE_FOLDER_ID', root.getId()); }
  const name = (room.courseCode || room.courseId) + ' – ' + room.subjectName + ' [' + roomId + ']';
  const it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}

// ============================ Sao lưu Google Sheet ============================
/** Sao lưu toàn bộ dữ liệu. Chạy tay trong trình soạn thảo, từ web app (admin) hoặc theo lịch. */
function backupAll() {
  const ss = sheet_();
  const sets = [
    ['Users', fsList_('users')],
    ['Courses', fsList_('courses')],
    ['CourseStudents', fsGroup_('students')],
    ['RoomStudents', fsGroup_('roster')],
    ['Rooms', fsList_('rooms')],
    ['Announcements', fsGroup_('announcements')],
    ['Sessions', fsGroup_('sessions')],
    ['Materials', fsGroup_('materials')],
    ['Questions', fsGroup_('questions')],
    ['Replies', fsGroup_('replies')],
  ];
  let total = 0;
  sets.forEach(([name, docs]) => { writeSheet_(ss, name, docs); total += docs.length; });
  const meta = ss.getSheetByName('_Backup') || ss.insertSheet('_Backup', 0);
  meta.appendRow([new Date(), total].concat(sets.map(([n, d]) => n + ': ' + d.length)));
  return total;
}

function writeSheet_(ss, name, docs) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  const keys = ['_path'];
  docs.forEach((d) => Object.keys(d).forEach((k) => { if (k !== '_path' && keys.indexOf(k) < 0) keys.push(k); }));
  const cell = (v) => v == null ? '' : v instanceof Date ? v : typeof v === 'object' ? JSON.stringify(v) : v;
  const rows = [keys].concat(docs.map((d) => keys.map((k) => { const v = cell(d[k]); return typeof v === 'string' && v.length > 49000 ? v.slice(0, 49000) : v; })));
  sh.clearContents();
  sh.getRange(1, 1, rows.length, keys.length).setValues(rows);
  sh.getRange(1, 1, 1, keys.length).setFontWeight('bold').setBackground('#f26a35').setFontColor('#ffffff');
  sh.setFrozenRows(1);
}

function sheet_() {
  const id = prop_('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

/** Chạy 1 lần để tạo lịch sao lưu tự động lúc 2 giờ sáng mỗi ngày. */
function installDailyBackup() {
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'backupAll').forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('backupAll').timeBased().everyDays(1).atHour(2).create();
}

/** Kiểm tra cấu hình: chạy trong trình soạn thảo, xem Execution log. */
function checkSetup() {
  console.log('Tài khoản chạy script:', runnerEmail_());
  console.log('FIREBASE_API_KEY:', prop_('FIREBASE_API_KEY') ? 'OK' : 'CHƯA ĐẶT');
  console.log('APP_URL:', appUrl_());
  const users = fsList_('users');
  console.log('Đọc Firestore OK –', users.length, 'người dùng; admin:', users.filter((u) => u.role === 'admin').map((u) => u._path).join(', ') || '(chưa có)');
  console.log('Google Sheet:', sheet_().getName());
  console.log('Gửi email từ:', runnerEmail_(), '– còn', MailApp.getRemainingDailyQuota(), 'email hôm nay');
  console.log('Admin nhận câu hỏi chung:', adminEmails_().join(', ') || '(chưa có)');
}

// ============================ Đồng bộ Sheet → Firestore ============================
/*
 * Nhập/cập nhật tài khoản từ 2 tab trong Google Sheet này:
 *   GiangVien: email | ho_ten | chuc_danh | vai_tro (lecturer|admin) | xoa | ket_qua
 *   SinhVien : email | mssv | ho_ten | ngay_sinh | so_dien_thoai | lop | ma_khoa | xoa | ket_qua
 *   (ngay_sinh: dd/mm/yyyy; so_dien_thoai: 10 số. Hai cột này không bắt buộc có: tab cũ chưa có cột
 *    thì dữ liệu ngày sinh/SĐT trên Firebase được giữ nguyên.)
 * Chỉ chạy thủ công (menu "Learning Dashboard → Đồng bộ lên Firebase"). Mỗi lần chạy chỉ thêm và cập nhật;
 * xóa dòng khỏi sheet KHÔNG xóa trên Firebase. Muốn xóa: ghi "x" vào cột xoa rồi đồng bộ.
 * ma_khoa: mã khóa (vd K17) hoặc ID khóa; nhiều khóa cách nhau bằng dấu phẩy. Khóa chỉ được THÊM vào
 * hồ sơ SV, không gỡ (gỡ SV khỏi khóa làm trong web app).
 * Quyền ghi lấy từ tài khoản Google đang chạy script (cần IAM trên project Firebase).
 */
const SYNC_TABS = {
  GiangVien: ['email', 'ho_ten', 'chuc_danh', 'vai_tro', 'xoa', 'ket_qua'],
  SinhVien: ['email', 'mssv', 'ho_ten', 'ngay_sinh', 'so_dien_thoai', 'lop', 'ma_khoa', 'xoa', 'ket_qua'],
};
// Cột thêm sau: tab tạo trước đó có thể chưa có → không báo lỗi, chỉ bỏ qua trường đó.
const OPTIONAL_COLS_ = ['ngay_sinh', 'so_dien_thoai'];
const EMAIL_RE_ = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Learning Dashboard')
    .addItem('Đồng bộ lên Firebase', 'syncFromSheet')
    .addItem('Tạo tab GiangVien / SinhVien', 'setupSyncSheets')
    .addItem('Tạo mật khẩu mặc định cho tài khoản chưa có', 'issuePendingPasswords')
    .addSeparator()
    .addItem('Sao lưu Firestore ngay', 'backupAll')
    .addToUi();
}

/** Tạo 2 tab nhập liệu (nếu chưa có) với hàng tiêu đề chuẩn. */
function setupSyncSheets() {
  const ss = sheet_();
  Object.keys(SYNC_TABS).forEach((name) => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const h = SYNC_TABS[name];
    const style = (r) => r.setFontWeight('bold').setBackground('#3a5372').setFontColor('#ffffff');
    if (sh.getLastRow() === 0) {
      style(sh.getRange(1, 1, 1, h.length).setValues([h]));
      sh.setFrozenRows(1);
    } else {
      // Tab đã có: thêm các cột mới còn thiếu vào cuối hàng tiêu đề, không đụng dữ liệu cũ.
      const lastCol = Math.max(1, sh.getLastColumn());
      const cur = sh.getRange(1, 1, 1, lastCol).getValues()[0].map((x) => String(x).trim().toLowerCase());
      const add = h.filter((x) => cur.indexOf(x) < 0);
      if (add.length) style(sh.getRange(1, lastCol + 1, 1, add.length).setValues([add]));
    }
    sh.getRange('A:Z').setNumberFormat('@'); // dạng văn bản: giữ số 0 đầu MSSV
  });
  alert_('Đã có tab GiangVien và SinhVien (cột còn thiếu đã được thêm vào cuối). Điền dữ liệu từ hàng 2 rồi chọn Learning Dashboard → Đồng bộ lên Firebase.');
}

function syncFromSheet() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Đang có một lần đồng bộ khác chạy');
  try {
    const ss = sheet_();
    const users = {};
    fsList_('users').forEach((u) => { users[u._path.split('/')[1]] = u; });
    const courses = fsList_('courses');
    const summary = [];
    const lec = ss.getSheetByName('GiangVien');
    if (lec) summary.push('Giảng viên: ' + syncLecturers_(lec, users));
    const stu = ss.getSheetByName('SinhVien');
    if (stu) summary.push('Sinh viên: ' + syncStudents_(stu, users, courses));
    if (!summary.length) summary.push('Chưa có tab GiangVien/SinhVien. Chọn "Tạo tab GiangVien / SinhVien" trước.');
    // Tài khoản mới được tạo đăng nhập bằng mật khẩu mặc định ngay sau khi đồng bộ.
    const pending = Object.keys(users).filter((e) => needsPassword_(Object.assign({}, users[e], { _path: 'users/' + e })));
    if (pending.length) {
      try { summary.push(passwordSummary_(issuePasswordsFor_(pending, false))); }
      catch (e) { summary.push('Mật khẩu: lỗi ' + e.message); }
    }
    console.log(summary.join('\n'));
    alert_(summary.join('\n') + '\n\nXem chi tiết từng dòng ở cột ket_qua.');
    return summary;
  } finally { lock.releaseLock(); }
}

/** Đọc tab → [{ _row, field: value }]; cột tìm theo tên tiêu đề nên thứ tự cột không quan trọng. */
function readTab_(sh, fields) {
  const values = sh.getDataRange().getValues();
  if (values.length < 1) throw new Error('Tab ' + sh.getName() + ' trống');
  const head = values[0].map((h) => String(h).trim().toLowerCase());
  const col = {};
  fields.forEach((f) => { col[f] = head.indexOf(f); });
  const missing = fields.filter((f) => col[f] < 0 && OPTIONAL_COLS_.indexOf(f) < 0);
  if (missing.length) throw new Error('Tab ' + sh.getName() + ' thiếu cột: ' + missing.join(', '));
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const r = { _row: i + 1 };
    fields.forEach((f) => {
      const v = col[f] < 0 ? '' : values[i][col[f]];
      // Ô dạng ngày (Sheet tự nhận) → yyyy-mm-dd; còn lại lấy chữ.
      r[f] = v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(v == null ? '' : v).trim();
    });
    r.email = r.email.toLowerCase();
    if (fields.some((f) => f !== 'ket_qua' && r[f])) rows.push(r);
  }
  const has = {};
  fields.forEach((f) => { has[f] = col[f] >= 0; });
  return { rows: rows, resultCol: col.ket_qua + 1, has: has };
}

function writeResults_(sh, resultCol, results) {
  const stamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM HH:mm');
  results.forEach(([row, msg]) => sh.getRange(row, resultCol).setValue(stamp + ' · ' + msg));
}

const isDel_ = (v) => /^(x|1|true|yes|co|có)$/i.test(String(v).trim());
function tally_(results) {
  const n = {};
  results.forEach(([, m, k]) => { n[k] = (n[k] || 0) + 1; });
  return ['tạo', 'sửa', 'giữ', 'xóa', 'lỗi'].filter((k) => n[k]).map((k) => k + ' ' + n[k]).join(', ') || 'không có dòng nào';
}

function syncLecturers_(sh, users) {
  const { rows, resultCol } = readTab_(sh, SYNC_TABS.GiangVien);
  const results = [];
  const seen = {};
  const countAdmins = () => Object.keys(users).filter((e) => users[e].role === 'admin').length;
  rows.forEach((r) => {
    const res = (m, k) => results.push([r._row, m, k]);
    try {
      if (!EMAIL_RE_.test(r.email)) throw new Error('email không hợp lệ');
      if (seen[r.email]) throw new Error('trùng email với dòng ' + seen[r.email]);
      seen[r.email] = r._row;
      const cur = users[r.email];
      if (cur && cur.role === 'student') throw new Error('email này đang là sinh viên');
      if (isDel_(r.xoa)) {
        if (!cur) return res('Không có trên Firebase (đã xóa)', 'giữ');
        if (cur.role === 'admin' && countAdmins() <= 1) throw new Error('không xóa admin cuối cùng');
        const rooms = fsRoomsOfLecturer_(r.email);
        if (rooms.length) throw new Error('còn phân công ở ' + rooms.length + ' môn; gỡ phân công trong web app trước');
        fsDelete_('users/' + r.email);
        delete users[r.email];
        return res('✓ Đã xóa', 'xóa');
      }
      if (!r.ho_ten) throw new Error('thiếu ho_ten');
      const role = normRole_(r.vai_tro);
      if (cur && cur.role === 'admin' && role !== 'admin' && countAdmins() <= 1) throw new Error('không hạ quyền admin cuối cùng');
      const data = { email: r.email, name: r.ho_ten, title: r.chuc_danh, role: role };
      if (cur && Object.keys(data).every((k) => (cur[k] || '') === data[k])) return res('Không đổi', 'giữ');
      fsUpsert_('users/' + r.email, Object.assign(data, { updatedAt: new Date() }));
      users[r.email] = Object.assign({}, cur, data);
      res(cur ? '✓ Đã cập nhật' : '✓ Đã tạo', cur ? 'sửa' : 'tạo');
    } catch (e) { res('✗ ' + e.message, 'lỗi'); }
  });
  writeResults_(sh, resultCol, results);
  return tally_(results);
}

function normRole_(v) {
  const s = String(v || '').trim().toLowerCase();
  if (!s || ['lecturer', 'gv', 'giảng viên', 'giang vien', 'giangvien'].indexOf(s) >= 0) return 'lecturer';
  if (s === 'admin') return 'admin';
  throw new Error('vai_tro phải là lecturer hoặc admin');
}

/** 'dd/mm/yyyy' | 'yyyy-mm-dd' → 'yyyy-mm-dd'; '' nếu trống; null nếu sai. Giống normDob trong js/excel.js. */
function normDob_(s) {
  s = String(s || '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/), y, mo, d;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || y < 1900 || dt > new Date()) return null;
  return y + '-' + ('0' + mo).slice(-2) + '-' + ('0' + d).slice(-2);
}
/** Chỉ giữ chữ số; +84/84 → 0; bù số 0 đầu bị Sheet cắt. '' nếu trống; null nếu sai. Giống normPhone trong js/excel.js. */
function normPhone_(v) {
  let s = String(v == null ? '' : v).replace(/[\s.\-()]/g, '');
  if (!s) return '';
  if (s.indexOf('+84') === 0) s = '0' + s.slice(3);
  else if (/^84\d{9}$/.test(s)) s = '0' + s.slice(2);
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 9 && s[0] !== '0') s = '0' + s;
  return s.length >= 10 && s.length <= 11 ? s : null;
}

function syncStudents_(sh, users, courses) {
  const { rows, resultCol, has } = readTab_(sh, SYNC_TABS.SinhVien);
  const byKey = {};
  courses.forEach((c) => {
    const id = c._path.split('/')[1];
    byKey[id.toLowerCase()] = id;
    if (c.code) byKey[String(c.code).trim().toLowerCase()] = id;
  });
  const results = [];
  const seen = {};
  const touched = {};
  rows.forEach((r) => {
    const res = (m, k) => results.push([r._row, m, k]);
    try {
      if (!EMAIL_RE_.test(r.email)) throw new Error('email không hợp lệ');
      if (seen[r.email]) throw new Error('trùng email với dòng ' + seen[r.email]);
      seen[r.email] = r._row;
      const cur = users[r.email];
      if (cur && cur.role !== 'student') throw new Error('email này đang là ' + (cur.role === 'admin' ? 'admin' : 'giảng viên'));
      if (isDel_(r.xoa)) {
        if (!cur) return res('Không có trên Firebase (đã xóa)', 'giữ');
        (cur.courseIds || []).forEach((c) => { fsDelete_('courses/' + c + '/students/' + r.email); touched[c] = 1; });
        removeFromRooms_(r.email);
        fsDelete_('users/' + r.email);
        delete users[r.email];
        // Hồ sơ đã xóa thì tài khoản đăng nhập không còn quyền gì; lỗi xóa Auth (vd. thiếu IAM) chỉ ghi chú.
        let note = '';
        try { deleteAuthAccount_(r.email); } catch (e) { note = ' (chưa xóa được tài khoản đăng nhập: ' + e.message + ')'; }
        return res('✓ Đã xóa' + note, 'xóa');
      }
      const miss = [['mssv', r.mssv], ['ho_ten', r.ho_ten], ['ma_khoa', r.ma_khoa]].filter(([, v]) => !v).map(([k]) => k);
      if (miss.length) throw new Error('thiếu ' + miss.join(', '));
      const wanted = r.ma_khoa.split(/[,;]/).map((s) => s.trim()).filter(Boolean).map((k) => {
        const id = byKey[k.toLowerCase()];
        if (!id) throw new Error('không tìm thấy khóa "' + k + '" (tạo khóa trong web app trước)');
        return id;
      });
      const had = (cur && cur.courseIds) || [];
      const courseIds = had.concat(wanted.filter((c, i) => had.indexOf(c) < 0 && wanted.indexOf(c) === i));
      const base = { studentId: r.mssv, name: r.ho_ten, email: r.email, className: r.lop };
      if (has.ngay_sinh) {
        const dob = normDob_(r.ngay_sinh);
        if (dob === null) throw new Error('ngay_sinh không hợp lệ (dd/mm/yyyy): ' + r.ngay_sinh);
        base.dob = dob;
      }
      if (has.so_dien_thoai) {
        const phone = normPhone_(r.so_dien_thoai);
        if (phone === null) throw new Error('so_dien_thoai không hợp lệ: ' + r.so_dien_thoai);
        base.phone = phone;
      }
      const same = cur && Object.keys(base).every((k) => String(cur[k] || '') === base[k]) && courseIds.length === had.length;
      if (same) return res('Không đổi', 'giữ');
      fsUpsert_('users/' + r.email, Object.assign({}, base, { role: 'student', courseIds: courseIds, updatedAt: new Date() }));
      courseIds.forEach((c) => {
        const isNew = had.indexOf(c) < 0;
        fsUpsert_('courses/' + c + '/students/' + r.email, isNew ? Object.assign({}, base, { importedAt: new Date() }) : base);
        touched[c] = 1;
      });
      users[r.email] = Object.assign({}, cur, base, { role: 'student', courseIds: courseIds });
      res(cur ? '✓ Đã cập nhật' : '✓ Đã tạo', cur ? 'sửa' : 'tạo');
    } catch (e) { res('✗ ' + e.message, 'lỗi'); }
  });
  // Đếm lại sĩ số từ dữ liệu thật thay vì cộng/trừ, để chạy lại bao nhiêu lần cũng đúng.
  Object.keys(touched).forEach((c) => fsPatch_('courses/' + c, { studentCount: fsList_('courses/' + c + '/students').length }));
  writeResults_(sh, resultCol, results);
  return tally_(results);
}

/** Truy vấn field == value (chuỗi), tối đa 2 kết quả (đủ để phát hiện trùng). */
function fsQueryEq_(collectionId, field, value) {
  const q = { from: [{ collectionId: collectionId }], where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } }, limit: 2 };
  const res = fsFetch_(FS_URL + ':runQuery', { method: 'post', payload: JSON.stringify({ structuredQuery: q }) }) || [];
  return res.filter((r) => r.document).map((r) => fromDoc_(r.document));
}

function fsRoomsOfLecturer_(email) { return fsRoomsWith_('lecturerEmails', email); }
/** Các phòng có mảng `field` chứa email → [{ _path, ...fields }]. */
function fsRoomsWith_(field, email) {
  const q = { from: [{ collectionId: 'rooms' }], where: { fieldFilter: { field: { fieldPath: field }, op: 'ARRAY_CONTAINS', value: { stringValue: email } } } };
  const res = fsFetch_(FS_URL + ':runQuery', { method: 'post', payload: JSON.stringify({ structuredQuery: q }) }) || [];
  return res.filter((r) => r.document).map((r) => fromDoc_(r.document));
}

function alert_(msg) {
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { console.log(msg); } // chạy từ trình soạn thảo thì không có UI
}

// ============================ Firestore REST ============================
function fsFetch_(url, opts) {
  opts = opts || {};
  const res = UrlFetchApp.fetch(url, Object.assign({
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT_ID },
    contentType: 'application/json', muteHttpExceptions: true,
  }, opts));
  const code = res.getResponseCode();
  if (code === 404) return null;
  if (code === 403) {
    // Script gọi REST bằng token OAuth của người chạy → Firestore kiểm tra IAM (không qua security rules).
    let msg = '';
    try { msg = JSON.parse(res.getContentText()).error.message; } catch (e) { msg = res.getContentText().slice(0, 300); }
    throw new Error('Firestore 403: ' + msg + ' — tài khoản chạy script: ' + runnerEmail_() +
      '. Tài khoản này cần quyền Editor (hoặc Cloud Datastore User) trên project Firebase ' + PROJECT_ID + '.');
  }
  if (code >= 300) throw new Error('Firestore ' + code + ': ' + res.getContentText().slice(0, 300));
  return JSON.parse(res.getContentText() || '{}');
}
const docUrl_ = (path) => FS_URL + '/' + path.split('/').map(encodeURIComponent).join('/');

function fsGet_(path) {
  const d = fsFetch_(docUrl_(path));
  return d ? fromDoc_(d) : null;
}
function mustRoom_(roomId) {
  if (!roomId) throw new Error('Thiếu mã phòng');
  const r = fsGet_('rooms/' + roomId);
  if (!r) throw new Error('Không tìm thấy môn học');
  return r;
}
function fsPatch_(path, obj) {
  const mask = Object.keys(obj).map((k) => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
  const fields = {};
  Object.keys(obj).forEach((k) => { fields[k] = toValue_(obj[k]); });
  return fsFetch_(docUrl_(path) + '?' + mask + '&currentDocument.exists=true', { method: 'patch', payload: JSON.stringify({ fields: fields }) });
}
/** Tạo mới hoặc ghi đè các trường được nêu (giữ nguyên trường khác). */
function fsUpsert_(path, obj) {
  const mask = Object.keys(obj).map((k) => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
  const fields = {};
  Object.keys(obj).forEach((k) => { fields[k] = toValue_(obj[k]); });
  return fsFetch_(docUrl_(path) + '?' + mask, { method: 'patch', payload: JSON.stringify({ fields: fields }) });
}
function fsDelete_(path) { return fsFetch_(docUrl_(path), { method: 'delete' }); }
function fsList_(collectionPath) {
  const out = [];
  let token = '';
  do {
    const d = fsFetch_(docUrl_(collectionPath) + '?pageSize=300' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    ((d && d.documents) || []).forEach((x) => out.push(fromDoc_(x)));
    token = d && d.nextPageToken;
  } while (token);
  return out;
}
/** Truy vấn collection group (mọi collection cùng tên ở mọi cấp). */
function fsGroup_(collectionId) {
  const out = [];
  let after = null;
  for (;;) {
    const q = { from: [{ collectionId: collectionId, allDescendants: true }], orderBy: [{ field: { fieldPath: '__name__' } }], limit: 500 };
    if (after) q.startAt = { values: [{ referenceValue: after }], before: false };
    const res = fsFetch_(FS_URL + ':runQuery', { method: 'post', payload: JSON.stringify({ structuredQuery: q }) }) || [];
    const docs = res.filter((r) => r.document).map((r) => r.document);
    docs.forEach((x) => out.push(fromDoc_(x)));
    if (docs.length < 500) break;
    after = docs[docs.length - 1].name;
  }
  return out;
}

function fromDoc_(d) {
  const o = { _path: d.name.split('/documents/')[1] };
  const f = d.fields || {};
  Object.keys(f).forEach((k) => { o[k] = fromValue_(f[k]); });
  return o;
}
function fromValue_(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('referenceValue' in v) return v.referenceValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromValue_);
  if ('mapValue' in v) { const o = {}; const f = v.mapValue.fields || {}; Object.keys(f).forEach((k) => { o[k] = fromValue_(f[k]); }); return o; }
  return null;
}
function toValue_(x) {
  if (x == null) return { nullValue: null };
  if (x instanceof Date) return { timestampValue: x.toISOString() };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (Array.isArray(x)) return { arrayValue: { values: x.map(toValue_) } };
  if (typeof x === 'object') { const f = {}; Object.keys(x).forEach((k) => { f[k] = toValue_(x[k]); }); return { mapValue: { fields: f } }; }
  return { stringValue: String(x) };
}
const toMs_ = (v) => (v instanceof Date ? v.getTime() : Number(new Date(v)) || 0);
