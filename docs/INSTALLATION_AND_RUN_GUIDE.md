# Hướng Dẫn Cài Đặt, Cấu Hình & Chạy Kiểm Thử Đầy Đủ — Test Suite 2 (Dr.Mayday Backend v1)

Tài liệu này hướng dẫn chi tiết từng bước để cài đặt môi trường, cấu hình file `.env`, kiểm tra kết nối tới server Backend (`http://160.191.46.107:8090` hoặc server Local/Staging của nhóm), chạy bộ kiểm thử **172 API / 2.080 Test Cases**, mở báo cáo HTML và xử lý các lỗi thường gặp trên **Windows (`cmd` và PowerShell 5.1)**.

---

## 1. Yêu Cầu Trước Khi Bắt Đầu

1. **Node.js `>= 18.x`** (khuyến nghị `v18 LTS` hoặc `v20 LTS`) và **`npm >= 9.x`**.
2. Kiểm tra phiên bản đã cài:
   ```cmd
   node -v
   npm -v
   ```
   *(Trên Windows PowerShell 5.1, có thể dùng `npm.cmd -v` nếu chính sách ExecutionPolicy chặn `npm.ps1`.)*
3. **Kết nối mạng tới Backend Server:**
   - Mặc định bộ test trỏ tới server `http://160.191.46.107:8090` (Swagger: `http://160.191.46.107:8090/swagger-ui/index.html#/`).
   - Nếu chạy trên bản Backend Local/Docker khác, đảm bảo server và database đã bật và đã chạy seed dữ liệu.

---

## 2. Cài Đặt Thư Viện (Bước 1)

Mở **Command Prompt (`cmd`)** hoặc **PowerShell**, đi tới thư mục **`D:\doAnWork\Test suite 2`** *(bắt buộc đặt dấu ngoặc kép vì tên thư mục có dấu cách)*:

### Trên Windows Command Prompt (`cmd`)
```cmd
cd /d "D:\doAnWork\Test suite 2"
npm install
npm run typecheck
```

### Trên Windows PowerShell 5.1
```powershell
Set-Location "D:\doAnWork\Test suite 2"
npm.cmd install
npm.cmd run typecheck
```

**Kết quả mong đợi:** `npm run typecheck` chạy lệnh `tsc --noEmit` và kết thúc với **0 lỗi**.

Các thư viện chính được cài đặt:
- `typescript`, `ts-node`, `@types/node`
- `jest`, `ts-jest`, `@types/jest`
- `supertest`, `@types/supertest` (gửi HTTP request thật — Zero Mocking)
- `jest-html-reporters` (xuất báo cáo HTML kèm log `[API TRACE]`)
- `dotenv` (đọc cấu hình từ file `.env`)

---

## 3. Cấu Hình Biến Môi Trường `.env` (Bước 2)

### 3.1. Tạo file `.env` từ mẫu
Nếu trong thư mục chưa có file `.env`, sao chép từ `.env.example`:

- **Command Prompt (`cmd`):**
  ```cmd
  cd /d "D:\doAnWork\Test suite 2"
  copy .env.example .env
  notepad .env
  ```
- **PowerShell 5.1:**
  ```powershell
  Set-Location "D:\doAnWork\Test suite 2"
  Copy-Item .env.example .env
  notepad .env
  ```

### 3.2. Giải thích chi tiết từng biến trong `.env`

> **⛔ CẢNH BÁO:** **KHÔNG copy đè file `.env` của Backend** (chứa `DB_PASSWORD`, `JWT_SECRET`, `SPRING_DATASOURCE_PASSWORD`...) vào thư mục bộ test. Bộ test hộp đen chỉ cần **Base URL** và **tài khoản đăng nhập hợp lệ**.

