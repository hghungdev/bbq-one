# QC1 — sửa theo báo cáo QC độc lập của 2.5.1

Nguồn: báo cáo QC ngày 2026-12-27 trên `6d58b85`. Test: `specs/QC1-no-lost-text.test.mjs`; Chromium thật: `specs/e2e/qc1.mjs`.

## C1 — khôi phục từ file: thư mục bảo mật chỉ hiện chuỗi mã hóa (có từ 2.1.0)
- `backupFile.ts`: mẫu nhận dạng bản mã v1 là `retronote:1:<iv>:<nội dung>` (chuỗi thật có hai phần). Bản mã giữ nguyên, không lọc như HTML.
- Người đã khôi phục bằng bản cũ: nội dung nằm trong `<p>retronote:1:…:…</p>`, có thể đã bị mã hóa chồng một lần. Mở khóa thư mục →
  `openSealedText` bóc `<p>` và giải tới khi ra chữ thật. Đổi mật khẩu thư mục cũng đi qua đường này. Không mở được thì giữ nguyên.

## Q2 — mở ghi chú không được làm đổi nội dung
- `noteHtmlNeedsPlainSanitize` xét thuộc tính / thẻ thật trên cây HTML, không tìm chữ `style=` trong phần người dùng viết.
- Khung soạn không còn "làm sạch" khi mở: schema của Tiptap vốn đã bỏ style lạ. Chỉ khi dán mới làm sạch.

## Q1, Q4, N8 — chữ đã gõ không mất khi đóng popup, máy chủ lỗi hoặc treo
1. **Nháp** (`noteDraft.service.ts`, `chrome.storage.session`): mỗi thứ chưa lưu một khóa riêng — `new` (ghi chú chưa tạo xong: thư mục, tên, nội
   dung), `title` (tên đang sửa), `body` (nội dung). Ghi mỗi 300 ms khi đang gõ và ngay lúc cửa sổ ẩn; lưu xong mới xóa.
2. Thư mục bảo mật / tài khoản mã hóa đang mở: nháp là **bản mã**. Đang khóa thì không ghi nháp. Áp lại sau khi mở khóa.
3. Nháp của cửa sổ còn sống không bị cửa sổ khác đụng vào (Web Lock theo cửa sổ).
4. Id ghi chú và phần nội dung do máy này đặt từ đầu → thử lại, mất phản hồi hay áp nháp đều không đẻ bản trùng.
5. Áp nháp lúc mở: `title` / `body` ngay; `new` sau khi tải xong (hoặc khi không có mạng): đã có trên máy chủ thì điền nốt, chưa có thì tạo.
6. Máy chủ trả 5xx hoặc không trả lời (`fetchWithLimits`) = mất mạng: bản sửa nằm lại trên máy, gửi sau. Đăng xuất 5 giây, đăng nhập 20 giây, đọc 15
   giây tới khi có phản hồi, ghi 12 giây + 1 giây mỗi 50 KB.
7. Hàng chưa từng lên máy chủ (`synced_at` trống khi đã đăng nhập): sửa trên máy rồi để đồng bộ đẩy; không gọi cập nhật thẳng (máy chủ báo "không có hàng").
8. Tạo ghi chú khi người dùng ngừng gõ tên 0,8 giây, bấm Enter hoặc rời dòng tên (trước: 0,4 giây sau chữ đầu).
9. Đăng xuất mà vẫn còn chữ không lưu được: hỏi lại trước.

## Q3 — hai nơi sửa cùng ghi chú: bản bị đè được giữ lại
- `updateBody` / `updateNote` nhận `base` = chữ mà khung soạn đã xuất phát. Bản đang có khác `base`, hoặc bản trên máy chủ (hay trong kho máy) khác bản mình
  biết → cất vào `bbqone_conflict_backups` trước khi ghi đè. Bản mới đã chứa trọn chữ của bản cũ thì không cất.
- Cửa sổ khác trên cùng máy vừa lưu → cửa sổ này nhận ngay (`adoptFromDisk`); ghi chú đang gõ dở thì không đụng.
- Bản cất ghi `owner` (tài khoản nào) và `lost` (`mine` = bản của máy này thua, `theirs` = bản nơi khác bị đè). Chỉ hiện cho đúng chủ (N4), cả khi chưa
  đăng nhập.

## Lỗi nhỏ sửa cùng đợt
N2 hộp xung đột: tên ghi chú, chữ xem trước, giờ địa phương; bản của mình vừa thua thì hiện ngay. N3, N9: có giới hạn chờ. N4: đăng xuất thì xóa danh sách bản sao
lưu bookmark đã nhớ. N1: hộp "Xóa tất cả" nói rõ loại không khôi phục. N6: lưu sự kiện lỗi thì báo. N7: câu báo lỗi lưu theo ngôn ngữ giao diện; ghi
chú bị xóa ở máy khác có câu riêng. N10: tên thư mục dài thì xuống dòng. N11: tài khoản bật mã hóa không gửi từ khóa tìm lên máy chủ.
File SQL mẫu: bỏ đoạn tạo tài khoản với mật khẩu viết sẵn.

## Để bản sau
N5 (lịch bằng bàn phím); N11 với tài khoản không mã hóa (ghi trong trang quyền riêng tư).
