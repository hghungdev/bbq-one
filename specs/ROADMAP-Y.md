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
| **Ngăn "Đã lưu" trong tab Mật khẩu & mã hóa** — Sir chọn 2026-12-28, làm sau 2.5.1 | **L** | Lưu bí mật của người dùng → kiểm ở mức cao nhất dù dùng lại kho có sẵn. Chi tiết ngay dưới bảng |

**Ngăn "Đã lưu"** (Sir: "mật khẩu random phải cho User note được vào đó để biết mk random dùng cho việc nào"; chưa viết spec, chưa có hình mẫu):

- Random: lưu mật khẩu, **bắt buộc** nhập "Dùng cho việc gì", ghi chú thêm là tùy chọn, sửa lại được sau. From Master Password: chỉ lưu thiết lập, không lưu mật khẩu. Encrypt: chỉ lưu chuỗi đã mã hóa.
- Bên dưới là một thư mục bảo mật tự tạo lần đầu bấm Lưu → dùng lại mã hóa, đồng bộ, sao lưu, đổi mật khẩu có sẵn; không migration, không quyền mới; máy còn bản cũ mở được như ghi chú.
- Mật khẩu che sẵn, nút Sao chép có hẹn xóa clipboard 60 giây, tìm theo tên, tự khóa khi không dùng (thư mục bảo mật hiện chưa có tự khóa).
- Phải sửa trước khi nộp 2.6.0: câu "never stored" ở `docs/privacy-policy.html`, mô tả Store en + vi, `randpw.note`, `sitepw.note`, `crypto.note`, `README.md` và khai báo dữ liệu trên Dashboard → "chỉ lưu khi bạn bấm Lưu"; phân biệt mật khẩu do công cụ tạo với chữ người dùng tự ghi vào ghi chú.
- Phải thử: một máy còn bản cũ, một máy bản mới, cùng tài khoản.

**App điện thoại iOS / Android** — Sir chốt 2026-12-28: làm **sau 2.6.0**, thử Android trước.

