/**
 * L1: lịch âm Việt Nam (giờ +7) cho các năm âm 1970–2070 — bảng tính sẵn, thuần, không gọi mạng.
 *
 * KHÔNG thay bằng `Intl` (`ca-chinese`): đó là lịch Trung Quốc (giờ +8) và bản trong Chrome còn lệch — báo mùng 1 Tết 2027
 * là 07/02 (đúng là 06/02). Bảng tính từ công thức thiên văn; `specs/L1-lunar-dates.test.mjs` tính lại độc lập từng tháng.
 */
const FIRST_YEAR = 1970
/** Mỗi năm 6 chữ số hex: (mùng 1 Tết − 20/01) << 17 | tháng nhuận << 13 | bit i = 1 → tháng thứ i trong năm có 30 ngày. */
const TABLE =
  '220b690eb752340b521c0b25069a4b2c0a4d1714ab3a02ad2405ad10cb6a360da9200d920a9d25300d251a0a550254ad2804b6' +
  '12e5b53806d5220ec90ebe92340e921e0d26066a562a0a571715563c056a240b5510b6c936074920069308952b2e052b180a5b' +
  '04555a28056a12eb65380ba5240d490cba95320a951c052d068aad2a0ab51735aa3c05d2260da510dd4a360e4a200c960a992e' +
  '2e0556180ab50455b22a06d212cea538072522064b0cac973004ab1a055b066ada2c0b6a1777523c0b92260b2510da4b340a4d' +
  '1e04ad08a95b2e05ad180baa045b522a0d9214fd25380d25220a550cb4ad3204b61a06b5066daa2c0eca190e923a0e93260d26' +
  '10ca56340a5b1e055a088ad52e0b551a074a026e93280a9312f52b38052b200a9b0cb55a32056a1c0b6506974a2c0d4a'

export interface LunarDate {
  day: number
  month: number
  year: number
  /** Tháng nhuận (tháng lặp lại, đứng ngay sau tháng thường cùng số). */
  leap: boolean
}

interface LunarMonth {
  /** Số ngày từ 1970-01-01 của mùng 1. */
  start: number
  /** 29 (tháng thiếu) hoặc 30 (tháng đủ). */
  size: number
  month: number
  year: number
  leap: boolean
}

const DAY_MS = 86_400_000

/** Số ngày từ 1970-01-01 theo ngày trên lịch — không dính múi giờ / giờ mùa hè của máy. */
function dayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS
}

function buildMonths(): LunarMonth[] {
  const out: LunarMonth[] = []
  for (let i = 0; i * 6 < TABLE.length; i++) {
    const packed = parseInt(TABLE.slice(i * 6, i * 6 + 6), 16)
    const year = FIRST_YEAR + i
    const leapMonth = (packed >> 13) & 15
    let start = Date.UTC(year, 0, 20 + (packed >> 17)) / DAY_MS
    for (let k = 0; k < (leapMonth ? 13 : 12); k++) {
      const size = 29 + ((packed >> k) & 1)
      const afterLeap = leapMonth > 0 && k >= leapMonth
      out.push({ start, size, month: afterLeap ? k : k + 1, year, leap: afterLeap && k === leapMonth })
      start += size
    }
  }
  return out
}

const MONTHS = buildMonths()

/** Vị trí tháng âm chứa ngày `n` trong MONTHS; -1 = ngoài bảng (hoặc ngày hỏng). */
function monthIndexAt(n: number): number {
  const last = MONTHS[MONTHS.length - 1]
  if (!(n >= MONTHS[0].start && n < last.start + last.size)) return -1
  let lo = 0
  let hi = MONTHS.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (MONTHS[mid].start <= n) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Ngày âm của một ngày dương (ngày theo giờ máy, như cả tab Lịch); null = ngoài 1970–2070. */
export function toLunar(date: Date): LunarDate | null {
  const n = dayNumber(date)
  const at = monthIndexAt(n)
  if (at < 0) return null
  const { start, month, year, leap } = MONTHS[at]
  return { day: n - start + 1, month, year, leap }
}

const CAN = ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý']
const CHI = ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi']

/** Tên can chi của năm âm: 2026 → "Bính Ngọ". */
export function canChiYear(year: number): string {
  return `${CAN[(year + 6) % 10]} ${CHI[(year + 8) % 12]}`
}

/** Mùng 1 và rằm — ô lịch tô nổi. */
export function isLunarKeyDay(l: LunarDate): boolean {
  return l.day === 1 || l.day === 15
}
