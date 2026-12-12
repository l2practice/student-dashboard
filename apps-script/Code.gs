/**
 * DNU Learn – Backend Google Apps Script
 * ----------------------------------------------------------------------------
 * 1) Gửi email: có câu hỏi mới (→ GV phụ trách) / có câu trả lời (→ SV hỏi).
 * 2) Tải tài liệu lên Google Drive (GV phụ trách hoặc admin).
 * 3) Sao lưu toàn bộ Firestore sang Google Sheet này (thủ công + hằng ngày).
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
      case 'ping': out = { email: email, role: user.role }; break;
      default: throw new Error('Thao tác không hợp lệ');
    }
    return json_(Object.assign({ ok: true }, out));
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err && err.message || err) });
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
  const apiKey = prop_('FIREBASE_API_KEY');
  if (!apiKey) throw new Error('Chưa đặt FIREBASE_API_KEY trong Script Properties');
  const res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey), {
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
