# U37 — Hộp sự kiện gọn

> **Failing test:** `specs/U37-event-form-simple.test.mjs` (RED trên `cb7272b`). Bản 2.5.1.
> **Sir (2026-12-27, kèm ảnh form "Hằng tháng" 24 lần):** "Phần title làm không được đẹp cho lắm chưa được tối ưu. Mình cảm giác phần popup nó khá
> cứng khi dồn quá nhiều vào, không có được sự đơn giản."

## Đánh giá form cũ

Số 24 hiện **ba** lần (Số lần, "24 sự kiện", "Tạo 24 sự kiện"); ngày kết thúc **hai** lần ("đến …" và chip cuối); nhãn "TIÊU ĐỀ" lặp lại chữ mờ trong ô;
ba dòng chữ ở đầu hộp đẩy tên sự kiện — thứ quan trọng nhất — xuống dưới.

## Sửa — `CalendarEventModal.vue`

| Phần | Trước | Nay |
|---|---|---|
| Đầu hộp | "Sự kiện mới" + dòng ngày có năm | Chỉ ngày, **không ghi năm** ("Sunday, December 27" như lịch Windows — Sir; năm đã có ở tiêu đề tháng), **giữ nguyên** khi chuyển danh sách ↔ form. Tên form ("Sự kiện mới" / "Sửa sự kiện") còn ở `aria-label` |
| Tên sự kiện | Nhãn + bộ đếm + ô nền xám 14 px | Một dòng chữ 18 px trên vạch mảnh, focus thì vạch thành màu nhấn; bộ đếm chỉ hiện từ ký tự thứ 50 |
| Lặp lại | Nhãn + 4 lựa chọn | 4 lựa chọn (nhãn ở `aria-label`) |
| Số lần | Nhãn + bước nhảy + "đến …" | `− 24 +` "lần, đến 30 tháng 11, 2028" |
| Xem trước | Khối "SẼ TẠO · n" + chip ngày | **Bỏ**. Chỉ khi có ngày đã đủ mới hiện một dòng "Bỏ qua n ngày đã đủ 6 sự kiện." |
| Nút | "Tạo 24 sự kiện" | "Lưu" |
| Sửa chuỗi | Nhãn "Áp dụng cho" + luôn hiện "Sẽ sửa 1 sự kiện" | 3 lựa chọn; dòng "Sẽ sửa n sự kiện" chỉ khi chọn nhiều hơn một |

Form lặp hằng tháng: cao khoảng 470 → 264 px.

**Sửa kèm (lỗi có từ trước, thấy khi soi ảnh):**
- Gõ lại tên mà dòng đỏ "Cần nhập tiêu đề" vẫn còn → `watch(formTitle)` xóa lời báo.
- Ngày ngắn tiếng Việt ra "31-12" cạnh "30/01/2027" (`toLocaleDateString('vi-VN')` không kèm năm) → `formatShortDate` chung trong `calendarDate.ts`, dùng cho dòng
  "Đã bỏ qua …" và bảng "Lịch sắp tới".

Dọn phần hết dùng: `compactDateList`, 5 khóa `calendar.repeat.*` (preview, previewCount, saveN, skipChip, moreDates), CSS chip / nhãn.

## Test cũ đổi có chủ đích

| Test | Đổi |
|---|---|
| U13 T0–T4 | Bỏ (`compactDateList` không còn) |
| U13 S3, S4, S8, S10 | Không khối xem trước; nút luôn "Lưu"; tiêu đề hộp là ngày; bớt 4 khóa |
| U3 W4 | Bớt khóa `calendar.repeat.preview` |

## KHÔNG được đổi

Cách tính ngày lặp (`recurrenceDates`), trần số lần, bỏ qua ngày đã đủ, `series_id`; ← → trong nhóm lựa chọn; ‹ và Esc; 🗑 ở form sửa; hộp xác nhận xóa.

## Nghiệm thu

Test GREEN · mọi harness PASS · Chromium (`specs/e2e/l1.mjs`): form ≤ 280 px, không cuộn, không cắt chữ, đầu hộp luôn một dòng (tính
cả tên ngày dài nhất 2026–2036 kèm nhãn ngày âm dài nhất); con trỏ sẵn ở ô tên; Enter lưu; tạo / sửa / bỏ qua ngày đã đủ chạy như trước.
