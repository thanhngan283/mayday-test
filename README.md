# Dr.Mayday Backend v1 — Bộ Kiểm Thử Tự Động Hóa API Thực Tế (Test Suite 2)

Bộ kiểm thử hộp đen (**Black-box Real API Automation Test Suite**, **Zero Mocking**) được xây dựng bằng **TypeScript + Jest + Supertest** và xuất báo cáo trực quan bằng **`jest-html-reporters`**, bám sát đặc tả Swagger/OpenAPI v3 của hệ thống Dr.Mayday Backend v1:

- **Swagger UI:** `http://160.191.46.107:8090/swagger-ui/index.html#/`
- **OpenAPI Snapshot:** [`docs/openapi-v3-snapshot.json`](docs/openapi-v3-snapshot.json)
- **Độ phủ API:** **172 / 172 endpoints** (**39 controllers**)
- **Số lượng Test Case:** **2.080 test cases duy nhất** (**12 TCs/API** theo đúng chuẩn 10–15 TCs/API + **16 kịch bản nâng cao** tại `advanced_scenarios`)
- **Mã phản hồi chuẩn:** **13 mã `StandardResponseCode` (`1000`–`1012`)** theo tài liệu `D:\doAn\API IT4788\MÃ LỖI TỔNG HỢP.html`
- **Báo cáo HTML:** `reports/test-report.html` (kèm `[API TRACE]` đầy đủ request/payload/HTTP status/response body)

> **Tài liệu hướng dẫn chi tiết từng bước (cài đặt, `.env`, kiểm tra kết nối, chạy test, đọc log & xử lý lỗi):**  
> 👉 Xem [`docs/INSTALLATION_AND_RUN_GUIDE.md`](docs/INSTALLATION_AND_RUN_GUIDE.md)  
> 👉 Bảng ma trận độ phủ 172 API: [`docs/API_COVERAGE_MATRIX.md`](docs/API_COVERAGE_MATRIX.md)

---

## 1. Yêu Cầu Môi Trường

- **Node.js:** `>= 18.x` (khuyến nghị `v18 LTS` hoặc `v20 LTS`)
- **npm:** `>= 9.x` (đi kèm Node.js)
- **Backend Server đang chạy:** Truy cập được server tại `http://160.191.46.107:8090` (hoặc server Local/Staging cấu hình trong `.env`).

---

## 2. Cài Đặt Nhanh

Mở **Command Prompt (`cmd`)** hoặc **PowerShell** và chạy *(luôn bọc dấu ngoặc kép quanh `"D:\doAnWork\Test suite 2"` vì đường dẫn có dấu cách)*:

```cmd
cd /d "D:\doAnWork\Test suite 2"
npm install
npm run typecheck
```

*(Nếu dùng Windows PowerShell bị chặn `npm.ps1`, hãy dùng `npm.cmd install` và `npm.cmd run typecheck`.)*

---

## 3. Cấu Hình File `.env`

Sao chép `.env.example` thành `.env` (nếu chưa có):

```cmd
copy .env.example .env
```

Nội dung chính trong `.env`:

```ini
# URL Backend mặc định (KHÔNG có dấu / ở cuối)
DEFAULT_API_BASE_URL=http://160.191.46.107:8090

# Có thể ghi đè riêng từng phân hệ (Monolith thì giữ giống DEFAULT_API_BASE_URL)
AUTH_BASE_URL=http://160.191.46.107:8090
PROFILE_BASE_URL=http://160.191.46.107:8090
ADMIN_BASE_URL=http://160.191.46.107:8090
RBAC_BASE_URL=http://160.191.46.107:8090
ORG_BASE_URL=http://160.191.46.107:8090
TRIAGE_BASE_URL=http://160.191.46.107:8090
TEMPLATE_BASE_URL=http://160.191.46.107:8090
MEDREC_BASE_URL=http://160.191.46.107:8090
EXAM_BASE_URL=http://160.191.46.107:8090
LESION_BASE_URL=http://160.191.46.107:8090
DIARY_BASE_URL=http://160.191.46.107:8090
CLINICAL_BASE_URL=http://160.191.46.107:8090
PRESCRIPTION_MEDIA_BASE_URL=http://160.191.46.107:8090
CATALOG_BASE_URL=http://160.191.46.107:8090

# Tài khoản hạt giống (DatabaseSeeder)
ADMIN_IDENTIFIER=0900000001
ADMIN_PASSWORD=Admin@123
DOCTOR_IDENTIFIER=0912345678
DOCTOR_PASSWORD=Patient@123

# ID chi nhánh mặc định để tạo nhân viên kiểm thử động
DEFAULT_BRANCH_ID=1

# Timeout HTTP (ms) & bật log [API TRACE] trong báo cáo HTML
API_TIMEOUT_MS=20000
ENABLE_HTTP_TRACE=true
```

> **Lưu ý:** Tuyệt đối **không copy đè file `.env` của Backend** (chứa `DB_PASSWORD`, `JWT_SECRET`, `DATABASE_URL`...) vào thư mục bộ test.

---

## 4. Cấu Trúc Thư Mục

