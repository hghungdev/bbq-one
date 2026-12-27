# U40 — Tạo ghi chú ngay trong khung soạn, tên bắt buộc

> **Failing test:** `specs/U40-new-note-inline.test.mjs` (RED trên `261ad08`). Kịch bản Chromium: `specs/e2e/u40.mjs`. Bản 2.5.1.
> **Sir (2026-12-27):** "Minh muốn tối ưu lại trải nghiệm bỏ đi các bước dư thừa để người thao tác nhanh nhất có thể" · "Đồng ý đề xuất cách của Writer bỏ hộp
> thoại khá ok. Title bắt buộc phải nhập nha Writer".

## Trước → nay

| | Trước | Nay |
|---|---|---|
| Số lần bấm chuột tới khi gõ được nội dung | 3 (＋, Lưu, bấm vào ô nội dung) | 1 (＋) |
| Gõ ngay sau khi Lưu | Chữ mất hết (con trỏ ở `<body>`) | Không có bước Lưu |
| Tên | Tùy chọn → danh sách đầy "Chưa đặt tên" | Bắt buộc; ghi chú chỉ được tạo khi có tên |

## Hành vi

1. ＋, Ctrl+N hoặc "Tạo ghi chú đầu tiên" → `notes.startNewNote(folderId)`: khung soạn trống, con trỏ ở dòng tên. **Chưa tạo gì trong kho.**
2. Enter / ↓ → ô nội dung. Trống (kể cả toàn dấu cách) → báo đỏ "Cần nhập tiêu đề", ở lại dòng tên. Bấm vào ô nội dung khi chưa có tên cũng vậy.
3. Ghi chú được tạo ~0,4 s sau chữ đầu tiên của tên, hoặc khi Enter / rời dòng tên. Phần tên gõ thêm được lưu sau 0,6 s.
4. Sửa tên ghi chú có sẵn ngay ở dòng tên. Xóa trắng rồi rời đi → hiện lại tên cũ (đổi tên trong danh sách cũng vậy).
5. Ghi chú cũ **chưa có tên** vẫn mở và sửa nội dung bình thường, không bị ép.
6. Ctrl+N chỉ chạy ở tab Ghi chú và khi không có hộp thoại (trước đây ở tab Lịch / Bookmark tạo ghi chú rỗng mà không báo).

## Không được mất chữ — ba chỗ dễ sai

| Tình huống | Cách xử lý |
|---|---|
| Đang gõ dở ghi chú A mà bấm ＋ | `startNewNote` gán `newNote` **trước** khi bỏ chọn; NoteEditor nghe bằng watch `flush: 'sync'` → cất HTML của A, dọn khung, lưu A ở nền. Nhớ `stashedBodyId` để watch `activeBodyId` không lưu khung trống đè lên A |
| Đã đăng nhập, máy chủ tạo chậm mà người dùng gõ nội dung | `createNote` nhận `select(note, body)`; NoteEditor nhớ `adoptedBodyId` → watch `activeBodyId` giữ chữ đang có thay vì nạp body rỗng |
| Đang tạo mà bấm sang ghi chú B | `select` trả `false` → không giật về; tạo xong thì cất tên + nội dung đã gõ vào đúng ghi chú mới (`saveLeft`), trả lại dấu "chưa lưu" của B |

Máy chủ từ chối → giữ nguyên tên + nội dung, báo lỗi dưới dòng tên; Enter ở dòng tên thử lại. Thư mục bị khóa / xóa giữa chừng → bỏ, không giữ bản rõ.

**Giới hạn đã biết:** đã đăng nhập + mạng chậm hơn thời gian gõ tên + đóng popup trong đúng lúc đó → nội dung gõ trong khoảng chờ có thể mất (chưa có body để ghi nháp C8.1).
Tạo sớm từ chữ đầu làm khoảng này gần như bằng không.

## Lỗi có từ trước, sửa kèm

`createNote` trong thư mục bảo mật mã hóa **chuỗi rỗng** thay cho tên → tên gõ lúc tạo bị mất (có từ bản đầu).

## Bỏ

`QuickCreateModal.vue` (nơi dùng còn lại là thư mục mới → U42), khóa `notes.modal.*`, `editor.bodyLabel`, tiêu đề mục "PHẦN NỘI DUNG · n".

## Test cũ đổi có chủ đích

A1.17 (Ctrl+N), U11 A2 / A3 / A5, X2.6a / b (tên hàm), U19 + U31 (bỏ QuickCreateModal khỏi danh sách).

## KHÔNG được đổi

Tự lưu 2 s, nháp C8.1, `updateNote` / `updateBody`, luồng offline và mã hóa của `createNote`, schema trình soạn, bảng Supabase.
