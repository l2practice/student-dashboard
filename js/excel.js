// Đọc/ghi Excel bằng ExcelJS (vendor/exceljs.min.js, tải khi cần).
import { download, fmtD, NO_EMAIL_DOMAIN, hasRealEmail } from './ui.js';

let loading;
function loadExcelJS() {
  if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
  loading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = new URL('../vendor/exceljs.min.js', import.meta.url).href;
    s.onload = () => resolve(window.ExcelJS);
    s.onerror = () => { loading = null; reject(new Error('Không tải được thư viện Excel')); };
    document.head.append(s);
  });
  return loading;
}

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');
// Nhận diện tiêu đề cột linh hoạt (có/không dấu, tiếng Anh)
// "Tên" đứng một mình = họ tên đầy đủ; có thêm cột "Họ"/"Họ đệm" thì "Tên" là tên riêng và hai cột được ghép lại.
const HEADERS = {
  studentId: ['masinhvien', 'masv', 'mssv', 'studentid', 'id', 'ma'],
  name: ['hoten', 'hovaten', 'fullname', 'name', 'hotensinhvien'],
  lastName: ['ho', 'hodem', 'holot', 'hovatendem', 'hotendem', 'lastname', 'surname'],
  firstName: ['ten', 'tensinhvien', 'firstname', 'givenname'],
  email: ['email', 'mail', 'diachiemail', 'thudientu'],
  className: ['lopsv', 'lop', 'tenlop', 'khoalop', 'class', 'classname', 'lophoc'],
  dob: ['ngaysinh', 'ns', 'dob', 'dateofbirth', 'birthday', 'birthdate', 'ngaythangnamsinh'],
  phone: ['sodienthoai', 'sdt', 'dienthoai', 'dt', 'phone', 'phonenumber', 'mobile', 'didong'],
  birthplace: ['noisinh', 'quequan', 'birthplace'],
  gender: ['gioitinh', 'phai', 'gender', 'sex'],
  level: ['bacdaotao', 'trinhdodaotao', 'bachoc', 'level'],
  cohort: ['khoahoc', 'khoa', 'nienkhoa', 'cohort'],
  major: ['tennganh', 'nganh', 'nganhhoc', 'chuyennganh', 'major'],
  classCode: ['malopsv', 'malop', 'classcode'],
  admissionType: ['doituongxettuyen', 'doituongtuyensinh', 'doituong'],
  admissionRound: ['dottrungtuyen', 'dottuyensinh', 'dotxettuyen', 'dot'],
};
/** Thông tin thêm của SV (lưu trong hồ sơ, không bắt buộc). */
export const EXTRA_FIELDS = ['gender', 'birthplace', 'level', 'cohort', 'major', 'classCode', 'admissionType', 'admissionRound'];

const pad2 = (n) => String(n).padStart(2, '0');
/**
 * Ngày sinh → 'YYYY-MM-DD'. Nhận Date của Excel, 'dd/mm/yyyy', 'd-m-yyyy', 'yyyy-mm-dd'.
 * Trả '' nếu trống, null nếu không hiểu được.
 */
export function normDob(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return isNaN(v) ? null : `${v.getUTCFullYear()}-${pad2(v.getUTCMonth() + 1)}-${pad2(v.getUTCDate())}`;
  const s = String(v).trim();
  if (!s) return '';
  let y, m, d, x;
  if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) [, y, m, d] = x;
  else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [, d, m, y] = x;
  else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/))) {
    // Năm 2 chữ số (28/7/99): lớn hơn năm hiện tại → 19xx, còn lại → 20xx.
    [, d, m, y] = x;
    y = String((+y > new Date().getFullYear() % 100 ? 1900 : 2000) + +y);
  } else return null;
  const dt = new Date(Date.UTC(+y, +m - 1, +d));
  if (dt.getUTCMonth() !== +m - 1 || dt.getUTCDate() !== +d || +y < 1900 || dt > new Date()) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}
/** Số điện thoại → chỉ còn chữ số (giữ số 0 đầu; +84 → 0). '' nếu trống, null nếu sai định dạng. */
export function normPhone(v) {
  let s = String(v ?? '').replace(/[\s.\-()]/g, '');
  if (!s) return '';
  if (s.startsWith('+84')) s = '0' + s.slice(3);
  else if (/^84\d{9}$/.test(s)) s = '0' + s.slice(2);
  if (!/^\d+$/.test(s)) return null;
  if (s.length === 9 && s[0] !== '0') s = '0' + s; // Excel lưu dạng số nên mất số 0 đầu
  return s.length >= 10 && s.length <= 11 ? s : null;
}

function cellText(v) {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.text) return String(v.text);                       // hyperlink
    if (v.richText) return v.richText.map((r) => r.text).join('');
    if (v.result != null) return String(v.result);            // công thức
    if (v instanceof Date) return v.toISOString().slice(0, 10);
  }
  return String(v);
}

