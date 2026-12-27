import type { I18nKey } from '@/i18n/en'

/**
 * L2: ngày lễ DƯƠNG lịch có sẵn trên lịch tháng, theo 'MM-DD'. Chỉ để xem: không phải sự kiện của người dùng → không sửa / xóa,
 * không quá hạn, không tính vào giới hạn mỗi ngày, không đồng bộ / sao lưu.
 * Sir (2026-12-27): KHÔNG đưa lễ âm lịch (Tết Nguyên Đán, Giỗ Tổ, Trung Thu…) vào đây.
 */
const SOLAR_HOLIDAYS: Readonly<Record<string, I18nKey>> = {
  '01-01': 'calendar.holiday.newYear',
  '02-14': 'calendar.holiday.valentine',
  '03-08': 'calendar.holiday.womensDay',
  '04-30': 'calendar.holiday.reunification',
  '05-01': 'calendar.holiday.labourDay',
  '06-01': 'calendar.holiday.childrensDay',
  '09-02': 'calendar.holiday.nationalDay',
  '10-20': 'calendar.holiday.vnWomensDay',
  '10-31': 'calendar.holiday.halloween',
  '11-20': 'calendar.holiday.teachersDay',
  '12-24': 'calendar.holiday.christmasEve',
  '12-25': 'calendar.holiday.christmas',
}

/** Khóa i18n tên ngày lễ của ngày 'YYYY-MM-DD'; null = ngày thường. */
export function solarHolidayKey(dateKey: string): I18nKey | null {
  return SOLAR_HOLIDAYS[dateKey.slice(5, 10)] ?? null
}
