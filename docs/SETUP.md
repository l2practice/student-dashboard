# Hướng dẫn triển khai Learning Dashboard

Làm lần lượt 4 phần dưới đây. Phần 1 và 2 là bắt buộc. Phần 3 (Apps Script) bật email, tải tệp lên Drive và sao lưu Google Sheet.

> ⚠️ Dùng **cùng một tài khoản Google** cho Firebase, Google Sheet sao lưu và Apps Script. Đó là tài khoản sở hữu project `student-dashboard-21394` (trong trình duyệt là tài khoản `/u/1/`). Apps Script đọc Firestore bằng quyền của tài khoản này.

---

## 1. Firebase (console.firebase.google.com → project `student-dashboard-21394`)

### 1.1 Firestore
1. **Build → Firestore Database → Create database**.
2. Chọn **Production mode** và vùng `asia-southeast1` (Singapore).

### 1.2 Đăng nhập
1. **Build → Authentication → Get started → Sign-in method**:
   - Bật **Google**.
   - Bật **Email/Password** (mục đầu tiên). Mục **Email link (passwordless sign-in)** không còn dùng để gửi link mới; để bật thì các link đã gửi trước đây vẫn mở được.
   - Gmail dùng được nút **Đăng nhập bằng Google**. Mọi người (kể cả Gmail) cũng đăng nhập được bằng **MSSV hoặc email + mật khẩu**, mật khẩu mặc định `knn2026`, bắt đổi ở lần đầu (xem mục 3, *Mật khẩu mặc định*).
2. **Authentication → Settings → Authorized domains → Add domain**: `l2practice.github.io`

### 1.3 Lấy cấu hình web
1. **Project settings (⚙️) → General → Your apps → Add app → Web (</>)**, đặt tên `Learning Dashboard` (không cần Hosting).
2. Chép `apiKey`, `messagingSenderId` và `appId` vào `js/config.js`:

```js
export const FIREBASE_CONFIG = {
  apiKey: 'AIza…',
  authDomain: 'student-dashboard-21394.firebaseapp.com',
  projectId: 'student-dashboard-21394',
  storageBucket: 'student-dashboard-21394.firebasestorage.app',
  messagingSenderId: '…',
  appId: '1:…:web:…',
};
```

`apiKey` của Firebase Web **không phải bí mật**: nó chỉ định danh project. Dữ liệu được bảo vệ bởi Security Rules ở bước 1.4. Khi `apiKey` còn trống, trang web tự chạy ở **chế độ demo**.

### 1.4 Security Rules (phân quyền phía máy chủ)
**Firestore Database → Rules**: dán toàn bộ nội dung file `firestore.rules` rồi bấm **Publish**.

Bạn cũng có thể triển khai bằng dòng lệnh:

```bash
npx firebase login
```

```bash
npm run deploy:rules
```

### 1.5 Tạo GV admin đầu tiên
Admin đầu tiên phải tạo tay, vì rules không cho ai tự cấp quyền:

1. **Firestore Database → Data → Start collection**. Collection ID: `users`.
2. **Document ID**: email đăng nhập của bạn, viết **chữ thường** (ví dụ `ten.ban@gmail.com`).
3. Thêm các trường kiểu `string`: `role` = `admin`, `name` = họ tên của bạn, `email` = email đó.

Từ đây, admin thêm giảng viên, khóa học và sinh viên ngay trong ứng dụng.

---

## 2. GitHub Pages

1. Repo **Settings → Pages → Build and deployment**: Source = **Deploy from a branch**, Branch = `main`, thư mục `/ (root)`.
2. Sau khoảng 1 phút, trang chạy tại: `https://l2practice.github.io/student-dashboard/`

Ứng dụng là HTML/JS tĩnh, không có bước build. Thư viện Firebase và ExcelJS nằm sẵn trong `vendor/`.

---

## 3. Google Apps Script (email · Drive · sao lưu Sheet)