/** → { rows: [{ _row, studentId, name, email, className, dobRaw, phoneRaw }], missingCols: [] } */
export async function parseStudentFile(file) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets.find((w) => w.rowCount > 0) || wb.worksheets[0];
  if (!ws) return { rows: [], missingCols: Object.keys(HEADERS) };
  // Tìm dòng tiêu đề trong 10 dòng đầu
  let headerRow = 1, map = {};
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const m = {};
    ws.getRow(r).eachCell((c, col) => {
      const k = norm(cellText(c.value));
      for (const [field, keys] of Object.entries(HEADERS)) if (!m[field] && keys.includes(k)) m[field] = col;
    });
    if (Object.keys(m).length >= 2) { headerRow = r; map = m; break; }
  }
  // "Tên" không kèm cột "Họ" → chính là họ tên. Đã có cột họ tên đầy đủ thì bỏ qua cặp Họ/Tên.
  if (map.firstName && !map.lastName && !map.name) map.name = map.firstName;
  if (map.name) { delete map.firstName; delete map.lastName; }
  const splitName = !!(map.firstName && map.lastName);
  const missingCols = ['studentId', 'name'].filter((f) => !map[f] && !(f === 'name' && splitName));
  const rows = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (f) => (map[f] ? cellText(row.getCell(map[f]).value).trim() : '');
    const dobCell = map.dob ? row.getCell(map.dob).value : '';
    const name = splitName ? `${get('lastName')} ${get('firstName')}` : get('name');
    const rec = { _row: r, studentId: get('studentId'), name: name.replace(/\s+/g, ' ').trim(), email: get('email').toLowerCase(), className: get('className'),
      dobRaw: dobCell instanceof Date ? dobCell : get('dob'), phoneRaw: get('phone') };
    for (const f of EXTRA_FIELDS) rec[f] = get(f).replace(/\s+/g, ' ');
    if (rec.studentId || rec.name || rec.email) rows.push(rec);
  }
  return { rows, missingCols, extras: EXTRA_FIELDS.filter((f) => map[f]), splitName };
}

/**
 * Đọc bảng đơn giản từ sheet đầu tiên: tìm dòng tiêu đề trong 10 dòng đầu (khớp ≥ 2 cột theo headers)
 * → { map: { field: cột }, rows: [{ _row, field: chuỗi }] } (bỏ dòng trống).
 */
export async function readTable(file, headers) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets.find((w) => w.rowCount > 0) || wb.worksheets[0];
  if (!ws) return { map: {}, rows: [] };
  let headerRow = 0, map = {};
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const m = {};
    ws.getRow(r).eachCell((c, col) => {
      const k = norm(cellText(c.value));
      for (const [field, keys] of Object.entries(headers)) if (!m[field] && keys.includes(k)) m[field] = col;
    });
    if (Object.keys(m).length >= 2) { headerRow = r; map = m; break; }
  }
  const rows = [];
  if (!headerRow) return { map, rows };
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const rec = { _row: r };
    for (const [f, col] of Object.entries(map)) rec[f] = cellText(row.getCell(col).value).trim();
    if (Object.keys(map).some((f) => rec[f])) rows.push(rec);
  }
  return { map, rows };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Địa chỉ thay thế cho SV chưa có email (tên miền .invalid: không bao giờ gửi được thư tới). */
