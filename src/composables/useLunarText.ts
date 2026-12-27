import { useLangStore } from '@/stores/uiLang'
import { canChiYear, type LunarDate } from '@/utils/lunarCalendar'

/** L1: chữ của một ngày âm theo ngôn ngữ đang dùng — ô lịch (tooltip) và đầu hộp của ngày dùng chung. */
export function useLunarText() {
  const { t } = useLangStore()
  const params = (l: LunarDate) => ({ day: l.day, month: l.month, year: canChiYear(l.year) })
  return {
    /** "Âm lịch: 24 tháng 3 năm Đinh Mùi" */
    lunarFull: (l: LunarDate): string => t(l.leap ? 'calendar.lunar.fullLeap' : 'calendar.lunar.full', params(l)),
    /** "24/3 Đinh Mùi", tháng nhuận "1/5N Mậu Thân" — cùng một kiểu ở vi + en (nhãn đã có hình trăng). */
    lunarShort: (l: LunarDate): string => `${l.day}/${l.month}${l.leap ? t('calendar.lunar.leapMark') : ''} ${canChiYear(l.year)}`,
  }
}