| Biến môi trường | Giá trị mặc định | Giải thích |
| :--- | :--- | :--- |
| `DEFAULT_API_BASE_URL` | `http://160.191.46.107:8090` | Địa chỉ gốc của Backend (KHÔNG có dấu `/` ở cuối) |
| `AUTH_BASE_URL` .. `CATALOG_BASE_URL` | `http://160.191.46.107:8090` | Ghi đè riêng cho từng phân hệ (nếu tách Microservices). Hệ thống Monolith giữ giống `DEFAULT_API_BASE_URL` |
| `ADMIN_IDENTIFIER` | `0900000001` | Username hoặc SĐT tài khoản Admin seed (`role_id = 1`) |
| `ADMIN_PASSWORD` | `Admin@123` | Mật khẩu tài khoản Admin |
| `DOCTOR_IDENTIFIER` | `0912345678` | Username hoặc SĐT tài khoản Bác sĩ seed (`role_id = 2`) |
| `DOCTOR_PASSWORD` | `Patient@123` | Mật khẩu tài khoản Bác sĩ |
| `DEFAULT_BRANCH_ID` | `1` | ID chi nhánh seed hợp lệ dùng khi tạo động tài khoản nhân viên (`secondDoctor`, `nurse`) |
| `API_TIMEOUT_MS` | `20000` | Thời gian chờ tối đa (ms) cho mỗi HTTP request |
| `ENABLE_HTTP_TRACE` | `true` | Ghi log `[API TRACE]` (method, URL, payload, status, responseBody) vào báo cáo HTML |

---

## 4. Kiểm Tra Kết Nối Server Trước Khi Chạy Test (Bước 3)

Chạy nhanh 2 lệnh `curl.exe` sau để chắc chắn server sống và trả đúng JSON có trường `"code"`:

```cmd
:: 1. Kiểm tra API công khai (không cần đăng nhập)
curl.exe -i -m 10 http://160.191.46.107:8090/api/v1/triage/red-alert/config

:: 2. Kiểm tra API đăng nhập với body rỗng (mong đợi HTTP 400 kèm "code":"1001")
curl.exe -i -m 10 -X POST http://160.191.46.107:8090/api/v1/auth/login -H "Content-Type: application/json" -d "{}"
```

**Dấu hiệu đạt (có thể chạy test):**
- Header có `Content-Type: application/json`.
- Lệnh 1 trả `HTTP 200` với `{"code":"1000",...}`.
- Lệnh 2 trả `HTTP 400` với `{"code":"1001",...}`.

**Dấu hiệu lỗi (dừng lại kiểm tra mạng/URL):**
- `Connection refused` / timeout: Server chưa bật, sai IP/Port, hoặc bị firewall chặn.
- Trả về HTML (`<!doctype html>`): Nhầm sang URL Frontend thay vì Backend API.

---

## 5. Cách Chạy Kiểm Thử Theo Từng Bước (Bước 4)

### 5.1. Luôn chạy thử riêng `m01_auth` trước (Smoke Test)
Kiểm tra các API xác thực (`register`, `login`, `refresh-token`, `logout`, `change-password`, `forgot-password`, `reset-password`) và lưu riêng log/JSON/HTML:

- **Command Prompt (`cmd`):**
  ```cmd
  cd /d "D:\doAnWork\Test suite 2"
  npx jest tests/m01_auth --runInBand --verbose --no-cache --bail=false --json --outputFile=reports\m01_auth_smoke.json > reports\m01_auth_smoke.log 2>&1
  start "" "reports\test-report.html"
  ```
- **PowerShell 5.1:**
  ```powershell
  Set-Location "D:\doAnWork\Test suite 2"
  npx.cmd jest tests/m01_auth --runInBand --verbose --no-cache --bail=false --json --outputFile=reports\m01_auth_smoke.json *>&1 | Out-File -FilePath reports\m01_auth_smoke.log -Encoding utf8
  Start-Process "reports\test-report.html"
  ```

### 5.2. Chạy riêng từng phân hệ (Modules `m01` → `m14` & `advanced_scenarios`)
*(Trên PowerShell, thêm `.cmd` sau `npm` — ví dụ `npm.cmd run test:m04`.)*

