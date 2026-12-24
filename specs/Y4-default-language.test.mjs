/**
 * FAILING TEST — Y4: ngôn ngữ mặc định theo trình duyệt (Chrome có tiếng Việt → BBQOne mở bằng tiếng Việt), không dò IP.
 *
 * Chạy:   node specs/Y4-default-language.test.mjs
 * GREEN sau khi áp specs/Y4-default-language.spec.md.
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

// ── Trình duyệt giả: đổi được ngôn ngữ giao diện + danh sách ưu tiên + kho ───────────────────────────────────────────
const store = new Map()
let setCalls = 0
/** ui = ngôn ngữ giao diện Chrome ('THROW' = getUILanguage ném lỗi, null = không có chrome.i18n); list = navigator.languages. */
function browser({ ui = 'en-US', list = ['en-US', 'en'], noNavigator = false } = {}) {
  globalThis.chrome = {
    storage: {
      local: {
        get: async (k) => (typeof k === 'string' && store.has(k) ? { [k]: store.get(k) } : {}),
        set: async (o) => { setCalls++; for (const [k, v] of Object.entries(o)) store.set(k, v) },
      },
    },
    ...(ui === null ? {} : { i18n: { getUILanguage: () => { if (ui === 'THROW') throw new Error('no i18n'); return ui } } }),
  }
  // Node ≥ 21: navigator là getter-only → defineProperty.
  Object.defineProperty(globalThis, 'navigator', { value: noNavigator ? undefined : { languages: list }, configurable: true, writable: true })
}

console.log('Y4 — src/utils/defaultLang.ts (CODE THẬT)')
const src = read('src', 'utils', 'defaultLang.ts')
let D = null
try {
  D = load('src/utils/defaultLang.ts')
} catch (e) {
  check('Y4.1 defaultLang.ts nạp được, không import', false, e.message)
}
if (D) {
  const P = D.pickDefaultLang
  const cases = [
    [['vi', []], 'vi'], [['vi-VN', ['en']], 'vi'], [['VI_vn', undefined], 'vi'], [[' vi ', []], 'vi'],
    [['en-US', ['en-US', 'vi']], 'vi'], [['en-US', ['en-US', 'en', 'vi-VN']], 'vi'],
    [['en-US', ['en-US', 'en']], 'en'], [['fr', ['fr']], 'en'], [[undefined, undefined], 'en'], [[null, null], 'en'],
    [['video', ['vie', 'vietnamese', 'vif']], 'en'], [['en', 'vi'], 'en'], [[42, [42, {}, null]], 'en'],
  ]
  const got = typeof P === 'function' ? cases.map(([args]) => P(...args)) : null
  check("Y4.1 pickDefaultLang: 'vi' / 'vi-VN' / 'VI_vn' hoặc danh sách ưu tiên có 'vi*' → vi; 'en-US' + ['en-US','en'], 'fr', undefined, 'video' / 'vie' / 'vietnamese', languages không phải mảng → en",
    !!got && got.every((g, i) => g === cases[i][1]), got ? cases.map(([a], i) => `${JSON.stringify(a)}→${got[i]}`).filter((_, i) => got[i] !== cases[i][1]).join(' · ') : 'chưa có pickDefaultLang')

  const det = []
  browser({ ui: 'vi', list: ['en-US'] }); det.push(D.detectDefaultLang?.())
  browser({ ui: 'en-US', list: ['en-US', 'vi'] }); det.push(D.detectDefaultLang?.())
  browser({ ui: 'en-US', list: ['en-US', 'en'] }); det.push(D.detectDefaultLang?.())
  browser({ ui: 'THROW', list: ['vi-VN', 'en'] }); det.push(D.detectDefaultLang?.())
  browser({ ui: null, list: ['vi'] }); det.push(D.detectDefaultLang?.())
  browser({ ui: null, noNavigator: true }); det.push(D.detectDefaultLang?.())
  browser({ ui: 'vi-VN', noNavigator: true }); det.push(D.detectDefaultLang?.())
  delete globalThis.chrome
  let noChrome
  try { noChrome = D.detectDefaultLang?.() } catch (e) { noChrome = `ném: ${e.message}` }
  check('Y4.2 detectDefaultLang: Chrome tiếng Việt → vi; Chrome Anh nhưng ưu tiên có vi → vi; toàn Anh → en; getUILanguage ném / không có chrome.i18n → dựa navigator.languages; thiếu cả hai → en; không có `chrome` cũng không ném',
    det.join(',') === 'vi,vi,en,vi,vi,en,vi' && noChrome === 'en', `${det.join(',')} · không chrome: ${noChrome}`)

  browser({ ui: 'vi', list: ['vi'] })
  const r1 = [D.resolveUiLang?.('en'), D.resolveUiLang?.('vi'), D.resolveUiLang?.(undefined), D.resolveUiLang?.('fr'), D.resolveUiLang?.(42)]
  browser({ ui: 'en-US', list: ['en-US'] })
  const r2 = [D.resolveUiLang?.('en'), D.resolveUiLang?.('vi'), D.resolveUiLang?.(undefined), D.resolveUiLang?.('fr'), D.resolveUiLang?.(null)]
  check("Y4.3 resolveUiLang: 'vi' / 'en' trong kho thắng trình duyệt; undefined / 'fr' / số / null → theo trình duyệt",
    r1.join(',') === 'en,vi,vi,vi,vi' && r2.join(',') === 'en,vi,en,en,en', `trình duyệt vi: ${r1.join(',')} · trình duyệt en: ${r2.join(',')}`)

  const imports = [...src.matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])
  check('Y4.4 defaultLang.ts thuần: không import, không fetch / XMLHttpRequest / WebSocket / chrome.storage / console; chỉ đọc chrome.i18n.getUILanguage + navigator.languages',
    imports.length === 0 && !/\bfetch\(|XMLHttpRequest|WebSocket|chrome\.storage|console\.|sendBeacon|https?:\/\//.test(src) && /chrome\.i18n\.getUILanguage\(\)/.test(src) && /navigator\.languages/.test(src),
    `import: ${imports.join(', ') || 'không'}`)
}

