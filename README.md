# DNU Learn – Student Dashboard

Web app cho các khóa **Đào tạo thường xuyên ngành Sư phạm Tiếng Anh**, Trường Đại học Đồng Nai. Sinh viên xem môn học, lịch học, thông báo, tài liệu và hỏi đáp với giảng viên. Giảng viên quản lý lớp được phân công. GV admin quản lý khóa, môn, phân công và danh sách sinh viên.

Ứng dụng **không quản lý điểm số**.

🔗 **Trang web:** https://l2practice.github.io/student-dashboard/ (khi chưa cấu hình Firebase, trang tự chạy **chế độ demo** với dữ liệu mẫu; thêm `?demo=1` để xem demo bất cứ lúc nào)

📘 **Triển khai:** xem [docs/SETUP.md](docs/SETUP.md)

## Tính năng

| Vai trò | Chức năng |
|---|---|
| **Sinh viên** | Dashboard: các môn đang học, lịch sắp tới, thông báo mới, tài liệu mới, câu hỏi đã được trả lời · Lịch **Tuần/Tháng** · Trang môn học: Tổng quan, Thông báo, Lịch học, Tài liệu, Hỏi đáp · Tìm câu hỏi đã có trước khi hỏi · Email khi giảng viên trả lời · **Câu hỏi chung** gửi Ban quản lý (admin nhận email) |
| **Giảng viên** | Dashboard: môn được phân công, số câu hỏi chờ trả lời, lịch giảng · Đăng/sửa thông báo · Thêm lịch học (lặp hằng tuần) · Tải tài liệu (Drive) hoặc dán link · Trả lời câu hỏi · Danh sách sinh viên · **Xuất Excel điểm danh** theo buổi (có mặt / vắng / đi trễ / ghi chú) · Email khi có câu hỏi mới · Xem câu hỏi chung được admin chia sẻ (chỉ xem) |
| **GV admin** | Tổng quan hệ thống · Tạo và sửa khóa học · Thêm môn (phòng) · Phân công một hoặc nhiều giảng viên cho mỗi môn · Quản lý giảng viên, sinh viên · **Nhập Excel** có xem trước và báo lỗi từng dòng · Kết thúc, lưu trữ hoặc mở lại khóa · Sao lưu Google Sheet · Trả lời **câu hỏi chung** và chia sẻ cho giảng viên |

Giao diện song ngữ Việt/Anh (công tắc kiểu iOS ở thanh trên cùng) và responsive cho điện thoại.

## Kiến trúc

```
GitHub Pages (HTML/CSS/JS thuần, không build)
   │  Firebase Auth (Google / Email+mật khẩu)
   ├──────────────► Firestore  ◄── firestore.rules (phân quyền phía máy chủ)
   │
   └─ ID token ───► Google Apps Script Web App
                      ├─ MailApp: email câu hỏi mới / câu trả lời / chia sẻ cho GV
                      ├─ DriveApp: lưu tài liệu tải lên
                      └─ Sao lưu Firestore → Google Sheet (hằng ngày + thủ công)
```

**Mô hình dữ liệu (Firestore)**

```
users/{email}                       role: student|lecturer|admin, name, studentId, className, courseIds[]
courses/{courseId}                  code, name, startDate, endDate, status: upcoming|active|ended, readOnly, lecturerEmails[], studentCount
courses/{courseId}/students/{email} studentId, name, email, className
rooms/{roomId}                      courseId, courseCode, subjectName, subjectCode, lecturers[], lecturerEmails[], description, objectives[], format, hours, location
rooms/{roomId}/announcements/{id}   title, body, author…
rooms/{roomId}/sessions/{id}        date, start, end, mode, location, topic, link
rooms/{roomId}/materials/{id}       title, folder, url, type, size
rooms/{roomId}/questions/{id}       title, body, authorEmail, status: open|answered, replyCount
rooms/{roomId}/questions/{id}/replies/{id}  body, authorEmail, authorRole
inbox/{id}                           câu hỏi chung SV gửi admin: title, body, authorEmail, status, replyCount, sharedWith[] (GV được chia sẻ)
inbox/{id}/replies/{id}             body, authorEmail, authorRole
```

Mỗi **phòng** là một cặp *khóa × môn*. Sinh viên thuộc phòng khi khóa của phòng nằm trong `courseIds` của sinh viên. Giảng viên quản lý phòng khi email của họ nằm trong `lecturerEmails` của phòng.

**Phân quyền** được kiểm tra ở hai lớp. Giao diện ẩn các thao tác không được phép. `firestore.rules` chặn ở máy chủ: sinh viên không đọc được khóa khác, không tự nâng quyền; giảng viên không ghi vào môn chưa được phân công; khóa đã kết thúc ở chế độ chỉ xem. Có 8 bộ kiểm thử trong `tests/rules.test.js`, chạy tự động bằng GitHub Actions.

## Cấu trúc thư mục

```
index.html, css/app.css      Giao diện (màu theo mockup: sidebar xanh slate, nhấn cam)
js/config.js                 ⚙️ Cấu hình Firebase + URL Apps Script
js/app.js                    Khởi động, đăng nhập, khung giao diện, định tuyến (#/…)
js/i18n.js                   Chuỗi Việt/Anh
js/data/firebase.js          Lớp dữ liệu Firestore
js/data/demo.js              Lớp dữ liệu demo (localStorage), cùng giao diện hàm
js/views/                    pages.js (SV/GV), room.js (trang môn), admin.js, calendar.js
js/excel.js                  Đọc file nhập SV, xuất file điểm danh (ExcelJS)
apps-script/                 Backend Apps Script (Code.gs, appsscript.json)
firestore.rules, tests/      Security Rules + kiểm thử Emulator
vendor/                      firebase.js (bundle Firebase 13.5), exceljs.min.js
```