| Lệnh | Thư mục / Phạm vi | Số API | Số TCs |
| :--- | :--- | :---: | :---: |
| `npm run test:m01` | `tests/m01_auth` (`auth-controller`) | 7 | 84 |
| `npm run test:m02` | `tests/m02_profile` (`profile-controller`) | 8 | 96 |
| `npm run test:m03` | `tests/m03_admin_users_persons` (`admin-controller`) | 18 | 216 |
| `npm run test:m04` | `tests/m04_rbac_roles_permissions` (`role`, `role-permission`, `permission`) | 11 | 132 |
| `npm run test:m05` | `tests/m05_org_branches_clinics` (`branch`, `clinic`, `doctor-patient`) | 12 | 144 |
| `npm run test:m06` | `tests/m06_triage_red_alert` (`red-flag-screening`, `request-log`) | 9 | 108 |
| `npm run test:m07` | `tests/m07_templates_dynamic_forms` (`form-template`, `form-record`, `answer-image`) | 17 | 204 |
| `npm run test:m08` | `tests/m08_medical_records_core` (`medical-record`, `patient-medical-record`, `context`) | 11 | 132 |
| `npm run test:m09` | `tests/m09_exams_vitals_findings` (`exam`, `pre-visit`, `vital-signs`, `findings`, `diagnosis`) | 12 | 144 |
| `npm run test:m10` | `tests/m10_lesion_tracking_details` (`episode`, `location`, `photo`, `details`) | 19 | 228 |
| `npm run test:m11` | `tests/m11_uas7_aas7_diaries` (`uas-7`, `aas-7`) | 11 | 132 |
| `npm run test:m12` | `tests/m12_clinical_assessments_labs` (`activity`, `proms`, `lab-result`, `stimulation-test`) | 11 | 132 |
| `npm run test:m13` | `tests/m13_prescriptions_notifications_media` (`prescription`, `notification`, `attachment`) | 12 | 144 |
| `npm run test:m14` | `tests/m14_master_catalogs` (`medicine`, `test-type`, `wheal-characteristic`) | 14 | 168 |
| `npm run test:advanced` | `tests/advanced_scenarios` (Race Condition, Token Lifecycle, Logic lâm sàng) | — | 16 |

### 5.3. Chạy một file test đơn lẻ
```cmd
npx jest "tests/m03_admin_users_persons/admin_users_persons.spec.ts" --runInBand
```

### 5.4. Chạy toàn bộ 16 suites (2.080 TCs)
> Lưu ý: Vì gọi API thật tuần tự (`--runInBand`) tới server từ xa, toàn bộ 2.080 test cases có thể mất nhiều phút. Khuyên xuất thêm file `.json` và `.log` để lưu lại kết quả:

- **Command Prompt (`cmd`):**
  ```cmd
  cd /d "D:\doAnWork\Test suite 2"
  npx jest --runInBand --verbose --no-cache --bail=false --json --outputFile=reports\full_run.json > reports\full_run.log 2>&1
  start "" "reports\test-report.html"
  ```
- **PowerShell 5.1:**
  ```powershell
  Set-Location "D:\doAnWork\Test suite 2"
  npx.cmd jest --runInBand --verbose --no-cache --bail=false --json --outputFile=reports\full_run.json *>&1 | Out-File -FilePath reports\full_run.log -Encoding utf8
  Start-Process "reports\test-report.html"
  ```

### 5.5. Ghi đè URL/Tài khoản tạm thời mà không sửa `.env` (PowerShell)
```powershell
Set-Location "D:\doAnWork\Test suite 2"
$env:DEFAULT_API_BASE_URL = 'http://localhost:8080'
$env:ADMIN_IDENTIFIER = '0900000001'
$env:ADMIN_PASSWORD = 'YourPassword'
npm.cmd run test:m01
```

---

## 6. Cách Xem Báo Cáo HTML & Đọc Log `[API TRACE]`

1. Sau mỗi lần chạy Jest, báo cáo HTML tự động được ghi đè tại:
   ```text
   D:\doAnWork\Test suite 2\reports\test-report.html
   ```
