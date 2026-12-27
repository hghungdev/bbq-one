# QC2 — Một người một máy thì không có "xung đột"

Nguồn: QC vòng 2 trên `d9b4d77` (R1–R5, M1–M8). Test: `specs/QC2-one-writer.test.mjs`, `specs/QC1-no-lost-text.test.mjs`, `specs/e2e/qc2.mjs`.

## Hành vi

| Mã | Trước | Nay |
|---|---|---|
| R1 | Đóng popup đúng lúc đang lưu → lần mở sau báo "Xung đột đồng bộ" với chính chữ của mình; mạng chập chờn thì bản cũ của mình thay bản mới | Nhận ra lượt gửi trước của máy này → ghi tiếp, không hỏi |
| R1b | Xung đột lần hai xóa bản cất lần đầu | Chỉ gộp khi bản mới chứa trọn chữ bản cũ; giữ tối đa 50 bản |
| R2 | Mở lại thấy chữ cũ trong lúc chờ mạng, gõ tiếp vào đó thì mất một đoạn | Chữ chưa kịp gửi hiện ngay khi mở, không chờ mạng |
| R3 | Nháp ghi đè đoạn máy khác vừa viết, không giữ lại | Cất đoạn đó trước khi ghi |
| R4 | Tạo ghi chú lúc mất mạng, đổi tài khoản rồi quay lại: mất nội dung | Còn đủ |
| R5 | Mạng rất chậm: chữ gõ trong lúc đang đồng bộ bị bản cũ thay | Giữ chữ vừa gõ |

## Cách làm

- **Sổ lượt ghi** (`ownWrites.service.ts`, khóa `bbqone_own_writes`): trước mỗi lượt gửi có so giờ, ghi dấu vân tay SHA-256 của thứ sắp gửi + giờ sửa + cửa sổ. Không
  chứa chữ. Tối đa 6 lượt mỗi hàng, 200 lượt tất cả; đổi tài khoản thì xóa.
- **`guardedUpdate.ts`** dùng chung cho ghi chú, nội dung, sự kiện. Máy chủ báo giờ khác → tải hàng đó về rồi mới kết luận:
  đã có đúng thứ định ghi → xong; người dùng đang sửa → ý người dùng thắng, cất bản kia nếu có chữ riêng; đồng bộ nền → bản kia do máy này gửi và cũ hơn thì ghi
  tiếp, mới hơn thì nhận, của nơi khác thì là xung đột.
- **Điều kiện để tin "của mình, cũ hơn"**: mọi bản bị thay ngay trên máy phải đã được thấy hoặc đã được cất → `keepReplacedOnDisk` trong `persistCache`.
- **Nháp** (`restoreNoteDrafts`): chữ của ghi chú đang có thành "bản sửa chưa gửi" trên máy (`takeText`), chạy trước khi vẽ danh sách. Mỗi cửa sổ một khóa nháp.
  Chưa biết tài khoản có mã hóa không: chỉ nhận chữ thường vào ghi chú vốn đang là chữ thường trên máy; ghi chú mới và bản mã vẫn đợi. Đường gửi lên máy chủ
  không đổi: chưa biết thì không gửi chữ thường.
- **Kho trên đĩa**: đọc–gộp–ghi nằm trong một Web Lock; `hydrateFromCache` đi chung hàng đợi với `persistCache`; sau khi đẩy thì hàng đã đổi so với lúc bắt đầu được giữ
  theo đĩa, không so giờ máy này với giờ máy chủ (`mergeAfterPush`). Đổi tài khoản giữa chừng → không ghi.

## Lỗi nhỏ

- M1 bản mã lẫn trong nội dung (khôi phục hỏng ở ≤ 2.5.0 rồi gõ thêm) đọc được. M2 khôi phục một bản cất thì bản đang có được cất lại, hiện luôn trong hộp.
- M3 cửa sổ khác còn chữ chưa lưu → đăng xuất cũng hỏi. M4 người sau đăng xuất không xóa nháp của người trước. M6 đăng nhập quá giờ báo theo ngôn ngữ.
- Không đổi: M5 (bản cất của người trước nằm lại trên máy, không hiện cho người khác), M7 (hộp hiện khi thua xung đột THẬT), M8 (chủ ý từ S2C1.6).