1. Mở Google Sheet sao lưu (bằng tài khoản chủ Firebase) → **Extensions → Apps Script**.
2. Xóa nội dung mặc định, dán file `apps-script/Code.gs`.
3. **Project Settings (⚙️)** → tick **Show "appsscript.json" manifest file in editor**. Quay lại Editor, mở `appsscript.json` và dán nội dung file `apps-script/appsscript.json`.
4. **Project Settings → Script Properties**, thêm:

   | Property | Giá trị |
   |---|---|
   | `FIREBASE_API_KEY` | `apiKey` ở bước 1.3 |
   | `APP_URL` | `https://l2practice.github.io/student-dashboard/` |
   | `DRIVE_FOLDER_ID` | *(tùy chọn)* ID thư mục Drive chứa tài liệu. Để trống thì script tự tạo thư mục “Learning Dashboard – Tài liệu”. |
   | `ADMIN_EMAILS` | *(tùy chọn)* Email nhận thông báo “Câu hỏi chung” của sinh viên, phân cách bằng dấu phẩy. Để trống thì gửi cho mọi tài khoản có vai trò admin. |

5. Trong Editor, chọn hàm `checkSetup` → **Run** → cấp quyền. Execution log phải in ra “Đọc Firestore OK”.
6. Chạy hàm `installDailyBackup` một lần để bật sao lưu tự động lúc 2 giờ sáng mỗi ngày.
7. **Deploy → New deployment → Select type: Web app**:
   - *Execute as*: **Me**
   - *Who has access*: **Anyone**
   - Bấm Deploy, chép **Web app URL** (dạng `https://script.google.com/macros/s/…/exec`) vào `GAS_URL` trong `js/config.js`.
8. Commit và push `js/config.js`.

> Mỗi lần sửa `Code.gs`: **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. URL giữ nguyên.

### Nhập tài khoản GV/SV từ Google Sheet (tùy chọn)

Ngoài form trong web app, admin có thể quản lý tài khoản ngay trong Google Sheet chứa script:

1. Mở lại Sheet (F5) → menu **Learning Dashboard → Tạo tab GiangVien / SinhVien**.
2. Điền dữ liệu từ hàng 2. Thứ tự cột không quan trọng, chỉ cần đúng tên tiêu đề:

   | Tab | Cột | Ghi chú |
   |---|---|---|
   | `GiangVien` | `email` · `ho_ten` · `chuc_danh` · `vai_tro` · `xoa` · `ket_qua` | `vai_tro`: `lecturer` (để trống cũng được) hoặc `admin` |
   | `SinhVien` | `email` · `mssv` · `ho_ten` · `ngay_sinh` · `so_dien_thoai` · `lop` · `ma_khoa` · `xoa` · `ket_qua` | `ma_khoa`: mã khóa đã tạo trong web app, vd `K17`; nhiều khóa cách nhau bằng dấu phẩy. `ngay_sinh` dạng dd/mm/yyyy, `so_dien_thoai` 10 số. Tab tạo trước đây: chạy lại **Tạo tab GiangVien / SinhVien** để thêm 2 cột mới vào cuối |

3. **Learning Dashboard → Đồng bộ lên Firebase**. Cột `ket_qua` báo từng dòng: đã tạo, đã cập nhật, không đổi hoặc lỗi.

Quy tắc:
- Chỉ chạy khi bấm menu, không tự động. Chạy lại nhiều lần vẫn an toàn.
- Xóa dòng khỏi sheet **không** xóa trên Firebase. Muốn xóa tài khoản, ghi `x` vào cột `xoa` rồi đồng bộ. GV còn được phân công môn nào thì phải gỡ phân công trong web app trước. Script không cho xóa hay hạ quyền admin cuối cùng.
- `ma_khoa` chỉ **thêm** khóa vào hồ sơ SV. Gỡ SV khỏi một khóa thì làm trong web app.
- Một email không thể vừa là GV vừa là SV; dòng như vậy sẽ báo lỗi.
- Script ghi Firestore bằng quyền của tài khoản Google đang mở Sheet, nên tài khoản đó cần quyền IAM trên project Firebase (Cloud Datastore User + Service Usage Consumer + Firebase Authentication Admin).

### Mật khẩu mặc định

