/**
 * FAILING TEST — P20: 11 lỗi trải nghiệm của mục Mật khẩu & mã hóa (specs/UX-REVIEW-2026-12-27.md, mục 2)
 *
 * Chạy:   node specs/P20-password-ux.test.mjs      (≈ 10 s — vài lần dẫn khóa Argon2id thật)
 * GREEN sau khi áp specs/P20-password-ux.spec.md. Hành vi thật trên Chromium: specs/e2e/p20.mjs.
 *
 * Phần script của ba panel được biên dịch và CHẠY THẬT (không DOM): gọi đúng hàm mà template gọi, đọc đúng biến template vẽ.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(path.join(ROOT, 'package.json'))
const ts = require('typescript')
const vue = require('vue')
const sfc = require('vue/compiler-sfc')

const failures = []
function check(name, ok, detail) {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(`${name}: ${detail}`)
}
/** Một ca = một hàm trả `[đạt, chi tiết]`; ném lỗi (hàm / biến chưa có) cũng là FAIL, không làm dừng cả file. */
async function kase(name, fn) {
  try {
    const [ok, detail] = await fn()
    check(name, ok, typeof detail === 'string' ? detail : JSON.stringify(detail))
  } catch (e) {
    check(name, false, `lỗi: ${e.message}`)
  }
}
const read = (...p) => {
  try {
    return fs.readFileSync(path.join(ROOT, ...p), 'utf8')
  } catch {
    return ''
  }
}
const toJs = (src) => ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
function evaluate(js, mocks, label) {
  const mod = { exports: {} }
  const req = (s) => {
    if (s in mocks) return mocks[s]
    throw new Error(`Unmocked import in ${label}: ${s}`)
  }
  new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
  return mod.exports
}
const load = (rel, mocks = {}) => evaluate(toJs(read(...rel.split('/'))), mocks, rel)

// ─── Môi trường tối thiểu cho script của component ──────────────────────────────────────────────────────────────
globalThis.HTMLInputElement = class {}
globalThis.HTMLTextAreaElement = class {}
globalThis.InputEvent = class {}
globalThis.document = { activeElement: null }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const { en } = load('src/i18n/en.ts')
const { vi } = load('src/i18n/vi.ts', { './en': { en } })
const argon2 = await import('@noble/hashes/argon2.js')
const C = load('src/utils/textCrypto.ts', { '@noble/hashes/argon2.js': argon2 })

/** Nhật ký hẹn xóa clipboard; `clip.ok = false` = trình duyệt chặn ghi clipboard. */
const clip = { ok: true, log: [] }
Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  value: { clipboard: { writeText: () => (clip.ok ? Promise.resolve() : Promise.reject(new Error('blocked'))) } },
})
globalThis.chrome = { runtime: { sendMessage: () => Promise.resolve({ ok: false }) } }
const clipboard = load('src/utils/clipboard.ts', {
  '@/services/clipboardClear.service': {
    requestClipboardClear: async () => void clip.log.push('hẹn'),
    requestClipboardClearCancel: async () => void clip.log.push('hủy'),
  },
})