console.log('\nY4 — stores/uiLang.ts (CODE THẬT, pinia + vue thật)')
if (D) {
  try {
    const pinia = require('pinia')
    const vue = require('vue')
    const EN = load('src/i18n/en.ts')
    const VI = load('src/i18n/vi.ts', { './en': EN, '@/i18n/en': EN })
    const K = load('src/constants/storage.ts')
    const mk = () => {
      pinia.setActivePinia(pinia.createPinia())
      return load('src/stores/uiLang.ts', { pinia, vue, '@/i18n/en': EN, '@/i18n/vi': VI, '@/constants/storage': K, '@/utils/defaultLang': D }).useLangStore()
    }
    const KEY = K.UI_LANG_KEY
    const sample = 'welcome.start'
    // 1. trình duyệt Việt, kho trống
    store.clear(); setCalls = 0
    browser({ ui: 'vi', list: ['vi', 'en'] })
    let s = mk()
    const atCreate = s.lang
    await s.loadLang()
    const a = { atCreate, afterLoad: s.lang, wrote: setCalls, text: s.t(sample) === VI.vi[sample] && VI.vi[sample] !== EN.en[sample] }
    // 2. kho 'en' + trình duyệt Việt
    store.set(KEY, 'en'); s = mk(); await s.loadLang(); const b = s.lang
    // 3. kho 'vi' + trình duyệt Anh
    browser({ ui: 'en-US', list: ['en-US'] }); store.set(KEY, 'vi'); s = mk(); const c0 = s.lang; await s.loadLang(); const c = s.lang
    // 4. kho rác → theo trình duyệt (Anh)
    store.set(KEY, 'fr'); s = mk(); await s.loadLang(); const d = s.lang
    // 5. trình duyệt Anh, kho trống → en, không ghi
    store.clear(); setCalls = 0; s = mk(); await s.loadLang(); const e = { lang: s.lang, wrote: setCalls }
    // 6. người dùng chọn → ghi kho, lần sau giữ dù trình duyệt Việt
    browser({ ui: 'vi', list: ['vi'] }); store.clear(); setCalls = 0; s = mk(); await s.loadLang()
    await s.setLang('en')
    const stored = store.get(KEY)
    s = mk(); await s.loadLang(); const f = { stored, wrote: setCalls, lang: s.lang, text: s.t(sample) === EN.en[sample] }
    check('Y4.5 store uiLang: trình duyệt Việt + kho trống → vi ngay khi tạo và sau loadLang, KHÔNG ghi kho, t() ra tiếng Việt; kho en thắng trình duyệt Việt; kho vi thắng trình duyệt Anh; kho rác → theo trình duyệt; trình duyệt Anh → en; setLang ghi kho và được giữ',
      a.atCreate === 'vi' && a.afterLoad === 'vi' && a.wrote === 0 && a.text && b === 'en' && c0 === 'en' && c === 'vi' && d === 'en' && e.lang === 'en' && e.wrote === 0 &&
        f.stored === 'en' && f.wrote === 1 && f.lang === 'en' && f.text,
      JSON.stringify({ a, b, c0, c, d, e, f }))
  } catch (err) {
    check('Y4.5 store uiLang chạy thật', false, err.message)
  }
}

console.log('\nY4 — service worker + tài liệu (đọc mã)')
const bg = read('src', 'background.ts')
check("Y4.6 background.ts: lang lấy bằng resolveUiLang(r[UI_LANG_KEY]) (import từ @/utils/defaultLang), không còn `=== 'vi' ? 'vi' : 'en'`",
  /lang:\s*resolveUiLang\(r\[UI_LANG_KEY\]\)/.test(bg) && /import\s*\{[^}]*\bresolveUiLang\b[^}]*\}\s*from\s*'@\/utils\/defaultLang'/.test(bg) && !/r\[UI_LANG_KEY\] === 'vi' \? 'vi' : 'en'/.test(bg),
  'background.ts chưa dùng resolveUiLang')
const readme = read('README.md')
const sec = readme.slice(readme.indexOf('## What changed in 2.5.0'), readme.indexOf('## What changed in 2.4.0'))
const deploy = read('docs', 'DEPLOY-2.5.0.md')
check('Y4.7 README "What changed in 2.5.0" có gạch **Default language** (browser language, không gọi mạng, dẫn spec Y4); DEPLOY-2.5.0 có dòng + bước kiểm ngôn ngữ mặc định',
  /\*\*Default language[^*]*\*\*/.test(sec) && /browser/i.test(sec) && /specs\/Y4-default-language\.spec\.md/.test(sec) && /Ngôn ngữ mặc định/.test(deploy) && /chrome:\/\/settings\/languages/.test(deploy),
  `README: ${/\*\*Default language/.test(sec)} · DEPLOY: ${/Ngôn ngữ mặc định/.test(deploy)}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/Y4-default-language.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. Y4 đúng spec.')
