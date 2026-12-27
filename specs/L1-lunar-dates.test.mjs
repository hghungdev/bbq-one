/**
 * FAILING TEST — L1: ngày âm lịch Việt Nam trong tab Lịch (mặc định bật, tắt được trong Cài đặt).
 *
 * Chạy:   node specs/L1-lunar-dates.test.mjs
 * GREEN sau khi áp specs/L1-lunar-dates.spec.md.
 *
 * Bảng trong `src/utils/lunarCalendar.ts` được đối chiếu với phép tính thiên văn ĐỘC LẬP ngay trong file này (Meeus,
 * "Astronomical Algorithms": sóc — ch. 49, kinh độ Mặt Trời — ch. 25; ΔT Espenak–Meeus), không chép lại bảng.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(path.join(ROOT, 'package.json'))
const ts = require('typescript')

const failures = []
function check(name, ok, detail) {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(`${name}: ${detail}`)
}
const read = (...p) => {
  try {
    return fs.readFileSync(path.join(ROOT, ...p), 'utf8')
  } catch {
    return ''
  }
}
function load(rel, mocks = {}) {
  const src = read(...rel.split('/'))
  if (!src) throw new Error(`chưa có ${rel}`)
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  const req = (s) => {
    if (s in mocks) return mocks[s]
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
  return mod.exports
}

// ── Thiên văn độc lập: JD (UT) của sóc thứ k (k = 0 ↔ 06/01/2000), kinh độ biểu kiến của Mặt Trời ──────────────────────
const R = Math.PI / 180
const TZ = 7 / 24
const DAY0 = 2440588 // số ngày Julius của 1970-01-01
/** Số ngày từ 1970-01-01 theo lịch Việt Nam (+7) của một thời điểm JD. */
const vnDay = (jd) => Math.floor(jd + 0.5 + TZ) - DAY0
function deltaT(y) {
  if (y >= 2050) return -20 + 32 * ((y - 1820) / 100) ** 2 - 0.5628 * (2150 - y)
  if (y >= 2005) return 62.92 + 0.32217 * (y - 2000) + 0.005589 * (y - 2000) ** 2
  if (y >= 1986) return 63.86 + 0.3345 * (y - 2000) - 0.060374 * (y - 2000) ** 2 + 0.0017275 * (y - 2000) ** 3
  return 45.45 + 1.067 * (y - 1975) - (y - 1975) ** 2 / 260 - (y - 1975) ** 3 / 718
}
function newMoon(k) {
  const T = k / 1236.85
  const E = 1 - 0.002516 * T - 0.0000074 * T * T
  const M = (2.5534 + 29.1053567 * k - 0.0000014 * T * T) * R
  const P = (201.5643 + 385.81693528 * k + 0.0107582 * T * T + 0.00001238 * T ** 3) * R
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T - 0.00000227 * T ** 3) * R
  const O = (124.7746 - 1.56375588 * k + 0.0020672 * T * T) * R
  const s = Math.sin
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T ** 3
  jde += -0.4072 * s(P) + 0.17241 * E * s(M) + 0.01608 * s(2 * P) + 0.01039 * s(2 * F) + 0.00739 * E * s(P - M) -
    0.00514 * E * s(P + M) + 0.00208 * E * E * s(2 * M) - 0.00111 * s(P - 2 * F) - 0.00057 * s(P + 2 * F) +
    0.00056 * E * s(2 * P + M) - 0.00042 * s(3 * P) + 0.00042 * E * s(M + 2 * F) + 0.00038 * E * s(M - 2 * F) -
    0.00024 * E * s(2 * P - M) - 0.00017 * s(O) - 0.00007 * s(P + 2 * M) + 0.00004 * s(2 * P - 2 * F) + 0.00004 * s(3 * M) +
    0.00003 * s(P + M - 2 * F) + 0.00003 * s(2 * P + 2 * F) - 0.00003 * s(P + M + 2 * F) + 0.00003 * s(P - M + 2 * F) -
    0.00002 * s(P - M - 2 * F) - 0.00002 * s(3 * P + M) + 0.00002 * s(4 * P)
  const planets = [[299.77, 0.107408, 325], [251.88, 0.016321, 165], [251.83, 26.651886, 164], [349.42, 36.412478, 126],
    [84.66, 18.206239, 110], [141.74, 53.303771, 62], [207.14, 2.453732, 60], [154.84, 7.30686, 56], [34.52, 27.261239, 47],
    [207.19, 0.121824, 42], [291.34, 1.844379, 40], [161.72, 24.198154, 37], [239.56, 25.513099, 35], [331.55, 3.592518, 23]]
  for (const [a, b, c] of planets) jde += c * 1e-6 * s((a + b * k) * R)
  return jde - deltaT(2000 + T * 100) / 86400
}
function sunLongitude(jd) {
  const T = (jd + 70 / 86400 - 2451545) / 36525
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * R
  const C = (1.914602 - 0.004817 * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M)
  const L = 280.46646 + 36000.76983 * T + 0.0003032 * T * T + C - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * T) * R)
  return ((L % 360) + 360) % 360
}
/** Thời điểm Mặt Trời tới kinh độ `deg`, tìm quanh `jd`. */
function sunAt(deg, jd) {
  let t = jd
  for (let i = 0; i < 20; i++) t += ((((deg - sunLongitude(t) + 540) % 360) - 180) * 365.2422) / 360
  return t
}
/** Quy tắc: tháng chứa Đông chí = tháng 11; giữa hai tháng 11 có 13 tháng → tháng đầu tiên không có trung khí là tháng nhuận. */
function astronomicalMonths(fromYear, toYear) {
  const starts = []
  for (let k = -400; k < 900; k++) starts.push(vnDay(newMoon(k)))
  const month11At = (y) => {
    const solstice = vnDay(sunAt(270, DAY0 + Date.UTC(y, 11, 21) / 864e5))
    return starts.findIndex((d) => d > solstice) - 1
  }
  const hasTerm = (i) => {
    const mid = DAY0 + (starts[i] + starts[i + 1]) / 2
    const d = vnDay(sunAt((Math.round(sunLongitude(mid) / 30) * 30) % 360, mid))
    return d >= starts[i] && d < starts[i + 1]
  }
  const out = []
  for (let y = fromYear; y <= toYear + 1; y++) {
    const a = month11At(y - 1)
    const b = month11At(y)
    let leapAt = -1
    if (b - a === 13) for (let i = a + 1; i < b && leapAt < 0; i++) if (!hasTerm(i)) leapAt = i
    let n = 11
    for (let i = a; i < b; i++) {
      if (i > a && i !== leapAt) n++
      out.push({ start: starts[i], end: starts[i + 1], month: ((n - 1) % 12) + 1, leap: i === leapAt, year: n >= 13 ? y : y - 1 })
    }
  }
  return out.filter((m) => m.year >= fromYear && m.year <= toYear)
}

