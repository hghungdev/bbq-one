# QC8 — Đăng xuất không để lại gì đọc được; mở khóa bằng mật khẩu mới không mất chữ cũ (2.5.2)

> Báo cáo Agent QC vòng 8 trên `5eadc60`. Test: `QC8-sign-out-and-former-key.test.mjs` (code thật của các store, máy chủ giả trong RAM).

| Lỗi | Trước | Nay |
|---|---|---|
| **A1** Máy khác đổi mật khẩu thư mục, mở khóa ở đây lúc ghi chú chưa tải xong → hộp xung đột đầy dòng giả, bản cất thật bị đẩy ra (Z2 của QC7 sinh ra) | Mọi hàng mở được bằng khóa vừa bỏ đều bị coi là "vừa sửa", kể cả bản cũ nằm trong cache | Chỉ hàng **vừa tải từ máy chủ, trong lượt tải bắt đầu sau khi có khóa mới**, mà còn mang khóa cũ thì mới gửi lại |
| **A1b** Hộp xung đột giữ 50 bản cho **mọi** tài khoản cộng lại | Bản thứ 51 đẩy mất bản đầu, của người khác cũng đẩy | 500 bản cho **mỗi** tài khoản |
| **A2** Đăng xuất rồi vẫn đọc được sự kiện chưa gửi. Cùng kiểu: thư mục và ghi chú tạo lúc mất mạng, gợi ý thanh địa chỉ, file tự sao lưu | Hàng của tài khoản nằm chung kho với hàng lúc không đăng nhập | Đăng xuất là **cất cả kho** của người đó sang ngăn riêng (ngăn vốn dùng khi người khác đăng nhập), trong một lần ghi. Đăng nhập lại thì trả về đúng chỗ rồi tự gửi |
| **A3** Đang gõ, máy khác đổi mật khẩu, đóng cửa sổ trước khi mở khóa → mất chữ cuối (A7: ghi chú mới không mở được) | Khóa cũ chỉ ở RAM của cửa sổ đã đóng | Máy nhớ **salt** cũ (không phải bí mật). Mở khóa xong mà còn chữ mang khóa cũ → hỏi mật khẩu cũ, mở ra rồi chuyển sang khóa mới. Nháp chờ mở khóa nằm trên đĩa ở dạng mã hóa nên tắt Chrome cũng còn |
| **A4** Tạo 52 sự kiện lặp rồi đăng xuất / đóng popup ngay → chỉ còn 23. Cùng kiểu: sửa cả chuỗi | Tạo xong cái này mới tới cái kia | Ghi **đủ cả chuỗi** xuống máy trong một lần rồi mới gửi, 4 cái một lượt |
| **A5** Gõ đúng mật khẩu mới mà mạng chậm hơn 3 giây → báo sai | Hết 3 giây coi như sai | Nói là chưa hỏi được máy chủ, giữ nguyên chữ trong ô |
| **A6** Hai cửa sổ: danh sách ghi chú có dòng trùng | `createNote` thêm mà không xem đã có chưa | Thay hàng cùng id |
| **A8** Đổi mật khẩu mà không nghe trả lời: app nói "chưa có gì thay đổi" | Có khi máy chủ đã đổi | Nói là chưa rõ, và cách mở nếu thư mục tự khóa |
| Nghi ngờ (mục 4 báo cáo) Sửa sự kiện, đăng xuất, máy chủ trả 401 → mất lần sửa | Trả hàng về bản cũ | Phiên hết hạn = giữ lại, gửi sau; đã đăng xuất thì lượt gửi cũ không đụng kho nữa |

## Cách làm

- `services/localFirst/dataOwner.service.ts`: `putAwayAccountRows()` — kho chờ gửi + mọi hàng chưa gửi trong cache → `bbqone_foreign_stash_v1[chủ]`, kho và cache trống, **một** `storage.set`. Dấu `bbqone_account_rows` = kho đang là của người đăng nhập; mở app mà không có phiên, dấu còn đó → cất luôn (phiên bị thu hồi lúc app đóng). `restoreOwnStash` trả cả hai phần, cũng một lần ghi.
- `composables/settleDataOwner.ts`: `leaveAccount()` = giữ khóa ghi kho → cất → quên RAM. Mỗi cửa sổ làm đúng một lần cho mỗi phiên.
- `localStore.change()`: đọc–sửa–ghi kho chờ gửi dưới `LOCAL_STORE_LOCK`, để lượt gửi còn dở không ghi đè danh sách cũ lên kho vừa cất.
- `services/formerSalts.service.ts`: salt cũ theo thư mục, tối đa 5, chỉ salt + số vòng.
- `stores/secureFolder.ts`: `formerWaiting` (thư mục còn chữ mang khóa cũ), `openWithFormer()`, `dismissFormer()`.
- Hộp thoại: `SecureFolderModal` thêm chế độ `former`.

**Không đổi:** thuật toán mật khẩu, dạng bản mã, quyền, máy chủ, bảng dữ liệu.

**Giới hạn còn lại:** quên mật khẩu cũ thì phần chữ viết bằng khóa cũ không ai mở được (đúng như thiết kế mã hóa). Người nâng cấp từ ≤ 2.5.1 khi **đang đăng xuất** mà kho còn sự kiện chưa gửi: phần chưa từng lên máy chủ vẫn hiện tới lần đăng nhập kế tiếp, vì bản cũ không ghi của ai.
