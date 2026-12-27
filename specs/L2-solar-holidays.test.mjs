/**
 * FAILING TEST — L2: ngày lễ DƯƠNG lịch có sẵn trên lịch tháng (chỉ để xem); lễ âm lịch không hiện.
 *
 * Chạy:   node specs/L2-solar-holidays.test.mjs
 * GREEN sau khi áp specs/L2-solar-holidays.spec.md.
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

console.log('L2 — utils/solarHolidays.ts (CODE THẬT)')
const EN = load('src/i18n/en.ts').en
const VI = load('src/i18n/vi.ts', { './en': { en: EN }, '@/i18n/en': { en: EN } }).vi
let H = null
let C = null
try {
  H = load('src/utils/solarHolidays.ts')
  C = load('src/utils/lunarCalendar.ts')
} catch (e) {
  check('L2.0 src/utils/solarHolidays.ts có và nạp được', false, e.message)
}
if (H && C) {
  const daysOf = (y) => {
    const out = []
    for (let d = new Date(Date.UTC(y, 0, 1)); d.getUTCFullYear() === y; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10))
    return out
  }
  const want = {
    '01-01': ["New Year's Day", 'Tết Dương lịch'], '02-14': ["Valentine's Day", 'Valentine'], '03-08': ["Women's Day", 'Quốc tế Phụ nữ'],
    '05-01': ["Workers' Day", 'Quốc tế Lao động'], '06-01': ["Children's Day", 'Quốc tế Thiếu nhi'], '10-31': ['Halloween', 'Halloween'],
    '12-24': ['Merry Christmas', 'Merry Christmas'], '12-25': ['Christmas Day', 'Giáng sinh'],
  }
  const wrong = []
  for (const y of [2024, 2026, 2027, 2040]) {
    const got = Object.fromEntries(daysOf(y).filter((d) => H.solarHolidayKey(d)).map((d) => [d.slice(5), [EN[H.solarHolidayKey(d)], VI[H.solarHolidayKey(d)]]]))
    if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${y}: ${JSON.stringify(got)}`)
  }
  check('L2.1 đúng 8 ngày lễ dương lịch của thế giới, cùng ngày mỗi năm, có tên en + vi (24/12 = "Merry Christmas")', wrong.length === 0, wrong[0])

  // Lễ âm lịch rơi vào ngày thường thì ngày đó không được có tên lễ
  const LUNAR = { '1/1': 'Tết', '15/1': 'Rằm tháng Giêng', '10/3': 'Giỗ Tổ', '15/4': 'Phật Đản', '5/5': 'Đoan Ngọ', '15/7': 'Vu Lan', '15/8': 'Trung Thu', '23/12': 'Ông Táo' }
  const leaked = []
  let seen = 0
  for (let y = 2026; y <= 2035; y++) {
    for (const d of daysOf(y)) {
      const [yy, m, dd] = d.split('-').map(Number)
      const l = C.toLunar(new Date(yy, m - 1, dd))
      if (!LUNAR[`${l.day}/${l.month}`]) continue
      seen++
      if (H.solarHolidayKey(d) && !want[d.slice(5)]) leaked.push(`${d} ${LUNAR[`${l.day}/${l.month}`]}`)
    }
  }
  const names = [EN, VI].flatMap((x) => Object.entries(x).filter(([k]) => k.startsWith('calendar.holiday.')).map(([, v]) => v))
  check(`L2.2 lễ ÂM lịch không có trong danh sách (${seen} ngày Tết / Giỗ Tổ / Trung Thu… 2026–2035)`,
    seen >= 80 && leaked.length === 0 && !names.some((n) => /Giỗ|Hùng|Nguyên Đán|Trung Thu|Vu Lan|Đoan Ngọ|Phật|Lunar|Hung King|Mid-Autumn/i.test(n)) && names.length === 16, leaked.join(' | ') || names.join(', '))
  check('L2.8 không ngày lễ riêng của Việt Nam (app toàn cầu): 30/4, 2/9, 20/10, 20/11, 27/7, 22/12',
    ['04-30', '09-02', '10-20', '11-20', '07-27', '12-22'].every((d) => H.solarHolidayKey(`2027-${d}`) === null) && !names.some((n) => /Việt Nam|Viet ?nam|Chiến thắng|Reunification|Quốc khánh|National Day|Nhà giáo/i.test(n)), names.join(', '))
  check('L2.3 khóa hỏng → null, không ném lỗi', ['', 'x', '2026', '2026-13-45'].every((k) => H.solarHolidayKey(k) === null), 'sai')
}

console.log('\nL2 — ngày lễ không phải sự kiện của người dùng')
const users = []
const walk = (dir) => {
  for (const f of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    if (f.isDirectory()) walk(`${dir}/${f.name}`)
    else if (/\.(ts|vue)$/.test(f.name) && /solarHolidayKey|calendar\.holiday\./.test(read(...dir.split('/'), f.name))) users.push(`${dir}/${f.name}`)
  }
}
walk('src')
const allowed = ['src/components/calendar/CalendarCell.vue', 'src/i18n/en.ts', 'src/i18n/vi.ts', 'src/utils/solarHolidays.ts']
check('L2.4 chỉ ô lịch dùng tới: hộp của ngày, kho, đồng bộ, quá hạn, chip "Lịch sắp tới", sao lưu, link Google Calendar không biết ngày lễ',
  JSON.stringify(users.sort()) === JSON.stringify(allowed), users.join(', '))

const cell = read('src', 'components', 'calendar', 'CalendarCell.vue')
const tpl = cell.slice(cell.indexOf('<template>'), cell.lastIndexOf('</template>'))
const line = (/<p v-if="holiday"[^>]*>[\s\S]*?<\/p>/.exec(tpl) ?? [''])[0]
check('L2.5 ô lịch: dòng chữ trơn đứng trước danh sách, có tooltip, không nút / không @click; ngoài <ul> sự kiện',
  /class="cal-cell__holiday"/.test(line) && /:title="holiday"/.test(line) && !/@click|<button/.test(line) && tpl.indexOf(line) < tpl.indexOf('<ul class="cal-cell__events">'), line || 'chưa có .cal-cell__holiday')
try {
  // chạy đúng đoạn tính số pill của ô
  const body = /const visibleEvents = computed\(\(\) => \{([\s\S]*?)\n\}\)/.exec(cell)[1]
  const run = new Function('events', 'holiday', 'CALENDAR_CELL_EVENT_LIMIT', body.replace(/ as const/g, ''))
  const n = (count, name) => run({ value: Array.from({ length: count }, (_, i) => i) }, { value: name }, 2).length
  const got = [0, 1, 2, 3, 6].map((c) => [n(c, ''), n(c, 'Lễ')])
  check('L2.6 ngày lễ có > 2 sự kiện → 1 pill + "+n" (hàng không cao thêm); ngày thường như cũ; "+n" tính theo số pill thật',
    JSON.stringify(got) === JSON.stringify([[0, 0], [1, 1], [2, 2], [2, 1], [2, 1]]) && /overflowCount = computed\(\(\) => events\.value\.length - visibleEvents\.value\.length\)/.test(cell), JSON.stringify(got))
} catch (e) {
  check('L2.6 số pill ngày lễ', false, e.message)
}

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/L2-solar-holidays.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. L2 đúng spec.')
