/**
 * FAILING TEST — Y5: nút ngôn ngữ trên thanh trên (☀ › VI / EN › ⚙ › tài khoản), bỏ mục Language trong Cài đặt, <html lang>.
 *
 * Chạy:   node specs/Y5-header-language-menu.test.mjs
 * GREEN sau khi áp specs/Y5-header-language-menu.spec.md.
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
const template = (sfc) => sfc.slice(sfc.indexOf('<template>'), sfc.lastIndexOf('</template>'))
const script = (sfc) => sfc.slice(sfc.indexOf('<script'), sfc.indexOf('</script>'))

console.log('Y5 — components/layout/LangMenu.vue')
const menu = read('src', 'components', 'layout', 'LangMenu.vue')
const mTpl = template(menu)
const mJs = script(menu)
const trigger = (/<button\b[^>]*class="lang-menu__trigger"[\s\S]*?<\/button>/.exec(mTpl) ?? [''])[0]
const list = (/<div\b[^>]*role="menu"[\s\S]*?<\/div>/.exec(mTpl) ?? [''])[0]
const optCodes = [...mJs.matchAll(/code:\s*'(vi|en)'/g)].map((m) => m[1]).sort().join(',')
check('Y5.1 LangMenu: nút aria-haspopup="menu" + :aria-expanded + aria-label có tên ngôn ngữ, chỉ hiện mã đang dùng (không cờ — Y5b); menu role="menu" gồm hai mục menuitemradio (vi, en) có :aria-checked, cờ + tên + dấu tích; chọn gọi setLang; Esc / ↑ ↓ / bấm ra ngoài; gỡ listener khi unmount',
  menu !== '' && /aria-haspopup="menu"/.test(trigger) && /:aria-expanded="open"/.test(trigger) && /:aria-label=/.test(trigger) && /settings\.language/.test(trigger) &&
    // Y5b (Sir, 2026-12-24): nút trên thanh trên chỉ hiện chữ VI / EN — cờ chỉ có trong menu.
    !/LangFlagIcon/.test(trigger) && /lang\.toUpperCase\(\)/.test(trigger) &&
    list !== '' && /v-if="open"/.test(list) && /role="menuitemradio"/.test(list) && /:aria-checked="lang === opt\.code"/.test(list) && /<LangFlagIcon :locale="opt\.code"/.test(list) &&
    /t\(opt\.labelKey\)/.test(list) && /name="check"/.test(list) && optCodes === 'en,vi' && /settings\.langVI/.test(mJs) && /settings\.langEN/.test(mJs) &&
    /langStore\.setLang\(/.test(mJs) && /e\.key === 'Escape'/.test(mJs) && /ArrowDown/.test(mJs) && /ArrowUp/.test(mJs) && /pointerdown/.test(mJs) &&
    /onBeforeUnmount\(/.test(mJs) && /removeEventListener\('pointerdown'/.test(mJs) && !/<RetroButton/.test(mTpl) && !/console\./.test(mJs),
  menu ? `nút: ${trigger ? 'có' : 'chưa'} · menu: ${list ? 'có' : 'chưa'} · mã: ${optCodes}` : 'chưa có LangMenu.vue')

console.log('\nY5 — header + Cài đặt')
const app = read('src', 'pages', 'App.vue')
const aTpl = template(app)
const headerRight = (/<div class="shell__header-right">[\s\S]*?<\/header>/.exec(aTpl) ?? [''])[0]
const at = (s) => headerRight.indexOf(s)
check('Y5.2 App.vue: header phải theo thứ tự ☀ ThemeModeToggle › LangMenu › ⚙ › AccountMenu; đúng một <LangMenu; có import',
  at('<ThemeModeToggle') >= 0 && at('<ThemeModeToggle') < at('<LangMenu') && at('<LangMenu') < at('name="settings"') && at('name="settings"') < at('<AccountMenu') &&
    (aTpl.match(/<LangMenu\b/g) ?? []).length === 1 && /import LangMenu from '@\/components\/layout\/LangMenu\.vue'/.test(app),
  `vị trí: theme ${at('<ThemeModeToggle')} lang ${at('<LangMenu')} gear ${at('name="settings"')} acc ${at('<AccountMenu')}`)
const settings = read('src', 'components', 'layout', 'SettingsModal.vue')
const left = ['settings-lang', 'LANG_OPTIONS', 'LangFlagIcon', 'setLang(', "t('settings.language')", "t('settings.languageDesc')"].filter((s) => settings.includes(s))
check('Y5.3 SettingsModal: không còn mục Language (settings-lang, LANG_OPTIONS, LangFlagIcon, setLang, settings.language)',
  settings !== '' && left.length === 0 && /<OmniboxSettingsSection/.test(settings), left.join(' | '))

console.log('\nY5 — stores/uiLang.ts: <html lang> (CODE THẬT)')
try {
  const pinia = require('pinia')
  const vue = require('vue')
  const EN = load('src/i18n/en.ts')
  const VI = load('src/i18n/vi.ts', { './en': EN, '@/i18n/en': EN })
  const K = load('src/constants/storage.ts')
  const D = load('src/utils/defaultLang.ts')
  const store = new Map()
  globalThis.chrome = {
    storage: { local: { get: async (k) => (store.has(k) ? { [k]: store.get(k) } : {}), set: async (o) => { for (const [k, v] of Object.entries(o)) store.set(k, v) } } },
    i18n: { getUILanguage: () => 'en-US' },
  }
  Object.defineProperty(globalThis, 'navigator', { value: { languages: ['en-US'] }, configurable: true, writable: true })
  const mk = () => {
    pinia.setActivePinia(pinia.createPinia())
    return load('src/stores/uiLang.ts', { pinia, vue, '@/i18n/en': EN, '@/i18n/vi': VI, '@/constants/storage': K, '@/utils/defaultLang': D }).useLangStore()
  }
  const html = { lang: 'en-CỨNG' }
  globalThis.document = { documentElement: html }
  let s = mk()
  const atCreate = html.lang
  await s.setLang('vi')
  const afterSet = html.lang
  // trình duyệt tiếng Việt: mặc định 'vi'; kho đã chọn 'en' → loadLang phải đưa <html lang> về 'en'
  globalThis.chrome.i18n.getUILanguage = () => 'vi'
  store.clear()
  s = mk()
  const viDefault = html.lang
  store.set(K.UI_LANG_KEY, 'en')
  s = mk()
  const beforeLoad = html.lang
  await s.loadLang()
  const afterLoad = beforeLoad === 'vi' ? html.lang : 'chưa-về-vi-trước-khi-nạp'
  delete globalThis.document
  let noDom = 'ok'
  try {
    s = mk()
    await s.setLang('en')
  } catch (e) {
    noDom = `ném: ${e.message}`
  }
  check('Y5.4 <html lang>: tạo store → theo ngôn ngữ mặc định; setLang("vi") → "vi" ngay; loadLang với kho "en" → "en"; trình duyệt tiếng Việt → "vi"; không có document thì không ném lỗi',
    atCreate === 'en' && afterSet === 'vi' && afterLoad === 'en' && viDefault === 'vi' && noDom === 'ok', JSON.stringify({ atCreate, afterSet, afterLoad, viDefault, noDom }))
} catch (e) {
  check('Y5.4 store uiLang chạy thật', false, e.message)
}

console.log('\nY5 — i18n + tài liệu')
const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
check('Y5.5 i18n: settings.languageDesc đã xóa ở en + vi; settings.language / langEN / langVI còn',
  !en.includes("'settings.languageDesc'") && !vi.includes("'settings.languageDesc'") &&
    ['settings.language', 'settings.langEN', 'settings.langVI'].every((k) => en.includes(`'${k}':`) && vi.includes(`'${k}':`)),
  `en còn languageDesc: ${en.includes("'settings.languageDesc'")} · vi: ${vi.includes("'settings.languageDesc'")}`)
const readme = read('README.md')
const sec = readme.slice(readme.indexOf('## What changed in 2.5.0'), readme.indexOf('## What changed in 2.4.0'))
const deploy = read('docs', 'DEPLOY-2.5.0.md')
const design = read('DESIGN.md')
const settingsLine = design.split('\n').find((l) => l.includes('**Settings sections (current):**')) ?? ''
check('Y5.6 README 2.5.0 có gạch **Language button** (dẫn spec Y5); DEPLOY-2.5.0 nhắc "nút ngôn ngữ"; DESIGN có LangMenu và dòng Settings sections không còn "Language"',
  /\*\*Language button[^*]*\*\*/.test(sec) && /Y5-header-language-menu/.test(sec) && /nút ngôn ngữ/i.test(deploy) && /LangMenu/.test(design) && settingsLine !== '' && !/\bLanguage\b/.test(settingsLine),
  `README: ${/\*\*Language button/.test(sec)} · DEPLOY: ${/nút ngôn ngữ/i.test(deploy)} · DESIGN LangMenu: ${/LangMenu/.test(design)} · Settings line: ${settingsLine.slice(0, 90)}`)

const listing = read('docs', 'CHROME-STORE-LISTING.md')
check('Y5.7 CHROME-STORE-LISTING mục Language: không còn "chosen in Settings"; nói theo trình duyệt + nút ngôn ngữ',
  listing !== '' && !/chosen in Settings/.test(listing) && /language button/i.test(listing) && /browser language/i.test(listing), 'dòng UI của mục Language chưa sửa')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/Y5-header-language-menu.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. Y5 đúng spec.')