const scopes = []
/** Biên dịch phần script của component, chạy `setup()` thật; trả về đúng các biến / hàm mà template nhìn thấy. */
function mount(name, { lang = 'vi', crypto: cryptoModule = C } = {}) {
  const rel = `src/components/tools/${name}.vue`
  const { descriptor } = sfc.parse(read(...rel.split('/')), { filename: `${name}.vue` })
  const { content } = sfc.compileScript(descriptor, { id: name, inlineTemplate: false })
  const table = lang === 'vi' ? vi : en
  const t = (key, params = {}) => Object.entries(params).reduce((s, [k, v]) => s.replace(`{${k}}`, () => String(v)), table[key] ?? `??${key}`)
  const mocks = {
    vue: { ...vue, onMounted: () => {}, onBeforeUnmount: () => {} },
    '@/components/ui/AppIcon.vue': {}, '@/components/ui/RetroButton.vue': {},
    '@/components/tools/RandomPasswordPanel.vue': {}, '@/components/tools/SitePasswordPanel.vue': {},
    '@/stores/uiLang': { useLangStore: () => ({ t }) },
    '@/utils/clipboard': clipboard,
    '@/services/clipboardClear.service': { requestClipboardClearCancel: async () => {} },
    '@/utils/passwordStrength': load('src/utils/passwordStrength.ts'),
    '@/utils/textCrypto': cryptoModule,
    '@/utils/randomPassword': load('src/utils/randomPassword.ts'),
    '@/utils/sitePassword': load('src/utils/sitePassword.ts', { '@noble/hashes/argon2.js': argon2 }),
  }
  const scope = vue.effectScope()
  scopes.push(scope)
  return scope.run(() => vue.proxyRefs(evaluate(toJs(content), mocks, rel).default.setup({}, { expose: () => {}, emit: () => {} })))
}
/** Ô nhập giả: ghi lại focus / select. */
const field = (props = {}) => Object.assign(new HTMLInputElement(), {
  type: 'text', readOnly: false, value: '', selectionStart: 0, selectionEnd: 0, calls: [],
  focus() { this.calls.push('focus') }, select() { this.calls.push('select') },
}, props)
const press = (target, props = {}) => {
  const e = { key: 'Enter', target, ctrlKey: false, metaKey: false, repeat: false, isComposing: false, prevented: false, preventDefault() { this.prevented = true }, ...props }
  return e
}
const template = (name) => {
  const s = read('src', 'components', 'tools', `${name}.vue`)
  return s.slice(s.indexOf('<template>'), s.lastIndexOf('</template>'))
}
/** Cả thẻ tự đóng `<… id="…" … />` (thuộc tính có thể chứa dấu >). */
const tagOf = (tpl, id) => {
  const at = tpl.indexOf(`id="${id}"`)
  return at < 0 ? '' : tpl.slice(tpl.lastIndexOf('<', at), tpl.indexOf('/>', at))
}
const PW = 'mat-khau-thu-1'

