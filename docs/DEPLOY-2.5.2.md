# Hướng dẫn phát hành BBQOne 2.5.2 lên Chrome Web Store

> Bản liền trước: **2.5.1** (Sir nộp 2026-12-28). Bản phát hành lần này: **2.5.2**, chỉ sửa lỗi.
> Không migration, không deploy lại Edge Function, **không thêm quyền**.

## 1. Bản 2.5.2 sửa gì

| Người dùng gặp | Nay |
|---|---|
| Đăng xuất rồi mà sự kiện, thư mục, ghi chú chưa gửi vẫn đọc được trên máy | Cất đi theo tài khoản; đăng nhập lại thì có lại và tự gửi |
| Máy khác đổi mật khẩu thư mục bảo mật, mở khóa ở đây thì hộp "Xung đột đồng bộ" đầy dòng giả, có thể đẩy mất bản cất thật | Không còn dòng giả; hộp giữ tới 500 bản mỗi tài khoản |
| Đang gõ thì máy khác đổi mật khẩu, đóng cửa sổ trước khi mở khóa: mất chữ cuối | App hỏi mật khẩu cũ để lấy lại |
| Tắt hẳn Chrome lúc chữ vừa gõ chưa lưu xong (máy chủ chậm, hoặc tắt ngay sau khi gõ): mất chữ | Chữ được giữ trên máy theo tài khoản, đăng nhập lại là có |
| Bật xác thực hai bước ở máy khác: máy này không hỏi mã, app trống trơn | Hỏi mã; nhập xong thì đủ như cũ |
| Đang gõ mà thư mục bị xóa ở máy khác: chữ gõ tiếp rơi vào ghi chú khác, kể cả chữ của thư mục bảo mật | Khung soạn nhả con trỏ, chữ đã gõ nằm trong hộp "Xung đột đồng bộ"; thư mục bảo mật thì có lại cùng chữ chưa gửi, mở bằng mật khẩu cũ |
| Đang gõ mà phiên hết hạn trong khi máy chủ chưa trả lời: mất chữ vừa gõ | Chữ chờ đúng người đó đăng nhập lại |
| Tạo ghi chú khi mạng chậm, trong lúc đó thư mục bị xóa ở máy khác: mất ghi chú | Cả ghi chú nằm trong hộp "Xung đột đồng bộ", có nút sao chép |
| Hai cửa sổ, đăng xuất ở một bên: hộp hoặc form đang mở ở bên kia còn chữ của người vừa ra | Đóng hết khi đổi người |
| Trên máy dùng chung, viết lúc chưa đăng nhập rồi đăng nhập tài khoản mình: chữ lại vào tài khoản của người trước | Đi theo người đăng nhập kế tiếp |
| Bản cũ để lại đồ chưa gửi, không ghi của ai: ai mở app cũng đọc được | Cái gì chắc do tài khoản viết thì chờ tài khoản đó. Còn lại giữ riêng trên máy, không xóa, không đưa cho ai; bản này chưa có cách lấy lại |
| Bấm Đăng xuất lúc máy chủ treo rồi đóng app: vẫn còn đăng nhập | Phiên trên máy hết ngay, không chờ máy chủ |
| Tạo hoặc sửa chuỗi sự kiện rồi đăng xuất / đóng ngay: thiếu | Đủ cả chuỗi |

## 2. Trước khi nộp

Chỉ khi Sir bảo push. Mã nằm trên nhánh `fix/2.5.2`; gộp vào `main` **sau khi Google trả lời bản 2.5.1**. Build gói từ bản sao sạch, không build trong thư mục đang dùng.

- 2.5.1 **được duyệt**: nộp 2.5.2 như một bản cập nhật bình thường.
- 2.5.1 **bị từ chối**, hoặc Sir hủy xét duyệt: nộp thẳng 2.5.2, dán lại cả phần "có gì mới" của hai bản.

## 3. Developer Dashboard

| Tab | Việc |
|---|---|
| Package | Upload gói mới, phải hiện **Version 2.5.2** |
| Store listing (English, Tiếng Việt) | Description: dán lại hai file `docs/chrome-store-detailed-description*.txt` |
| Privacy practices, Distribution | Giữ nguyên |

**Test instructions:**

```text
No account needed.
1. Click the BBQOne icon. On a fresh profile a welcome card appears; press Esc.
2. Calendar: click an empty day, type a name, choose Repeat: Weekly, press Enter. All dates are added at once.
3. Notes tab: click +, type a title, press Enter, type the note.
Bug-fix release. Permissions unchanged from 2.5.1.
```

## 4. Sir thử tay

1. Cập nhật đè lên bản đang dùng, bấm **Reload**: dữ liệu còn nguyên.
2. Tắt mạng, tạo một sự kiện, đăng xuất: lịch trống. Tạo một sự kiện khác lúc chưa đăng nhập. Bật mạng, đăng nhập lại: cả hai có mặt.
3. Nếu trước khi cập nhật Sir đang đăng xuất mà máy còn đồ chưa gửi: mở app thấy một dòng "Máy này còn giữ dữ liệu cũ chưa rõ của ai". Đăng nhập tài khoản cũ: ghi chú viết trong thư mục của tài khoản tự về; sự kiện và ghi chú trong thư mục tạo trên máy vẫn được giữ riêng.
4. Hai máy: máy 1 đổi mật khẩu một thư mục bảo mật trong lúc máy 2 đang gõ trong đó; máy 2 đóng popup, mở lại, mở khóa bằng mật khẩu mới rồi nhập mật khẩu cũ: chữ còn.
