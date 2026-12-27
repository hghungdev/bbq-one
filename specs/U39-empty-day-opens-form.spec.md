# U39 — Bấm ngày trống → mở thẳng form tạo sự kiện

> **Failing test:** `specs/U39-empty-day-opens-form.test.mjs` (RED trên `f6a8506`). Bản 2.5.1.
> **Sir (2026-12-27, kèm ảnh hộp "EVENTS · 0/6 — No events on this day."):** "nếu check ô nào chưa có event do user tạo thì khi click vào ô đó hiển thị tạo
> event luôn, nếu đã có event thì hiển thị list logic như hiện tại".

| Ngày được bấm | Mở ra |
|---|---|
| Chưa có sự kiện nào của người dùng (kể cả ngày chỉ có tên lễ L2) | Form tạo, con trỏ sẵn ở ô tên |
| Đã có sự kiện | Danh sách, như cũ |
| Đã có sự kiện nhưng đang bị ô tìm kiếm lọc mất | Danh sách (đếm sự kiện **thật** của ngày, không theo bộ lọc) |
| Ngày đã qua và trống | Không mở gì, như cũ |

## Sửa — `CalendarEventModal.vue`

```ts
/** U39: ngày chưa có sự kiện nào của người dùng → vào thẳng form (danh sách rỗng chỉ tốn thêm một cú bấm). */
function openFormIfEmpty(): void {
  if (!store.activeEventId && dayEvents.value.length === 0) startCreate()
}
```

Gọi ở cuối `setup` (hộp dựng lại mỗi lần mở, nên không nháy danh sách rỗng) và cuối `watch(() => store.activeDate)`. `startCreate` vẫn tự chặn ngày đã qua.

Nút `‹` chỉ hiện khi ngày **có** sự kiện để quay về (`showForm && dayEvents.length > 0`); ngày trống thì đóng bằng ✕ hoặc Esc.

**Test cũ đổi có chủ đích:** U19.ev — `v-if` của nút `‹` thêm `dayEvents.length > 0`.

## KHÔNG được đổi

Lưu xong vẫn hiện danh sách của ngày (thêm tiếp hoặc sửa ngay được); xóa sự kiện cuối trong hộp thì ở lại danh sách rỗng (không bật form lên bất ngờ); bấm vào pill hoặc
"+n xem thêm"; `onCellClick` của ô đã qua.

## Nghiệm thu

Test GREEN · mọi harness PASS · Chromium (`specs/e2e/l1.mjs`): ngày trống → form + con trỏ + không `‹`; gõ tên rồi Enter là lưu; bấm lại → danh sách; ngày chỉ có tên lễ → form;
xóa hết → danh sách rỗng, đóng rồi bấm lại → form.