console.log('P1 — tự chép bí mật đang hiện cũng được hẹn xóa 60 giây')
await kase('P20.1 guardSecretCopy (CODE THẬT): đang hiện + có bôi đen (kể cả một phần) → hẹn; đang ẩn / chưa bôi đen / cắt ở ô chỉ đọc → không hẹn', () => {
  const run = (type, props) => {
    clip.log = []
    const r = clipboard.guardSecretCopy({ type, target: field(props) })
    return `${r}:${clip.log.join('+') || '—'}`
  }
  const sel = { selectionStart: 0, selectionEnd: 9 }
  const got = [
    run('copy', sel), run('copy', { selectionStart: 2, selectionEnd: 5 }), run('copy', { ...sel, readOnly: true, type: 'textarea' }), run('cut', sel),
    run('copy', { ...sel, type: 'password' }), run('copy', {}), run('cut', { ...sel, readOnly: true }),
  ]
  return [got.join(' ') === 'true:hẹn true:hẹn true:hẹn true:hẹn false:— false:— false:—', got.join(' ')]
})
await kase('P20.2 cả năm ô bí mật nối vào sự kiện copy (hai ô gõ được có thêm cut); ô "Văn bản cần mã hóa" và chuỗi ĐÃ mã hóa thì không hẹn', async () => {
  const [r, s, a] = ['RandomPasswordPanel', 'SitePasswordPanel', 'AesTool'].map(template)
  const wired = [tagOf(r, 'randpw-output'), tagOf(s, 'sitepw-output'), tagOf(s, 'sitepw-master'), tagOf(a, 'aes-password'), tagOf(a, 'aes-output')].map((x) => /@copy="onManualCopy/.test(x))
  const cut = [tagOf(s, 'sitepw-master'), tagOf(a, 'aes-password')].map((x) => /@cut="onManualCopy/.test(x))
  const aes = mount('AesTool')
  const e = { type: 'copy', target: field({ readOnly: true, selectionEnd: 4 }) }
  clip.log = []
  aes.mode = 'encrypt'
  await vue.nextTick()
  aes.onManualCopy('output', e)
  const plain = clip.log.length
  aes.mode = 'decrypt'
  await vue.nextTick()
  aes.onManualCopy('output', e)
  return [wired.every(Boolean) && cut.every(Boolean) && !/@copy/.test(tagOf(a, 'aes-input')) && plain === 0 && clip.log.join() === 'hẹn' && aes.copied === 'output', { wired, cut, plain, log: clip.log, copied: aes.copied }]
})

console.log('\nP2, P3, P4 — ô mật khẩu của Mã hóa / Giải mã')
await kase('P20.3 xúc xắc: hiện mật khẩu vừa tạo; tự gõ → ẩn lại; đổi Mã hóa ↔ Giải mã → ẩn lại; người dùng tự bấm 👁 thì gõ tiếp vẫn hiện', async () => {
  const a = mount('AesTool')
  a.mode = 'encrypt'
  await vue.nextTick()
  const type = (value, isComposing = false) => a.onPasswordInput({ target: field({ value }), isComposing })
  a.onGenerate()
  const made = a.showPassword && a.password.length === 20
  type('đang ghép', true)
  const composing = a.showPassword
  type('b')
  const typed = a.showPassword
  a.onGenerate()
  a.mode = 'decrypt'
  await vue.nextTick()
  const switched = a.showPassword
  a.togglePassword()
  type('tự gõ')
  const eye = a.showPassword
  return [made && composing && !typed && !switched && eye && a.password === 'tự gõ', { made, composing, typed, switched, eye }]
})
await kase('P20.4 sai mật khẩu → con trỏ ở ô mật khẩu, chữ cũ được BÔI ĐEN (gõ lại là thay hẳn)', async () => {
  const a = mount('AesTool')
  const payload = await C.encryptText('nội dung thử', PW)
  a.mode = 'decrypt'
  await vue.nextTick()
  a.passwordRef = field()
  a.panes.decrypt.input = payload
  a.setPassword('sai-mat-khau-1')
  await a.run()
  return [a.panes.decrypt.error === 'auth' && a.passwordRef.calls.join() === 'focus,select' && a.password === 'sai-mat-khau-1', { error: a.panes.decrypt.error, calls: a.passwordRef.calls }]
})
await kase('P20.5 Enter ở ô mật khẩu chạy đúng MỘT lần khi đang bận / phím bị giữ; ở ô văn bản Enter vẫn xuống dòng, Ctrl + Enter chạy', async () => {
  let calls = 0
  let release
  const gate = () => new Promise((r) => { release = r })
  const a = mount('AesTool', { crypto: { ...C, encryptText: async () => { calls++; await gate(); return 'bbqaes:1:x' } } })
  a.mode = 'encrypt'
  await vue.nextTick()
  a.passwordRef = field()
  a.panes.encrypt.input = 'x'
  a.setPassword(PW)
  const text = new HTMLTextAreaElement()
  const newline = press(text)
  a.onKeydown(newline)
  const n0 = calls
  a.onKeydown(press(a.passwordRef, { isComposing: true }))
  a.onKeydown(press(a.passwordRef, { repeat: true }))
  const n1 = calls
  a.onKeydown(press(a.passwordRef))
  const first = calls
  a.onKeydown(press(a.passwordRef))
  a.onKeydown(press(text, { ctrlKey: true }))
  const n2 = calls
  release()
  await wait(5)
  a.onKeydown(press(text, { ctrlKey: true }))
  const n3 = calls
  release()
  await wait(5)
  return [n0 === 0 && !newline.prevented && n1 === 0 && first === 1 && n2 === 1 && n3 === 2, { n0, newlinePrevented: newline.prevented, n1, first, n2, n3 }]
})

console.log('\nP5, P6 — chuỗi dán vào Giải mã')
const TEXT = 'nội dung thử — hai dòng\n🔐'
const P = await C.encryptText(TEXT, PW)
const outcome = async (payload) => {
  try {
    return (await C.decryptText(payload, PW)).text === TEXT ? 'ok' : 'sai chữ'
  } catch (e) {
    return e.code ?? e.message
  }
}
await kase('P20.6 ô trống / toàn khoảng trắng → "emptyText"; giao diện nói "dán chuỗi đã mã hóa" (Giải mã) và "nhập văn bản" (Mã hóa), không nói "không phải chuỗi"', async () => {
  const codes = [await outcome(''), await outcome(' \n\t ')]
  const said = []
  for (const lang of ['vi', 'en']) {
    const a = mount('AesTool', { lang })
    for (const m of ['decrypt', 'encrypt']) {
      a.mode = m
      await vue.nextTick()
      await a.run()
      said.push(a.errorText)
    }
  }
  return [codes.join() === 'emptyText,emptyText' && said[0] === vi['crypto.error.emptyCipher'] && said[1] === vi['crypto.error.emptyText'] && said[2] === en['crypto.error.emptyCipher'] && said[3] === en['crypto.error.emptyText'] && said.every(Boolean), { codes, said }]
})
await kase('P20.7 một chuỗi bọc trong dấu ngoặc / "> " / dấu câu cuối / xuống dòng (và kết hợp) → giải được, tự nhận "bbq1"', async () => {
  const lines = P.match(/.{1,40}/g)
  const wraps = {
    'ngoặc kép': `"${P}"`, 'ngoặc cong': `“${P}”`, "ngoặc đơn '": `'${P}'`, '«»': `«${P}»`, '( )': `(${P})`, '< >': `<${P}>`, '``` ```': `\`\`\`\n${P}\n\`\`\``,
    'dấu chấm': `${P}.`, '",': `"${P}",`, 'ba chấm': `${P}…`, '!': ` ${P} !\n`,
    '> một dòng': `> ${P}`, '> nhiều dòng': lines.map((l) => `> ${l}`).join('\n'), '>> lồng, CRLF': lines.map((l) => `>> > ${l}`).join('\r\n'),
    '> + ngoặc + dòng trích trống': `>\n> "${lines.join('\n> ')}".\n>`,
  }
  const bad = []
  for (const [k, v] of Object.entries(wraps)) {
    const r = await outcome(v)
    if (r !== 'ok' || C.detectTextCryptoFormat(v) !== 'bbq1') bad.push(`${k}: ${r}`)
  }
  return [bad.length === 0, bad.join(' | ')]
})
await kase('P20.8 hơn một chuỗi → "multiple" (không đoán, không dẫn khóa), có lời báo; chữ lạ, "=" ở cuối, phiên bản lạ, thiếu thân → vẫn "format"', async () => {
  const many = [await outcome(`${P}\n${P}`), await outcome(`> ${P}\n\n"${P}"`), await outcome(`${P} ${P.slice(0, 30)}`)]
  const other = [await outcome('"chữ thường"'), await outcome(`${P}=`), await outcome(P.replace('bbqaes:1:', 'bbqaes:2:')), await outcome('"bbqaes:1:"'), await outcome('>')]
  const a = mount('AesTool')
  a.mode = 'decrypt'
  await vue.nextTick()
  a.panes.decrypt.input = `${P}\n${P}`
  a.setPassword(PW)
  await a.run()
  return [many.every((c) => c === 'multiple') && other.every((c) => c === 'format') && a.errorText === vi['crypto.error.multiple'] && !!en['crypto.error.multiple'], { many, other, said: a.errorText }]
})
await kase('P20.9 800.000 ký tự toàn dấu câu / dấu trích dẫn / xuống dòng Unicode không làm treo (< 1 giây mỗi lần)', () => {
  const N = 800_000
  const slow = Object.entries({ '.': `a${'.'.repeat(N)}a`, '"': `${'"'.repeat(N)}bbqaes:1:${'"'.repeat(9)}`, '>': '>'.repeat(N), ' ': `${' '.repeat(N)}x`, 'U+2028': '\u2028'.repeat(N) })
    .map(([k, v]) => { const t = performance.now(); C.detectTextCryptoFormat(v); return [k, Math.round(performance.now() - t)] })
    .filter(([, ms]) => ms > 1000)
  return [typeof C.detectTextCryptoFormat === 'function' && slow.length === 0, slow]
})

console.log('\nP7, P8 — chữ đúng với việc đang xảy ra')
await kase('P20.10 dòng tóm tắt ghi tên tài khoản (đúng dạng đem đi tính), có hoặc không có tên trang; bỏ trống thì không thừa dấu "·"', async () => {
  const lines = []
  for (const lang of ['vi', 'en']) {
    const s = mount('SitePasswordPanel', { lang })
    for (const [site, account] of [['', ''], ['Trang-Thu.example', ''], ['trang-thu.example', ' Ten-Thu '], ['', 'ten-thu']]) {
      Object.assign(s.form, { site, account })
      lines.push(s.summary)
    }
  }
  const tail = { vi: '20 ký tự · a–z A–Z 0–9 !@# · lần 1', en: '20 characters · a–z A–Z 0–9 !@# · change no. 1' }
  const want = ['vi', 'en'].flatMap((l) => ['', 'trang-thu.example · ', 'trang-thu.example · ten-thu · ', 'ten-thu · '].map((x) => x + tail[l]))
  return [JSON.stringify(lines) === JSON.stringify(want), lines]
})
await kase('P20.11 không chép được mật khẩu: đang ẩn → bảo HIỆN trước rồi mới Ctrl+C; đang hiện → bảo Ctrl+C', async () => {
  clip.ok = false
  const warn = console.warn
  console.warn = () => {}
  try {
    const out = []
    const r = mount('RandomPasswordPanel')
    r.generate()
    await r.copy()
    out.push(r.errorText)
    r.showPassword = true
    out.push(r.errorText)
    const a = mount('AesTool')
    a.mode = 'encrypt'
    await vue.nextTick()
    a.setPassword(PW)
    await a.copy('password')
    out.push(a.errorText)
    a.togglePassword()
    out.push(a.errorText)
    const hidden = vi['sitepw.error.copy']
    const shown = vi['crypto.error.copy']
    return [/hiện mật khẩu/i.test(hidden) && JSON.stringify(out) === JSON.stringify([hidden, shown, hidden, shown]), out]
  } finally {
    clip.ok = true
    console.warn = warn
  }
})

console.log('\nP9, P10, P11 — hình thức (số đo thật: specs/e2e/p20.mjs)')
const css = read('src', 'components', 'tools', 'AesTool.vue')
const darkOn = (/html\[data-theme='dark'\] \.aes__mode--on \{([^}]*)\}/.exec(css) ?? ['', ''])[1]
check('P20.12 nền tối: nhãn chế độ đang chọn có màu chữ riêng, sáng hơn --accent', /(?:^|[\s;])color:\s*(?!var\(--accent\))/.test(darkOn), darkOn.replace(/\s+/g, ' '))
const app = read('src', 'pages', 'App.vue')
check('P20.13 thanh dọc: bấm chuột xong thì tooltip của mục đó ẩn, rê vào lại thì hiện; focus bàn phím vẫn thấy tooltip',
  /@mousedown="railTipOff = tab\.id"/.test(app) && /@mouseenter="railTipOff = null"/.test(app) && /'shell__rail-item--tip-off': railTipOff === tab\.id/.test(app) &&
    /\.shell__rail-item--tip-off:not\(:focus-visible\) \.shell__rail-tip \{\s*opacity: 0;/.test(app), 'App.vue chưa ẩn tooltip sau khi bấm')
const site = template('SitePasswordPanel')
check('P20.14 cảnh báo vàng "chưa có tên trang" chỉ hiện khi khối nâng cao đóng; mở khối thì lời nhắc ngắn nằm cạnh ô Trang web (chỗ chừa sẵn)',
  /v-if="!hasSite && !advancedOpen" id="sitepw-no-site"/.test(site) && /id="sitepw-site-normalized"[\s\S]{0,700}sitepw\.noSiteShort/.test(site) &&
    /mọi nơi/.test(vi['sitepw.noSiteShort'] ?? '') && /everywhere/.test(en['sitepw.noSiteShort'] ?? ''), 'SitePasswordPanel.vue chưa đổi chỗ lời nhắc')

console.log('\nKhông được đổi')
await kase('P20.15 không lưu gì; không quyền mới; tiền tố + tham số AES và thuật toán mật khẩu phiên bản 1 y nguyên', async () => {
  const S = load('src/utils/sitePassword.ts', { '@noble/hashes/argon2.js': argon2 })
  const v1 = await S.deriveSitePassword({ master: 'correct horse battery staple', site: 'facebook.com' })
  const manifest = JSON.parse(read('public', 'manifest.json'))
  const stored = ['AesTool', 'RandomPasswordPanel', 'SitePasswordPanel'].filter((n) => /chrome\.storage|localStorage|sessionStorage|\bfetch\(/.test(read('src', 'components', 'tools', `${n}.vue`)))
  return [v1 === 'N@@@o%TZ@nQbTQ$f@ti2' && C.TEXT_CRYPTO_PREFIX === 'bbqaes:1:' && JSON.stringify(C.TEXT_CRYPTO_ARGON2) === '{"memoryKiB":65536,"passes":3,"parallelism":1}' && stored.length === 0 &&
    manifest.permissions.join() === 'storage,unlimitedStorage,contextMenus,alarms,clipboardWrite,offscreen,bookmarks,downloads', { v1, stored, permissions: manifest.permissions }]
})
scopes.forEach((s) => s.stop())

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/P20-password-ux.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. P20 đúng spec.')
process.exit(0)
