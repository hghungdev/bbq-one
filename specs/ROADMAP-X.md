# ROADMAP X-series — 2.4.0 "công cụ mã hóa + dễ dùng hơn" (2026-12-23)

> **Yêu cầu của Sir (2026-12-23):** "upgrade thêm chức năng … và tối ưu trải nghiệm người dùng". Vai mới: **Writer**
> (Claude) lên plan + viết spec / failing test → **Opus 5.6 implement** → Writer audit lại trước khi xuất bản; Sir upload.
> Quy ước như C / N / S / U / P: mỗi mục = spec + failing test trong `specs/`, commit `docs(<ID>)` (RED) rồi
> `feat(<ID>)` (GREEN). Nghiệm thu chung: test GREEN, mọi harness khác PASS (chạy trong clone LF), `vue-tsc` sạch,
> build OK, `npm audit --omit=dev` 0, kiểm trên Chromium bằng `dist/` thật.

## Hiện trạng lúc lập kế hoạch

Store: **2.3.2** (cập nhật 2026-11-03), 13 người dùng, 1 đánh giá 5★, mục Languages chỉ ghi English. `main` =
`origin/main` = `537cd61`; 100 / 100 harness PASS (clone LF). 6 PR Dependabot đang mở (#8, #10–#14).

## Sir chốt cho 2.4.0

| # | Việc | Công | Quyền / dữ liệu | Spec |
|---|---|---|---|---|
| **A1** | **Công cụ mã hóa / giải mã văn bản** — mục thứ 4 trên thanh dọc. AES-256-GCM, khóa từ mật khẩu bằng **Argon2id** (Sir: "loại tốt nhất hiện tại"); tạo mật khẩu, cảnh báo mật khẩu yếu; giải được chuỗi của công cụ tham khảo (w3schools); không lưu, không mạng | M | Thêm thư viện `@noble/hashes` (JS thuần). Không quyền mới, CSP giữ nguyên | `A1-aes-text-tool` |
| **A2** | **Tạo mật khẩu cho trang web** — chế độ chính của mục thứ 4 (Sir, 2026-12-23: "nhập 1 mật khẩu truyền thống … copy paste ô đăng ký các trang web khác"): mật khẩu gốc + tên trang → **luôn cùng một** mật khẩu 20 ký tự (Argon2id, tất định), mỗi trang một mật khẩu khác, **không lưu gì**; giữ Mã hóa / Giải mã AES của A1 làm chế độ 2 và 3. Kèm 3 chỉnh A1 sau audit | M | Không quyền mới; không ghi `chrome.storage`, không gửi Supabase | `A2-site-password` |
| **A3** | **Chỉnh sau audit** (Writer, 2026-12-23): U33.1 ↔ X2.6d; màn chào chỉ hiện một lần kể cả khi popup đóng bằng cách bấm ra ngoài; màn chào ghi phím tắt đang gán thật; ô nhập mã hóa có `maxlength`; dòng tóm tắt mật khẩu ghi tên trang đã dùng | XS | — | `A3-audit-followups` |
| **X1** | **Phím tắt mở BBQOne từ bất kỳ đâu** + mục "Phím tắt" trong Cài đặt (liệt kê phím trong app, phím toàn cục đang gán, nút đổi phím) | S | Khóa `commands` trong manifest — không phải quyền, không cảnh báo | `X1-shortcuts` |
| **X2** | **Màn hình chào lần đầu + trạng thái trống có nút hành động** (thư mục / ghi chú / trình soạn / bản sao lưu bookmark) | S | 1 khóa `storage.local` ghi "đã xem" | `X2-welcome-empty-states` |
| **X3** | **Listing tiếng Việt trên Store** — `_locales/en` + `_locales/vi`, mô tả ngắn theo ngôn ngữ; mô tả chi tiết tiếng Việt để Sir dán | S | `default_locale` trong manifest — không cảnh báo | `X3-store-vietnamese` |
| **R10** | Phát hành **2.4.0** (chức năng mới → tăng số giữa): phiên bản, README, mô tả Store, PERMISSIONS, privacy policy, DESIGN | S | — | `R10-release-2.4.0` (viết sau khi A1–X3 GREEN) |

**Thứ tự:** A1 → A2 → X1 → X2 → X3 → A3 → R10. Làm nối tiếp trên một nhánh (`feat/2.4.0`) vì A1 / X1 / X2 cùng đụng
`pages/App.vue` + `i18n`, X1 / X3 cùng đụng `public/manifest.json`. Cập nhật 2.3.2 → 2.4.0 **không** làm Chrome tạm tắt
extension (không thêm quyền có cảnh báo).

## Quyết định thiết kế đã chốt trong đợt này

- **A1 dùng Argon2id thay PBKDF2** (Sir hỏi "AES đã tốt nhất và khó bẻ khóa không"): AES-256-GCM giữ nguyên; điểm yếu
  thật là đoán mật khẩu offline nên đổi bước dẫn khóa. Đo trên máy Sir (Node 24, `@noble/hashes` 2.5.1): 64 MiB · 3
  lượt · 1 luồng = 0,87 s đồng bộ / 1,7 s bản async có tiến độ; PBKDF2 600.000 vòng = 0,17 s. Harness kiểm chéo bằng
  Argon2id **gốc của Node** (`crypto.argon2Sync`) → thư viện JS cho đúng kết quả chuẩn.
- **Định dạng có phiên bản** `bbqaes:1:` (đổi thuật toán sau này không làm hỏng chuỗi cũ); định dạng của công cụ tham
  khảo chỉ **đọc**, không ghi.
- **A2 thay vì dùng thẳng AES làm mật khẩu:** AES-GCM trộn salt + IV ngẫu nhiên nên cùng đầu vào mỗi lần ra một chuỗi
  khác (≥ 70 ký tự) — dán làm mật khẩu trang web thì lần sau không tạo lại được. A2 là hàm tất định
  (`context` JSON → SHA-256 → Argon2id 64 MiB → ánh xạ BigInt sang 4 bộ ký tự); **thuật toán phiên bản 1 đóng băng**
  bằng 5 vector cố định trong harness. Không làm "dấu nhận biết" mật khẩu gốc (hash nhanh hiện theo từng ký tự gõ sẽ lộ
  dần mật khẩu cho người quay màn hình); không lưu thiết lập từng trang ở bản đầu.
- **Side Panel** (mở cạnh trang web): Writer khuyên làm bản riêng — bố cục 800 px cố định phải co về ~360 px.

## Dời sang 2.5.0 (Sir: "phần này quan trọng nên upgrade lên version 2.5.0 thì sẽ tốt hơn")

| Việc | Ghi chú |
|---|---|
| SEC-15 đổi mật khẩu làm tụt phiên aal1 | `specs/SEC-REDTEAM-2026-10-30.md` |
| SEC-16 mã khôi phục 2FA | công M |
| SEC-17 ghim action CI theo commit SHA | công XS |
| 6 PR Dependabot (#8 vue-router 5, #10 tiptap, #11 build-tools, #12 @types/node 26, #13 minimatch + vue-tsc, #14 vite 6.4.6) | #11 / #8 / #12 là bản nâng lớn — thử trên bản sao trước |

## Ứng viên chưa chốt (CHỈ LÀ ĐÁNH GIÁ — không làm, không viết spec cho tới khi Sir yêu cầu)

| Việc | Công | Ghi chú |
|---|---|---|
| Giờ + ghi chú + nhắc việc cho sự kiện lịch | M | Cột `start_time` / `end_time` / `description` có sẵn, hộp sự kiện chỉ nhập tên; `notifications` để ở quyền tùy chọn |
| Ghi nhanh từ trang web (bôi đen → chuột phải) | M | `contextMenus` đã có; không content script |
| Thanh định dạng + checklist cho ghi chú | M | Đổi schema ghi chú → máy còn bản cũ sửa ghi chú có checklist sẽ mất ô tick |
| Ghim + nhãn + xuất Markdown | M | Ghim cần 1 cột mới (migration) |
| Side Panel | L | Xem trên |
| A1 mở rộng: mã hóa file, lưu chuỗi đã mã hóa thành ghi chú | S–M | Sau khi Sir dùng thử A1 |
| A2 mở rộng: nhớ **thiết lập** từng trang (tên trang, độ dài, bộ ký tự, lần đổi — không có mật khẩu) chỉ trên máy | S–M | Giải quyết việc quên "trang này đã tắt ký hiệu"; lộ danh sách trang đang dùng nếu đồng bộ → chỉ lưu local |
| A2 mở rộng: tự điền tên trang từ tab đang mở | S | Cần quyền `activeTab` (không cảnh báo khi cập nhật) nhưng phải sửa câu cam kết "BBQOne không đọc được trang bạn xem" → Sir quyết |
| Chạy Argon2id trong Web Worker | S | Hiện chạy từng lát trên luồng chính: khung hình cách nhau tối đa ~110 ms khi đang tính |

## Kiểm tay 2.4.0 (Sir — những thứ máy không kiểm thay được)

1. **Popup thật:** bấm icon BBQOne → mục thứ 4 (ổ khóa) → chế độ "Từ mật khẩu gốc". Gõ mật khẩu gốc (tên trang nay nằm trong
   Tùy chọn nâng cao, không bắt buộc) → Tạo →
   Sao chép → dán vào ô mật khẩu của một trang đăng ký thật (thử 1 trang cho ký hiệu, 1 trang không cho → bỏ ô `!@#`).
   Đóng popup, mở lại, gõ lại y hệt → phải ra **đúng chuỗi cũ** (đăng nhập được).
2. **Phím tắt:** ở một trang web bất kỳ bấm **Alt+Shift+O** → popup mở. Cài đặt › Phím tắt › "Đổi phím tắt…" mở
   `chrome://extensions/shortcuts`.
3. **Tương thích công cụ tham khảo:** mã hóa một chuỗi ở https://www.w3schools.com/tools/tool_aes_encrypt.php → dán vào chế
   độ Giải mã + đúng mật khẩu → ra chữ gốc, ghi "định dạng tương thích". (Writer mới kiểm bằng chuỗi tự dựng theo thông số
   trang đó công bố — không đọc được mã nguồn trang.)
4. **Bộ gõ tiếng Việt thật** (Unikey / EVKey): gõ mật khẩu gốc có dấu ở chế độ ẩn (•••) rồi bấm 👁 xem có đúng chữ không —
   bộ gõ hay gõ sai trong ô mật khẩu.
5. **Mật khẩu ngẫu nhiên:** mở mục thứ 4 → đã có sẵn mật khẩu → Sao chép → dán vào ô đăng ký thật; xem Chrome có hỏi lưu mật
   khẩu không (chỉ hỏi khi tính năng lưu mật khẩu của Chrome đang bật).
6. **Cập nhật từ 2.3.2:** nạp bản 2.4.0 đè lên hồ sơ đang dùng → Chrome không tạm tắt extension, không hỏi quyền mới, không
   hiện màn chào (đã có dữ liệu), ghi chú / lịch / bookmark còn nguyên.
7. **Store:** upload xong, trong Developer Dashboard chọn ngôn ngữ Vietnamese → dán
   `docs/chrome-store-detailed-description.vi.txt`.

## Trạng thái

| Mục | Commit (docs → feat) | Test | Kiểm tra |
|---|---|---|---|
| A1 | `a6fa77e` → `d0aa949` (Opus 5.6) | ✅ 26/26 (RED 11); 101 / 101 harness, `vue-tsc` 0, audit 0 | **Writer audit trên Chromium (`dist/` thật):** Node tự giải được chuỗi do extension tạo bằng Argon2id gốc + AES-GCM + AAD (kiểm chéo); mã hóa ~1,6 s, thanh tiến độ 0 → 100 % từng 2 %, khung hình cách nhau tối đa 112 ms; mã hóa lại → chuỗi khác; sửa ô nhập / mật khẩu → kết quả biến mất; giải chuỗi bị ngắt dòng; sai mật khẩu → lỗi `auth`; chuỗi kiểu công cụ tham khảo (tự dựng, PBKDF2 150.000) → giải được, ghi "compatible"; 🎲 20 ký tự; "abc" cảnh báo vẫn mã hóa; gợi ý chuyển Giải mã; rời tab → ô trống; Ctrl+N / Ctrl+F không nhảy; `chrome.storage` không đổi, 0 request, console sạch; en sáng + vi tối không tràn 800 × 600. `dist/` 3,30 → 3,33 MB. **Chưa kiểm:** chuỗi thật từ trang tham khảo (Sir), clipboard thật, popup thật trên thanh công cụ. 3 chỉnh sau audit → A2 Phần C |
| A2 | `938bac6` → `a17238a` (Opus 5.6) | ✅ A2 16/16 (RED 7), A1 lại GREEN | **Writer audit trên Chromium:** 5 vector cố định khớp từng ký tự (kể cả gõ URL đầy đủ, mật khẩu tiếng Việt, tài khoản viết hoa + khoảng trắng); đầu vào ngẫu nhiên khớp bản tham chiếu độc lập (Argon2id gốc của Node + ánh xạ BigInt riêng); tạo ~1,8 s; đổi bất kỳ ô nào → kết quả biến mất; lần đổi 2 → chuỗi khác, về 1 → lại chuỗi cũ; tắt cả 4 bộ → lỗi; "abc" cảnh báo vẫn tạo; clipboard đúng chuỗi; rời chế độ / rời tab → ô trống; `chrome.storage` không đổi một byte, 0 request, console sạch; không tràn / không cuộn ở 800 × 600 (en sáng, vi tối). A1: 200.000 ký tự liền nhau mã hóa + giải mã 4,4 s; 200.001 → `tooLong`. Ngoài spec, đã duyệt: `t()` trong `stores/uiLang.ts` thay tham số bằng hàm (chữ người dùng có `$&` không còn bị hiểu là mẫu thay thế) |
| X1 | `1e1d5df` → `168245f` (Opus 5.6) | ✅ X1 7/7 (RED 5) | Chromium: `chrome.commands.getAll()` = `_execute_action` / `Alt+Shift+O`; Cài đặt › Keyboard shortcuts hiện 3 phím + 9 dòng, không tràn. Tra tài liệu Chrome: họ Alt+Shift chỉ có I, A, N, T → không trùng. **Chưa kiểm:** bấm phím thật ở một trang web (Sir) |
| X2 | `d9e8eaf` → `cfd67e9` + `833dd50` (Opus 5.6) | ✅ X2 11/11 (RED 11) | Chromium, hồ sơ mới: màn chào hiện (focus nút chính), bấm nền → còn, Esc → đóng + ghi cờ, mở lại → không hiện; kho kiểu 2.3.2 có ghi chú → không hiện, cờ được ghi; mở bằng `?q=` → không hiện, lần mở thường sau mới hiện. Trạng thái trống: "Create the first folder" → hộp tạo thư mục → "Create the first note" → có ghi chú; tìm 0 kết quả → câu riêng có chữ đang tìm; Bookmark "Backup now" → 1 bản. Lỗi quy trình Opus tự báo: commit `cfd67e9` còn đỏ U20.6 / U28.4 (đặt tên icon `menu` mà U28 đã gỡ) → sửa ở `833dd50`. Còn đỏ U33.1 do spec X2 của Writer mâu thuẫn test cũ → A3 |
| X3 | `2c88822` → `93c5505` (Opus 5.6) | ✅ X3 4/4 (RED 3) | Chromium `--lang=vi`: `getManifest().description` tiếng Việt; `en-US`: tiếng Anh; tên vẫn BBQOne. `dist/_locales/en` + `vi` có đủ. Mô tả ngắn 130 / 132 ký tự (giới hạn 132) |
| A3 | `d20f4f0` → `d642179` (Opus 5.6) | ✅ A3 5/5 (RED 5); U33 lại GREEN | Chromium: hồ sơ mới thấy màn chào, cờ ghi ngay; đóng trang không bấm gì → mở lại không hiện nữa; `#aes-input` có `maxlength="810000"`; dòng tóm tắt bắt đầu bằng `facebook.com ·`. Opus thêm ngoài spec (đã duyệt): `overflow-wrap: anywhere` cho dòng tóm tắt vì nay chứa chữ người dùng. **Chưa kiểm:** nhánh "chưa gán phím" của màn chào (cần máy có extension khác giữ Alt+Shift+O) |
| R10 + 2.4.0 | `26b98b0` → `9e398ab` (Opus 5.6) | ✅ R10 7/7 (RED 7); **107 / 107 harness**, `vue-tsc` 0, `npm audit --omit=dev` 0 | Writer tự chạy lại trên `9e398ab`: build OK, `dist/` 3,37 MB / 45 file, `dist/manifest.json` 2.4.0 — quyền + host y như 2.3.2, có `commands` + `default_locale`; lock chỉ đổi 2 dòng phiên bản. Chạy lại toàn bộ kịch bản Chromium trên bản 2.4.0: A2 / A1 (27 mục) + X1 / X2 / X3 / A3 (23 mục) đạt. Rà tài liệu: mô tả Store en + vi, privacy policy, SECURITY (đặc tả thuật toán v1), README khớp code. R9.1–R9.3 đổi có chủ đích (≥ 2.3.2). T3.8 chỉ còn dư 16 ký tự trong 1.500 ký tự đầu của WHAT'S NEW → bản sau phải rút dòng cũ hoặc nới test |

## Còn mở sau 2.4.0 (ghi lại để Sir quyết)

- ~~**CI sẽ đỏ ở bước `npm audit --audit-level=high`**~~ → **đã vá ở T4** (xem Đợt 2 bên dưới; còn 3 lỗi mức vừa của `vue-tsc` 2 chờ 2.5.0). Ghi chú gốc: (`.github/workflows/ci.yml`): `npm audit` đầy đủ báo 9 lỗi ở **công cụ build** (vite ≤ 6.4.5 critical — lỗi máy chủ dev; domutils, css-select high; 6 moderate). Có sẵn từ `main` 2.3.2, không do 2.4.0 thêm; không nằm trong gói phát hành (`--omit=dev` = 0). `npm audit fix` (không phá vỡ) vá được critical + 2 high; nhóm minimatch cần vue-tsc 3 (PR Dependabot #13). Sir đã dời Dependabot sang 2.5.0 → chờ Sir quyết có vá 3 lỗi này trước khi push không.
- Tài liệu cũ lệch code, R10 không yêu cầu sửa: `CHROME-STORE-PERMISSIONS.md` (đoạn Single Purpose + ô `clipboardWrite` chưa nhắc công cụ mật khẩu / mã hóa); `privacy-policy.html` (dòng "Last updated: October 2026", đoạn mở đầu chỉ kể ghi chú / bookmark / lịch); `DESIGN.md` (popup 720 px, component PIN đã gỡ); `README.md` (Node 18+ trong khi harness A1 / A2 cần Node ≥ 24.7; mô tả `sync-version` ngược chiều); dòng "no known vulnerabilities" của 2.1.2 trong mô tả Store.
- Trạng thái trống của danh sách ghi chú khi lọc theo nhãn mà không khớp vẫn ghi "Chưa có ghi chú" kèm nút tạo (đường này hiện chưa có giao diện gắn nhãn nên chưa ai gặp).
- `WelcomeCard` / `QuickCreateModal` không giữ focus trong hộp (Tab ra ngoài thì Esc không đóng) — có từ trước với mọi hộp thoại.

## Đợt 2 (2026-12-23, cùng ngày) — Sir bổ sung trước khi phát hành

> **Sir:** "Ưu tiên vá các lỗi có sẵn, sau đó mình làm các task này. Mình mong muốn chỉnh lại xíu bỏ nhập trang giúp mình, và làm
> thêm giúp 1 option random password giống trang dưới đây … thay vì nhập mật khẩu thì có thể cho user random mật khẩu nhanh
> hơn" (https://delinea.com/resources/password-generator-it-tool).

Mục thứ 4 nay có **4 chế độ**: **Ngẫu nhiên** (mặc định) · **Từ mật khẩu gốc** · Mã hóa · Giải mã.

| Mục | Commit (docs → code) | Test | Kiểm tra (Writer) |
|---|---|---|---|
| T4 vá công cụ build | `db4c4bd` → `e021c4b` + `0209ffe` (Opus 5.6) | ✅ T4 4/4 (RED 3) | vite 6.4.5 → **6.4.6** (hết critical GHSA-p4f5-76q4-ffq7); `overrides` `node-html-parser` ^9.0.22 → `css-select` 7 / `domutils` 4.1 (hết 2 high). `npm audit --audit-level=high` thoát **0**; còn 3 moderate (`minimatch` ← `vue-tsc` 2 → cần `vue-tsc` 3, để 2.5.0); `--omit=dev` 0. `dist/` giống hệt từng byte trước / sau khi vá. `e021c4b` để đỏ T1.6 (spec T4 của Writer bỏ sót test ghi cứng `^6.4.5` + Opus commit trước khi đọc kết quả) → sửa ở `0209ffe`, đổi có chủ đích |
| A4 mật khẩu ngẫu nhiên | `e1bf786` → `53d6004` (Opus 5.6) | ✅ A4 19/19 (RED 6) | Harness: 20.000 mật khẩu thật — đủ 4 loại, không ký tự dễ nhầm, tần suất từng ký tự ±12 %, vị trí đầu không lệch (đã xáo). Chromium: mở là có sẵn 16 ký tự · 96 bit; 300 lần bấm liên tiếp đều hợp lệ; đổi độ dài / kéo thanh → tự tạo lại; bỏ cả 4 bộ → lỗi + nút Sao chép mờ; "ký hiệu khác" lọc khi gõ và luôn có mặt trong mật khẩu; chỉ số + không lặp + 10 = hoán vị 0–9, 11 → lỗi; 64 ký tự hiện trọn; clipboard đúng chuỗi; rời chế độ → mật khẩu mới + thiết lập về mặc định. A2.10 đổi có chủ đích (4 chế độ) |
| A5 bỏ nhập trang | `b53dd96` → `0ac8db6` (Opus 5.6) | ✅ A5 5/5 (RED 5); A2 vẫn GREEN | Chỉ gõ mật khẩu gốc → `f?%k!mqPrDxKZ3h*sutd` + dòng nhắc "cùng một mật khẩu ở mọi nơi"; mở Tùy chọn nâng cao + `facebook.com` → vector cũ `N@@@o%TZ@nQbTQ$f@ti2`; đóng khối → nhãn "đang dùng", giá trị còn; lần đổi sai trong khối đóng → tự mở + focus; Xóa → đóng. Đầu vào ngẫu nhiên (có / không tên trang, tiếng Việt + emoji) khớp bản tham chiếu độc lập. **Quyết định của Writer chờ Sir xem:** không xóa hẳn ô Trang web mà gom vào khối nâng cao đóng sẵn (không tên trang = một mật khẩu cho mọi nơi). A2.8 / A2.15 đổi có chủ đích |
| R10 bổ sung tài liệu | `533a6bf` → `621f121` (Opus 5.6) | ✅ R10 7/7, X3 4/4 (RED 5 + 1); **110 / 110 harness**, `vue-tsc` 0 | Mô tả ngắn đổi thành "a password generator" (125 / 118 ký tự); WHAT'S NEW 6 dòng; SECURITY thêm mục A4 + cập nhật A2 / A5 + mục phụ thuộc / CI. Writer rà: mô tả Store en + vi, SECURITY khớp code. X3.3, T3.8 đổi có chủ đích |

**Audit Chromium trên `621f121` (`dist/` 3,38 MB / 45 file, manifest 2.4.0, quyền y như 2.3.2):** kịch bản A4 + A5 + hồi quy A1 29 / 29;
kiểm bổ sung "mù" (Opus chưa thấy kịch bản — nó có báo đã đọc `a45.mjs` khi tìm cách chạy extension) 11 / 11; X1 / X2 / X3 / A3
23 / 23. Cả 4 chế độ vừa 800 × 600 không cuộn (en sáng, vi tối, kể cả khối nâng cao mở); `chrome.storage` không đổi một byte, 0
request, console sạch.

**Còn mở của đợt 2:** gõ độ dài từng chữ số ("3" rồi "32") thoáng hiện lỗi độ dài; số bit là ước lượng hơi cao với mật khẩu
ngắn (đã ghi trong SECURITY.md); tên trang cực dài (≥ 300 ký tự) với khối nâng cao mở có thể tràn dọc ~29 px; câu "Chrome hỏi
lưu khi bạn đăng ký" chỉ đúng khi Chrome đang bật lưu mật khẩu; ô quyền `clipboardWrite` trong `CHROME-STORE-PERMISSIONS.md`
chưa nhắc các nút Sao chép mới — nên sửa trước khi nộp Store; dòng "no known vulnerabilities" của 2.1.2 trong mô tả Store.

## Đợt 3 (2026-12-23) — rà soát red team + vá trước khi phát hành

> **Sir:** "Soát lại code và các bug có thể phát sinh … cẩn thận về vấn đề bảo mật nhất" → `specs/SEC-REDTEAM-2026-12-23.md`
> (0 Nghiêm trọng / Cao; SEC-20 Vừa, SEC-21…23 Thấp). "Lên plan FIX SEC-21-22-23 … không muốn dự án đầu tiên bị dính bug này."

| Mục | Commit (docs → code) | Test | Kiểm tra (Writer) |
|---|---|---|---|
| SEC20 (SEC-20 / 21 / 22 / 23) | `ba5d0fa` → `f32ac51`, `b604f22`, `e22b15c`, `a05bf39` (Opus 5.6) | ✅ SEC20 12/12 (RED 10) | PoC Chromium 20 / 20: CSP ghim chặn project Supabase khác (trang + service worker); mật khẩu ngẫu nhiên ẩn; clipboard tự xóa; cảnh báo tên trang; vector cũ nguyên |
| SEC20b | `8a3ff36` → `b9a6096` (Opus 5.6) | ✅ SEC20b 5/5 (RED 5) | chép mật khẩu rồi chép chuỗi đã mã hóa → lần hẹn bị hủy, chuỗi còn nguyên; dòng báo còn hiện sau 3 giây; `build:store` với `.env.example` thoát mã 1 |
| SEC20c | `793c4d1` → `700447a` (Opus 5.6) | ✅ SEC20c 4/4 (RED 4) | chuỗi bí mật 2FA + recovery key qua `copySecretToClipboard`; `build:store` thất bại xóa `dist/` cũ |

**Lệnh build phát hành từ nay: `npm run build:store`** (xem `docs/DEPLOY-2.4.0.md`).
