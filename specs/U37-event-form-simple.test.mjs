/**
 * FAILING TEST — U37: hộp sự kiện gọn (tên là dòng chữ lớn, bỏ nhãn + khối xem trước + số lặp lại); ngày ngắn "31/12".
 *
 * Chạy:   node specs/U37-event-form-simple.test.mjs
 * GREEN sau khi áp specs/U37-event-form-simple.spec.md.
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

const sfc = read('src', 'components', 'calendar', 'CalendarEventModal.vue')
const js = sfc.slice(0, sfc.indexOf('<template>'))
const tpl = sfc.slice(sfc.indexOf('<template>'), sfc.lastIndexOf('</template>'))
const css = sfc.slice(sfc.indexOf('<style'))
const header = (/<header class="cal-modal__header">[\s\S]*?<\/header>/.exec(tpl) ?? [''])[0]
const form = (/<form v-else[\s\S]*?<\/form>/.exec(tpl) ?? [''])[0]
const create = (/<div v-if="isCreating"[\s\S]*?<div class="cal-form__actions">/.exec(form) ?? [''])[0]

console.log('U37 — CalendarEventModal')
check('U37.1 đầu hộp chỉ có ngày (một <h2>, không dòng phụ) — như nhau ở danh sách và form; tên form cho trình đọc màn hình qua aria-label',
  (header.match(/<h2/g) ?? []).length === 1 && !/<p\b/.test(header) && /\{\{ longDate\(activeDateKey\) \}\}/.test(header) && /<form v-else class="cal-form" :aria-label="formLabel"/.test(form) && !/modalHeading/.test(sfc), header ? 'còn dòng phụ' : 'chưa có header')
const input = (/<RetroInput[\s\S]*?\/>/.exec(form) ?? [''])[0]
const titleCss = (/\n\.cal-form__title \{([^}]*)\}/.exec(css) ?? ['', ''])[1]
check('U37.2 tên sự kiện: dòng chữ lớn ≥ 17 px không khung, không nhãn nhìn thấy (aria-label + chữ mờ); vạch dưới đổi màu khi focus',
  /class="cal-form__title"/.test(input) && /:aria-label="t\('calendar\.modal\.field\.title'\)"/.test(input) && /:placeholder=/.test(input) && /border:\s*none/.test(titleCss) && parseFloat((/font-size:\s*(\d+)px/.exec(titleCss) ?? [0, 0])[1]) >= 17 &&
    /\.cal-form__title-row:focus-within \{[^}]*var\(--focus-ring\)/.test(css), input ? 'thiếu một phần' : 'chưa có')
check('U37.3 không còn nhãn mục, chip xem trước, "Tạo n sự kiện"; nút chính luôn là "Lưu"',
  form !== '' && !/ds-label/.test(form) && !/cal-form__(chip|preview)|calendar\.repeat\.(saveN|preview'|previewCount|skipChip|moreDates)/.test(sfc) && /<button type="submit"[^>]*>\s*\{\{ t\('calendar\.modal\.btn\.save'\) \}\}\s*<\/button>/.test(form), 'còn phần thừa')
check('U37.4 lặp lại: một hàng lựa chọn + một dòng "− n + lần, đến …"; hai nhóm lựa chọn vẫn có tên cho trình đọc màn hình',
  (create.match(/role="radiogroup"/g) ?? []).length === 1 && /:aria-label="t\('calendar\.modal\.field\.repeat'\)"/.test(create) && /:aria-label="t\('calendar\.repeat\.count'\)"/.test(create) && /calendar\.repeat\.until/.test(create) && /:aria-label="t\('calendar\.series\.applyTo'\)"/.test(form), 'thiếu aria-label / còn nhóm thừa')
check('U37.5 bộ đếm ký tự chỉ hiện khi sắp chạm trần 64; "Sẽ sửa n sự kiện" chỉ khi chọn nhiều hơn một',
  /TITLE_COUNTER_FROM = CALENDAR_TITLE_MAX - 14/.test(js) && /v-if="showTitleCounter"/.test(form) && /v-if="editScope !== 'one'"/.test(form), 'chưa có điều kiện')
check('U37.6 gõ lại tên → lời báo lỗi cũ biến mất (trước đây còn nguyên dòng đỏ)', /watch\(formTitle, \(\) => \{\s*validationError\.value = null\s*\}\)/.test(js), 'chưa có watch(formTitle)')

const longDate = (/function longDate\([\s\S]*?\n\}/.exec(js) ?? [''])[0]
const heading = (lang) => new Date(2026, 11, 27).toLocaleDateString(lang, { weekday: 'long', day: 'numeric', month: 'long' })
check('U37.9 tiêu đề hộp không ghi năm (tiêu đề tháng đã có): "Sunday, December 27" / "Chủ Nhật, 27 tháng 12"',
  /weekday: 'long', day: 'numeric', month: 'long' \}/.test(longDate) && !/year/.test(longDate) && heading('en-US') === 'Sunday, December 27' && heading('vi-VN') === 'Chủ Nhật, 27 tháng 12', longDate || 'chưa có longDate')

console.log('\nU37 — ngày ngắn (CODE THẬT)')
try {
  const src = read('src', 'utils', 'calendarDate.ts')
  const mod = { exports: {} }
  new Function('require', 'module', 'exports', ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(require, mod, mod.exports)
  const S = mod.exports.formatShortDate
  check('U37.7 formatShortDate: vi luôn "31/12" (trước đây ra "31-12" vì toLocaleDateString vi-VN không kèm năm); dùng chung cho "Đã bỏ qua …" + bảng Lịch sắp tới',
    typeof S === 'function' && S('2026-12-31', 'vi') === '31/12' && S('2027-01-30', 'vi', true) === '30/01/2027' && S('2026-12-31', 'en') === 'Dec 31' && S('2027-01-30', 'en', true) === 'Jan 30, 2027' && S('hỏng', 'vi') === 'hỏng' &&
      /formatShortDate\(key, lang\.value, withYear\)/.test(js) && /formatShortDate\(dateKey, lang\.value\)/.test(read('src', 'components', 'calendar', 'CalendarAgendaChip.vue')), typeof S === 'function' ? S('2026-12-31', 'vi') : 'chưa có')
} catch (e) {
  check('U37.7 formatShortDate', false, e.message)
}
const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const dead = ['calendar.repeat.preview', 'calendar.repeat.previewCount', 'calendar.repeat.saveN', 'calendar.repeat.skipChip', 'calendar.repeat.moreDates'].filter((k) => en.includes(`'${k}':`) || vi.includes(`'${k}':`))
check('U37.8 dọn phần hết dùng: 5 khóa i18n, compactDateList; "lần, đến {date}" / "times, until {date}"',
  dead.length === 0 && !/compactDateList/.test(read('src', 'utils', 'calendarRecurrence.ts')) && vi.includes("'calendar.repeat.until': 'lần, đến {date}'") && en.includes("'calendar.repeat.until': 'times, until {date}'"), dead.join(', ') || 'còn compactDateList / chưa đổi chữ')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/U37-event-form-simple.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. U37 đúng spec.')
