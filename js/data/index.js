// Chọn lớp dữ liệu: Firebase thật hoặc demo (localStorage). Mọi view chỉ import từ đây.
import { DEMO, GAS_URL } from '../config.js';
import { toast } from '../ui.js';
import { lang } from '../i18n.js';

export const api = DEMO ? await import('./demo.js') : await import('./firebase.js');
export const gasReady = () => !!GAS_URL && !DEMO;
export const MAX_UPLOAD_MB = 20;

/** Gọi Web App Apps Script. Body gửi dạng text/plain để tránh CORS preflight. */
export async function gas(action, payload = {}) {
  if (!gasReady()) return { ok: true, skipped: true };
  const idToken = await api.idToken();
  const res = await fetch(GAS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, idToken, ...payload }),
  });
  const j = await res.json().catch(() => ({ ok: false, error: 'Apps Script trả về dữ liệu không hợp lệ' }));
  if (!j.ok) throw new Error(j.error || 'Apps Script error');
  return j;
}

/** Thông báo email — lỗi gửi mail không được chặn thao tác chính. */
export function notify(action, roomId, questionId) {
  return gas(action, { roomId, questionId }).catch(mailFailed);
}

/** Tải tệp lên Google Drive qua Apps Script → { url, fileId, size, mimeType } */
export async function uploadFile(roomId, file) {
  if (file.size > MAX_UPLOAD_MB * 1048576) throw new Error(`> ${MAX_UPLOAD_MB} MB`);
  const data = await new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1]);
    fr.onerror = reject;
    fr.readAsDataURL(file);
  });
  return gas('upload', { roomId, filename: file.name, mimeType: file.type || 'application/octet-stream', data });
}

/** Email báo câu hỏi chung (inbox) cho admin / câu trả lời cho SV — lỗi không chặn thao tác chính. */
export function notifyInbox(action, inboxId, extra = {}) {
  return gas(action, { inboxId, ...extra }).catch(mailFailed);
}

/** Nội dung đã lưu nhưng email không gửi được: báo cho người dùng thay vì im lặng. */
function mailFailed(e) {
  console.warn('notify failed:', e);
  const msg = e?.message === 'Failed to fetch' ? (lang === 'vi' ? 'không kết nối được Apps Script' : 'cannot reach Apps Script') : e?.message;
  toast((lang === 'vi' ? 'Đã lưu, nhưng chưa gửi được email: ' : 'Saved, but the email was not sent: ') + msg, 'err');
}