2. **Quan trọng:** Không copy riêng lẻ file `test-report.html` sang máy khác mà quên thư mục đi kèm **`reports\jest-html-reporters-attach\`** — báo cáo HTML tải dữ liệu chi tiết từ thư mục này.
3. Trong mỗi test case thất bại, mở mục **Console Log** để xem dòng `[API TRACE]` gồm:
   - `service`: phân hệ gọi (`AUTH`, `PROFILE`, `MEDREC`...)
   - `request`: phương thức HTTP & URL đầy đủ
   - `requestPayload`: dữ liệu đã gửi
   - `httpStatus`: mã trạng thái HTTP thực tế server trả về
   - `responseBody`: toàn bộ JSON (`code`, `message`, `data`) do Backend trả về

---

## 7. Bảng Xử Lý Sự Cố Thường Gặp (Troubleshooting)

| Triệu chứng | Nguyên nhân phổ biến | Cách khắc phục |
| :--- | :--- | :--- |
| `'npm.ps1 cannot be loaded because running scripts is disabled'` | PowerShell đang bật `Restricted ExecutionPolicy` | Chạy `npm.cmd` / `npx.cmd` thay cho `npm` / `npx`, hoặc dùng Command Prompt (`cmd`) |
| `Cannot find path 'D:\doAnWork\Test'` | Quên dấu ngoặc kép quanh đường dẫn có dấu cách | Luôn dùng `cd /d "D:\doAnWork\Test suite 2"` hoặc `Set-Location "D:\doAnWork\Test suite 2"` |
| `ECONNREFUSED` / `ETIMEDOUT` | Server chưa chạy, sai IP/port, hoặc mạng chậm | Kiểm tra bằng lệnh `curl.exe` ở Mục 4; tăng `API_TIMEOUT_MS=30000` trong `.env` |
| Toàn bộ test trả `code: "1002"` (401) | Tài khoản `ADMIN_IDENTIFIER` / `DOCTOR_IDENTIFIER` trong `.env` sai mật khẩu | Thử login trực tiếp trên Swagger UI để xác nhận tài khoản & mật khẩu |
| `Received: ""` hoặc `responseBody: {}` | `DEFAULT_API_BASE_URL` trỏ nhầm sang trang HTML Frontend | Đổi sang URL Backend API thật (`http://160.191.46.107:8090`), bỏ dấu `/` cuối |
| Mở `test-report.html` thấy màn hình trắng / không có dữ liệu | Thiếu thư mục `reports\jest-html-reporters-attach\` hoặc đã di chuyển file HTML đi nơi khác | Giữ nguyên cấu trúc thư mục `reports\` hoặc nén cả thư mục `reports\` khi gửi báo cáo |
| `tsc --noEmit` báo lỗi sau khi chỉnh sửa | Sai cú pháp TypeScript hoặc import sai hằng số | Kiểm tra lại các hằng số trong `src/config/responseCodes.ts` (`1000`–`1012`) |

---

## 8. Kết Quả Smoke Test Tham Khảo (`tests/m01_auth`)

Lần chạy smoke test gần nhất trên `http://160.191.46.107:8090` (đã đồng bộ 13 mã `StandardResponseCode` `1000`–`1012`):
- **Tổng số:** **80 / 84 passed (95.2%)**, 4 failed (đều là lỗi thật từ phía Backend):
  1. `[TC-AUTH-51]` `PUT /api/v1/auth/change-password` không có Header `Authorization` → trả **HTTP 500**
  2. `[TC-AUTH-52]` `PUT /api/v1/auth/change-password` với Bearer Token sai → trả **HTTP 403** (mong đợi `401`)
  3. `[TC-AUTH-61]` `POST /api/v1/auth/forgot-password` với SĐT đã đăng ký → trả **HTTP 500**
  4. `[TC-AUTH-77]` `POST /api/v1/auth/reset-password` khi `new_password` ≠ `confirm_password` → trả **HTTP 401** (mong đợi `400`)

Xem chi tiết tại [`reports/m01_auth_smoke.json`](../reports/m01_auth_smoke.json) và [`reports/m01_auth_smoke.log`](../reports/m01_auth_smoke.log).
