# U43 — Đồng bộ xung đột, khóa và đăng xuất khi mạng xấu (2.5.1)

Lượt soi độc lập lần bốn (bản `9173c1d`). Ba lỗi đầu có từ ≤ 2.5.0.

| Lỗi | Người dùng gặp gì | Sửa |
|---|---|---|
| Sửa khi mất mạng, máy khác đã lưu trước → bản thua kẹt "chưa đồng bộ" mãi, gõ tiếp thì đè chữ máy kia | Mất chữ của máy kia, không báo | `settleStored`: hàng trên đĩa y hệt hàng vừa thua / vừa đẩy (cùng `updated_at`) coi là đã xong → nhận bản máy chủ. Bản thua vẫn cất trong `bbqone_conflict_backups`. Sửa tiếp trong lúc đẩy (giờ khác) → vẫn giữ |
| Đăng xuất khi mất mạng: ghi chú vẫn đọc được, mở lại vẫn còn | Người dùng chung máy đọc được | `loadAll(signedOut = true)`: đã đăng xuất thì chỉ đọc kho trên máy, không cần mạng; cờ đăng nhập ghi xong trước khi nạp. Kết quả giống hệt đăng xuất khi có mạng (hàng chưa đồng bộ vẫn giữ — N3) |
| Đăng xuất khi máy chủ treo: không bao giờ xong | Tưởng đã đăng xuất | `fetchWithLogoutLimit`: chỉ yêu cầu `/auth/v1/logout`, tự hủy sau 5 giây; phiên trên máy vẫn bị xóa |
| Tự khóa khi máy chủ treo: chữ còn trên màn hình 15 giây | Lộ nội dung lâu hơn dự tính | 15 giây chỉ dành cho đăng xuất (`signOut: true`); khóa: 3 giây |

Nhỏ: hộp "Chuyển thư mục" đóng được khi máy chủ treo; đổi tên rồi chuyển ngay chờ lưu tên tối đa 15 giây; ghi chú vừa xóa trong lúc đang tải không hiện lại; khóa thư mục giữa lúc lưu rồi mất mạng → giữ bản đã mã hóa.

**Lượt soi lần năm:** cửa sổ thứ hai theo đăng xuất (`followSignOut` khi cờ đăng nhập đổi và kho phiên chung đã trống); lượt tải bắt đầu trước khi đăng xuất thì bỏ (`signOuts`); phiên hết hạn + máy chủ treo: đăng xuất tối đa 8 giây; lọc hàng đã xóa bằng Set (5.000 ghi chú không đứng).

**U44 — xung đột nhầm (thấy trên máy chủ thật):** trigger `note_bodies_touch_note` đổi giờ của ghi chú mỗi lần lưu nội dung → đổi tên lúc mất mạng bị coi là thua. Nay hỏi lại: giờ của ghi chú trùng giờ của một phần nội dung → không phải xung đột, gửi lại. Mạng rớt lúc hỏi → để lần sau. Giới hạn: máy kia đổi tên rồi lưu nội dung ngay sau đó thì bản của mình thắng.

**Còn lại, cần Sir quyết:** đang có mạng mà màn hình chưa kịp nhận bản máy khác → gõ thì bản gõ sau thắng (chủ ý từ trước, `retryOnConflictWithServerState`). Từ khóa tìm kiếm gửi lên máy chủ dạng đọc được, kể cả tài khoản bật mã hóa.

Kiểm: `U43-sync-lock-signout.test.mjs`; `e2e/u40.mjs` (`ONLY=conflict,signOuts`): bản `9173c1d` 0 / 4, bản sửa 4 / 4.
