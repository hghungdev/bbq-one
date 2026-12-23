/**
 * FAILING TEST — X1: phím tắt toàn cục mở BBQOne (manifest `commands`) + mục "Phím tắt" trong Cài đặt.
 *
 * Chạy:   node specs/X1-shortcuts.test.mjs
 * GREEN sau khi áp specs/X1-shortcuts.spec.md (làm sau A1 — X1.3 cần AesTool.vue).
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
function load(rel) {
  const src = read(...rel.split('/'))
  if (!src) throw new Error(`chưa có ${rel}`)
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  const req = (s) => {
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  new Function('require', 'module', 'exports', 'document', 'chrome', js)(req, mod, mod.exports, undefined, undefined)
  return mod.exports
}

console.log('T1 — manifest')
const manifest = JSON.parse(read('public', 'manifest.json') || '{}')
const cmd = manifest.commands?._execute_action
const CSP_232 =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://*.supabase.co; frame-src 'none'; base-uri 'none'; form-action 'none'"
check('X1.1 commands._execute_action gợi ý Alt+Shift+O (default + mac); quyền / host / CSP y như 2.3.2 (không cảnh báo khi cập nhật)',
  cmd?.suggested_key?.default === 'Alt+Shift+O' && cmd?.suggested_key?.mac === 'Alt+Shift+O' &&
    Object.keys(manifest.commands ?? {}).join(',') === '_execute_action' && Object.keys(cmd ?? {}).join(',') === 'suggested_key' &&
    JSON.stringify(manifest.permissions) === JSON.stringify(['storage', 'unlimitedStorage', 'contextMenus', 'alarms', 'clipboardWrite', 'offscreen', 'bookmarks', 'downloads']) &&
    JSON.stringify(manifest.optional_permissions) === '[]' &&
    JSON.stringify(manifest.host_permissions) === JSON.stringify(['https://*.supabase.co/*']) &&
    manifest.content_security_policy?.extension_pages === CSP_232,
  JSON.stringify(manifest.commands ?? null))

console.log('\nT2 — bảng phím tắt (code thật)')
let S = null
try {
  S = load('src/constants/shortcuts.ts')
} catch (e) {
  check('X1.2 src/constants/shortcuts.ts tồn tại, không import', false, e.message)
}
const app = read('src', 'pages', 'App.vue')
const keydown = (/function onGlobalKeydown\(e: KeyboardEvent\): void \{[\s\S]*?\n  \}\n/.exec(app) ?? [''])[0]
const aes = read('src', 'components', 'tools', 'AesTool.vue') + read('src', 'components', 'tools', 'SitePasswordPanel.vue')
if (S) {
  const sp = (v) => JSON.stringify(S.splitShortcut(v))
  check('X1.2 splitShortcut: "Alt+Shift+O" → 3 phím; rỗng / null / undefined → []; ký hiệu macOS dính liền tách từng phím; bỏ khoảng trắng',
    sp('Alt+Shift+O') === '["Alt","Shift","O"]' && sp('') === '[]' && sp(null) === '[]' && sp(undefined) === '[]' &&
      sp('⇧⌘Y') === '["⇧","⌘","Y"]' && sp('⌥⇧O') === '["⌥","⇧","O"]' && sp(' Ctrl + Shift + Period ') === '["Ctrl","Shift","Period"]' &&
      S.GLOBAL_COMMAND === '_execute_action' && S.DEFAULT_GLOBAL_SHORTCUT === cmd?.suggested_key?.default,
    [sp('Alt+Shift+O'), sp(''), sp('⇧⌘Y'), sp(' Ctrl + Shift + Period ')].join(' '))
  const rows = (S.APP_SHORTCUTS ?? []).map((r) => `${r.keys.join('+')}=${r.labelKey}`)
  const EXPECT = [
    'Ctrl+F=shortcuts.search', 'Ctrl+N=shortcuts.newNote', 'Ctrl+S=shortcuts.save', 'F2=shortcuts.rename',
    'Ctrl+Enter=shortcuts.runCrypto', 'Esc=shortcuts.close', '↑+↓=shortcuts.rail', 'bbq+Space=shortcuts.omnibox',
    'Alt+Enter=shortcuts.omniboxCopy',
  ]
  const handled = (S.APP_SHORTCUTS ?? []).every((r) => {
    const [a, b] = r.keys
    if (a === 'Ctrl' && /^[A-Z]$/.test(b ?? '')) return keydown.includes(`e.ctrlKey && e.key.toLowerCase() === '${b.toLowerCase()}'`)
    if (a === 'F2') return keydown.includes("e.key === 'F2'")
    if (a === 'Ctrl' && b === 'Enter') return /(ctrlKey|metaKey)[\s\S]{0,80}Enter|Enter[\s\S]{0,80}(ctrlKey|metaKey)/.test(aes)
    return true
  })
  check('X1.3 APP_SHORTCUTS: 9 dòng đúng thứ tự; mỗi dòng Ctrl+chữ / F2 còn nhánh thật trong onGlobalKeydown, Ctrl+Enter trong AesTool.vue',
    rows.join('|') === EXPECT.join('|') && handled && keydown !== '',
    `${rows.join(' | ')} · handled=${handled}`)
}

console.log('\nT3 — giao diện (tĩnh)')
const sec = read('src', 'components', 'layout', 'ShortcutsSettingsSection.vue')
check('X1.4 ShortcutsSettingsSection.vue: accordion, đọc phím đang gán (chrome.commands?.getAll), <kbd>, v-for APP_SHORTCUTS, nút mở chrome://extensions/shortcuts, nhánh "chưa gán"',
  /<SettingsAccordionSection\b[^>]*settings\.shortcuts\.title/.test(sec) && /chrome\.commands\?\.getAll/.test(sec) &&
    /GLOBAL_COMMAND/.test(sec) && /splitShortcut\(/.test(sec) && /<kbd\b/.test(sec) && /v-for="[^"]* in APP_SHORTCUTS"/.test(sec) &&
    /chrome\.tabs\.create\(\{\s*url:\s*'chrome:\/\/extensions\/shortcuts'\s*\}\)/.test(sec) && /settings\.shortcuts\.unassigned/.test(sec) &&
    /settings\.shortcuts\.change/.test(sec) && !/console\.(log|error)/.test(sec),
  'ShortcutsSettingsSection.vue chưa đủ')
const modal = read('src', 'components', 'layout', 'SettingsModal.vue')
check('X1.5 SettingsModal.vue: <ShortcutsSettingsSection /> ngay sau <OmniboxSettingsSection />',
  /<OmniboxSettingsSection \/>\s*(?:<!--[\s\S]*?-->\s*)?<ShortcutsSettingsSection \/>/.test(modal) &&
    /import ShortcutsSettingsSection from '@\/components\/layout\/ShortcutsSettingsSection\.vue'/.test(modal),
  'chưa gắn vào SettingsModal')
const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const has = (src, k) => new RegExp(`^\\s*'${k.replace(/\./g, '\\.')}':`, 'm').test(src)
const KEYS = [
  'settings.shortcuts.title', 'settings.shortcuts.global', 'settings.shortcuts.unassigned', 'settings.shortcuts.change',
  'settings.shortcuts.inApp', ...(S?.APP_SHORTCUTS ?? []).map((r) => r.labelKey),
]
const missing = KEYS.filter((k) => !has(en, k) || !has(vi, k))
check('X1.6 i18n: đủ khóa settings.shortcuts.* + mọi labelKey của bảng ở en + vi',
  KEYS.length >= 14 && missing.length === 0, `thiếu: ${missing.join(', ') || '(chưa có bảng)'}`)
const bg = read('src', 'background.ts')
check('X1.7 background.ts không nghe chrome.commands.onCommand (Chrome tự mở popup cho _execute_action)',
  bg !== '' && !/chrome\.commands/.test(bg), 'background.ts có chrome.commands')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/X1-shortcuts.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. X1 đúng spec.')
