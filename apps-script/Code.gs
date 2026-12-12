/**
 * DNU Learn – Backend Google Apps Script
 * ----------------------------------------------------------------------------
 * 1) Gửi email: có câu hỏi mới (→ GV phụ trách) / có câu trả lời (→ SV hỏi).
 * 2) Tải tài liệu lên Google Drive (GV phụ trách hoặc admin).
 * 3) Sao lưu toàn bộ Firestore sang Google Sheet này (thủ công + hằng ngày).
 * 4) Nhập tài khoản GV/SV từ tab GiangVien/SinhVien của Sheet này lên Firestore (menu DNU Learn).
 * 5) Đăng nhập bằng mật khẩu: cấp mật khẩu ngẫu nhiên cho email không phải Gmail và gửi qua email;
 *    tra MSSV → email khi đăng nhập (chỉ trả email khi MSSV + mật khẩu đúng).
 *
 * Mọi yêu cầu từ web app phải kèm Firebase ID token; script xác minh token,
 * đọc hồ sơ users/{email} và kiểm tra quyền trước khi làm bất cứ việc gì.
 * Script đọc/ghi Firestore bằng quyền của tài khoản triển khai (chủ dự án Firebase).
 *
 * Script Properties cần đặt (Project Settings → Script Properties):
 *   FIREBASE_API_KEY  – apiKey trong cấu hình web Firebase (bắt buộc)
 *   APP_URL           – địa chỉ web app, vd https://l2practice.github.io/student-dashboard/
 *   DRIVE_FOLDER_ID   – (tùy chọn) thư mục Drive chứa tài liệu; để trống sẽ tự tạo
 * Xem docs/SETUP.md để biết các bước triển khai.
 */
const PROJECT_ID = 'student-dashboard-21394';
const FS_ROOT = 'projects/' + PROJECT_ID + '/databases/(default)/documents';
const FS_URL = 'https://firestore.googleapis.com/v1/' + FS_ROOT;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const prop_ = (k, d) => PropertiesService.getScriptProperties().getProperty(k) || d || '';
const appUrl_ = () => { const u = prop_('APP_URL', 'https://l2practice.github.io/student-dashboard/'); return u.endsWith('/') ? u : u + '/'; };

// ============================ Web App ============================
function doGet() { return json_({ ok: true, service: 'DNU Learn backend' }); }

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
      case 'upload': out = upload_(email, user, req); break;
      case 'backup':
        if (user.role !== 'admin') throw new Error('Chỉ GV admin được sao lưu');
        out = { count: backupAll() }; break;
      case 'issuePasswords': out = issuePasswords_(user, req); break;
      case 'ping': out = { email: email, role: user.role }; break;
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
 * - Tài khoản email không phải Gmail được tạo trong Firebase Authentication (Email/Password) với mật khẩu
 *   ngẫu nhiên, gửi tới chính email đó. Hồ sơ users/{email} được đánh dấu mustChangePassword = true để
 *   web app bắt đổi mật khẩu ở lần đăng nhập đầu.
 * - Gọi Admin API của Identity Toolkit bằng OAuth token của tài khoản chạy script → tài khoản đó cần
 *   vai trò IAM "Firebase Authentication Admin" (roles/firebaseauth.admin) trên project Firebase.
 * - Đăng nhập bằng MSSV: client gửi MSSV + mật khẩu; script tìm email theo MSSV rồi thử mật khẩu với
 *   Firebase. Chỉ khi đúng cả hai mới trả về email (client đăng nhập lại bằng email đó). Sai MSSV hay sai
 *   mật khẩu đều trả cùng một thông báo → không dò được MSSV nào tồn tại hay email của ai.
 */
const GMAIL_RE_ = /@(gmail|googlemail)\.com$/i;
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