```text
D:\doAnWork\Test suite 2/
├── .env.example                                  # Mẫu cấu hình biến môi trường
├── .env                                          # Cấu hình thực tế (không commit git)
├── package.json                                  # Scripts & dependencies
├── tsconfig.json                                 # Cấu hình TypeScript (strict)
├── jest.config.ts                                # Cấu hình Jest + jest-html-reporters
├── README.md                                     # Tài liệu tổng quan (tiếng Việt)
├── docs/
│   ├── INSTALLATION_AND_RUN_GUIDE.md             # Hướng dẫn cài đặt, chạy test & xử lý lỗi chi tiết
│   ├── API_COVERAGE_MATRIX.md                    # Ma trận độ phủ 172 API / 2.080 TCs
│   └── openapi-v3-snapshot.json                  # Bản chụp đặc tả Swagger OpenAPI v3
├── reports/
│   └── test-report.html                          # Báo cáo HTML sinh tự động sau mỗi lần chạy
├── src/
│   ├── config/
│   │   ├── env.ts                                # Đọc biến môi trường & Base URL theo từng phân hệ
│   │   └── responseCodes.ts                      # 13 mã chuẩn StandardResponseCode (1000–1012)
│   ├── types/
│   │   └── api.types.ts                          # Kiểu dữ liệu BaseResponse, PageData, ActorSession...
│   ├── clients/
│   │   └── apiClient.ts                          # Wrapper Supertest (Zero Mocking) + log [API TRACE]
│   └── utils/
│       ├── authHelper.ts                         # Đăng nhập/tạo động 6 vai trò (Admin, BS1, BS2, ĐD, BN1, BN2)
│       ├── teardownRegistry.ts                   # Dọn rác DB theo thứ tự LIFO trong afterEach/afterAll
│       └── testDataFactory.ts                    # Buffer PNG/text/oversized & dữ liệu mẫu
└── tests/
    ├── setup.ts
    ├── m01_auth/auth.spec.ts                                                # 7 APIs · 84 TCs
    ├── m02_profile/profile.spec.ts                                          # 8 APIs · 96 TCs
    ├── m03_admin_users_persons/
    │   ├── admin_users_persons.spec.ts                                      # 10 APIs · 120 TCs
    │   └── admin_staff_patients.spec.ts                                     # 8 APIs · 96 TCs
    ├── m04_rbac_roles_permissions/rbac_roles_permissions.spec.ts            # 11 APIs · 132 TCs
    ├── m05_org_branches_clinics/org_branches_clinics.spec.ts                # 12 APIs · 144 TCs
    ├── m06_triage_red_alert/triage_and_request_logs.spec.ts                 # 9 APIs · 108 TCs
    ├── m07_templates_dynamic_forms/templates_and_form_records.spec.ts       # 17 APIs · 204 TCs
    ├── m08_medical_records_core/medical_records_core.spec.ts                # 11 APIs · 132 TCs
    ├── m09_exams_vitals_findings/exams_vitals_findings.spec.ts              # 12 APIs · 144 TCs
    ├── m10_lesion_tracking_details/lesion_tracking_and_details.spec.ts      # 19 APIs · 228 TCs
    ├── m11_uas7_aas7_diaries/uas7_aas7_diaries.spec.ts                      # 11 APIs · 132 TCs
    ├── m12_clinical_assessments_labs/clinical_assessments_labs.spec.ts      # 11 APIs · 132 TCs
    ├── m13_prescriptions_notifications_media/prescriptions_notifications_media.spec.ts  # 12 APIs · 144 TCs
    ├── m14_master_catalogs/master_catalogs.spec.ts                          # 14 APIs · 168 TCs
    └── advanced_scenarios/concurrency_security_and_clinical_rules.spec.ts   # 16 kịch bản nâng cao
```

---

## 5. Lệnh Chạy Kiểm Thử

Tất cả các lệnh chạy từ thư mục `"D:\doAnWork\Test suite 2"` (trên PowerShell thay `npm` bằng `npm.cmd`):

```cmd
:: Kiểm tra biên dịch TypeScript
npm run typecheck

:: Chạy từng phân hệ (khuyên chạy m01 trước để kiểm tra kết nối & tài khoản)
npm run test:m01         :: Auth (7 APIs · 84 TCs)
npm run test:m02         :: Profile (8 APIs · 96 TCs)
npm run test:m03         :: Admin Users/Persons/Staff/Patients (18 APIs · 216 TCs)
npm run test:m04         :: RBAC Roles & Permissions (11 APIs · 132 TCs)
npm run test:m05         :: Chi nhánh, Phòng khám & BN của BS (12 APIs · 144 TCs)
npm run test:m06         :: Sàng lọc báo động đỏ & Request Logs (9 APIs · 108 TCs)
npm run test:m07         :: Biểu mẫu động, Form Records & Ảnh câu trả lời (17 APIs · 204 TCs)
npm run test:m08         :: Bệnh án lõi & Bối cảnh tiền sử (11 APIs · 132 TCs)
npm run test:m09         :: Lần khám, Pre-visit, Sinh hiệu & Chẩn đoán (12 APIs · 144 TCs)
npm run test:m10         :: Đợt/Vị trí/Ảnh/Chi tiết tổn thương (19 APIs · 228 TCs)
npm run test:m11         :: Chu kỳ/Điểm UAS7 & Nhật ký AAS7 (11 APIs · 132 TCs)
npm run test:m12         :: Đánh giá hoạt động, PROMs, Lab & Test kích thích (11 APIs · 132 TCs)
npm run test:m13         :: Đơn thuốc, Ngừng thuốc, Thông báo & Tệp đính kèm (12 APIs · 144 TCs)
npm run test:m14         :: Danh mục thuốc, Loại test & Đặc điểm sẩn (14 APIs · 168 TCs)
npm run test:advanced    :: Kịch bản nâng cao: Concurrency, Token Lifecycle, Logic lâm sàng (16 TCs)

:: Chạy toàn bộ 16 suites (2.080 TCs — chạy tuần tự với --runInBand)
npm test
```

