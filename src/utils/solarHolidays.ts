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