/** Web app (admin): cấp mật khẩu cho danh sách email. force = cấp lại kể cả khi đã có / là Gmail. */
function issuePasswords_(user, req) {
  if (user.role !== 'admin') throw new Error('Chỉ GV admin được cấp mật khẩu');
  const emails = [];
  (req.emails || []).forEach((x) => {
    const e = String(x || '').trim().toLowerCase();
    if (EMAIL_RE_.test(e) && emails.indexOf(e) < 0) emails.push(e);
  });
  if (emails.length > 150) throw new Error('Tối đa 150 email mỗi lần');
  return issuePasswordsFor_(emails, !!req.force);
}

/** Menu Sheet: gửi mật khẩu cho mọi tài khoản không phải Gmail chưa nhận mật khẩu. */
function issuePendingPasswords() {
  const pending = fsList_('users').filter(needsPassword_).map((u) => u._path.split('/')[1]);
  const r = issuePasswordsFor_(pending, false);
  alert_(passwordSummary_(r));
  return r;
}
const needsPassword_ = (u) => !!u.role && !u.passwordIssuedAt && !GMAIL_RE_.test(u._path.split('/')[1]);
function passwordSummary_(r) {
  return 'Mật khẩu: đã gửi ' + r.sent.length + (r.failed.length ? ', lỗi ' + r.failed.length + ' (' + r.failed.slice(0, 3).join('; ') + (r.failed.length > 3 ? '…' : '') + ')' : '') +
    '. Hạn mức email còn lại hôm nay: ' + r.quotaLeft + '.';
}

function issuePasswordsFor_(emails, force) {
  const out = { sent: [], skipped: [], failed: [], quotaLeft: 0 };
  emails.forEach((email) => {
    try {
      const u = fsGet_('users/' + email);
      if (!u || !u.role) throw new Error('chưa có trong hệ thống');
      if (!force && (u.passwordIssuedAt || GMAIL_RE_.test(email))) { out.skipped.push(email); return; }
      if (MailApp.getRemainingDailyQuota() < 1) throw new Error('hết hạn mức gửi email hôm nay, thử lại ngày mai');
      const pw = randomPassword_();
      setAuthPassword_(email, pw, u.name);
      sendPasswordMail_(email, u, pw);
      fsPatch_('users/' + email, { mustChangePassword: true, passwordIssuedAt: new Date() });
      out.sent.push(email);
    } catch (e) { out.failed.push(email + ': ' + e.message); }
  });
  out.quotaLeft = MailApp.getRemainingDailyQuota();
  return out;
}

/** 10 ký tự, bỏ các ký tự dễ nhầm (0/O, 1/l/I). Nguồn ngẫu nhiên: UUID v4 của Apps Script. */
function randomPassword_() {
  const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  let s = '';
  for (let i = 0; i < 10; i++) s += A[(bytes[i] + 256) % A.length];
  return s;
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
  // emailVerified = true: mật khẩu chỉ được gửi tới chính hộp thư này, nên đăng nhập được = sở hữu hộp thư.
  if (found.length) authAdmin_('/accounts:update', { localId: found[0].localId, password: password, emailVerified: true });
  else authAdmin_('/accounts', { email: email, password: password, emailVerified: true, displayName: name || undefined });
}