### Mở Báo Cáo HTML Trực Quan

```cmd
start "" "reports\test-report.html"
```

---

## 6. Bảng Mã Phản Hồi Chuẩn (`StandardResponseCode`)

Nguồn: `D:\doAn\API IT4788\MÃ LỖI TỔNG HỢP.html` (13 mã phản hồi chuẩn ánh xạ 118 khoá `ErrorCode` nghiệp vụ):

| Mã | Hằng số (`RESPONSE_CODES.*`) | HTTP Gợi ý | Ý nghĩa / Nhóm `ErrorCode` tiêu biểu |
| :---: | :--- | :---: | :--- |
| `1000` | `OK` | 200 / 201 | `OK`, `CREATED` — Xử lý thành công |
| `1001` | `INVALID_REQUEST` (`VALIDATION_ERROR`) | 400 / 405 | Thiếu/sai trường, sai kiểu dữ liệu, JSON lỗi, `METHOD_INVALID`, lỗi quy tắc lâm sàng |
| `1002` | `AUTHENTICATION_REQUIRED` (`UNAUTHORIZED`) | 401 | `TOKEN_INVALID`, `TOKEN_EXPIRED`, `USER_NOT_AUTHENTICATED` |
| `1003` | `ACCESS_DENIED` (`FORBIDDEN`) | 403 | Không đủ quyền RBAC / IDOR, `FILE_URL_SIGNATURE_INVALID` |
| `1004` | `RESOURCE_NOT_FOUND` (`NOT_FOUND`) | 404 | Không tìm thấy tài nguyên |
| `1005` | `CONFLICT` | 409 | Dữ liệu trùng lặp hoặc xung đột trạng thái hiện tại |
| `1006` | `RATE_LIMITED` | 429 | `PASSWORD_RESET_RATE_LIMIT_EXCEEDED` — Quá giới hạn tần suất |
| `1007` | `INVALID_CREDENTIALS` | 401 | `PASSWORD_INCORRECT` — Sai tài khoản/mật khẩu khi đăng nhập |
| `1008` | `VERIFICATION_FAILED` | 400 / 401 | `CODE_VERIFY_INCORRECT`, `PASSWORD_RESET_TOKEN_INVALID`, `REFRESH_TOKEN_INVALID` |
| `1009` | `FILE_TOO_LARGE` | 413 | Tệp tải lên vượt quá dung lượng cho phép |
| `1010` | `UNSUPPORTED_MEDIA_TYPE` | 415 | Định dạng tệp (MIME/media type) không được hỗ trợ |
| `1011` | `SERVICE_UNAVAILABLE` | 503 | `CANNOT_CONNECT_TO_DB` — Dịch vụ tạm thời không khả dụng |
| `1012` | `INTERNAL_ERROR` | 500 | `INTERNAL_SERVER_ERROR`, `UNKNOWN_ERROR`, `UPLOAD_FILE_FAILED`, `PATIENT_ROLE_NOT_CONFIGURED` |

---

## 7. Quy Tắc An Toàn & Dọn Dẹp Dữ Liệu

- **Zero Mocking:** Mọi request đều gửi HTTP thật qua `RealApiClient` (`src/clients/apiClient.ts`) và tự động ghi log `[API TRACE]`.
- **Dọn rác LIFO (`TeardownRegistry`):** Mọi bản ghi tạo ra trong quá trình test được xoá ngược thứ tự cha–con trong `afterEach` / `afterAll`.
- **Bảo vệ dữ liệu seed dùng chung:**
  - Các luồng thay đổi trạng thái xác thực (`logout`, `change-password`, `forgot-password`, `reset-password`, upload/xoá avatar, vô hiệu hoá user) chạy trên tài khoản tạm tạo mới, giữ nguyên phiên `admin` và `doctor` seed.
  - Không xoá vai trò hệ thống (`1..4`) và không xoá chi nhánh mặc định (`DEFAULT_BRANCH_ID=1`).
  - `DELETE /api/v1/admin/request-logs` không nhận tham số lọc, nên 12 test case chỉ kiểm tra bảo mật/RBAC/bypass mà **không xoá trắng** nhật ký log thật trên server.
