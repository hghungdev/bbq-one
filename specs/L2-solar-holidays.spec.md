# L2 — Ngày lễ dương lịch có sẵn trên lịch tháng (chỉ để xem)

> **Failing test:** `specs/L2-solar-holidays.test.mjs` (RED trên `cb7272b`). Bản 2.5.1, cùng `L1-lunar-dates`.
> **Sir (2026-12-27):** "event truyền thống lịch âm của VN không hiện lên trên calendar này (vd: Giỗ tổ hùng vương mùng 10 tháng 3 âm lịch…)" ·
> "Nếu hiện event hệ thống thì hiện event của lịch dương thôi. Ví dụ 24/12 Merry Christmas. Những lịch này là mặc định không được xóa và
> không cần OverTime" · "Sự kiện lịch dương của **thế giới**, không phải sự kiện lịch dương của VN. Vì app này là làm cho Global".

## Quyết định

| Ý của Sir | Cách làm |
|---|---|
| Không hiện lễ âm lịch | Danh sách chỉ khóa theo `MM-DD` dương lịch; L2.2 quét Tết, Giỗ Tổ, Phật Đản, Đoan Ngọ, Vu Lan, Trung Thu, Ông Táo 2026–2035 |
| Không xóa được | Ngày lễ **không phải** sự kiện: không có ô tick, ✎, 🗑 |
| Không "OverTime" (quá hạn) | Không vào kho sự kiện → không quá hạn, không vào chip "Lịch sắp tới", không tính vào 6 sự kiện / ngày, không đồng bộ, không vào file sao lưu và link Google Calendar |

## Danh sách — chỉ ngày cố định, nhiều nước cùng biết

| Ngày | vi | en |
|---|---|---|
| 01/01 | Tết Dương lịch | New Year's Day |
| 14/02 | Valentine | Valentine's Day |
| 08/03 | Quốc tế Phụ nữ | Women's Day |
| 01/05 | Quốc tế Lao động | Workers' Day |
| 01/06 | Quốc tế Thiếu nhi | Children's Day |
| 31/10 | Halloween | Halloween |
| 24/12 | Merry Christmas | Merry Christmas |
| 25/12 | Giáng sinh | Christmas Day |

Không dùng "Labor Day" cho 01/05: ở Mỹ đó là ngày của tháng Chín. Bản đầu có thêm 30/4, 2/9, 20/10, 20/11 — Sir bỏ.

Tên phải vừa một dòng trong ô 103 px (`specs/e2e/l1.mjs` đo từng tên).

## Sửa

### A. Mới: `src/utils/solarHolidays.ts`

```ts
import type { I18nKey } from '@/i18n/en'

/**
 * L2: ngày lễ DƯƠNG lịch CỦA THẾ GIỚI có sẵn trên lịch tháng, theo 'MM-DD'. Chỉ để xem: không phải sự kiện của người dùng → không sửa / xóa,
 * không quá hạn, không tính vào giới hạn mỗi ngày, không đồng bộ / sao lưu.
 * Sir (2026-12-27): app làm cho toàn cầu → KHÔNG đưa ngày lễ riêng của một nước (30/4, 2/9, 20/10, 20/11…) và lễ âm lịch
 * (Tết Nguyên Đán, Giỗ Tổ, Trung Thu…) vào đây.
 */
const SOLAR_HOLIDAYS: Readonly<Record<string, I18nKey>> = {
  '01-01': 'calendar.holiday.newYear',
  '02-14': 'calendar.holiday.valentine',
  '03-08': 'calendar.holiday.womensDay',
  '05-01': 'calendar.holiday.workersDay',
  '06-01': 'calendar.holiday.childrensDay',
  '10-31': 'calendar.holiday.halloween',
  '12-24': 'calendar.holiday.christmasEve',
  '12-25': 'calendar.holiday.christmas',
}

/** Khóa i18n tên ngày lễ của ngày 'YYYY-MM-DD'; null = ngày thường. */
export function solarHolidayKey(dateKey: string): I18nKey | null {
  return SOLAR_HOLIDAYS[dateKey.slice(5, 10)] ?? null
}
```

### B. `CalendarCell.vue`

Dòng `<p v-if="holiday" class="cal-cell__holiday" :title="holiday">` giữa hàng ngày và danh sách: chữ trơn, không khung, không vạch màu → không lẫn với sự
kiện của người dùng. Ngày lễ có hơn 2 sự kiện thì vẽ 1 pill + "+n xem thêm" (ngày thường vẫn 2) để hàng không cao thêm.

Hộp của ngày **không** nhắc lại tên lễ (đã có trên ô; Sir chọn chỗ đó cho ngày âm).

## KHÔNG được đổi

`CALENDAR_CELL_EVENT_LIMIT` = 2, `CALENDAR_MAX_EVENTS_PER_DAY` = 6; kho, đồng bộ, quá hạn, chip lịch; bảng Supabase; quyền.

## Test

| Ca | Kiểm |
|---|---|
| L2.1 | Đúng 8 ngày, cùng ngày mỗi năm, đủ tên en + vi |
| L2.2, L2.3, L2.8 | Không lễ âm lịch, không lễ riêng của Việt Nam; khóa hỏng → null |
| L2.4 | Chỉ ô lịch dùng tới (quét cả `src/`) |
| L2.5 – L2.6 | Dòng chữ không bấm được riêng; số pill ngày lễ |

## Nghiệm thu

Test GREEN · mọi harness PASS · Chromium (`specs/e2e/l1.mjs`): 8 tên không bị cắt ở cả hai ngôn ngữ; 24/12 có 3 việc quá hạn thì chip vẫn ghi 3; kho
không có thêm sự kiện nào.
