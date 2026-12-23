/**
 * FAILING TEST — SEC20b: hủy hẹn xóa clipboard khi chép thứ không bí mật, dòng báo 4 giây, build phát hành bắt buộc ghim CSP.
 *
 * Chạy:   node specs/SEC20b-clipboard-cancel-store-build.test.mjs
 * GREEN sau khi áp specs/SEC20b-clipboard-cancel-store-build.spec.md.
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
function load(rel, { mocks = {}, chrome = undefined, navigator = undefined } = {}) {
  const src = read(...rel.split('/'))
  if (!src) throw new Error(`chưa có ${rel}`)
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  const req = (s) => {
    if (s in mocks) return mocks[s]
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  const quiet = { ...console, warn: () => {} }
  new Function('require', 'module', 'exports', 'document', 'chrome', 'navigator', 'console', js)(req, mod, mod.exports, undefined, chrome, navigator, quiet)
  return mod.exports
}
const script = (src) => src.slice(0, src.indexOf('<template>'))

console.log('1 — hủy hẹn xóa khi chép thứ không bí mật')
let ok1 = false
let d1 = ''
try {
  const calls = { clear: [], send: [] }
  const S = load('src/services/clipboardClear.service.ts', {
    chrome: {
      alarms: { create: () => Promise.resolve(), clear: (n) => { calls.clear.push(n); return Promise.resolve(true) } },
      runtime: { sendMessage: (m) => { calls.send.push(m); return Promise.reject(new Error('no receiver')) } },
    },
  })
  await S.cancelClipboardClear()
  let threw = false
  try {
    await S.requestClipboardClearCancel()
  } catch {
    threw = true
  }
  ok1 = S.CLIPBOARD_CLEAR_CANCEL_MESSAGE === 'cancel-clipboard-clear' && calls.clear.join(',') === 'bbqone-clipboard-clear' &&
    JSON.stringify(calls.send) === '[{"type":"cancel-clipboard-clear"}]' && threw === false &&
    S.isCancelClipboardClearMessage({ type: 'cancel-clipboard-clear' }) === true && S.isCancelClipboardClearMessage({ type: 'schedule-clipboard-clear' }) === false &&
    S.isCancelClipboardClearMessage(null) === false && S.isScheduleClipboardClearMessage({ type: 'cancel-clipboard-clear' }) === false
  d1 = JSON.stringify(calls)
} catch (e) {
  d1 = e.message
}
check('SEC20b.1 clipboardClear.service (chạy thật): cancelClipboardClear xóa alarm bbqone-clipboard-clear; requestClipboardClearCancel gửi { type } + nuốt lỗi; hai loại message không lẫn nhau', ok1, d1)

let ok2 = false
let d2 = ''
try {
  const run = async (writeOk, fn) => {
    const log = []
    const C = load('src/utils/clipboard.ts', {
      mocks: { '@/services/clipboardClear.service': { requestClipboardClear: async () => { log.push('hẹn') }, requestClipboardClearCancel: async () => { log.push('hủy') } } },
      navigator: { clipboard: { writeText: () => (writeOk ? Promise.resolve() : Promise.reject(new Error('denied'))) } },
      chrome: { runtime: { sendMessage: () => Promise.resolve({ ok: false, error: 'x' }) } },
    })
    const r = await C[fn]('abc')
    await new Promise((res) => setTimeout(res, 20))
    return `${r}:${log.join('+') || '—'}`
  }
  const got = [await run(true, 'copyTextToClipboard'), await run(true, 'copySecretToClipboard'), await run(false, 'copyTextToClipboard'), await run(false, 'copySecretToClipboard')]
  ok2 = got.join(' | ') === 'true:hủy | true:hẹn | false:— | false:—'
  d2 = got.join(' | ')
} catch (e) {
  d2 = e.message
}
check('SEC20b.2 clipboard.ts (chạy thật): chép thường OK → HỦY hẹn; chép bí mật OK → HẸN (không hủy); chép thất bại → không gọi gì', ok2, d2)

const bg = read('src', 'background.ts')
const onMsg = (/chrome\.runtime\.onMessage\.addListener\([\s\S]*?\n\}\)\n/.exec(bg) ?? [''])[0]
const entered = (/chrome\.omnibox\.onInputEntered\.addListener\([\s\S]*?\n\}\)\n/.exec(bg) ?? [''])[0]
check('SEC20b.3 background.ts: nhánh message hủy (trước "Unknown message type"); Alt+Enter thanh địa chỉ chép xong → cancelClipboardClear()',
  /isCancelClipboardClearMessage\(msg\)/.test(onMsg) && /cancelClipboardClear\(\)/.test(onMsg) &&
    onMsg.indexOf('isCancelClipboardClearMessage(msg)') < onMsg.indexOf('Unknown message type') &&
    /copyViaOffscreen\(noteCopyText\(/.test(entered) && /cancelClipboardClear\(\)/.test(entered),
  'background.ts chưa nối')

console.log('\n2 — dòng báo 4 giây')
const panels = ['RandomPasswordPanel', 'SitePasswordPanel', 'AesTool'].map((n) => [n, script(read('src', 'components', 'tools', `${n}.vue`))])
const badPanels = panels.filter(([, s]) => !/const SECRET_COPIED_MS = 4000\b/.test(s) || (s.match(/SECRET_COPIED_MS/g) ?? []).length < 2).map(([n]) => n)
check('SEC20b.4 ba panel: SECRET_COPIED_MS = 4000 và dùng nó cho lần chép bí mật (AesTool vẫn giữ COPIED_MS cho chuỗi đã mã hóa)',
  badPanels.length === 0 && /COPIED_MS = 1500/.test(panels[2][1]), `thiếu: ${badPanels.join(', ') || '—'}`)

console.log('\n3 — build phát hành bắt buộc ghim CSP')
let pkg = {}
try {
  pkg = JSON.parse(read('package.json'))
} catch { /* giữ {} */ }
const vite = read('vite.config.ts')
const deploy = read('docs', 'DEPLOY-2.4.0.md')
const readme = read('README.md')
check('SEC20b.5 scripts build:store + prebuild:store; vite.config ném lỗi khi mode "store" mà chưa ghim; DEPLOY + README dùng npm run build:store',
  pkg.scripts?.['build:store'] === 'vue-tsc -b && vite build --mode store' && pkg.scripts?.['prebuild:store'] === pkg.scripts?.prebuild &&
    pkg.scripts?.build === 'vue-tsc -b && vite build' &&
    /mode === 'store'/.test(vite) && /throw new Error\(/.test(vite) && /build:store/.test(vite) && /VITE_SUPABASE_URL/.test(vite) &&
    /```powershell\nnpm run build:store\n```/.test(deploy) && !/```powershell\nnpm run build\n```/.test(deploy) && /\| `npm run build:store` \|/.test(readme),
  `scripts: ${pkg.scripts?.['build:store']} · deploy ${/npm run build:store/.test(deploy)}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/SEC20b-clipboard-cancel-store-build.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. SEC20b đúng spec.')
