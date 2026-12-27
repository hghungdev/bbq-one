# L1 — Ngày âm lịch Việt Nam trong tab Lịch (mặc định bật, tắt được trong Cài đặt)

> **Failing test:** `specs/L1-lunar-dates.test.mjs` (RED trên `cb7272b`). Bản 2.6.0.
> **Sir (2026-12-27):** "Mình muốn cải thiện thêm phần calendar có thể hiện lịch âm lên" · "nếu có lịch âm thì trong setting default luôn
> active, có thể cho user disable đi" · "Không note theo lịch âm … lịch âm mục đích chỉ hiển thị trên calendar để user họ quan sát".

**Ngày âm chỉ để xem.** Writer từng làm thêm "lặp lại theo ngày âm" (giỗ, rằm); Sir xem ảnh và bỏ → không có trong bản này, L1.18 chặn quay lại.

## Vì sao tự làm bảng, không dùng thứ có sẵn

| Cách | Kết quả thử (2026-12-27) |
|---|---|
| `Intl` với `ca-chinese` | **Sai**: là lịch Trung Quốc (+8) và ICU còn lệch — Chromium 161 báo mùng 1 Tết 2027 = 07/02 (đúng: 06/02/2027) |
| Chép mã JS của Hồ Ngọc Đức | Không xác nhận được điều khoản sử dụng (trang gốc 404) trong khi repo công khai + có trên Store → **không chép** |
| Gọi API lịch âm | Phá cam kết "không gọi mạng khi chưa đăng nhập" |
| **Bảng tính sẵn 1970–2070** (chọn) | 606 ký tự; tra bảng, không số thực; test tính lại độc lập từng ngày từ công thức thiên văn |

Bảng do Writer tính từ công thức công bố (Meeus: sóc ch. 49; Mặt Trời ch. 25), rồi tính lại bằng VSOP87 rút gọn (khớp ví dụ của NREL SPA) →
hai lần ra **cùng một bảng**. Ca sát nút nhất: trung khí 22/10/2052 lúc 23:55 và sóc 08/05/2054 lúc 00:00 (giờ VN) — vẫn cùng kết quả.
Ngoài 1970–2070 thì không hiện ngày âm.

## Sửa

### A. Mới: `src/utils/lunarCalendar.ts` — thuần

```ts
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
```

Mới `src/composables/useLunarText.ts`: chữ của ngày âm theo ngôn ngữ, dùng chung cho ô lịch và đầu hộp.

### B. `src/constants/storage.ts` + mới `src/stores/calendarPrefs.ts`

Khóa `BBQ_LUNAR_CALENDAR_KEY = 'bbqone_lunar_calendar'`. Theo từng máy như giao diện sáng / tối; không đồng bộ, không vào file sao lưu.

```ts
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { BBQ_LUNAR_CALENDAR_KEY } from '@/constants/storage'

/** L1: chỉ `false` đã lưu mới là tắt — chưa có gì / giá trị lạ → bật (Sir: mặc định luôn bật). */
export function parseLunarEnabled(raw: unknown): boolean {
  return raw !== false
}

/** Tùy chọn hiển thị của tab Lịch — theo từng máy (`chrome.storage.local`), không đồng bộ. */
export const useCalendarPrefsStore = defineStore('calendarPrefs', () => {
  const lunarEnabled = ref(true)
  /** Chưa đọc xong kho thì chưa vẽ ngày âm — người đã tắt không thấy số âm nháy lên lúc mở. */
  const ready = ref(false)
  const showLunar = computed(() => ready.value && lunarEnabled.value)
  let listening = false

  async function init(): Promise<void> {
    try {
      const r = await chrome.storage.local.get(BBQ_LUNAR_CALENDAR_KEY)
      lunarEnabled.value = parseLunarEnabled(r[BBQ_LUNAR_CALENDAR_KEY])
    } catch {
      // Không đọc được kho → giữ mặc định (bật).
    }
    ready.value = true
    if (listening) return
    listening = true
    // Đổi ở trang BBQOne khác (popup ↔ tab) → trang này theo ngay.
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(BBQ_LUNAR_CALENDAR_KEY in changes)) return
      lunarEnabled.value = parseLunarEnabled(changes[BBQ_LUNAR_CALENDAR_KEY]?.newValue)
    })
  }

  async function setLunarEnabled(next: boolean): Promise<void> {
    lunarEnabled.value = next
    try {
      await chrome.storage.local.set({ [BBQ_LUNAR_CALENDAR_KEY]: next })
    } catch (e) {
      console.error(e)
    }
  }

  return { lunarEnabled, showLunar, init, setLunarEnabled }
})
```

`src/pages/App.vue`: `await calendarPrefs.init()` ngay sau `await langStore.loadLang()` (trước `dataReady`).

### C. Cài đặt › **Lịch** — mục đầu tiên, mở sẵn

- Mới `src/components/ui/ToggleSwitch.vue`: công tắc `role="switch"` dùng chung, cùng dáng công tắc của mục Sao lưu.
- Mới `src/components/layout/CalendarSettingsSection.vue`: chữ + chú thích + `ToggleSwitch`; đổi là áp ngay.
- `SettingsModal.vue`: `<CalendarSettingsSection />` đứng trước `<OmniboxSettingsSection />`.

Mục Sao lưu **giữ** công tắc riêng của nó (`.backup__switch` đang được B1.25 và `specs/e2e/y3.mjs` kiểm) — gộp về `ToggleSwitch` là việc khác.

