# U42 — Tab Ghi chú: gọn hơn, không thiếu chức năng

> **Failing test:** `specs/U42-notes-tidy.test.mjs` (RED trên `261ad08`). Kịch bản Chromium: `specs/e2e/u40.mjs` (phần `tidy`). Bản 2.5.1, sau U40.
> **Sir (2026-12-27):** "quay lại kiểm lại logic của Tab Note, xem mình có thể tối ưu mục nào trong đó, tối giản nhưng không phải thiếu chức năng".

| Chỗ thừa / lỗi | Nay | Chức năng còn không? |
|---|---|---|
| Khối "CODE BLOCKS (n)" vẽ lại mọi đoạn code ở đáy; nền sáng thì chữ gần như vô hình | Tô màu **ngay trong** khối code của ghi chú (`codeHighlightPlugin.ts`, decoration ProseMirror) | Còn, và nay đúng ở cả hai nền |
| Hộp "Thư mục mới" | Nhập tên ngay đầu danh sách, như lúc đổi tên. Enter tạo · Esc thôi · bấm ra ngoài: có tên thì tạo | Còn |
| Tạo thư mục xong phải bấm tạo ghi chú | Mở sẵn dòng tên ghi chú | — |
| Mở thư mục xong vẫn phải bấm vào ghi chú | Mở sẵn ghi chú đầu danh sách (không giành con trỏ) | — |
| Thư mục trống: "Chưa có ghi chú" cạnh "Chọn một ghi chú" | Mở sẵn dòng tên | — |
| Danh sách phần nội dung khi chỉ có một phần | Ẩn; có từ 2 phần mới hiện | Còn |
| Nhãn phần ghép cả bài ("Câu lệnh kiểm SELECT id…") | Chỉ khối đầu tiên có chữ | Còn |
| Kết quả tìm: "Ghi chú · Công việc · Họp" ngay dưới "Họp" | Chỉ "Công việc" | Còn |
| Ô tìm tiếng Việt bị cụt chữ | "Tìm mọi ghi chú…" | Còn |

## Ràng buộc

- Mở sẵn ghi chú **chỉ khi đang ở tab Ghi chú** (`:active`): popup mở ở tab Lịch không được nạp Shiki. Không giành ghi chú đang mở, dòng tên đang nhập, lúc đang tìm; bỏ qua ghi
  chú còn mã hóa.
- Tô màu không đổi nội dung (không tự lưu), không vào lịch sử Ctrl+Z; chưa có khối code có ngôn ngữ thì không nạp Shiki.
- Dòng tên mở sẵn ở thư mục trống không tạo gì trong kho (U40) → không sinh ghi chú rỗng.

**Test cũ đổi có chủ đích:** P2.3 / P2.4 — `highlightCode` (HTML) → `highlightTokens` (vị trí + màu), vẫn so với bundle Shiki đầy đủ; thêm P2.3a để test không "xanh giả" khi hàm biến mất.

**Xem xét rồi giữ nguyên:** hộp xác nhận xóa ghi chú (dữ liệu quan trọng, hoàn tác chỉ 5 giây); menu ⚙ (đổi tên, chuyển, xóa); ngày trong danh sách.
