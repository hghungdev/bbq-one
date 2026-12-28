# QC9 — Máy dùng chung, đăng xuất dở dang, mật khẩu thư mục đổi lúc máy này vắng mặt (2.5.2)

> Báo cáo Agent QC vòng 9 trên `b44433d`. Test: `QC9-shared-machine.test.mjs` (code thật của các store, máy chủ giả trong RAM) và `e2e/qc9.mjs` (Chromium).

| Lỗi | Trước | Nay |
|---|---|---|
| **D1** A đăng xuất, người khác viết lúc chưa đăng nhập rồi đăng nhập tài khoản B → chữ biến mất khỏi B, sau này lên tài khoản A (có từ ≤ 2.5.0) | Kho vẫn mang tên A cho tới lần đăng nhập kế tiếp | Đăng xuất xong, kho được ghi rõ là **của lúc chưa đăng nhập**; thứ viết từ đó đi theo người đăng nhập kế tiếp |
| **D2** Còn chữ chưa gửi trong thư mục bảo mật, đăng xuất hoặc tắt Chrome, máy khác đổi mật khẩu → app không hỏi mật khẩu cũ | Salt cũ chỉ được nhớ khi có một cửa sổ nhìn thấy nó đổi | Nhớ salt **ngay khi khóa được dùng** và trước khi danh sách thư mục bị bỏ |
| **D3** Hai cửa sổ, cửa sổ kia thoát muộn → cất nhầm chữ của người đến sau vào ngăn của A (2.5.2 sinh ra). Cùng gốc: B đã vào rồi thì cửa sổ đó dọn luôn kho của B | Mỗi cửa sổ tự nhớ "mình vừa đăng xuất" rồi dọn cả kho | Cửa sổ **đầu tiên** cất, các cửa sổ sau chỉ quên RAM. Chữ chúng còn lưu nốt đi thẳng vào ngăn của A |
| **D4** Đang đăng nhập ở ≤ 2.5.1, tắt Chrome, nâng cấp → chưa ai đăng nhập vẫn thấy đồ chưa gửi | Bản cũ không ghi kho là của ai | Cờ đăng nhập còn bật = kho là của người đó → đánh dấu trước khi cờ tắt, rồi cất như thường |
| **D5** Khôi phục từ file lúc chưa đăng nhập xóa luôn chữ của A đang chờ mở khóa | Xóa mọi nháp | Chỉ bỏ nháp của lúc chưa đăng nhập |
| **D6** Bấm Đăng xuất lúc máy chủ treo rồi đóng app → vẫn còn đăng nhập | Báo máy chủ xong mới xóa phiên trên máy | Xóa phiên trên máy **trước**, báo máy chủ sau. Đóng app khi chưa xong thì lần mở sau làm nốt |
| **N1** Tải ghi chú hỏng lúc mở khóa → hỏi mật khẩu cũ dù không có gì chờ | Tính cả bản cũ nằm trong cache | Chưa tải được thì chỉ xét hàng chưa gửi |
| **N2** Chữ mang hai mật khẩu cũ, gõ đúng cái đầu thì hộp đóng, không nói còn nữa | | Hộp ở lại, nói còn phần viết bằng mật khẩu khác |
| **N3** Đăng xuất dọa "phần đó sẽ mất" trong khi chữ chờ mở khóa đã nằm trên đĩa | | Không hỏi vì phần đó nữa |
| **N4** Tab đi ra trang phía sau hộp mật khẩu thư mục; Esc ở hộp "Bỏ phần này" mất con trỏ | | Tab đi vòng trong hộp; Esc trả con trỏ về ô mật khẩu |

## Cách làm

- `services/localFirst/foreignStash.ts` (mới): `storeOwner()` = kho đang mở là của ai. `bbqone_account_rows` có ba nghĩa: id tài khoản · `''` = của lúc chưa đăng nhập · không có = do bản ≤ 2.5.1 để lại, hoặc chưa ai đăng nhập. Mọi nơi đọc kho
  đọc khóa này **cùng lượt** với hàng. `changeLate()`: cửa sổ còn mở kho của A mà kho đã sang tay → lượt ghi của nó sửa ngăn của A.
- `services/localFirst/dataOwner.service.ts`: `putAwayAccountRows(left)` chỉ cất khi dấu còn là `left`; `putAwayLate()` nhận hàng cache của cửa sổ thoát muộn (thư mục bảo mật: đã niêm phong; không biết chắc thì không ghi); `claimOldStore()`.
- `services/localFirst/authMode.ts`: `assertSignedOut()` — phiên vừa mất ở cửa sổ khác thì báo "hết phiên" (giữ lần sửa như khi mất mạng), không đi tìm hàng trong kho của lúc chưa đăng nhập.
- `services/auth.service.ts`: `logout()` xóa phiên → báo app → thu hồi trên máy chủ, chạy nền. `login()` ở mọi cửa sổ chờ lệnh thu hồi đó (`SIGN_OUT_LOCK`): tới sau thì nó thu hồi luôn cả phiên mới. Vé vào đã hết hạn thì xin vé mới bằng client tạm rồi thu hồi.
- `pages/App.vue`: dấu `bbqone_signing_out` trong bộ nhớ phiên, từ lúc bấm Đăng xuất tới khi xong hoặc người dùng đổi ý.

**Không đổi:** thuật toán mật khẩu, dạng bản mã, quyền, máy chủ, bảng dữ liệu.

## Giới hạn còn lại

- **Đã đăng xuất từ trước khi nâng cấp** mà kho còn thứ chưa từng lên máy chủ: thứ đó vẫn hiện tới lần đăng nhập kế tiếp, và đi theo tài khoản đăng nhập gần nhất. Bản cũ không ghi của ai; giấu đi thì người chỉ dùng app không đăng nhập sẽ
  tưởng mất hết dữ liệu.
- **N5** máy khác chỉ đổi mật khẩu, ở đây có chữ chưa gửi: gõ mật khẩu cũ xong, chữ có thể nằm trong hộp xung đột thay vì trong ghi chú. Máy chủ chỉ giữ bản mã nên app không biết chắc nội dung ở máy kia có đổi hay không → để người dùng chọn.
- Quên mật khẩu cũ thì phần chữ viết bằng khóa cũ không ai mở được.