const pad = (n) => String(n).padStart(2, '0')
const isoOf = (n) => new Date(n * 864e5).toISOString().slice(0, 10)
const local = (n) => {
  const u = new Date(n * 864e5)
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate())
}
const show = (l) => (l ? `${l.day}/${l.month}${l.leap ? 'N' : ''}/${l.year}` : 'null')

console.log('L1 — utils/lunarCalendar.ts (CODE THẬT)')
let C = null
try {
  C = load('src/utils/lunarCalendar.ts')
} catch (e) {
  check('L1.0 src/utils/lunarCalendar.ts có và nạp được', false, e.message)
}
if (C) {
  const truth = astronomicalMonths(1970, 2070)
  let days = 0
  const wrong = []
  for (const m of truth) {
    for (let n = m.start; n < m.end; n++) {
      days++
      const got = show(C.toLunar(local(n)))
      const want = show({ day: n - m.start + 1, month: m.month, leap: m.leap, year: m.year })
      if (got !== want) wrong.push(`${isoOf(n)}: ${got} ≠ ${want}`)
    }
  }
  check(`L1.1 từng ngày của 1970–2070 khớp phép tính thiên văn độc lập (${days} ngày, ${truth.length} tháng, ${truth.filter((m) => m.leap).length} tháng nhuận)`,
    days > 36800 && truth.length === 1249 && wrong.length === 0, `${wrong.length} ngày sai: ${wrong.slice(0, 5).join(' | ')}`)

  // Mốc công bố (trang quy tắc lịch của Hồ Ngọc Đức + Wikipedia): Tết VN ≠ Tết TQ ở 1985, 2007, 2030, 2053; nhuận 21/03–19/04/1985.
  const at = (s) => show(C.toLunar(new Date(...s.split('-').map((x, i) => (i === 1 ? +x - 1 : +x)))))
  const facts = {
    '1985-01-21': '1/1/1985', '2007-02-17': '1/1/2007', '2024-02-10': '1/1/2024', '2025-01-29': '1/1/2025', '2026-02-17': '1/1/2026',
    '2027-02-05': '29/12/2026', '2027-02-06': '1/1/2027', '2030-02-02': '1/1/2030', '2053-02-18': '1/1/2053',
    '1985-03-20': '29/2/1985', '1985-03-21': '1/2N/1985', '1985-04-19': '30/2N/1985', '1985-04-20': '1/3/1985',
    '2025-07-25': '1/6N/2025', '2026-12-27': '19/11/2026', '2033-12-22': '1/11N/2033',
  }
  const badFacts = Object.entries(facts).filter(([d, l]) => at(d) !== l).map(([d, l]) => `${d}: ${at(d)} ≠ ${l}`)
  check('L1.2 mốc đã công bố: Tết 1985 / 2007 / 2027 / 2030 / 2053, tháng nhuận 1985, 2025, 2033', badFacts.length === 0, badFacts.join(' | '))

  const outside = [new Date(1970, 1, 5), new Date(1900, 0, 1), new Date(2071, 5, 1), new Date(NaN)].map((d) => C.toLunar(d))
  const edges = [show(C.toLunar(new Date(1970, 1, 6))), C.toLunar(local(truth.at(-1).end - 1))?.year, C.toLunar(local(truth.at(-1).end))]
  check('L1.3 ngoài bảng / ngày hỏng → null; hai đầu bảng đúng', outside.every((x) => x === null) && edges[0] === '1/1/1970' && edges[1] === 2070 && edges[2] === null,
    JSON.stringify({ outside, edges }))

  const oldTz = process.env.TZ
  const tzBad = []
  for (const tz of ['Asia/Ho_Chi_Minh', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Niue', 'America/Sao_Paulo', 'Asia/Beirut']) {
    process.env.TZ = tz
    for (const [d, l] of Object.entries(facts)) if (at(d) !== l) tzBad.push(`${tz} ${d}`)
    // 23:59 cùng ngày vẫn là ngày đó
    if (show(C.toLunar(new Date(2027, 1, 6, 23, 59, 59))) !== '1/1/2027') tzBad.push(`${tz} 23:59`)
  }
  if (oldTz === undefined) delete process.env.TZ
  else process.env.TZ = oldTz
  check('L1.4 không phụ thuộc múi giờ / giờ mùa hè của máy (6 múi giờ)', tzBad.length === 0, tzBad.join(' | '))

  const cc = { 1984: 'Giáp Tý', 2024: 'Giáp Thìn', 2025: 'Ất Tỵ', 2026: 'Bính Ngọ', 2027: 'Đinh Mùi', 2030: 'Canh Tuất' }
  const ccBad = Object.entries(cc).filter(([y, n]) => C.canChiYear?.(+y) !== n).map(([y, n]) => `${y}: ${C.canChiYear?.(+y)} ≠ ${n}`)
  check('L1.5 can chi của năm; mùng 1 + rằm là ngày tô nổi', ccBad.length === 0 && [1, 2, 14, 15, 16, 30].map((day) => +C.isLunarKeyDay({ day })).join('') === '100100', ccBad.join(' | ') || 'isLunarKeyDay sai')

  const src = read('src', 'utils', 'lunarCalendar.ts')
  check('L1.6 thuần: không Intl / toLocale / fetch / chrome / import trong lunarCalendar.ts',
    !/\bnew Intl\b|Intl\.|toLocale|fetch\(|chrome\.|^import /m.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'có gọi thứ không thuần')
}

console.log('\nL1 — stores/calendarPrefs.ts (CODE THẬT)')
try {
  const pinia = require('pinia')
  const vue = require('vue')
  const K = load('src/constants/storage.ts')
  const KEY = K.BBQ_LUNAR_CALENDAR_KEY
  const disk = new Map()
  const listeners = []
  let broken = false
  globalThis.chrome = {
    storage: {
      local: {
        get: async (k) => {
          if (broken) throw new Error('hỏng')
          return disk.has(k) ? { [k]: disk.get(k) } : {}
        },
        set: async (o) => {
          if (broken) throw new Error('hỏng')
          for (const [k, v] of Object.entries(o)) disk.set(k, v)
        },
      },
      onChanged: { addListener: (fn) => listeners.push(fn) },
    },
  }
  const mk = () => {
    pinia.setActivePinia(pinia.createPinia())
    return load('src/stores/calendarPrefs.ts', { pinia, vue, '@/constants/storage': K }).useCalendarPrefsStore()
  }
  let s = mk()
  const beforeInit = s.showLunar
  await s.init()
  const fresh = s.showLunar
  await s.setLunarEnabled(false)
  const off = [s.showLunar, disk.get(KEY)]
  s = mk()
  await s.init()
  const offAgain = s.showLunar
  const odd = []
  for (const v of [undefined, null, 0, '', 'false', {}]) {
    disk.set(KEY, v)
    s = mk()
    await s.init()
    odd.push(s.showLunar)
  }
  check('L1.7 mặc định BẬT (kho trống / giá trị lạ), chỉ `false` là tắt và giữ qua lần mở sau; chưa đọc kho thì chưa vẽ',
    KEY === 'bbqone_lunar_calendar' && beforeInit === false && fresh === true && off[0] === false && off[1] === false && offAgain === false && odd.every((x) => x === true),
    JSON.stringify({ KEY, beforeInit, fresh, off, offAgain, odd }))

  listeners.length = 0
  disk.clear()
  s = mk()
  await s.init()
  await s.init()
  const nListeners = listeners.length
  const fire = (ch, area = 'local') => listeners.forEach((fn) => fn(ch, area))
  fire({ [KEY]: { newValue: false } })
  const synced = s.showLunar
  fire({ khac: { newValue: 1 } })
  fire({ [KEY]: { newValue: true } }, 'sync')
  const ignored = s.showLunar
  fire({ [KEY]: { oldValue: false } })
  const removed = s.showLunar
  check('L1.8 đổi ở trang khác → theo ngay; bỏ qua khóa / vùng khác; khóa bị xóa → bật; init hai lần chỉ một listener',
    nListeners === 1 && synced === false && ignored === false && removed === true, JSON.stringify({ nListeners, synced, ignored, removed }))

  broken = true
  const realError = console.error
  let logged = 0
  console.error = () => { logged++ }
  s = mk()
  let threw = ''
  try {
    await s.init()
    await s.setLunarEnabled(false)
  } catch (e) {
    threw = e.message
  }
  console.error = realError
  check('L1.9 kho hỏng: init không ném lỗi (vẫn bật); đổi công tắc vẫn áp trong phiên', threw === '' && s.showLunar === false && logged === 1, JSON.stringify({ threw, show: s.showLunar, logged }))
} catch (e) {
  check('L1.7 store calendarPrefs chạy thật', false, e.message)
}

console.log('\nL1 — giao diện')
const tplOf = (sfc) => sfc.slice(sfc.indexOf('<template>'), sfc.lastIndexOf('</template>'))
const cell = read('src', 'components', 'calendar', 'CalendarCell.vue')
const cellTpl = tplOf(cell)
const lunarEl = (/<span\s[^>]*class="cal-cell__lunar"[\s\S]*?<\/span>/.exec(cellTpl) ?? [''])[0]
const rule = (sel) => (new RegExp(`\\n${sel.replace(/[.\\-]/g, '\\$&')} \\{([^}]*)\\}`).exec(cell) ?? ['', ''])[1]
check('L1.10 ô lịch: ngày âm cùng hàng với ngày dương, có v-if, nhãn đọc màn hình + tooltip; mùng 1 / rằm có lớp riêng; mùng 1 kèm tháng + dấu nhuận',
  /prefs\.showLunar \? toLunar\(props\.date\) : null/.test(cell) && /v-if="lunar"/.test(lunarEl) && /role="img"/.test(lunarEl) && /:aria-label="lunarTitle"/.test(lunarEl) &&
    /:title="lunarTitle"/.test(lunarEl) && /'cal-cell__lunar--key': isLunarKeyDay\(lunar\)/.test(lunarEl) && /calendar\.lunar\.leapMark/.test(cell) &&
    /class="cal-cell__head">\s*<div class="cal-cell__day">[\s\S]*?class="cal-cell__lunar"/.test(cellTpl) && /justify-content:\s*space-between/.test(rule('.cal-cell__head')),
  lunarEl ? 'thiếu một phần' : 'chưa có .cal-cell__lunar')
const px = (css) => parseFloat((/font-size:\s*([\d.]+)px/.exec(css) ?? [0, 0])[1])
check('L1.11 ngày dương to hơn + đậm hơn ngày âm; màu theo token (không mã màu cứng)',
  px(rule('.cal-cell__day')) >= px(rule('.cal-cell__lunar')) + 2 && /font-weight:\s*600/.test(rule('.cal-cell__day')) && /color:\s*var\(--text-muted\)/.test(rule('.cal-cell__lunar')) &&
    /color:\s*var\(--accent\)/.test(rule('.cal-cell__lunar--key')) && /html\[data-theme='dark'\] \.cal-cell__lunar--key \{\s*color:\s*var\(--color-primary-on-dark\)/.test(cell) && !/cal-cell__lunar[^}]*(#[0-9a-f]{3,6}|opacity)/i.test(cell),
  `dương ${px(rule('.cal-cell__day'))} px · âm ${px(rule('.cal-cell__lunar'))} px`)
// Sir (2026-12-27): "lịch âm mục đích chỉ hiển thị trên calendar để user quan sát, không dành cho note"; ngày âm + can chi đứng cạnh ngày ở đầu hộp.
const modalSrc = read('src', 'components', 'calendar', 'CalendarEventModal.vue')
const modalHead = (/<h2 [^>]*class="cal-modal__title">[\s\S]*?<\/h2>/.exec(modalSrc) ?? [''])[0]
check('L1.12 đầu hộp của ngày: nhãn trăng khuyết "24/3 Đinh Mùi" cạnh ngày dương — cùng kiểu ở vi + en, màu riêng, ẩn khi tắt, đọc đủ bằng aria-label + tooltip',
  /<span v-if="lunar" class="cal-modal__lunar" role="img" :aria-label="lunarFull\(lunar\)" :title="lunarFull\(lunar\)">\s*<AppIcon name="moon" :size="11" \/>\{\{ lunarShort\(lunar\) \}\}\s*<\/span>/.test(modalHead) &&
    /\n\.cal-modal__lunar \{[^}]*background: var\(--surface-accent-muted\)/.test(modalSrc) && !/calendar\.lunar\.short/.test(read('src', 'i18n', 'en.ts') + read('src', 'i18n', 'vi.ts')) && /prefs\.showLunar && activeDateKey\.value \? toLunar\(/.test(modalSrc), modalHead || 'chưa có')
const formSrc = modalSrc.slice(modalSrc.indexOf('<form v-else'), modalSrc.indexOf('</form>'))
check('L1.18 âm lịch chỉ để xem: form, lặp lại, kho và dữ liệu sự kiện không dính tới âm lịch',
  formSrc !== '' && ![formSrc, ...[['utils', 'calendarRecurrence.ts'], ['types', 'calendar.ts'], ['stores', 'calendarEvents.ts']].map((p) => read('src', ...p))].some((s) => /lunar/i.test(s)), 'còn chỗ dùng âm lịch ngoài phần hiển thị')

const settings = read('src', 'components', 'layout', 'SettingsModal.vue')
const section = read('src', 'components', 'layout', 'CalendarSettingsSection.vue')
const sw = read('src', 'components', 'ui', 'ToggleSwitch.vue')
check('L1.13 Cài đặt › Lịch đứng đầu: công tắc role="switch" + aria-checked + có tên, áp ngay (không có nút Lưu)',
  /<CalendarSettingsSection \/>[\s\S]*<OmniboxSettingsSection \/>/.test(settings) && /import CalendarSettingsSection from '@\/components\/layout\/CalendarSettingsSection\.vue'/.test(settings) &&
    /<ToggleSwitch[\s\S]*labelledby="bbqone-lunar-label"[\s\S]*setLunarEnabled\(\$event\)/.test(section) && /id="bbqone-lunar-label"/.test(section) &&
    /role="switch"/.test(sw) && /:aria-checked="modelValue"/.test(sw) && /:aria-labelledby="labelledby"/.test(sw) && /prefers-reduced-motion/.test(sw),
  section ? 'thiếu một phần' : 'chưa có CalendarSettingsSection.vue')
const app = read('src', 'pages', 'App.vue')
check('L1.14 App.vue: đọc công tắc trước khi vẽ lịch (calendarPrefs.init() trước dataReady)',
  app.indexOf('await calendarPrefs.init()') > 0 && app.indexOf('await calendarPrefs.init()') < app.indexOf('dataReady.value = true'), 'chưa gọi init')

const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const KEYS = ['settings.calendar.title', 'settings.calendar.lunar', 'settings.calendar.lunarDesc', 'calendar.lunar.leapMark', 'calendar.lunar.full', 'calendar.lunar.fullLeap']
const missing = KEYS.filter((k) => !en.includes(`'${k}':`) || !vi.includes(`'${k}':`))
const lineOf = (s, k) => s.split('\n').find((l) => l.includes(`'${k}':`)) ?? ''
const params = ['calendar.lunar.full', 'calendar.lunar.fullLeap'].every((k) => [en, vi].every((s) => ['{day}', '{month}', '{year}'].every((p) => lineOf(s, k).includes(p))))
check('L1.15 i18n en + vi đủ khóa, đủ tham số {day} {month} {year}; bản tiếng Anh ghi rõ "Vietnamese lunar", "day … month …" (không viết 3/12)', missing.length === 0 && params && /Vietnamese lunar date: day \{day\} of month \{month\}/.test(lineOf(en, 'calendar.lunar.full')), `thiếu: ${missing.join(', ')}`)
const design = read('DESIGN.md')
check('L1.16 DESIGN.md: dòng Settings sections có Calendar; bảng Calendar có lunarCalendar.ts',
  /\*\*Settings sections \(current\):\*\* Calendar/.test(design) && /utils\/lunarCalendar\.ts/.test(design), 'chưa cập nhật')
const manifest = JSON.parse(read('public', 'manifest.json'))
check('L1.17 không thêm quyền', manifest.permissions.length === 8, `${manifest.permissions.length} quyền`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/L1-lunar-dates.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. L1 đúng spec.')
