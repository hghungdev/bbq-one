# QC5 — Đổi khóa thư mục khi còn ghi chú chưa gửi

Nguồn: báo cáo QC độc lập vòng 5 trên `b51c5dd` (2.5.1). Test: `specs/QC5-folder-key-change.test.mjs`, `specs/e2e/qc5.mjs`.

"Đổi khóa thư mục" = bật bảo mật, đổi mật khẩu, nâng cấp. Máy chủ chỉ đổi khóa cho ghi chú nó đang có. Ghi chú, hay lần sửa, **chưa gửi** thì máy này phải tự đổi.

| Mã | Trước | Nay |
|---|---|---|
| W1 | Đổi mật khẩu rồi đóng popup trước khi có trả lời: ghi chú chưa gửi được gửi lên bằng khóa đã bỏ → **mất hẳn**, cả thư mục không mở được (có ở ≤ 2.5.0) | Ghi chú lên bằng khóa mới. Một ghi chú không giải được không chặn cả thư mục: danh sách nói rõ "Không mở được" |
| W2 | Bật bảo mật lúc còn ghi chú chưa gửi, đóng popup sớm / máy chủ trả lời muộn / bật ở cửa sổ khác: chữ vẫn lên máy chủ dạng đọc được (có ở ≤ 2.5.0) | Không còn |
| W2b | Cửa sổ khác hoặc máy khác chưa biết thư mục vừa được bảo mật mà gõ tiếp: chữ đọc được **ghi đè lên bản mã** (Writer tìm thêm) | Bị chặn ở `guardedUpdate`; chữ vừa gõ giữ trên máy tới khi mở khóa. Cửa sổ khác trên cùng máy tự khóa ngay |
| W3 | Bật bảo mật mà mất trả lời: ghi chú nằm kẹt trên máy, app báo lỗi dù đã xong | Hỏi lại máy chủ: đã xong thì coi là xong |
| W4 | Sửa hoặc tạo sự kiện lịch rồi đóng popup trước khi có trả lời: mất, không báo | Ghi xuống máy trước, gửi sau |

## Cách làm

- **Sổ đổi khóa** (`services/localFirst/folderKeyChanges.ts`, khóa kho `bbqone_folder_key_changes`): bản mã mới của các hàng chưa gửi được ghi vào sổ **trước** khi gọi máy chủ.
  Lần tải thư mục hoặc lần gửi kế tiếp hỏi máy chủ đang giữ khóa nào:
  - đúng khóa trong sổ → áp bản mã mới vào mọi kho trên máy (thư mục, kho chờ gửi, cache) và xóa sổ trong **một** lần ghi;
  - chưa phải, mới gửi dưới 2 phút → khoan gửi ghi chú của thư mục đó (máy chủ có thể nhận muộn);
  - chưa phải, đã quá 2 phút → máy chủ không nhận; bỏ sổ, gửi như cũ.
  - Sổ chỉ chứa bản mã, ghi tên chủ, không bị dọn khi đổi tài khoản.
- **Hỏi trước khi gửi:** có ghi chú chờ gửi thì lượt gửi hỏi máy chủ thư mục nào đang bảo mật (một yêu cầu), không tin danh sách trên máy. Hỏi không được thì dừng cả lượt.
- **Nhường chỗ giữa các cửa sổ** (`pushGate.ts`): giữ khóa `bbqone-folder-key` suốt lượt đổi khóa; lượt gửi ở cửa sổ nào cũng thấy. Cửa sổ đóng thì trình duyệt tự nhả.
- **Không ghi đè lên thứ mình không mở được:** bản trên máy chủ là bản mã của thư mục mà ở đây định ghi chữ đọc được, hoặc khóa ở đây không giải được nó → `FolderSealedError`: giữ chữ trên máy, tải lại
  thư mục, đóng ghi chú, hỏi mật khẩu.
- **Chữ chưa gửi không bị bỏ khỏi đĩa** khi thư mục được bảo mật ở nơi khác: trước đây cache bỏ hàng đọc được không có khóa → mất lần sửa. Nay để nguyên trên đĩa (nó vốn đã ở đó) tới khi mở khóa,
  rồi niêm phong và gửi.

## Giới hạn đã biết

- Máy khác chưa tải lại danh sách thư mục mà **tạo ghi chú mới** trong thư mục vừa được bảo mật: ghi chú đó vẫn lên máy chủ dạng đọc được. Chỉ máy chủ chặn được (đề xuất trigger, chờ Sir).
- Máy khác đổi mật khẩu trong lúc ở đây còn lần sửa chưa gửi mã hóa bằng khóa cũ: lần sửa đó không mở lại được. Bản trên máy chủ còn nguyên.