### D. `CalendarCell.vue` — ngày âm ở góc phải, cùng hàng với ngày dương

```html
    <div class="cal-cell__head">
      <div class="cal-cell__day">{{ date.getDate() }}</div>
      <span v-if="lunar" class="cal-cell__lunar" :class="{ 'cal-cell__lunar--key': isLunarKeyDay(lunar) }" role="img"
        :aria-label="lunarTitle" :title="lunarTitle">{{ lunarLabel }}</span>
    </div>
```

- Mùng 1 ghi kèm tháng: `1/12`; tháng nhuận thêm dấu: `1/6N` (en `1/6L`). Ngày khác chỉ số ngày. Mùng 1 + rằm tô `--accent`, đậm; nền
  tối dùng `--color-primary-on-dark` (`--accent` chỉ đạt tương phản 3,99 khi hôm nay trúng mùng 1).
- Ngày dương 11 → 12 px, đậm 600; ngày âm 10 px: bản dựng thử đầu hai số bằng nhau, dễ đọc nhầm.
- Hàng căn giữa để ngày âm thẳng với vòng tròn hôm nay (cao 22 px).
- Rê chuột / trình đọc màn hình: "Âm lịch: 19 tháng 11 năm Bính Ngọ".

### E. `CalendarEventModal.vue` — ngày âm + can chi cạnh ngày ở đầu hộp

"**Thứ Sáu, 30 tháng 4, 2027** `☾ 24/3 Đinh Mùi`" — nhãn bo tròn, nền xanh nhạt, icon `moon` mới trong `icons.ts`; tắt trong Cài đặt thì chỉ còn ngày dương.
Nội dung **giống nhau ở vi và en** (tháng nhuận `1/5N` / `1/5L`): bản đầu ghi "24/3 Đinh Mùi" / "lunar 24, month 3", Sir thấy hai ngôn ngữ chỏi nhau và lẫn với
ngày dương. `aria-label` + tooltip vẫn đọc đủ theo ngôn ngữ đang dùng.
(Sir: "Text ngày chiến thắng thì đổi thành ngày âm lịch bính ngọ như lúc này sẽ hay hơn".)

### F. i18n + `DESIGN.md`

| Khóa | en | vi |
|---|---|---|
| `settings.calendar.title` | Calendar | Lịch |
| `settings.calendar.lunar` | Show Vietnamese lunar dates | Hiện ngày âm lịch |
| `settings.calendar.lunarDesc` | Small number at the top right of each day. The 1st and 15th lunar days are highlighted. | Số nhỏ ở góc phải mỗi ngày. Mùng 1 và rằm được tô nổi. |
| `calendar.lunar.leapMark` | L | N |
| `calendar.lunar.full` | Vietnamese lunar date: day {day} of month {month}, {year} year | Âm lịch: {day} tháng {month} năm {year} |
| `calendar.lunar.fullLeap` | Vietnamese lunar date: day {day} of leap month {month}, {year} year | Âm lịch: {day} tháng {month} nhuận năm {year} |

`DESIGN.md`: dòng "Settings sections (current)" thêm Calendar ở đầu; bảng Calendar thêm dòng ngày âm.

Tiếng Anh viết "day 3 of month 12", không viết "3/12" (người dùng Mỹ đọc thành March 12).

## KHÔNG được đổi

Chiều cao hàng lưới (`minmax(112px, auto)`); số pill trong ô; vòng tròn hôm nay (U11 B3); thứ tự
`<OmniboxSettingsSection />` › `<ShortcutsSettingsSection />` (X1.5); manifest, quyền, CSP; bảng Supabase; định dạng file sao lưu.

## Không làm trong spec này

Lặp theo âm lịch (Sir bỏ); tên lễ âm lịch (Sir: không hiện); giờ hoàng đạo, tiết khí; README "What changed", mô tả Store, tăng phiên bản (spec phát hành 2.6.0).

## Test

| Ca | Kiểm |
|---|---|
| L1.1 | `toLunar` của **từng ngày** 1970–2070 (36.884 ngày) = phép tính thiên văn độc lập trong file test |
| L1.2 | Mốc công bố: Tết 1985 / 2007 / 2030 / 2053 (khác Trung Quốc), 2027; tháng nhuận 21/03–19/04/1985, 6N/2025, 11N/2033 |
| L1.3 – L1.6 | Ngoài bảng / ngày hỏng → null; 6 múi giờ máy; can chi; hàm thuần |
| L1.7 – L1.9 | Store thật: mặc định bật, chỉ `false` là tắt, chưa đọc kho thì chưa vẽ; đổi ở trang khác theo ngay; kho hỏng không ném lỗi |
| L1.10 – L1.14 | Ô lịch, cỡ chữ, hộp của ngày, Cài đặt, thứ tự khởi động |
| L1.15 – L1.17 | i18n đủ khóa + tham số; DESIGN; không thêm quyền |
| L1.18 | Form, lặp lại, kho, dữ liệu sự kiện không dính tới âm lịch |

## Nghiệm thu

Test GREEN · mọi harness PASS · `vue-tsc` sạch · build OK · `npm audit` 0. Chromium 800 × 600 (`specs/e2e/l1.mjs`), vi / en × sáng / tối: không ô nào
bị tràn, chiều cao hàng như 2.5.0; tắt → hết ngày âm ngay, mở lại vẫn tắt; hai trang cùng mở theo nhau; tương phản chữ ≥ 4,5.
