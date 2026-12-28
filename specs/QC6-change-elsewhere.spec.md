# QC6 — Đổi khóa thư mục trong lúc nơi khác đang viết

Nguồn: báo cáo QC độc lập vòng 6 trên `e3f1826` (2.5.1). Test: `specs/QC6-change-elsewhere.test.mjs`, `specs/e2e/qc6.mjs`.

"Đổi khóa" = bật bảo mật, đổi mật khẩu, nâng cấp.

| Mã | Trước | Nay |
|---|---|---|
| Y1 | Đổi khóa ở cửa sổ mở đã lâu: máy chủ quay về bản cũ của cửa sổ đó, **chữ máy khác vừa viết mất hẳn** (có ở ≤ 2.5.0) | Tải lại thư mục và ghi chú ngay trước khi mã hóa. Tải không được thì không đổi gì. Ghi chú sửa ở cả hai nơi: bản kia vào hộp xung đột |
| Y2 | Đổi mật khẩu ở cửa sổ 1 lúc đang gõ ở cửa sổ 2: mất hết chữ vừa gõ (có ở ≤ 2.5.0) | Cửa sổ 2 khóa, nói rõ còn chữ chờ; mở khóa là có lại |
| Y3 | Đổi mật khẩu bị báo lỗi mà thật ra máy chủ đã nhận: chữ gõ sau đó bị bản cũ hơn thay, không báo | Còn đủ |
| Y4 | Bản cất trong hộp xung đột vẫn mang khóa cũ: đổi mật khẩu xong không đọc được | Đổi khóa theo, trong cùng một lần ghi. Nháp của cửa sổ đã đóng cũng vậy |
| Y5 | Mất mạng, chuyển ghi chú sang thư mục khác; máy khác bảo mật thư mục cũ của nó: nằm "chưa gửi" mãi, không báo | Vào hộp xung đột như mọi lần hai nơi cùng sửa |
| Y6 | Bật bảo mật ở cửa sổ 1 lúc đang gõ ở cửa sổ 2: mất từ cuối | Còn đủ |
| Y7 | Đăng xuất lúc sự kiện lịch đang được gửi: sự kiện nằm lại trên màn hình đã đăng xuất | Chờ gửi xong (tối đa 15 giây, như ghi chú) rồi mới đăng xuất |

## Cách làm

- **Y1** `secureFolder.commitFolderKey`: lưu chữ đang gõ → tải thư mục → tải ghi chú → `notes.keepServerEdits` → mới mã hóa và gọi máy chủ.
- **Y2, Y6** `notes.setAsideTyped`: thư mục khóa vì bị đổi ở nơi khác thì chữ chưa lưu nằm lại trong RAM của cửa sổ đó (không hiện), và một bản nháp trong `chrome.storage.session` niêm phong bằng khóa
  cửa sổ đang có. Mở khóa thì áp lại qua đường nháp (`restoreNoteDrafts`). Người dùng tự khóa, đăng xuất: quên như trước.
  Cửa sổ vừa đổi khóa có cả khóa cũ lẫn khóa mới → niêm phong lại các bản nháp đó bằng khóa mới, nên đóng cửa sổ 2 trước khi mở khóa cũng không mất.
- **Y2, máy khác** `secureFolder.formerKeys`: cửa sổ đang mở mà mật khẩu bị đổi ở nơi khác thì giữ khóa vừa bỏ (chỉ trong RAM, tới khi người dùng khóa lại hoặc đăng xuất). Mở khóa bằng mật khẩu
  mới trong chính cửa sổ đó thì lần sửa chưa gửi, bản cất, nháp của máy này đều đổi sang khóa mới.
- Cửa sổ chưa biết mật khẩu vừa đổi mà người dùng gõ đúng mật khẩu mới: tải lại thư mục rồi thử lại, không báo sai.
- Sai mật khẩu thư mục / tài khoản: báo đúng ngôn ngữ, xóa ô, đặt sẵn con trỏ (như hộp đăng nhập, U41).
- **Y3** chưa biết máy chủ có nhận không (`undecided`): chữ viết tiếp chỉ nằm trên máy, và bản mã mới trong sổ đổi khóa được cập nhật theo.
- **Y4** `RekeyPayload.copies`: đi chung sổ đổi khóa với ghi chú chưa gửi.
- **Y5** `guardedUpdate`: hàng trên máy chủ thuộc thư mục khác với hàng ở đây → là xung đột, không phải "chờ mở khóa".

## Giới hạn đã biết

- Máy KHÁC đổi mật khẩu trong lúc ở đây đang gõ: chữ còn nếu mở khóa ngay trong cửa sổ đó. Đóng cửa sổ trước khi mở khóa thì phần chưa gửi còn mang khóa cũ, không mở lại được (không nơi nào trên máy này có cả hai khóa).
- Máy khác lưu đúng trong khoảng giữa "tải lại" và "máy chủ đổi khóa" (thường dưới một giây) thì vẫn bị đè. Chỉ máy chủ chặn được (đề xuất, chờ Sir).
