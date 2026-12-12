// Trạng thái phiên đăng nhập dùng chung.
export const state = {
  user: null,     // { email, name, photo } từ Firebase Auth
  profile: null,  // users/{email} trong Firestore: { role, name, courseIds, ... }
};
export const me = () => state.profile;
export const role = () => state.profile?.role;
export const isAdmin = () => role() === 'admin';
export const isLecturer = () => role() === 'lecturer';
export const isStudent = () => role() === 'student';
/** Người dùng hiện tại có quyền quản lý phòng (admin hoặc GV được phân công) */
export const canManageRoom = (room) => isAdmin() || (isLecturer() && (room?.lecturerEmails || []).includes(state.profile.email));
/** Khóa đã kết thúc và đang ở chế độ chỉ xem */
export const isReadOnly = (course) => course?.status === 'ended' && course?.readOnly !== false;
