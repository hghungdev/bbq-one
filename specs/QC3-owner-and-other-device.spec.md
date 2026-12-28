# QC3 — Đổi người dùng trên cùng máy không lộ chữ; bản sửa của máy khác không bị đè im lặng

Nguồn: QC vòng 3 trên `8dfc169` (T1–T7). Test: `specs/QC3-owner-and-other-device.test.mjs`, `specs/e2e/qc3.mjs`.

## Hành vi

| Mã | Trước | Nay |
|---|---|---|
| T1 | A còn chữ chưa gửi, đăng xuất, B đăng nhập: có lúc B đọc được chữ của A trong hộp "Xung đột đồng bộ" | Kho trên máy được dọn xong, cất phần chưa gửi dưới tên A, rồi B mới đọc / gõ / gửi. B không thấy gì của A |
| T2 | Máy khác đặt lại đúng thứ máy này từng gửi (bỏ dấu "xong" rồi máy kia đánh dấu lại) → bị coi là của mình, bị đè | Chỉ là của mình khi lượt gửi đó chưa có trả lời, hoặc giờ trên máy chủ đúng là giờ đã nhận |
| T3 | Đồng hồ máy bị chỉnh lùi: tên vừa đổi lúc mất mạng bị bỏ im lặng | Giữ; không chắc thì cất lại |
| T4 | Xóa ghi chú khi lượt gửi đầu tiên còn chạy: nó sống lại | Xóa thật |
| T5 | Mở ghi chú mới đúng lúc nó vừa hiện: khung soạn trống, gõ tiếp là mất chữ trước | Hiện đủ chữ đã gõ |
| T6 | Đăng nhập lần đầu 2.000 ghi chú: app mất thêm ~160 giây | Không tăng theo số ghi chú đã gửi |
| T7 | Hộp xung đột mở ra mà rỗng | Hết mục thì đóng |
| T8 | Máy khác vừa đổi tên (hoặc chuyển thư mục) vừa viết nội dung; máy này đổi tên lúc mất mạng → tên của máy kia bị đè im lặng (có từ U44) | Hai cái tên đều còn |
| T8b | Máy này chỉ viết nội dung lúc mất mạng, máy khác đổi tên → báo xung đột dù không ai đụng ai | Cả hai đều lên, không báo |
| T9 | Đăng nhập lần đầu với ghi chú có sẵn trên máy: trong lúc gửi, màn hình báo "Chưa có thư mục", ghi chú biến mất (cũ) | Thư mục, ghi chú vẫn hiện suốt lúc gửi |

## QC vòng 4 (trên `761cc44`)

| Mã | Trước | Nay |
|---|---|---|
| V1 | Một người, một máy, mạng 400–650 ms: sửa rồi đóng popup, mở lại gõ tiếp rồi đóng → báo xung đột nhầm (do T2) | Không báo. Lượt gửi lại bị từ chối không xóa dấu của lượt trước cùng nội dung |
| V2 | Bật bảo mật thư mục khi ghi chú của nó còn đang gửi lên lần đầu: chữ vẫn lên máy chủ dạng đọc được (cũ, có ở ≤ 2.5.0). Đóng popup giữa chừng thì lần sau bản thư mục cũ có thể **xóa mất khóa** của thư mục | Lượt gửi dừng lại nhường chỗ; ghi chú còn chờ được đổi sang bản mã ngay trên máy; thư mục đã có trên máy chủ thì không ghi đè |
| V3 | Popup biến mất đúng khe đang dọn kho cho người mới: mất ghi chú chưa gửi của người trước | Gộp vào phần đã cất |
| V4 | Máy chủ treo lúc đăng nhập: danh sách trống tới khi mở lại popup (cũ) | Tự tải lại, thưa dần 5 → 60 giây |
| V5 | Kết nối đứt, Chrome tự gửi lại yêu cầu: lần đầu đã được nhận mà app chỉ nghe câu từ chối của lần hai → báo xung đột nhầm (cũ) | Lượt ghi nào bị từ chối cũng xem lại máy chủ trước khi kết luận |
| V6 | Đồng hồ máy chạy nhanh: vừa lưu xong, bản chưa gửi cũ hơn trên đĩa thay lại trên màn hình (cũ) | Bản đang có trong cửa sổ viết tiếp từ bản trên đĩa thì luôn thắng, không so giờ |

## Cách làm

- **Một cửa vào cho việc đổi chủ** (`composables/settleDataOwner.ts`): dọn kho và quên hàng trong RAM diễn ra khi đang giữ hai khóa ghi kho. Trang chính chờ cửa này
  trước khi đọc kho, áp nháp, tải, gửi.
- **Chốt ở từng store** (`rowsOwner` trong `dataOwner.service.ts`): hàng đọc kèm tên chủ trong cùng một lượt. Kho của người khác thì không đọc vào; hàng trong RAM của
  người khác thì không ghi xuống. Quên một chỗ gọi cửa ở trên thì chốt này vẫn chặn.
- **Bản cất ghi tên người bắt đầu lượt gửi**, không phải người đang đăng nhập lúc nó thua. Đổi người giữa chừng thì lượt gửi dừng.
- **Bản gốc của ghi chú sắp sửa** (T8): lúc hàng sạch trên đĩa bị thay bằng bản chưa gửi, `writeCache` ghi dấu của nó vào sổ (`base`). "Giờ đổi chỉ vì lưu nội dung" (U44) chỉ được
  tin khi tên + thư mục + thẻ trên máy chủ đúng là thứ máy này đã biết; ở đây không đổi gì so với bản gốc thì nhận bản máy chủ, không báo.
- **Sổ lượt gửi** ghi thêm giờ máy chủ trả về (`got`). Chia 64 ngăn theo id hàng, mỗi lượt chỉ đọc–ghi một ngăn.
