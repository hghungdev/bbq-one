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
| **X1** | **Phím tắt mở BBQOne từ bất kỳ đâu** + mục "Phím tắt" trong Cài đặt (liệt kê phím trong app, phím toàn cục đang gán, nút đổi phím) | S | Khóa `commands` trong manifest — không phải quyền, không cảnh báo | `X1-shortcuts` |
| **X2** | **Màn hình chào lần đầu + trạng thái trống có nút hành động** (thư mục / ghi chú / trình soạn / bản sao lưu bookmark) | S | 1 khóa `storage.local` ghi "đã xem" | `X2-welcome-empty-states` |
| **X3** | **Listing tiếng Việt trên Store** — `_locales/en` + `_locales/vi`, mô tả ngắn theo ngôn ngữ; mô tả chi tiết tiếng Việt để Sir dán | S | `default_locale` trong manifest — không cảnh báo | `X3-store-vietnamese` |
| **R10** | Phát hành **2.4.0** (chức năng mới → tăng số giữa): phiên bản, README, mô tả Store, PERMISSIONS, privacy policy, DESIGN | S | — | `R10-release-2.4.0` (viết sau khi A1–X3 GREEN) |

**Thứ tự:** A1 → A2 → X1 → X2 → X3 → R10. Làm nối tiếp trên một nhánh (`feat/2.4.0`) vì A1 / X1 / X2 cùng đụng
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
| Chạy Argon2id trong Web Worker | S | Hiện chạy từng lát trên luồng chính: khung hình cách nhau tối đa ~110 ms khi đang tính |

## Trạng thái

| Mục | Commit (docs → feat) | Test | Kiểm tra |
|---|---|---|---|
| A1 | `a6fa77e` → `d0aa949` (Opus 5.6) | ✅ 26/26 (RED 11); 101 / 101 harness, `vue-tsc` 0, audit 0 | **Writer audit trên Chromium (`dist/` thật):** Node tự giải được chuỗi do extension tạo bằng Argon2id gốc + AES-GCM + AAD (kiểm chéo); mã hóa ~1,6 s, thanh tiến độ 0 → 100 % từng 2 %, khung hình cách nhau tối đa 112 ms; mã hóa lại → chuỗi khác; sửa ô nhập / mật khẩu → kết quả biến mất; giải chuỗi bị ngắt dòng; sai mật khẩu → lỗi `auth`; chuỗi kiểu công cụ tham khảo (tự dựng, PBKDF2 150.000) → giải được, ghi "compatible"; 🎲 20 ký tự; "abc" cảnh báo vẫn mã hóa; gợi ý chuyển Giải mã; rời tab → ô trống; Ctrl+N / Ctrl+F không nhảy; `chrome.storage` không đổi, 0 request, console sạch; en sáng + vi tối không tràn 800 × 600. `dist/` 3,30 → 3,33 MB. **Chưa kiểm:** chuỗi thật từ trang tham khảo (Sir), clipboard thật, popup thật trên thanh công cụ. 3 chỉnh sau audit → A2 Phần C |
