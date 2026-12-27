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

## Không được mất chữ

Bản đầu (`1020f60`) suy ra "chữ trong khung thuộc ghi chú nào" từ `activeBodyId` và "đã lưu chưa" từ `notesStore.isDirty` dùng chung. Lượt soi độc lập tái hiện 4 lỗi nặng: mất chữ khi
bấm sang thư mục trống; lưu tên làm quên lưu nội dung; chữ của A ghi vào B khi mạng chậm; khóa xong ghi chú tự mở lại. Sửa tận gốc:

| Nguyên tắc | Ở đâu |
|---|---|
| Khung soạn nhớ **đích danh** phần nó đang giữ (`heldId`, `heldDirty`); lưu chỉ theo hai biến này | `saveHeld`, `loadIntoEditor` |
| Mỗi ghi chú một hàng đợi: một lượt ghi tại một thời điểm, lượt sau lấy bản mới nhất, lỗi thì giữ để thử lại, đọc lại được bản chưa lưu | `src/utils/saveQueue.ts` (nội dung + tên) |
| Đổi ghi chú là nạp ngay, không chờ mạng; quên lịch sử Ctrl+Z | `loadIntoEditor`, `showContent` |
| Một watch duy nhất cho mọi thay đổi lựa chọn, đúng thứ tự | rời dòng tên → tên → nội dung → dòng tên mới |
| Ghi chú vừa tạo từ dòng tên giữ chữ đã gõ; đã chuyển đi thì cất vào đúng ghi chú đó, không giật về | `createNote(select)`, `adoptedBodyId`, `leaveDraft` |
| Khóa thư mục: lưu nốt khi còn khóa (tối đa 3 giây) → đóng ghi chú → bỏ khóa; quên bản rõ còn treo | `secureFolder.lockFolder`, `notes.flushEditor` |
| Nội dung đổi từ nơi khác (khôi phục nháp, đồng bộ) mà ở đây chưa gõ → nạp lại | watch `activeBody.content` |

Máy chủ từ chối: đang ở dòng tên → giữ nguyên, Enter thử lại; đã rời đi → bấm ＋ trong thư mục đó hiện lại tên + nội dung. Ghi chú tạo được mà phần nội dung bị từ chối → gỡ ghi chú đó (không đẻ trùng).

**Lượt tải về chậm** (soi độc lập lần 2, 3): chỉ giữ hàng tạo / lưu **trong lúc** lượt tải còn chạy (`changedSince`), kể cả thư mục mới. Không so "bản nào mới hơn": bản thua xung đột có giờ mới
hơn mà vẫn phải nhường máy chủ. Lưu ghi chú bảo mật luôn gửi kèm nhãn + tên **đã mã hóa**; mở khóa giải mã từng trường (hàng do bản ≤ 2.5.0 lưu vẫn đọc lại được).

**Giới hạn đã biết:** đã đăng nhập + mạng chậm hơn thời gian gõ tên + đóng popup trong đúng lúc đó → nội dung gõ trong khoảng chờ có thể mất (chưa có body để ghi nháp C8.1).
Tạo sớm từ chữ đầu làm khoảng này gần như bằng không.

## Lỗi có từ trước, sửa kèm

`createNote` trong thư mục bảo mật mã hóa **chuỗi rỗng** thay cho tên → tên gõ lúc tạo bị mất (có từ bản đầu).

Khóa thư mục khi đang mở ghi chú: nội dung **vẫn nằm trên màn hình** (có từ 2.5.0) → nay đóng lại, chữ chưa kịp lưu được lưu trước khi khóa.

## Bỏ

`QuickCreateModal.vue` (nơi dùng còn lại là thư mục mới → U42), khóa `notes.modal.*`, `editor.bodyLabel`, tiêu đề mục "PHẦN NỘI DUNG · n".

## Test cũ đổi có chủ đích

A1.17 (Ctrl+N), U11 A2 / A3 / A5, X2.6a / b (tên hàm), U19 + U31 (bỏ QuickCreateModal khỏi danh sách), N10 W-N10.1 (lưu qua hàng đợi), T1.3 (`setContent` gom một chỗ).

## KHÔNG được đổi

Tự lưu 2 s, nháp C8.1, `updateNote` / `updateBody`, luồng offline và mã hóa của `createNote`, schema trình soạn, bảng Supabase.