export function placeholderEmail(studentId) {
  const id = String(studentId || '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return id ? `${id}@${NO_EMAIL_DOMAIN}` : '';
}
/**
 * Kiểm tra từng dòng. existing: Map(email → user) toàn hệ thống; enrolled: Set(email) đã trong khóa.
 * Gắn r.errors (chặn nhập) và r.warnings (vẫn nhập).
 */
export function validateRows(rows, { existing, enrolled, t }) {
  const seenEmail = new Map(), seenId = new Map();
  const byStudentId = new Map();
  for (const u of existing.values()) if (u.role === 'student' && u.studentId) byStudentId.set(String(u.studentId).toLowerCase(), u);
  for (const r of rows) {
    r.errors = []; r.warnings = [];
    if (!r.studentId) r.errors.push(t('err_missing', { f: t('studentId') }));
    if (!r.name) r.errors.push(t('err_missing', { f: t('fullName') }));
    if (!r.email && r.studentId) {
      // Không có email: SV đã có trong hệ thống (cùng MSSV) thì dùng lại tài khoản đó, không thì tạo
      // địa chỉ thay thế từ MSSV — SV đăng nhập bằng MSSV + mật khẩu mặc định, không nhận được email.
      const u = byStudentId.get(r.studentId.toLowerCase());
      r.email = u ? u.email : placeholderEmail(r.studentId);
      if (!hasRealEmail(r.email)) r.warnings.push(t('warn_noEmail'));
    }
    if (r.email && !EMAIL_RE.test(r.email)) r.errors.push(t('err_email'));
    r.dob = normDob(r.dobRaw);
    if (r.dob === null) { r.errors.push(t('err_dob')); r.dob = ''; }
    r.phone = normPhone(r.phoneRaw);
    if (r.phone === null) { r.errors.push(t('err_phone')); r.phone = ''; }
    if (r.email && seenEmail.has(r.email)) r.errors.push(t('err_dupFile', { r: seenEmail.get(r.email) }));
    if (r.studentId && seenId.has(r.studentId)) r.errors.push(t('err_dupFile', { r: seenId.get(r.studentId) }));
    if (r.email) seenEmail.set(r.email, r._row);
    if (r.studentId) seenId.set(r.studentId, r._row);
    const u = existing.get(r.email);
    if (enrolled.has(r.email)) r.errors.push(t('err_exists'));
    else if (u && u.role && u.role !== 'student') r.errors.push(t('err_staff'));
    else if (u) r.warnings.push(t('warn_otherCourse'));
    if (!r.errors.length && (!r.dob || !r.phone)) r.warnings.push(t('warn_missingContact'));
  }
  return rows;
}

const thin = { style: 'thin', color: { argb: 'FFB0B8C4' } };
const border = { top: thin, left: thin, bottom: thin, right: thin };
const headFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF26A35' } };

export async function downloadTemplate() {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sinh vien');
  // Họ và Tên có thể để chung một cột "Họ tên" hoặc tách hai cột "Họ" + "Tên" như mẫu này. Email không bắt buộc.
  ws.columns = [['MSSV', 14], ['Họ', 20], ['Tên', 10], ['Ngày sinh', 12], ['Nơi sinh', 14], ['Giới tính', 10], ['Bậc đào tạo', 12],
    ['Khóa học', 10], ['Tên ngành', 20], ['Mã Lớp SV', 14], ['Lớp SV', 28], ['Đối tượng xét tuyển', 12], ['Đợt trúng tuyển', 12],
    ['Email', 30], ['Số điện thoại', 14]].map(([header, width]) => ({ header, width }));
  [1, 4, 15].forEach((c) => { ws.getColumn(c).numFmt = '@'; }); // dạng văn bản: giữ số 0 đầu, ngày không bị đổi
  const cls = ['Đại học', 'Khóa 16', 'Sư phạm Tiếng Anh', 'DHSATXK16', 'ĐH Sư phạm Tiếng Anh TX K16', 'ĐH', 'Đợt 1'];
  ws.addRow(['3261120001', 'Nguyễn Minh', 'Anh', '15/03/2001', 'Đồng Nai', 'Nữ', ...cls, 'minhanh@example.com', '0901234567']);
  ws.addRow(['3261120002', 'Trần Văn', 'Bình', '02/11/1999', 'Bình Dương', 'Nam', ...cls, '', '']);
  ws.getRow(1).eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = headFill; c.border = border; });
  download(new Blob([await wb.xlsx.writeBuffer()]), 'Mau_danh_sach_sinh_vien.xlsx');
}

/**
 * Danh sách điểm danh. cols: { present, absent, late, note } (boolean)
 * session: { date, start, end, location } | null; date: 'YYYY-MM-DD' | ''
 */
export async function exportAttendance({ room, course, students, session, date, cols, labels, school }) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Diem danh', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const extra = [['present', labels.present], ['absent', labels.absent], ['late', labels.late], ['note', labels.note]].filter(([k]) => cols[k]);
  const header = ['STT', labels.studentId, labels.fullName, labels.className, ...extra.map(([, l]) => l)];
  const widths = [6, 14, 28, 16, ...extra.map(([k]) => (k === 'note' ? 24 : 10))];
  const lastCol = String.fromCharCode(64 + header.length);
  const line = (text, opts = {}) => {
    const r = ws.addRow([text]);
    ws.mergeCells(`A${r.number}:${lastCol}${r.number}`);
    r.getCell(1).font = { bold: !!opts.bold, size: opts.size || 11 };
    r.getCell(1).alignment = { horizontal: opts.align || 'left' };
  };
  line(school.toUpperCase(), { bold: true });
  line(labels.title, { bold: true, size: 14, align: 'center' });
  line(`${room.subjectName}${room.subjectCode ? ` (${room.subjectCode})` : ''} — ${course?.name || room.courseCode || ''}`, { align: 'center' });
  const d = session?.date || date;
  line([d ? `${labels.date}: ${fmtD(d)}` : `${labels.date}: ……/……/………`, session ? `${session.start} – ${session.end}` : '', [session?.campus, session?.location].filter(Boolean).join(' – ')].filter(Boolean).join('    '), { align: 'center' });
  line(`${labels.lecturer}: ${(room.lecturers || []).map((l) => l.name).join(', ')}    ${labels.total}: ${students.length}`, { align: 'center' });
  ws.addRow([]);
  const hr = ws.addRow(header);
  hr.eachCell((c) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = headFill; c.border = border; c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; });
  hr.height = 22;
  students.forEach((s, i) => {
    const r = ws.addRow([i + 1, s.studentId, s.name, s.className || '', ...extra.map(() => '')]);
    r.eachCell({ includeEmpty: true }, (c, col) => { c.border = border; if (col === 1 || col > 4) c.alignment = { horizontal: 'center' }; });
    r.height = 20;
  });
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.views = [{ state: 'frozen', ySplit: hr.number }];
  const safe = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/[^\w-]+/g, '_');
  download(new Blob([await wb.xlsx.writeBuffer()]), `Diem_danh_${safe(room.courseCode || '')}_${safe(room.subjectName)}${d ? '_' + d : ''}.xlsx`);
}