- Cách làm: đóng gói code hiện tại bằng Capacitor (<https://capacitorjs.com/>), chung một bộ code với bản Chrome. Không viết app riêng (mã hóa + đồng bộ phải làm lại); bản web cài ra màn hình chính thì dữ liệu trên iPhone có thể không bền.
- Bước 1: bản thử Android chỉ Lịch + Ghi chú, cài thẳng lên máy Sir. Dùng ổn mới làm tiếp iOS (cần máy Mac hoặc dịch vụ build, 99 USD / năm).
- Việc lớn: giao diện một cột (hiện `--popup-width: 800px`); gom `chrome.storage` vào một lớp (67 / 200 file có `chrome.*`); đăng ký + xóa tài khoản trong app (hiện chỉ có đăng nhập); chạy các đề xuất
  database trước, vì hai máy cùng sửa sẽ thành chuyện thường.
- **Chặn trên điện thoại** (Sir, 2026-12-28): tab Bookmark, tìm bằng `bbq` trên thanh địa chỉ, menu chuột phải. Ẩn hẳn, không để nút mờ: cả dòng mẹo "gõ bbq + dấu cách", mục Cài đặt › Tìm từ thanh địa
  chỉ và Phím tắt. Các lệnh Bảo mật, Mở khóa, Khóa lại, Đổi mật khẩu của thư mục đang chỉ có trong menu chuột phải → đưa vào nút bánh răng. Bản Chrome giữ nguyên.
- Đo trước: Argon2id 64 MiB trên máy yếu.
- Google Play: tài khoản cá nhân mới cần 12 người thử liên tục 14 ngày.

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

> **Trạng thái (2026-12-23):** câu 2 ✅ chốt gói đề xuất; câu 3 → đã làm: mã hóa **tùy chọn, mặc định tắt**, dòng cảnh báo "file là chữ
> thường" sẵn có được gắn nút "Đặt mật khẩu để mã hóa…" (không bật hộp nhắc — nhẹ hơn phương án (a), Sir muốn nhắc mạnh hơn thì báo).
> Câu 1 ✅ 2.4.0 đã xuất bản công khai (ảnh Dashboard Sir gửi 2026-12-24). Câu 6 ✅ Sir chốt 2026-12-24 theo đề xuất của Writer: chỉ
> bật "Require current password" **sau khi** mọi máy đã lên 2.5.0. Còn chờ Sir quan sát: câu 4 (SEC16 đầy đủ), câu 5 (SEC-24).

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

Quy trình mỗi mục: Writer viết spec + failing test và **chạy thử bằng một bản tham chiếu tạm** (để chắc test thỏa được, tìm test
cũ ghi cứng) → commit `docs(<ID>)` (RED) → Opus 5.6 implement, một commit mỗi spec → Writer audit trong bản sao LF thứ hai
(harness, `vue-tsc`, `npm audit`, build, kịch bản Chromium / E2E ở `specs/e2e/`).

| Mục | Commit (docs → code) | Test | Kiểm tra (Writer) |
|---|---|---|---|
| Plan | `e885f4e` | — | Thử 5 PR Dependabot trên bản sao LF; đọc mã GoTrue cho SEC15 / SEC16 |
| T5 `vue-tsc` 3 | `c819314` → `f850998` | ✅ 4/4 (RED 4) | `npm audit` **0** (kể cả công cụ build); diff trùng bản tham chiếu; Chromium: danh sách 150 ghi chú vẽ 60 → 120 → 150, tìm rồi cuộn lại vẫn nạp (`dotA.mjs`). T4.4 + T3.3 đổi có chủ đích |
| SEC17 ghim SHA | `a3e18ff` → `576dd11` | ✅ 4/4 (RED 3) | Hai SHA đối chiếu GitHub API: `checkout` v7.0.1, `setup-node` v7.2.0 (commit có chữ ký). CI thật đã chạy xanh với hai action ghim SHA sau khi push (`5f1f97e`, 2026-12-24). T3.4 đổi có chủ đích |
| T6 Tiptap 3.35.2 | `5666f81` → `2301939` | ✅ 5/5 (RED 4) | Chromium: mở ghi chú không tự lưu, gõ / Ctrl+B / danh sách / khối code / hoàn tác / tự lưu, dán HTML độc → 0 thẻ lạ; PoC hồi quy sạch. `prosemirror-view` 1.42.8 → 1.44.4 kéo theo. T1.1 đổi có chủ đích |
| T7 `vue-router` 4.6.5 | `38495cc` → `c73dc3b` | ✅ 4/4 (RED 2) | Chromium: `#/dashboard`, `?q=`, `?note=`, route lạ. **Không** lên bản 5 (số gói phụ thuộc chính 136 → 227) |
| Y1 lỗi nhỏ | `46b0ec6` → `8bf8287` | ✅ 9/9 (RED 8) | Chromium `y1.mjs` 10 / 10: hồ sơ chỉ có kho máy không thấy màn chào; gõ "3" rồi "2" không lúc nào hiện lỗi; Clear xóa dấu "Copied" |
| SEC15 đổi mật khẩu trên client tạm | `6863160` → `5918a65` | ✅ 9/9 (RED 8) | E2E GoTrue giả `sec15-e2e.mjs` 11 / 11 (sau SEC15b): sai mật khẩu / sai mã → phiên chính không đổi, không `PUT /user`, phiên tạm bị thu hồi; đổi đúng → phiên mới, máy chủ còn đúng 1 phiên. Bản 2.4.0 chạy cùng kịch bản: sai mã → bị đẩy ra hộp nhập mã (tái hiện SEC-15). S2.10 đổi có chủ đích |
| SEC15b ca biên | `6f49905` → `c87e3f3` | ✅ 12 ca (RED 12) | `sec15b-e2e.mjs` 8 / 8: **thấy** dòng "Password updated successfully" (lỗi có từ bản đầu: watcher tắt ngay dòng này); cắt mạng lúc `PUT /user` → vẫn đăng nhập bằng phiên mới, báo "không chắc"; `GET /user` hỏng 2 lần → thử lại được; thông báo theo ngôn ngữ |
| S3 file sao lưu mã hóa | `6199c83` → `45ea254` | ✅ 15 ca (RED 5) | Đọc toàn bộ `backupCrypto.ts`; harness kiểm chéo bằng API gốc của Node; Chromium `s3.mjs`: file tải về `format: 2` không có chữ thường, **Node gốc giải ra đúng**; khôi phục sai / đúng mật khẩu; tự sao lưu không hỏi; file độc (KDF 4 GiB bị từ chối sau 8 ms, bom nén 60 MB, sửa bản mã, nội dung độc đi qua bộ lọc B1); mật khẩu không nằm trong `chrome.storage`. Mock B1 / B2 vá cho import mới |
| Y2 sau audit S3 | `065891a` → `5812d25` | ✅ 9/9 (RED 8) | `s3.mjs` 19 / 19: đổi mật khẩu **thay cặp khóa** (SEC-25); cấu hình hỏng → không ghi chữ thường (SEC-26). S3.9 + S3.12 đổi có chủ đích |
| Y3 khôi phục giữ công tắc | `c9f1d61` → `933208b` | ✅ 5/5 (RED 4) | `y3.mjs`: bản mới giữ `autoOptIn`; **bản 2.4.0 chạy cùng kịch bản thì công tắc tắt** (lỗi có từ 2.3.2) |
| SEC16a ô tick 2FA | `07085ad` → `a61cb41` | ✅ 4/4 (RED 4) | `sec16a-e2e.mjs` 5 / 5: chưa tick → Verify mờ, Enter không gửi gì; Hủy rồi bật lại → ô trống |
| R11 + 2.5.0 | `9c0a7b1` → `fb9e2de` + `9b02292` | ✅ 8/8 (RED 8) | Lock đổi đúng 2 dòng; Writer đọc toàn bộ `DEPLOY-2.5.0.md` + đối chiếu mô tả Store với mã; sửa một câu WHAT'S NEW sai sự thật (Opus chỉ ra). R10 / R6.3 / R7.3 đổi có chủ đích |
| Y4 ngôn ngữ mặc định theo trình duyệt | `e3b925c` + sửa test R8.3 → `feat(Y4)` | ✅ 7/7 (RED 3) | Sir đề nghị mặc định tiếng Việt theo IP → chốt theo **ngôn ngữ trình duyệt** (không gọi mạng, không đổi CSP / privacy policy). Chromium `y4.mjs` 6 / 6 với `--lang=vi`: màn chào + nút + gợi ý thanh địa chỉ tiếng Việt, kho không bị ghi, lựa chọn English được giữ; người đang dùng chưa chọn ngôn ngữ cũng chuyển theo trình duyệt. **Chưa dựng được** ca "Chrome giao diện Anh, danh sách ưu tiên có tiếng Việt" trên Chromium không màn hình (chỉ có harness Y4.2). Opus dừng đúng quy tắc ở R8.3 (cửa sổ 2.400 ký tự) — Writer bỏ sót khi chạy bản tham chiếu. R11.3 / R11.4 / R8.3 đổi có chủ đích |
| A6 Giải mã chuỗi không đệm | `35bc265` → `4f3f582` | ✅ 7/7 (RED 4) | **Sir báo (2026-12-24):** chuỗi của trang AES W3Schools giải được ở đó nhưng BBQOne báo "not text encrypted by this tool". Nguyên nhân: trang đó xuất Base64 **bỏ dấu `=`**, `parsePayload` đòi đủ đệm → ~2 / 3 chuỗi thật bị từ chối trước khi thử mật khẩu (lỗi trên 2.4.0; harness A1.8 dùng chuỗi tự dựng có đệm nên không bắt được). Chromium `a6.mjs` 7 / 7, gồm **đúng chuỗi trong ảnh của Sir** (không đưa vào repo). Định dạng `bbqaes:1:` không đổi |
| Y5 + Y5b nút ngôn ngữ trên thanh trên | `df66b36` → `c9dfb41`; `6ff7181` → `f758b51` | ✅ 7 ca (RED 6 + 2) | **Sir:** đưa Language ra thanh trên giữa Dark/Light và Setting; sau khi xem ảnh: nút chỉ hiện chữ VI / EN, cờ chỉ trong menu. Writer dựng bản tham chiếu + chụp ảnh trước khi giao. Bỏ mục Language trong Cài đặt; `<html lang>` theo ngôn ngữ đang dùng. Chromium `y5.mjs`: vị trí, không tràn 800 × 600, menu / Esc / bấm ra ngoài / bàn phím, giao diện tối. U9.2–U9.4 đổi có chủ đích |

**Audit cuối:** trên `9b02292` (bản sao LF; sau Y4: **126 / 126**, `y4.mjs` 6 / 6, các kịch bản khác chưa chạy lại vì Y4 không đụng tới): **125 / 125 harness**, `vue-tsc` 0, `npm audit` **0** (cả `--omit=dev` lẫn toàn bộ, mức CI `moderate` thoát 0), `npm audit signatures` hợp lệ; `npm run build` → `dist/` 45 file / 3,41 MB, manifest 2.5.0, quyền + host y như 2.4.0; `npm run build:store` (host giả hợp lệ) ghim CSP. Chromium trên `dist/` thật: `dotA` 16 / 16, `y1` 10 / 10, `y3` đạt, `s3` 19 / 19, `sec15-e2e` 11 / 11, `sec15b-e2e` 8 / 8, `sec16a-e2e` 5 / 5, `csp` đạt, PoC hồi quy red team sạch (0 alert, 0 request ra ngoài, 0 vi phạm CSP).

**Audit sau A6 + Y5 + Y5b (2026-12-24, `f758b51`):** **128 / 128 harness**, `vue-tsc` 0, `npm audit` 0, build OK (manifest 2.5.0, 8 quyền + host y như 2.4.0). Chạy lại toàn bộ kịch bản Chromium vì thanh trên và Cài đặt đổi: `y5` 10 / 10, `y4` 6 / 6, `a6` 7 / 7, `dotA` 16 / 16, `y1` 10 / 10, `y3` đạt, `s3` 19 / 19, `sec15` 11 / 11, `sec15b` 8 / 8, `sec16a` 5 / 5, PoC hồi quy red team sạch.

**Rà soát red team:** `specs/SEC-REDTEAM-2026-12-23-2.5.0.md` — SEC-25 (Vừa), SEC-26, SEC-27, SEC-31 đã vá trong bản; SEC-28…30 là
giới hạn thiết kế đã ghi; PoC CSP + PoC hồi quy sạch trên bản `build:store`.

## Còn mở sau 2.5.0

> **Cập nhật 2026-12-24:** 2.5.0 đã push — `main` = `origin/main` = `5f1f97e`, CI xanh (job `check` với action ghim SHA, CodeQL, Pages);
> `dist/` 2.5.0 đã `npm run build:store` bằng `.env` của Sir (CSP ghim đúng một host); trang chính sách riêng tư công khai đã có đoạn
> mã hóa file sao lưu. **Chưa nén, chưa upload** — chờ Sir kiểm tay theo `docs/DEPLOY-2.5.0.md` mục 3.

- **SEC16** mã khôi phục 2FA đầy đủ — chờ Sir xem dashboard Supabase có mục Recovery codes không (câu 4). 2.5.0 mới có SEC16a.
- **SEC-24** — chờ Sir quan sát hộp "Lưu mật khẩu?" của Chrome ở ô mật khẩu gốc (câu 5).
- Máy đã khôi phục từ file ở bản 2.3.2 – 2.4.0: công tắc tự sao lưu đã bị tắt, Y3 không tự bật lại (không suy được ý người dùng
  từ `autoEnabled` cũ) — ghi trong `docs/DEPLOY-2.5.0.md` mục 6.
- Tự sao lưu hỏng (cấu hình mã hóa `broken`) chỉ thấy khi mở Cài đặt; file sao lưu chữ thường cũ không bị xóa; bản
  `before-restore` mã hóa bằng mật khẩu **hiện tại của máy** (không phải của file vừa khôi phục).
- Chưa kiểm trên Supabase thật (Writer không có tài khoản): đổi mật khẩu + 2FA mới chạy với GoTrue giả — Sir kiểm tay theo mục 3
  của `docs/DEPLOY-2.5.0.md`.
- **A6** có trong README "What changed in 2.5.0", **không thêm dòng vào WHAT'S NEW** của mô tả Store — Sir chốt 2026-12-24 theo đề
  xuất của Writer: spec A6 đã để mô tả Store nguyên (R11.3 / R11.4 chốt đúng 6 dòng), và mô tả không quảng cáo việc đọc được chuỗi của
  công cụ tham khảo.
- Nhóm build-tools (TypeScript 7 / vite 8 / crxjs 3): đợt riêng, phải viết lại lớp transpile của harness.
- PR Dependabot: #10 – #15 đã tự đóng sau khi push (Sir không phải đóng tay #11, #12, #15). Bốn PR bản nhỏ mới #16 – #19 **chưa
  gộp** — kết quả thử ở bảng dưới. **Sir chốt 2026-12-24 (theo đề xuất của Writer):** #17 – #19 gộp **sau khi nộp 2.5.0**; #16 làm
  thành spec riêng ở bản sau.
- Ngôn ngữ (Opus nêu khi làm Y4, chưa sửa): menu chuột phải "Open Dashboard" luôn tiếng Anh; vài hộp thoại hiện thẳng thông báo lỗi
  tiếng Anh của máy chủ. (`<html lang>` đã theo ngôn ngữ đang dùng từ Y5.)
- Checkout Windows của Sir (`D:\VMs\bbq-one`): working tree vẫn còn **425 file CRLF** dù đã có `.gitattributes` `eol=lf` (Y1) — git chỉ
  viết lại LF cho file mà commit sau Y1 chạm tới. Kiểm 2026-12-24 trên `5f1f97e`: harness ở đó **121 / 128**, 7 file đỏ giả (P3, P4, P5,
  S2C1.3, S2C1.4, S2C1.5, X3) trong khi bản sao LF cùng commit đạt 128 / 128; `dist/` build ở đó mang CRLF trong 4 file văn bản
  (`index.html`, `offscreen.html`, hai `_locales/*/messages.json`) — chỉ là khoảng trắng, JSON / HTML vẫn hợp lệ, không file JS / CSS nào dính.
  Hết hẳn khi checkout lại toàn bộ trên cây sạch — **Sir chốt 2026-12-24 (theo đề xuất của Writer): làm sau khi nộp 2.5.0** (làm
  thì phải build lại `dist/`; gói 2.4.0 đang trên Store cũng mang CRLF y như vậy trong `messages.json`).

### PR Dependabot #16 – #19 — thử trên bản sao LF (2026-12-24)

Chạy đúng các bước của `.github/workflows/ci.yml` trên từng nhánh PR (cả bốn tách từ `5f1f97e`), thêm `npm audit signatures`. Đối chứng
`main` cùng lượt: **128 / 128 harness**, `dist/` 45 file / 3.416.792 byte. Cột "CI" là job `check` thật trên GitHub của chính PR đó.

| PR | Nâng (tuổi bản phát hành) | `npm ci` | audit (gói / tất cả / chữ ký) | build (`vue-tsc` + vite) | harness | `dist/` so với `main` | CI | Kết luận |
|---|---|---|---|---|---|---|---|---|
| #16 | TypeScript 5.6.3 → **5.9.3** (449 ngày), `vue-tsc` 3.4.2 → 3.4.3 (7 ngày) | ✅ | 0 / 0 / hợp lệ | ❌ **21 lỗi kiểu** | 125 / 128 — R11.1, T4.4, T5.1 ghi cứng bản | — (không build được) | ❌ | **Chưa gộp** — cần spec riêng (xem dưới) |
| #17 | pinia 4.1.0 → 4.1.1 (7 ngày) | ✅ | 0 / 0 / hợp lệ | ✅ | 128 / 128 | +28 byte; 4 file JS đổi tên theo hash + `index.html`, 40 file còn lại giống từng byte; manifest y nguyên | ✅ | Gộp được **sau khi nộp 2.5.0** |
| #18 | vue 3.5.44 → 3.5.47 (21 ngày) | ✅ | 0 / 0 / hợp lệ | ✅ | 128 / 128 | +1.969 byte; cùng 5 file như #17; manifest y nguyên | ✅ | Gộp được **sau khi nộp 2.5.0** |
| #19 | `@types/chrome` 0.3.6 → 0.3.10 (19 ngày) | ✅ | 0 / 0 / hợp lệ | ✅ | 128 / 128 | **giống từng byte** (45 / 45 file) | ✅ | Gộp được — chỉ là kiểu, không vào gói |

- **#16:** 21 lỗi đều là `Uint8Array<ArrayBufferLike>` không gán được cho `BufferSource` (TS2322 / TS2345 / TS2769) ở các lời gọi WebCrypto:
  `accountCrypto.ts` 5, `backupCrypto.ts` 8, `secureCrypto.ts` 3, `textCrypto.ts` 4, `sitePassword.ts` 1. Nguyên nhân là **TypeScript 5.9** — trả
  TypeScript về 5.6.3 mà giữ `vue-tsc` 3.4.3 thì `vue-tsc -b` sạch. Chỉ là lỗi kiểu, mã chạy không đổi; nhưng sửa phải chạm `textCrypto.ts` +
  `sitePassword.ts` (hai file thuật toán đóng băng) nên cần spec riêng: chỉ sửa chú thích kiểu, vector v1 + định dạng `bbqaes:1:` không đổi, và
  đổi có chủ đích R11.1 / T4.4 / T5.1. Không có lý do bảo mật để nâng (`npm audit` đang 0) → để mở PR, làm ở bản sau.
- **#17 / #18** vào `dist/` → **chưa chạy kịch bản Chromium** (`specs/e2e/`) cho hai PR này; phải chạy lại trước bản phát hành kế tiếp. pinia
  4.1.1 và `vue-tsc` 3.4.3 vừa đủ 7 ngày tuổi (ngưỡng SEC-21).
- Bốn PR chưa thử gộp chung một lúc: sau mỗi lần gộp, Dependabot tự rebase các PR còn lại và CI chạy lại trên tổ hợp mới.
- Vì sao chờ nộp 2.5.0 rồi mới gộp: `dist/` 2.5.0 đã build từ `5f1f97e`; gộp trước thì `main` không còn đúng là mã của gói đã upload.
