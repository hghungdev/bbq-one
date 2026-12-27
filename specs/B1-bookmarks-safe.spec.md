# B1–B12 — Bookmark: khôi phục không mất gì, và các lỗi còn lại của tab

> **Failing test:** `specs/B1-bookmarks-safe.test.mjs` (RED trên `9173c1d`). Bản 2.5.1. Trên Chromium thật: `specs/e2e/b1.mjs`.
> **Nguồn:** `specs/UX-REVIEW-2026-12-27.md` mục 1 — Sir: "Sửa hết lỗi rồi backtest và crosstest lại". Chỉ sửa lỗi, không thêm tính năng.
> (Khác `B1-backup-file` — đó là sao lưu ra file.)

## B1–B3 — Khôi phục (`services/bookmarkRestore.service.ts`, chạy ở service worker)

| Bước | Lỗi ở bước này thì |
|---|---|
| 1. Sao lưu cây hiện tại (nhãn `before-restore_backup_…`; cây đang trống thì bỏ qua) | Dừng, chưa đổi gì |
| 2. Thêm mọi mục mới vào **một thư mục tạm** `BBQOne · <mã>`, đếm đủ | Xóa thư mục tạm; cây cũ còn nguyên |
| 3. Dời mục mới ra thư mục gốc | Gỡ mục mới; cây cũ còn nguyên |
| 4. Gỡ mục cũ — chỉ mục **còn giống hệt** lúc sao lưu | Mục không gỡ được / vừa bị sửa thì giữ lại và báo |

- **Thư mục gốc ghép theo loại**: `folderType`, bản cũ thì id cố định 1 / 2 / 3; không bao giờ theo thứ tự. Chrome ẩn thư mục Mobile khi trống và không cho tạo gì trong đó →
  đặt vào Other bookmarks › "Mobile bookmarks". Một loại có hai thư mục (ở máy + theo tài khoản Chrome) → chọn đúng bên theo `syncing`. Thư mục do quản trị viên đặt: không đụng.
- **Worker bị tắt giữa chừng**: nhật ký `bbqone_bookmark_restore` ghi trước mỗi bước. Worker chạy lại (hoặc popup mở) → bước 1–2 thì hoàn lại; bước 3–4 mà mục mới đủ thì làm nốt.
- **Kết quả** nằm trong nhật ký tới khi popup báo đúng một lần, nên đóng popup giữa chừng vẫn biết kết quả.
- **Hai lượt cùng lúc**: lượt sau bị từ chối. "Xóa tất cả" trong lúc khôi phục cũng vậy (khóa `BOOKMARK_WRITE_LOCK`). Tự sao lưu chờ khôi phục xong.
- Bản không có bookmark nào → không khôi phục (sẽ là xóa sạch).
- Hộp xác nhận: "Khôi phục «tên bản» (47 bookmark)? / Thay cho 52 bookmark hiện tại. BBQOne sao lưu chúng trước."

## Các lỗi khác

| # | Sửa |
|---|---|
| B4 | `localBookmarksService.listBackups` trả mọi bản đang lưu. Khi đã đăng nhập, máy chủ vẫn chỉ giữ 20 bản (trigger `trim_bookmark_backups`) |
| B5, B6 | `viewMode` là `computed` từ bản đang chọn — tiêu đề, dòng tô sáng và cây không thể lệch nhau |
| B7 | Dòng sao lưu và thư mục là `<button>` (`aria-expanded`); Tab đi vòng trong `RetroConfirm` (`keepTabInside`) |
| B8 | Bỏ `DeleteBackupModal`; dùng `RetroConfirm`, không ô gõ. Hoàn tác 5 giây như cũ |
| B9 | Ô có `data-autofocus` nhận con trỏ khi `RetroConfirm` mở |
| B10 | `BookmarkLink`: chrome:// và file:// mở bằng `chrome.tabs.create` (không cần quyền mới). Chrome từ chối thì nói rõ. javascript: / data: vẫn chặn và nói rõ. Cảnh báo khôi phục gọi đúng tên cả `chrome:` |
| B11 | `foldText`: bỏ dấu, đ = d. Một bookmark (tên + link) hiện một lần: ở trình duyệt nếu còn, không thì ở bản mới nhất có nó. Hai thư mục khác nhau trong trình duyệt vẫn là hai chỗ |
| B12 | Khung chờ chỉ hiện khi chưa có gì để hiện |

## KHÔNG được đổi

Gõ DELETE / XOA; tự sao lưu trước khi xóa tất cả; Hoàn tác; ô tìm + Ctrl+F; hai cột; danh sách trắng link khi khôi phục (SEC-4: http(s) / ftp / file); quyền trong manifest; không
thêm lệnh gọi mạng ngoài bản sao lưu an toàn (cùng đường với "Sao lưu ngay").

**Test cũ đổi có chủ đích:** SEC1.4 (khôi phục nay là `restoreBookmarks`), U19 + U31 (`DeleteBackupModal` đã bỏ). Chỉ vá mock: S11, S3a, U4-U6.

## Nghiệm thu

Test GREEN (lỗi / tắt worker ở **mọi** lần ghi) · mọi harness PASS · `specs/e2e/b1.mjs`: đỏ trên `9173c1d`, xanh trên bản sửa.
