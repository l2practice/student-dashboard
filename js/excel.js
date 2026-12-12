// Đọc/ghi Excel bằng ExcelJS (vendor/exceljs.min.js, tải khi cần).
import { download, fmtD } from './ui.js';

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
const HEADERS = {
  studentId: ['masinhvien', 'masv', 'mssv', 'studentid', 'id', 'ma'],
  name: ['hoten', 'hovaten', 'ten', 'fullname', 'name', 'hotensinhvien'],
  email: ['email', 'mail', 'diachiemail', 'thudientu'],
  className: ['lop', 'khoalop', 'khoa', 'class', 'classname', 'lophoc'],
};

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

/** → { rows: [{ _row, studentId, name, email, className }], missingCols: [] } */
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
  const missingCols = ['studentId', 'name', 'email'].filter((f) => !map[f]);
  const rows = [];
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (f) => (map[f] ? cellText(row.getCell(map[f]).value).trim() : '');
    const rec = { _row: r, studentId: get('studentId'), name: get('name').replace(/\s+/g, ' '), email: get('email').toLowerCase(), className: get('className') };
    if (rec.studentId || rec.name || rec.email) rows.push(rec);
  }
  return { rows, missingCols };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/**
 * Kiểm tra từng dòng. existing: Map(email → user) toàn hệ thống; enrolled: Set(email) đã trong khóa.
 * Gắn r.errors (chặn nhập) và r.warnings (vẫn nhập).
 */
export function validateRows(rows, { existing, enrolled, t }) {
  const seenEmail = new Map(), seenId = new Map();
  for (const r of rows) {
    r.errors = []; r.warnings = [];
    if (!r.studentId) r.errors.push(t('err_missing', { f: t('studentId') }));
    if (!r.name) r.errors.push(t('err_missing', { f: t('fullName') }));
    if (!r.email) r.errors.push(t('err_missing', { f: 'Email' }));
    else if (!EMAIL_RE.test(r.email)) r.errors.push(t('err_email'));
    if (r.email && seenEmail.has(r.email)) r.errors.push(t('err_dupFile', { r: seenEmail.get(r.email) }));
    if (r.studentId && seenId.has(r.studentId)) r.errors.push(t('err_dupFile', { r: seenId.get(r.studentId) }));
    if (r.email) seenEmail.set(r.email, r._row);
    if (r.studentId) seenId.set(r.studentId, r._row);
    const u = existing.get(r.email);
    if (enrolled.has(r.email)) r.errors.push(t('err_exists'));
    else if (u && u.role && u.role !== 'student') r.errors.push(t('err_staff'));
    else if (u) r.warnings.push(t('warn_otherCourse'));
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
  ws.columns = [{ header: 'Mã sinh viên', width: 16 }, { header: 'Họ tên', width: 28 }, { header: 'Email', width: 32 }, { header: 'Lớp', width: 18 }];
  ws.addRow(['K17SV0001', 'Nguyễn Minh Anh', 'minhanh@example.com', 'ĐTTX-SPA-17']);
  ws.addRow(['K17SV0002', 'Trần Thị Bích', 'bichtt@example.com', 'ĐTTX-SPA-17']);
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
  line([d ? `${labels.date}: ${fmtD(d)}` : `${labels.date}: ……/……/………`, session ? `${session.start} – ${session.end}` : '', session?.location || ''].filter(Boolean).join('    '), { align: 'center' });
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
