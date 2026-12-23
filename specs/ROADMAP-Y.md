# ROADMAP Y-series — 2.5.0 "bảo mật + nâng công cụ build" (2026-12-23)

> **Yêu cầu của Sir (2026-12-23):** làm tiếp 2.5.0 — đợt bảo mật + nâng công cụ build. Vai như 2.4.0: **Writer** lên plan +
> viết spec / failing test → **Opus 5.6 implement** → Writer audit trước khi xuất bản; Sir upload.
> Quy ước như các series trước: mỗi mục = `specs/<ID>-<slug>.spec.md` + `.test.mjs`, commit `docs(<ID>)` (RED) rồi
> `feat/fix(<ID>)` (GREEN).
> **Sir chốt (2026-12-23): "Chốt gói đề xuất"** — làm đúng bảng mục 1 theo thứ tự; nhánh `feat/2.5.0`; không thêm chức năng.

## 0. Hiện trạng lúc lập kế hoạch

- Store: **2.3.2**. **2.4.0 đang chờ Google duyệt** (nộp 2026-12-23, gói `261223-1_final.zip`, `main` = `origin/main` =
  `19463d3`, CI xanh). Bị từ chối / lộ lỗi → phải ra **2.4.1 trước** từ `main`.
- Bản sao LF tại `19463d3`: **113 / 113 harness**, `npm audit --omit=dev` 0, `npm audit` còn 3 mức vừa (`minimatch` ←
  `@vue/language-core` ← `vue-tsc` 2).
- 5 PR Dependabot đang mở: #10 tiptap, #11 build-tools, #12 `@types/node` 26, #13 `vue-tsc` 3, #15 `vue-router` 5 (thay #8).
  #14 (vite 6.4.6) đã tự đóng sau T4.

**Đề xuất cách làm để không vướng 2.4.0 đang duyệt:** toàn bộ 2.5.0 làm trên nhánh **`feat/2.5.0`**; `main` đứng yên ở
`19463d3` (không đổi số phiên bản, không merge PR Dependabot trên GitHub) cho tới khi 2.4.0 được duyệt. Cần 2.4.1 thì
tách từ `main` sạch. Các bản nâng thư viện được làm lại trên nhánh; khi nhánh gộp `main`, Dependabot tự đóng PR tương ứng.

## 1. Bảng ứng viên — công / rủi ro / đề xuất

Công: XS < 1 giờ · S nửa ngày · M 1–2 ngày · L > 2 ngày (gồm audit). Thứ tự = cột cuối.

### Đợt A — công cụ build / chuỗi cung ứng (người dùng không thấy gì; `dist/` phải giống hoặc gần giống)