function sendPasswordMail_(email, u, password) {
  const row = (k, v) => '<tr><td style="color:#667085;padding:4px 12px 4px 0">' + k + '</td><td style="font-weight:bold">' + v + '</td></tr>';
  const html =
    '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1d2939">' +
    '<div style="background:#3a5372;color:#fff;padding:14px 20px;border-radius:12px 12px 0 0;font-weight:bold">DNU Learn · Trường Đại học Đồng Nai</div>' +
    '<div style="border:1px solid #e5eaf1;border-top:0;padding:20px;border-radius:0 0 12px 12px">' +
    '<p>Chào ' + esc_(u.name || email) + ',</p><p>Tài khoản DNU Learn của bạn đã sẵn sàng. Thông tin đăng nhập:</p>' +
    '<table style="background:#f3f6fb;border-left:3px solid #f26a35;padding:10px 14px;border-radius:8px;width:100%">' +
    row('Email', esc_(email)) + (u.studentId ? row('hoặc MSSV', esc_(u.studentId)) : '') +
    row('Mật khẩu', '<span style="font-family:Consolas,monospace;font-size:16px;letter-spacing:1px">' + esc_(password) + '</span>') + '</table>' +
    '<p>Lần đầu đăng nhập, hệ thống sẽ yêu cầu bạn đổi sang mật khẩu của riêng mình. Sau đó bạn có thể đổi lại bất cứ lúc nào ở mục <b>Tài khoản</b>.</p>' +
    '<p style="margin:22px 0"><a href="' + appUrl_() + '" style="background:#f26a35;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Đăng nhập DNU Learn</a></p>' +
    '<p style="color:#98a2b3;font-size:12px">Nếu bạn không phải người nhận, hãy bỏ qua email này. Email tự động — vui lòng không trả lời.</p></div></div>';
  MailApp.sendEmail({ to: email, subject: 'DNU Learn – Thông tin đăng nhập của bạn', htmlBody: html, name: 'DNU Learn' });
}

// ============================ Email ============================
function notifyQuestion_(email, user, req) {
  const room = mustRoom_(req.roomId);
  const qPath = 'rooms/' + req.roomId + '/questions/' + req.questionId;
  const q = fsGet_(qPath);
  if (!q) throw new Error('Không tìm thấy câu hỏi');
  if (q.authorEmail !== email) throw new Error('Không có quyền');
  if (q.notifiedAt) return { skipped: 'already' };
  const to = (room.lecturerEmails || []).filter(Boolean);
  if (to.length) {
    sendMail_(to, '[DNU Learn] Câu hỏi mới – ' + room.subjectName + ': ' + q.title,
      'Có câu hỏi mới trong lớp <b>' + esc_(room.subjectName) + '</b> (' + esc_(room.courseCode || '') + ').',
      q.authorName + ' hỏi:', q.title, q.body, link_(req.roomId, req.questionId), 'Mở câu hỏi và trả lời');
  }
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
  let to;
  if (isStaff) {
    to = [q.authorEmail];
    sendMail_(to, '[DNU Learn] Giảng viên đã trả lời: ' + q.title,
      'Câu hỏi của bạn trong lớp <b>' + esc_(room.subjectName) + '</b> đã có phản hồi.',
      last.authorName + ' trả lời:', q.title, last.body, link_(req.roomId, req.questionId), 'Xem câu trả lời');
  } else if (email === q.authorEmail) {
    to = (room.lecturerEmails || []).filter(Boolean);
    if (to.length) sendMail_(to, '[DNU Learn] Sinh viên hỏi thêm: ' + q.title,
      'Sinh viên vừa hỏi thêm trong lớp <b>' + esc_(room.subjectName) + '</b>.',
      last.authorName + ' viết:', q.title, last.body, link_(req.roomId, req.questionId), 'Mở câu hỏi');
  } else throw new Error('Không có quyền');
  fsPatch_(qPath, { notifiedReplies: count });
  return { sent: to.length };
}

function link_(roomId, qid) { return appUrl_() + '#/room/' + encodeURIComponent(roomId) + '/qa/' + encodeURIComponent(qid); }