- Mọi tài khoản (SV, GV, admin) được Apps Script tạo thêm đăng nhập **Email/Password** trong Firebase Authentication với mật khẩu mặc định chung **`knn2026`** (đổi được bằng Script Property `DEFAULT_PASSWORD`). Không gửi email. Script ghi `mustChangePassword = true`, `passwordIssuedAt` vào `users/{email}`.
- Đăng nhập: **MSSV hoặc email + mật khẩu**. Lần đầu, ứng dụng bắt đổi mật khẩu rồi mới cho vào; sau đó đổi ở mục **Tài khoản**. Gmail vẫn dùng nút Google được.
- Tự chạy khi: admin nhập SV bằng Excel, thêm GV trong web app, GV thêm SV mới vào môn, hoặc **Đồng bộ lên Firebase** từ Sheet. Mỗi tài khoản chỉ tạo một lần (dựa vào `passwordIssuedAt`).
- Quên mật khẩu: admin bấm 🔑 ở trang Quản lý sinh viên / giảng viên để đặt lại về mật khẩu mặc định. Nút **Tạo mật khẩu (n)** và menu Sheet **Tạo mật khẩu mặc định cho tài khoản chưa có** xử lý các tài khoản còn thiếu (vd. tài khoản có từ trước).
- Tài khoản chạy script cần thêm vai trò IAM **Firebase Authentication Admin** (`roles/firebaseauth.admin`), và manifest có scope `identitytoolkit`.
- **Đăng nhập bằng MSSV**: web app gửi MSSV + mật khẩu cho Apps Script; script chỉ trả email khi đúng cả hai, sai thì cùng một thông báo. Mỗi MSSV bị khóa 15 phút sau 10 lần sai.
- **Lưu ý bảo mật**: mật khẩu mặc định là chung, nên ai biết MSSV của bạn khác đều có thể vào tài khoản đó cho tới khi chủ tài khoản đổi mật khẩu. Hãy nhắc SV đăng nhập và đổi mật khẩu sớm.

**Vì sao chọn “Anyone”?** Web app phải nhận được yêu cầu từ trình duyệt. Mọi yêu cầu (trừ đăng nhập bằng MSSV, đã mô tả ở trên) đều kèm Firebase ID token, và script xác minh token rồi kiểm tra vai trò, phòng học trước khi gửi mail, nhận tệp hay sao lưu. Không có token hợp lệ thì script không làm gì.

### Giới hạn cần biết
- **Email**: tài khoản Gmail thường gửi được khoảng 100 người nhận/ngày, Google Workspace khoảng 1.500. Email chỉ báo tin và dẫn về đúng câu hỏi; nội dung chính vẫn nằm trong ứng dụng.
- **Tải tệp**: tối đa 20 MB mỗi tệp. Tệp lưu trong Drive của tài khoản chủ, chia sẻ “Bất kỳ ai có đường liên kết đều xem được”. Với tệp lớn hơn, hãy tải lên Drive thủ công rồi dán đường dẫn trong mục *Thêm tài liệu*.
- **Firebase gói Spark (miễn phí)**: 50.000 lượt đọc và 20.000 lượt ghi mỗi ngày, đủ cho vài trăm sinh viên. Ứng dụng không dùng Firebase Storage, vì Storage cần gói Blaze.

---

## 4. Quy trình sử dụng lần đầu (GV admin)

1. **Quản lý giảng viên → Thêm giảng viên**: họ tên và email đăng nhập (Gmail hoặc email trường).
2. **Quản lý khóa học → Tạo khóa học mới**: tên, mã khóa (K16…), ngày bắt đầu/kết thúc, trạng thái.
3. Trong khóa: **Danh sách môn học → Thêm môn học** (mỗi môn là một phòng học), rồi chọn giảng viên phụ trách.
4. **Nhập dữ liệu**: tải file mẫu, điền danh sách, tải lên. Xem trước, sửa các dòng lỗi, rồi xác nhận nhập.
5. Sinh viên đăng nhập bằng Google hoặc bằng liên kết gửi qua email, dùng đúng email trong danh sách.
6. Cuối khóa: **Chi tiết khóa → Kết thúc khóa học**. Dữ liệu được giữ lại để tra cứu. Admin có thể **Mở lại khóa học** khi cần.

---

## Phát triển & kiểm thử

```bash
npm install
```

Chạy thử trên máy (mở http://localhost:8765, chế độ demo khi chưa có apiKey):

```bash
npm run serve
```

Kiểm thử Security Rules trên Firebase Emulator (cần Java 21 trở lên):

```bash
npm run test:rules
```

Cập nhật thư viện trong `vendor/` sau khi nâng phiên bản `firebase` hoặc `exceljs`:

```bash
npm run build:vendor
```