| ID | Việc | Công | Rủi ro | Đề xuất | # |
|---|---|---|---|---|---|
| **T5** | `vue-tsc` 2.2.12 → 3.x (PR #13). **Đã thử trên bản sao:** `npm audit` về **0** (cả công cụ build); `vue-tsc` báo đúng 1 lỗi `NoteList.vue:110` (`sentinel` chỉ dùng qua `ref="sentinel"` trong template — vue-tsc 3 không còn tính là đã dùng); `vite build` OK. Sau T5 siết CI bước 2 từ `--audit-level=high` lên `moderate` | XS–S | Thấp (công cụ dev, không vào gói) | **Làm** | 1 |
| **SEC17** | Ghim action CI theo commit SHA: `actions/checkout@3d3c42e5…` (v7.0.1), `actions/setup-node@8fccf151…` (v7.2.0) kèm chú thích nhãn; Dependabot `github-actions` tự nâng SHA | XS | Rất thấp | **Làm** | 2 |
| **T6** | Tiptap 3.32.1 → 3.35.x (PR #10). **Đã thử:** build OK, `vue-tsc` sạch, audit 0, 112 / 113 — chỉ **T1.1** đỏ vì ghi cứng `^3.32.1` (đổi có chủ đích). Cần chạy lại kịch bản trình soạn trên Chromium (gõ, dán HTML độc, khối code, hoàn tác) + kiểm schema T1.2 | S | Thấp–vừa (trình soạn là lõi; schema có test chốt) | **Làm** | 3 |
| **T7** | `vue-router` 4.6.4 → **4.6.5** (bản vá cùng dòng 4, phát hành 2026-11-13; nhãn npm `v4-latest` — dòng 4 vẫn được bảo trì). **Không lên 5.5.1 (PR #15):** đã thử — build / `vue-tsc` / 113 harness đều qua, nhưng bản 5 gộp `unplugin-vue-router` nên kéo thêm **~32 gói công cụ** (`chokidar`, `unplugin`, `@babel/parser`, `@vue-macros/common`, `mlly`…) vào nhóm phụ thuộc **chính** → `npm audit --omit=dev` (bước CI "bản đóng gói") phải gánh thêm 32 gói không hề vào `dist/`, ngược hướng SEC-21. App chỉ dùng hash history + 3 route → bản 5 không đem lại gì. Đóng PR #15, thêm `ignore` bản lớn `vue-router` (gộp vào SEC17) | XS | Thấp | **Làm bản 4.6.5; không làm bản 5** | 4 |
| — | `@types/node` 24 → 26 (PR #12) | — | — | **Không làm, đóng PR**: kiểu phải khớp Node đang chạy (CI + máy Sir = Node 24). Thêm `ignore` bản lớn của `@types/node` vào `dependabot.yml` (gộp vào SEC17) | — |
| — | Nhóm build-tools (PR #11): TypeScript 5.6 → **7**, vite 6 → **8**, `@crxjs/vite-plugin` 2 → **3**, `@vitejs/plugin-vue` 5 → 6 | L | **Cao** | **Không làm trong 2.5.0, đóng PR.** Đã thử: TypeScript 7 bỏ `typescript/lib/tsc` + API JS cũ → `vue-tsc` không chạy (build gãy) và **71 / 113 harness gãy** (mọi harness transpile code thật bằng `ts.transpileModule`). Sau T5 nhóm này **không còn lỗ hổng nào** → không có lý do bảo mật để nâng. Thêm `ignore` bản lớn cho `typescript`, `vite`, `@crxjs/vite-plugin`, `@vitejs/plugin-vue` (gộp vào SEC17); làm thành đợt riêng khi cần (phải viết lại lớp transpile của harness + kiểm `build/pinSupabaseCsp.ts` với crxjs 3) | — |

### Đợt B — bảo mật

| ID | Việc | Công | Rủi ro | Đề xuất | # |
|---|---|---|---|---|---|
| **SEC15** | Đổi mật khẩu tài khoản **không làm tụt phiên**. Đã đọc mã GoTrue (`internal/api/user.go`): `current_password` **chỉ được kiểm khi** dashboard bật "Require current password"; tắt thì máy chủ **bỏ qua**. → Thiết kế: kiểm mật khẩu cũ bằng một client Supabase **tạm, không lưu phiên** (phiên chính giữ nguyên aal2, sai mã / sai mật khẩu chỉ báo lỗi), rồi `updateUser({ password, current_password })` trên phiên chính; đăng xuất phiên tạm. Chạy đúng dù công tắc dashboard bật hay tắt | S | Thấp–vừa (luồng đăng nhập; S2.10 đổi có chủ đích) | **Làm** | 6 |
| **S3** | **File sao lưu mã hóa** (SEC-3): thiết kế có sẵn ở `ROADMAP-SEC.md` mục 6 (ECDH P-256 + AES-256-GCM, tự sao lưu không cần hỏi mật khẩu, `format: 2`, file cũ `format: 1` vẫn khôi phục). Điều chỉnh đề xuất: dẫn khóa bọc khóa bí mật bằng **Argon2id** (đã có `@noble/hashes`) thay PBKDF2. Không quyền mới, không migration | M | Vừa (định dạng mới; quên mật khẩu = file không mở được; đường khôi phục phải giữ mọi lớp kiểm B1) | **Làm** — cần Sir chốt câu 3 | 7 |
| **SEC16** | **Mã khôi phục 2FA**. supabase-js 2.118 đã có `auth.mfa.recoveryCodes.*` nhưng đánh dấu **`@experimental`** (phải bật cờ `experimental.recoveryCodes`); mã GoTrue có sẵn (`recovery_codes.go`, bản sửa khóa-ngoài mới ngày 2026-12-16) nhưng **tài liệu Supabase chưa nhắc** và chưa biết project hosted của Sir có bật được không | M | **Cao về độ chắc chắn** (API thử nghiệm có thể đổi; phụ thuộc cấu hình máy chủ; sai là khóa người dùng khỏi tài khoản) | **Có điều kiện** — cần Sir xem dashboard (câu 4). Chưa bật được → dời, thay bằng mục nhỏ **SEC16a**: bắt xác nhận "đã lưu chuỗi bí mật" trước khi bật 2FA (XS) | 8 |
| SEC-24 | Chrome có hỏi lưu ô mật khẩu gốc không | — | — | Chờ Sir quan sát (câu 5). Có hỏi → thêm vào Y1: đổi ô sang ô chữ có che (XS) | — |
| SEC-18 | `bbq_mfa_aal_ok()` gọi được qua REST | XS | Thấp | **Không làm** (chỉ lộ "có bật 2FA hay không" cho người đã có mật khẩu; sửa = chạy lại migration 019 trên DB thật) | — |

### Đợt C — lỗi nhỏ + dọn tài liệu (gom một spec `Y1`)

| Việc | Công | Ghi chú |
|---|---|---|
| **B-1** màn chào quyết định trước khi kho `bbqone_local_*` nạp xong | XS | `pages/App.vue` `maybeShowWelcome` chạy ngay sau `hydrateFromCache` → chờ nạp kho xong rồi mới quyết |
| **B-5** gõ độ dài từng chữ số thoáng hiện lỗi | XS | `RandomPasswordPanel.vue`: trễ ~300 ms trước khi báo `badLength` |
| Dấu "đã chép" còn hiện ở `MfaSettingsSection` / `AesTool.clearAll` | XS | Xóa dấu khi nội dung đổi / khi bấm Xóa |
| `docs/DEPLOY-2.4.0.md` mục 5.5 dài hơn **500 ký tự** | XS | Sửa bản 2.4.0 + viết `docs/DEPLOY-2.5.0.md`; test chốt độ dài ≤ 500 |
| Tài liệu lệch code (ghi ở ROADMAP-X "Còn mở") | XS | `DESIGN.md` (popup 720 px, component PIN đã gỡ), `README.md` (Node 18+ ↔ harness cần ≥ 24.7; chiều `sync-version`), privacy policy "Last updated", dòng "no known vulnerabilities" của 2.1.2 |
| `.gitattributes` `* text=auto eol=lf` | XS | Hết ~15 harness FAIL giả trên Windows của Sir (đề xuất cũ chưa làm). Không đổi nội dung repo |
| _(tùy)_ Hộp thoại giữ focus bên trong (`WelcomeCard`, `QuickCreateModal`…) | S | Có từ trước với mọi hộp thoại; không phải lỗ hổng — Writer khuyên để 2.6.0 |

Thứ tự của Y1: **5** (sau đợt A, trước SEC15).

### Phát hành

| ID | Việc | Công | # |
|---|---|---|---|
| **R11** | 2.5.0: phiên bản, README "What changed", mô tả Store en + vi (WHAT'S NEW — T3.8 chỉ còn dư 16 ký tự, phải rút dòng cũ), PERMISSIONS (quyền **không đổi**), privacy policy (đoạn file sao lưu mã hóa / mã khôi phục), SECURITY.md, `docs/DEPLOY-2.5.0.md` | S | 9 |
| — | Rà soát red team diff `19463d3..` (skill `redteam-hacker`, báo cáo `SEC-REDTEAM-<ngày>.md`, đánh số từ SEC-25) + PoC hồi quy trên `dist/` của `npm run build:store` | S | 10 |

## 2. Ứng viên chức năng (ROADMAP-X) — Writer khuyên **không** đưa vào 2.5.0

Lý do: giữ một bản một chủ đề (dễ khoanh lỗi, dễ viết Store "security update"); 2.5.0 đã có 2 mục công M + 3 bản nâng thư
viện. Đề xuất dời nguyên nhóm sang **2.6.0**:

| Việc | Công | Vì sao chưa nên |
|---|---|---|
| Giờ + nhắc việc cho lịch | M | `notifications` là quyền tùy chọn mới → cần đợt riêng về quyền |
| Ghi nhanh từ trang web (chuột phải) | M | Mở thêm cửa vào từ trang web → nên đi kèm một lượt red team riêng |
| Thanh định dạng + checklist | M | Đổi schema ghi chú; máy còn bản cũ làm mất ô tick |
| Ghim + nhãn + xuất Markdown | M | Ghim cần migration |
| Side Panel | L | Bố cục 800 px phải co về ~360 px |
| Tự điền tên trang từ tab đang mở | S | Cần `activeTab` + sửa câu cam kết "không đọc được trang bạn xem" |

Nếu Sir vẫn muốn **một** chức năng nhỏ trong 2.5.0: rẻ và ít rủi ro nhất là "A2 nhớ thiết lập từng trang, chỉ lưu trên máy" (S–M).

## 3. Kết quả thử các PR Dependabot trên bản sao LF (2026-12-23)

Chạy đúng các bước CI trên từng nhánh PR (`npm ci` → audit → `vue-tsc` → build → 113 harness):

| PR | Nâng | `npm ci` | audit (gói / tất cả) | `vue-tsc` | build | harness | Kết luận |
|---|---|---|---|---|---|---|---|
| #13 | `vue-tsc` 3.4.4 | ✅ | 0 / **0** | ❌ 1 lỗi (`NoteList.vue:110`) | — | — | → **T5** (sửa 1 dòng; T4.4 + P3 T4.3 xem lại) |
| #10 | tiptap 3.35.2 | ✅ | 0 / 3 vừa | ✅ | ✅ 45 file, 3,39 MB | 112 / 113 (T1.1 ghi cứng) | → **T6** |
| #15 | `vue-router` 5.5.1 | ✅ nhưng 194 → **226 gói** | 0 / 3 vừa | ✅ | ✅ 45 file, 3,38 MB | 113 / 113 | **Không nâng** — +32 gói công cụ thành phụ thuộc chính; lấy 4.6.5 (→ T7) |
| #12 | `@types/node` 26.6.6 | ✅ | 0 / — | ✅ | ✅ | 100 / 100 (nhánh PR còn nền 2.3.2) | **Không nâng** — kiểu phải khớp Node 24 đang chạy |
| #11 | build-tools (TS 7.0.2, vite 8.3.8, crxjs 3.0.0, plugin-vue 6.0.11, vue-tsc 3.3.14) | ✅ | 0 / 0 | ❌ `ERR_PACKAGE_PATH_NOT_EXPORTED` (`typescript/lib/tsc`) | ❌ | **42 / 113** | **Dời** — đợt riêng |

**Tuổi bản phát hành (SEC-21 — không lấy bản mới hơn 7 ngày):** `vue-tsc` 3.4.4 mới 3 ngày, 3.4.2 đủ 7 ngày, 3.3.14 đã 55
ngày; tiptap 3.35.2 đã 16 ngày (3.35.3 mới 5 ngày). Spec sẽ ghi rõ bản được chọn + chạy `npm audit signatures`.

## 4. Test cũ đang ghi cứng thứ sẽ đổi (đã `grep` trước — sẽ ghi "đổi có chủ đích" trong từng spec)

| Spec mới | Test cũ bị ảnh hưởng |
|---|---|
| T5 | `T4.4` (`vue-tsc 2.x`); `T3` dòng 38 (`npm audit --audit-level=high` nếu siết lên `moderate`); P3 `T4.3` đòi `ref="sentinel"` trong `NoteList.vue` (cách sửa phải giữ chuỗi này) |
| SEC17 | `T3.4` (đòi mọi `uses:` khớp `actions/*@v<số>`); `T3.5` + `SEC20.2` đọc `dependabot.yml` (giữ khóa cũ khi thêm `ignore`) |
| T6 | `T1.1` (`^3.32.1`) |
| SEC15 | `S2.10` ("signIn → verify → updateUser"); mock `signInWithPassword` ở `S2` dòng 77 |
| S3 | `B1-backup-file.test.mjs`, `SEC1` (đọc `BACKUP_FORMAT` / `newer_format`) |
| R11 | `R10`, `R9`, `SEC20`, `SEC20b`, `T3` (có chuỗi `2.4.0` / range phiên bản) |

## 5. Câu hỏi cho Sir

> **Trạng thái (2026-12-23):** câu 2 ✅ chốt gói đề xuất; câu 3 → làm theo **(a)** (Writer khuyên, nằm trong gói đã chốt —
> xác nhận lại với Sir khi viết spec S3). Còn chờ: câu 1, 4 (chặn SEC16), 5, 6.

1. **Tình trạng duyệt 2.4.0** — còn chờ / đã duyệt / bị từ chối (hoặc có lỗi cần 2.4.1)?
2. **Phạm vi 2.5.0** — đồng ý gói đề xuất: đợt A (T5, SEC17, T6, T7 = `vue-router` 4.6.5) + Y1 + SEC15 + S3 + SEC16 (có
   điều kiện) + R11; **không** lên `vue-router` 5 / `@types/node` 26 / TypeScript 7 + vite 8 + crxjs 3 (đóng PR #11, #12,
   #15); không thêm chức năng? Bớt / thêm mục nào?
3. **S3 — có nhắc bật mã hóa file sao lưu không?** (a) *Writer khuyên:* mặc định tắt; lần đầu bấm "Sao lưu ngay" / bật tự
   sao lưu thì hiện **một lần** dòng nhắc "File sao lưu là chữ thường — đặt mật khẩu để mã hóa" kèm nút, bỏ qua được.
   (b) Không nhắc, chỉ có công tắc trong Cài đặt. (c) Bắt buộc đặt mật khẩu mới cho sao lưu.
4. **SEC16 — dashboard Supabase › Authentication › Multi-Factor** có mục **Recovery codes** (hoặc tương tự) không? Sir chụp
   màn hình mục đó giúp Writer.
5. **SEC-24** — khi dùng "Từ mật khẩu gốc" trong popup thật, Chrome có hiện "Lưu mật khẩu?" cho ô mật khẩu gốc không?
6. **SEC15 (không chặn):** sau khi mọi người dùng lên 2.5.0, Sir có muốn bật "Require current password" ở dashboard không?
   Bật sớm sẽ làm bản ≤ 2.4.0 **không đổi được mật khẩu** (bản cũ không gửi `current_password`).

## 6. Nghiệm thu chung (mỗi mục và cả bản)

Trong bản sao LF: test của mục GREEN + toàn bộ harness PASS; `vue-tsc` sạch; `npm audit --omit=dev` 0 và `npm audit` theo
mức CI; `npm run build` + `npm run build:store` (CSP ghim) được; kịch bản Chromium của mục + PoC hồi quy red team sạch (0
alert, 0 request ra ngoài, 0 vi phạm CSP); manifest: quyền + `host_permissions` **y như 2.4.0**. Bất biến của cả bản: 6
vector "Từ mật khẩu gốc" v1 và định dạng `bbqaes:1:` không đổi (`src/utils/sitePassword.ts`, `src/utils/textCrypto.ts`
không bị sửa thuật toán).

## Trạng thái

| Mục | Commit (docs → code) | Test | Kiểm tra (Writer) |
|---|---|---|---|
| Plan | `docs(Y)` đầu nhánh `feat/2.5.0` | — | Thử 5 PR Dependabot trên bản sao LF; đọc mã GoTrue cho SEC15 / SEC16 |
