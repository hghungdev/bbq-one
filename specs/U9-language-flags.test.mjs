/**
 * FAILING TEST — U9: cờ ngôn ngữ hình chữ nhật, không bọc trong ô bo tròn.
 *
 * Chạy:   node specs/U9-language-flags.test.mjs
 * GREEN sau khi áp specs/U9-language-flags.spec.md.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
function check(name, ok, detail) {
  const mark = ok ? 'PASS' : 'FAIL'
  console.log(`  [${mark}] ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(`${name}: ${detail}`)
}
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8')

console.log('U9 — cờ ngôn ngữ hình chữ nhật')
const flag = read('src', 'components', 'ui', 'LangFlagIcon.vue')
const svgRule = flag.slice(flag.indexOf('.lang-flag-svg {'), flag.indexOf('}', flag.indexOf('.lang-flag-svg {')))
const radius = /border-radius:\s*(\d+)px/.exec(svgRule)
check(
  'U9.1 LangFlagIcon góc vuông (≤ 3 px), không dùng --radius-sm',
  !svgRule.includes('var(--radius') && radius !== null && Number(radius[1]) <= 3,
  svgRule.replace(/\s+/g, ' '),
)

// Y5 (đổi có chủ đích, 2.5.0): bộ chọn ngôn ngữ rời Cài đặt ra thanh trên — các ca dưới đọc LangMenu.vue. Sir muốn cờ + chữ
// nên tên ngôn ngữ nay hiện bằng chữ trong menu (U9.4 cũ: chỉ ở aria-label + tooltip).
const menu = read('src', 'components', 'layout', 'LangMenu.vue')
const block = menu.slice(menu.indexOf('<template>'), menu.lastIndexOf('</template>'))
check(
  'U9.2 không bọc cờ trong RetroButton pill; không disable ngôn ngữ đang chọn',
  block.length > 0 && !block.includes('<RetroButton') && !/:disabled=/.test(block),
  'còn RetroButton / disabled',
)
check(
  'U9.3 menu + menuitemradio aria-checked (đọc được trạng thái đang chọn)',
  block.includes('role="menu"') && (block.match(/role="menuitemradio"/g) ?? []).length >= 1 && block.includes(':aria-checked'),
  'thiếu ngữ nghĩa menu / menuitemradio',
)
check(
  'U9.4 mỗi mục có cờ + tên ngôn ngữ bằng chữ (t(opt.labelKey)); nút mở menu có aria-label',
  block.includes('t(opt.labelKey)') && block.includes('<LangFlagIcon :locale="opt.code"') && /class="lang-menu__trigger"[\s\S]*?:aria-label=/.test(block),
  'thiếu tên ngôn ngữ / aria-label',
)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. U9 đúng spec.')
