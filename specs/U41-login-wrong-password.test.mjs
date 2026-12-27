/**
 * FAILING TEST — U41: hộp đăng nhập — sai mật khẩu thì xóa ô, hết con trỏ nhấp nháy, thông báo theo ngôn ngữ
 *
 * Chạy:   node specs/U41-login-wrong-password.test.mjs
 * GREEN sau khi áp specs/U41-login-wrong-password.spec.md. Hành vi thật trên Chromium: specs/e2e/u41.mjs.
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
const template = (s) => s.slice(s.indexOf('<template>'), s.lastIndexOf('</template>'))
const script = (s) => s.slice(s.indexOf('<script'), s.indexOf('</script>'))
const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const has = (k) => en.includes(`'${k}':`) && vi.includes(`'${k}':`)
const gone = (k) => !en.includes(`'${k}':`) && !vi.includes(`'${k}':`)

console.log('U41 — utils/authErrors.ts + composables/useLoginForm.ts (CODE THẬT)')
try {
  const A = load('src/utils/authErrors.ts')
  const t = (k) => `<${k}>`
  const wrong = Object.assign(new Error('Invalid login credentials'), { code: 'invalid_credentials' })
  const kinds = [wrong, { code: 'invalid_credentials', message: 'x' }, new Error('Invalid login credentials'), new TypeError('Failed to fetch'), 'NetworkError when attempting', new Error('Email not confirmed'), null, undefined].map((e) => A.authErrorKind(e))
  check('U41.1 phân loại: sai thông tin / mất mạng / lỗi khác', JSON.stringify(kinds) === JSON.stringify(['credentials', 'credentials', 'credentials', 'network', 'network', null, null, null]), JSON.stringify(kinds))
  check('U41.2 thông báo theo ngôn ngữ; lỗi khác giữ nguyên lời máy chủ', A.formatAuthErrorMessage(wrong, t) === '<login.errCredentials>' && A.formatAuthErrorMessage(new TypeError('Failed to fetch'), t) === '<login.errNetwork>' && A.formatAuthErrorMessage(new Error('Email not confirmed'), t) === 'Email not confirmed', 'sai')

  const vue = require('vue')
  const run = async (result) => {
    let focused = 0
    let sent = null
    const F = load('src/composables/useLoginForm.ts', { vue, '@/env': { isSupabaseConfigured: true, missingEnvHint: '' }, '@/stores/auth': { useAuthStore: () => ({ initError: null, login: async (e, p) => { sent = [e, p]; if (result) throw result } }) }, '@/stores/uiLang': { useLangStore: () => ({ t }) }, '@/utils/authErrors': A }).useLoginForm(() => { focused++ })
    F.email.value = ' sir@example.com '
    F.password.value = 'MatKhau-1'
    await F.submit()
    const out = { sent, pw: F.password.value, email: F.email.value, err: F.error.value, focused, loading: F.loading.value }
    F.password.value = 'm'
    await vue.nextTick()
    return { ...out, errAfterTyping: F.error.value }
  }
  const bad = await run(wrong)
  check('U41.3 sai thông tin → xóa mật khẩu, giữ email, đưa con trỏ về ô mật khẩu; gõ lại thì lời báo mất', bad.pw === '' && bad.email === ' sir@example.com ' && bad.err === '<login.errCredentials>' && bad.focused === 1 && bad.loading === false && bad.errAfterTyping === null, JSON.stringify(bad))
  const net = await run(new TypeError('Failed to fetch'))
  check('U41.4 mất mạng → GIỮ mật khẩu, không cướp con trỏ', net.pw === 'MatKhau-1' && net.focused === 0 && net.err === '<login.errNetwork>', JSON.stringify(net))
  const ok = await run(null)
  check('U41.5 đăng nhập được → xóa mật khẩu khỏi bộ nhớ (còn bước nhập mã 2FA); gửi email đã bỏ khoảng trắng', ok.pw === '' && ok.err === null && JSON.stringify(ok.sent) === JSON.stringify(['sir@example.com', 'MatKhau-1']), JSON.stringify(ok))
} catch (e) {
  check('U41.1 nạp được authErrors + useLoginForm', false, e.message)
}

console.log('\nU41 — hộp đăng nhập + trang Login')
const modal = read('src', 'components', 'auth', 'LoginModal.vue')
const page = read('src', 'pages', 'Login.vue')
check('U41.6 cả hai dùng chung useLoginForm, tự focus ô mật khẩu; không còn dãy chấm mờ trong ô mật khẩu (trông như mật khẩu cũ còn đó)',
  [modal, page].every((s) => /useLoginForm\(\(\) => passwordRef\.value\?\.focus\(\)\)/.test(s) && /ref="passwordRef"/.test(s) && !/•/.test(s)), 'chưa đủ')
check('U41.7 hết con trỏ nhấp nháy cạnh "BBQOne" + CSS của nó', !/cursor-blink/.test(modal + page + read('src', 'assets', 'styles', 'retro.css') + read('DESIGN.md')), 'còn cursor-blink')
const line = (s, k) => s.split('\n').find((l) => l.includes(`'${k}':`)) ?? ''
check('U41.8 lời báo cho người dùng, không phải cho lập trình viên; không nói rõ email hay mật khẩu sai', has('login.errCredentials') && has('login.errNetwork') && ![en, vi].some((s) => /\.env|npm run|Supabase|chrome:\/\//.test(line(s, 'login.errNetwork'))) && /email or password/i.test(line(en, 'login.errCredentials')) && /Email hoặc mật khẩu/.test(line(vi, 'login.errCredentials')) && !/npm run|\.env/.test(read('src', 'utils', 'authErrors.ts')), 'chưa đúng')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/U41-login-wrong-password.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. U41 đúng spec.')