/** Email chỉ để báo tin; nội dung đầy đủ nằm trong ứng dụng. */
function sendMail_(to, subject, intro, who, title, body, url, cta) {
  const snippet = String(body || '').slice(0, 400) + (String(body || '').length > 400 ? '…' : '');
  const html =
    '<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1d2939">' +
    '<div style="background:#3a5372;color:#fff;padding:14px 20px;border-radius:12px 12px 0 0;font-weight:bold">DNU Learn · Trường Đại học Đồng Nai</div>' +
    '<div style="border:1px solid #e5eaf1;border-top:0;padding:20px;border-radius:0 0 12px 12px">' +
    '<p>' + intro + '</p><p style="color:#667085;margin-bottom:4px">' + esc_(who) + '</p>' +
    '<div style="background:#f3f6fb;border-left:3px solid #f26a35;padding:12px 14px;border-radius:8px"><b>' + esc_(title) + '</b><br>' +
    esc_(snippet).replace(/\n/g, '<br>') + '</div>' +
    '<p style="margin:22px 0"><a href="' + url + '" style="background:#f26a35;color:#fff;padding:11px 18px;border-radius:8px;text-decoration:none;font-weight:bold">' + esc_(cta) + '</a></p>' +
    '<p style="color:#98a2b3;font-size:12px">Email tự động từ DNU Learn — vui lòng không trả lời email này.</p></div></div>';
  MailApp.sendEmail({ to: to.join(','), subject: subject, htmlBody: html, name: 'DNU Learn' });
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
  file.setDescription('Tải lên bởi ' + email + ' qua DNU Learn');
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { url: file.getUrl(), fileId: file.getId(), size: bytes.length };
}

function roomFolder_(room, roomId) {
  const props = PropertiesService.getScriptProperties();
  let rootId = props.getProperty('DRIVE_FOLDER_ID');
  let root;
  try { root = rootId ? DriveApp.getFolderById(rootId) : null; } catch (e) { root = null; }
  if (!root) { root = DriveApp.createFolder('DNU Learn – Tài liệu'); props.setProperty('DRIVE_FOLDER_ID', root.getId()); }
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
  console.log('FIREBASE_API_KEY:', prop_('FIREBASE_API_KEY') ? 'OK' : 'CHƯA ĐẶT');
  console.log('APP_URL:', appUrl_());
  const users = fsList_('users');
  console.log('Đọc Firestore OK –', users.length, 'người dùng; admin:', users.filter((u) => u.role === 'admin').map((u) => u._path).join(', ') || '(chưa có)');
  console.log('Google Sheet:', sheet_().getName());
}

// ============================ Đồng bộ Sheet → Firestore ============================
/*
 * Nhập/cập nhật tài khoản từ 2 tab trong Google Sheet này:
 *   GiangVien: email | ho_ten | chuc_danh | vai_tro (lecturer|admin) | xoa | ket_qua
 *   SinhVien : email | mssv | ho_ten | ngay_sinh | so_dien_thoai | lop | ma_khoa | xoa | ket_qua
 *   (ngay_sinh: dd/mm/yyyy; so_dien_thoai: 10 số. Hai cột này không bắt buộc có: tab cũ chưa có cột
 *    thì dữ liệu ngày sinh/SĐT trên Firebase được giữ nguyên.)
 * Chỉ chạy thủ công (menu "DNU Learn → Đồng bộ lên Firebase"). Mỗi lần chạy chỉ thêm và cập nhật;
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
  SpreadsheetApp.getUi().createMenu('DNU Learn')
    .addItem('Đồng bộ lên Firebase', 'syncFromSheet')
    .addItem('Tạo tab GiangVien / SinhVien', 'setupSyncSheets')
    .addItem('Gửi mật khẩu cho tài khoản chưa có (không phải Gmail)', 'issuePendingPasswords')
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
  alert_('Đã có tab GiangVien và SinhVien (cột còn thiếu đã được thêm vào cuối). Điền dữ liệu từ hàng 2 rồi chọn DNU Learn → Đồng bộ lên Firebase.');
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
    // Tài khoản mới (không phải Gmail) nhận mật khẩu qua email ngay sau khi đồng bộ.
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
        fsDelete_('users/' + r.email);
        delete users[r.email];
        return res('✓ Đã xóa', 'xóa');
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

function fsRoomsOfLecturer_(email) {
  const q = { from: [{ collectionId: 'rooms' }], where: { fieldFilter: { field: { fieldPath: 'lecturerEmails' }, op: 'ARRAY_CONTAINS', value: { stringValue: email } } } };
  const res = fsFetch_(FS_URL + ':runQuery', { method: 'post', payload: JSON.stringify({ structuredQuery: q }) }) || [];
  return res.filter((r) => r.document);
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
