# QC10 — Kho do bản cũ để lại, bỏ dở bước nhập mã, tên ghi chú của phiên trước (2.5.2)

> Hai đợt kiểm độc lập trên `50fe1e2`: Astra QC và Agent QC vòng 10, cùng tìm ra E1. Test: `QC10-old-store.test.mjs` (mã thật của các store, máy chủ giả trong RAM; có đủ 8 ca của Astra) và `e2e/qc10.mjs` (Chromium).

| Lỗi | Trước | Nay |
|---|---|---|
| **E1** A đã đăng xuất từ bản ≤ 2.5.1 (chỉ cần tắt Chrome rồi mở app một lần), nâng cấp, B viết lúc chưa đăng nhập rồi đăng nhập B → chữ của B mất khỏi B và lên tài khoản A, kể cả khi kho của A trống | Kho không có dấu nên tính là của A, và cứ thế mãi | Ngay sau nâng cấp, kho cũ được định đoạt **một lần**; từ đó kho nào cũng có dấu |
| **G1** Cũng máy đó, A còn đồ chưa gửi → ai mở app cũng đọc được | Để nguyên trên màn hình | Cái gì chắc của A thì vào ngăn của A; còn lại **cất riêng**, không hiện, không gửi, không tự vào tài khoản nào |
| **E2** Hai cửa sổ, ghi chú mới đang tạo dở mà máy chủ treo, đăng xuất → cửa sổ kia in tên ghi chú của A ra dòng lỗi | Lượt tạo hỏng muộn không xem phiên còn không | Đã đăng xuất thì không in gì, không tạo gì |
| **E3** Mật khẩu thư mục đổi ở máy khác 5 lần, lần nào ở đây cũng để sau → mật khẩu lúc viết không mở được nữa (2.5.2 sinh ra) | Sổ giữ 5 salt, tính cả salt đang dùng | Giữ 50; sổ tự dọn khi không còn chữ nào chờ |
| **E4** Viết lúc chưa đăng nhập, đăng nhập tài khoản có xác thực hai bước rồi bỏ dở ở bước nhập mã → chữ biến mất (2.5.2 sinh ra) | Mới qua mật khẩu đã nhận kho, sau đó coi là hết phiên và cất đi | Chưa nhập mã thì chưa phải đăng nhập, kho giữ nguyên |
| **N1** Hộp "Còn chữ chưa lưu" đang hỏi mà đóng cửa sổ → lần sau mở app tự đăng xuất (2.5.2 sinh ra) | Ghi "đang đăng xuất" từ lúc bấm | Chưa chọn thì chưa ghi |
| **N2** README nói lần mở sau báo nốt cho máy chủ, thật ra không | | Sửa README: phiên trên máy hết ngay, máy chủ không trả lời thì phiên ở đó tự hết hạn |
| Writer tự tìm: tắt Chrome (hết phiên) mà chưa mở lại app → gõ `bbq …` ở thanh địa chỉ vẫn ra ghi chú của A (có từ các bản trước) | Kho chỉ được cất khi mở app | Hết phiên thì không gợi ý |
| Writer tự tìm: bản xung đột của lúc chưa đăng nhập nằm lại cho người đăng xuất sau đó thấy | | Đi theo hàng của nó vào tài khoản đăng nhập kế tiếp |

## Cách làm

- `services/localFirst/oldStore.service.ts` (mới) › `settleOldStore()`: chạy trước khi có ai đọc hay viết (service worker lúc cập nhật, `auth.init`, `settleDataOwner`, `leaveAccount`, thanh địa chỉ), dưới đủ ba khóa ghi, **một lần** `storage.set`. Đóng app giữa chừng
  hay mở hai cửa sổ thì hoặc chưa đổi gì, hoặc đã xong.
  - Chưa tài khoản nào dùng máy này → dấu `''`, giữ nguyên dữ liệu.
  - Cờ đăng nhập còn bật → kho là của người đó (D4 của QC9).
  - Đã đăng xuất → **chắc của tài khoản**: hàng từng lên máy chủ, ghi chú nằm trong thư mục không có trên máy này, phần nội dung của những ghi chú đó → ngăn của họ, tự về khi đăng nhập. **Không rõ**: sự kiện, và ghi chú trong thư mục tạo trên máy → `bbqone_old_rows`.
- Lấy lại phần không rõ: chỉ `last` (tài khoản dùng kho đó gần nhất) được hỏi, sau khi đã đăng nhập xong và bấm đồng ý (`claimOldRows`). Hộp hỏi chỉ nói số mục và ngày viết, và nói rõ có thể lẫn của người khác. Người khác chỉ thấy câu chung "dữ liệu cũ vẫn được giữ".
  Bấm × thì ẩn với người đó; mục "Dữ liệu cũ trên máy" trong Cài đặt vẫn còn.
- `stores/auth.ts` › `applySession`: hỏi "còn chờ mã không" trước rồi mới gán phiên; lượt cũ còn dở không gán lại phiên đã bỏ. `App.vue` › `runSyncFlow` chờ `MFA_CHALLENGE_VERIFIED`.
- `stores/notes.ts` › `sessionMark()`: khung soạn biết ghi chú đang tạo thuộc phiên nào.

**Không đổi:** thuật toán mật khẩu, dạng bản mã, quyền, máy chủ, bảng dữ liệu.

## Giới hạn còn lại

- Phần cũ không rõ của ai mà **không còn vào được tài khoản dùng trước khi cập nhật** (đã xóa tài khoản, mất email): nằm yên trên máy, app không đưa ra cho ai. Người chỉ viết lúc chưa đăng nhập trên máy từng có tài khoản của người khác cũng vậy: app không có gì để xác minh.
- Người của tài khoản đó đồng ý lấy về thì lấy **tất cả**, kể cả mục có thể do người dùng chung máy viết ở bản cũ. Hộp hỏi nói trước điều này.
- Còn từ các bản trước, chưa sửa ở đây: ra vào thật nhanh lúc máy chủ chậm có thể bị đẩy ra (N3, N4 của QC10); đăng xuất đúng lúc thư mục mới còn đang tạo mà máy chủ treo thì mất tên thư mục (N5). Không mất ghi chú nào.
