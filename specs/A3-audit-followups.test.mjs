/**
 * FAILING TEST — A3: 5 điểm chỉnh sau audit A2 / X1 / X2.
 *
 * Chạy:   node specs/A3-audit-followups.test.mjs
 * GREEN sau khi áp specs/A3-audit-followups.spec.md.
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
const read = (...p) => {
  try {
    return fs.readFileSync(path.join(ROOT, ...p), 'utf8')
  } catch {
    return ''
  }
}
const line = (s, key) => (new RegExp(`^\\s*'${key.replace(/\./g, '\\.')}':\\s*(['"\`])(.*)\\1`, 'm').exec(s) ?? ['', '', ''])[2]

console.log('A3 — chỉnh sau audit')
const app = read('src', 'pages', 'App.vue')
const maybe = (/async function maybeShowWelcome\(\): Promise<void> \{[\s\S]*?\n  \}\n/.exec(app) ?? [''])[0]
const afterDecision = maybe.slice(maybe.indexOf('shouldShowWelcome('))
check('A3.1 màn chào một lần: quyết định xong là ghi cờ ngay (sau shouldShowWelcome( không còn return)',
  maybe !== '' && maybe.includes('shouldShowWelcome(') && !/\breturn\b/.test(afterDecision) &&
    /showWelcome\.value = true/.test(afterDecision) && /chrome\.storage\.local\.set\(\{ \[BBQ_WELCOME_SEEN_KEY\]: true \}\)/.test(afterDecision),
  'maybeShowWelcome còn return sau khi quyết định hiện')

const card = read('src', 'components', 'ui', 'WelcomeCard.vue')
check('A3.2 WelcomeCard.vue: đọc phím đang gán (chrome.commands?.getAll + GLOBAL_COMMAND), nhánh "chưa gán", mặc định khi chưa đọc xong; không console',
  /chrome\.commands\?\.getAll/.test(card) && /GLOBAL_COMMAND/.test(card) && /'welcome\.tip\.shortcutUnset'/.test(card) &&
    /DEFAULT_GLOBAL_SHORTCUT/.test(card) && !/console\./.test(card) && !/chrome\.storage/.test(card),
  'WelcomeCard.vue chưa đọc phím đang gán')

const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
check('A3.3 i18n: welcome.tip.shortcutUnset ở en + vi (nhắc Cài đặt › Phím tắt)',
  /Settings/.test(line(en, 'welcome.tip.shortcutUnset')) && /Cài đặt/.test(line(vi, 'welcome.tip.shortcutUnset')),
  `${line(en, 'welcome.tip.shortcutUnset')} | ${line(vi, 'welcome.tip.shortcutUnset')}`)

const tool = read('src', 'components', 'tools', 'AesTool.vue')
const inputTag = (/<textarea\s+id="aes-input"[\s\S]*?\/>/.exec(tool) ?? [''])[0]
check('A3.4 AesTool.vue: ô nhập có :maxlength="TEXT_CRYPTO_MAX_PAYLOAD_CHARS" (dán chuỗi khổng lồ không treo ô chữ)',
  /:maxlength="TEXT_CRYPTO_MAX_PAYLOAD_CHARS"/.test(inputTag) && /TEXT_CRYPTO_MAX_PAYLOAD_CHARS/.test(tool.slice(0, tool.indexOf('</script>'))),
  inputTag.replace(/\s+/g, ' ').slice(0, 160))

const panel = read('src', 'components', 'tools', 'SitePasswordPanel.vue')
const summaryCall = (/t\('sitepw\.summary', \{[\s\S]*?\}\)/.exec(panel) ?? [''])[0]
check('A3.5 dòng tóm tắt ghi tên trang đã dùng: sitepw.summary bắt đầu bằng {site} (en + vi), panel truyền site: normalizeSite(form.site)',
  line(en, 'sitepw.summary').startsWith('{site} · ') && line(vi, 'sitepw.summary').startsWith('{site} · ') &&
    /site: normalizeSite\(form\.site\)/.test(summaryCall),
  `${line(en, 'sitepw.summary')} | ${summaryCall.replace(/\s+/g, ' ').slice(0, 120)}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/A3-audit-followups.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. A3 đúng spec.')
