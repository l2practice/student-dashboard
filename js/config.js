// ⚙️ Cấu hình ứng dụng — sửa file này sau khi tạo Web App trong Firebase Console
// (Project settings → General → Your apps → Web app → SDK setup and configuration → Config).
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyA050y1eKFQ3sWgAMghadmjETR5yLLmDI8',
  authDomain: 'student-dashboard-21394.firebaseapp.com',
  projectId: 'student-dashboard-21394',
  storageBucket: 'student-dashboard-21394.firebasestorage.app',
  messagingSenderId: '668665359409',
  appId: '1:668665359409:web:e9dd690ce65c99a13a7910',
};

// URL Web App của Google Apps Script (apps-script/Code.gs) — dùng để gửi email,
// tải tài liệu lên Google Drive và sao lưu sang Google Sheet. Để trống = tắt các tính năng đó.
export const GAS_URL = 'https://script.google.com/macros/s/AKfycbydr2SMT_RPJ3GsVumdKed3mzRVYhJG-LmXu14yPMjyuQqw6iAPoqP6ah0GRqAsfWpSxg/exec';

// Tên hiển thị
export const APP_NAME = 'Learning Dashboard';
export const SCHOOL_VI = 'Trường Đại học Đồng Nai';
export const SCHOOL_EN = 'Dong Nai University';

// Chế độ demo: tự bật khi chưa có apiKey, hoặc khi URL có ?demo=1.
// Dữ liệu demo lưu trong localStorage của trình duyệt, không đụng tới Firebase.
// Dùng Firebase Emulator khi chạy local với ?emu=1 (phục vụ kiểm thử).
const qs = new URLSearchParams(location.search);
export const USE_EMULATOR = qs.has('emu');
export const DEMO = qs.has('demo') || (!FIREBASE_CONFIG.apiKey && !USE_EMULATOR);
