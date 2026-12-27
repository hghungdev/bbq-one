/**
 * FAILING TEST — U39: bấm ngày chưa có sự kiện → mở thẳng form tạo; ngày đã có → danh sách như cũ.
 *
 * Chạy:   node specs/U39-empty-day-opens-form.test.mjs
 * GREEN sau khi áp specs/U39-empty-day-opens-form.spec.md.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
function check(name, ok, detail) {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(`${name}: ${detail}`)
}
const sfc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'calendar', 'CalendarEventModal.vue'), 'utf8')
const js = sfc.slice(sfc.indexOf('<script'), sfc.indexOf('</script>'))
const tpl = sfc.slice(sfc.indexOf('<template>'), sfc.lastIndexOf('</template>'))
const body = (name) => (new RegExp(`function ${name}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(js) ?? ['', ''])[1]

console.log('U39 — CalendarEventModal')
// Chạy đúng thân hàm trong code với kho giả.
const run = (activeEventId, events, past) => {
  let created = 0
  const startCreate = () => { if (!past) created++ }
  new Function('store', 'dayEvents', 'startCreate', body('openFormIfEmpty'))({ activeEventId }, { value: events }, startCreate)
  return created
}
const has = body('openFormIfEmpty') !== ''
check('U39.1 ngày trống → form; có sự kiện → danh sách; đang sửa một sự kiện → giữ nguyên; ngày đã qua → startCreate tự chặn',
  has && run(null, [], false) === 1 && run(null, [{}], false) === 0 && run('e1', [], false) === 0 && run(null, [], true) === 0 &&
    /if \(!store\.activeDate \|\| isPastActiveDate\.value \|\| dayIsFull\.value\) return/.test(body('startCreate')), has ? 'sai nhánh' : 'chưa có openFormIfEmpty')
check('U39.2 đếm sự kiện thật của ngày, không theo ô tìm kiếm', /const dayEvents = computed\([\s\S]{0,160}store\.eventsForDate\(k\)/.test(js) && !/eventsMatchingSearch/.test(js), 'dayEvents theo bộ lọc')
const watchDate = (/\(\) => store\.activeDate,\s*\(\) => \{([\s\S]*?)\n {2}\},/.exec(js) ?? ['', ''])[1]
check('U39.3 gọi khi hộp vừa dựng (cuối setup — không nháy danh sách rỗng) và khi đổi ngày, sau khi đã đặt lại trạng thái',
  /\nopenFormIfEmpty\(\)\n/.test(js) && js.indexOf('\nopenFormIfEmpty()\n') > js.indexOf('function startCreate') && watchDate.indexOf('openFormIfEmpty()') > watchDate.indexOf('isCreating.value = false'), 'chưa gọi đủ hai chỗ')
check('U39.4 nút ‹ chỉ khi ngày có sự kiện để quay về', /<button\s+v-if="showForm && dayEvents\.length > 0"[\s\S]{0,260}@click="cancelForm"/.test(tpl), 'còn ‹ ở ngày trống')
check('U39.5 lưu xong / xóa xong vẫn về danh sách (không tự bật form)', !/openFormIfEmpty/.test(body('cancelForm') + body('confirmDelete') + body('saveForm')) && (js.match(/openFormIfEmpty\(\)/g) ?? []).length === 3, 'gọi thừa chỗ')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/U39-empty-day-opens-form.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. U39 đúng spec.')
