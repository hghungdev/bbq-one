/**
 * FAILING TEST — SEC15b: các ca biên của đổi mật khẩu (mất phản hồi updateUser, nhận phiên thử lại, 2FA vừa bật ở máy khác,
 * thông báo theo ngôn ngữ, dòng "đã đổi" không hiện).
 *
 * Chạy:   node specs/SEC15b-password-change-edges.test.mjs      (≈ 3 s — có các lượt chờ thử lại 400 ms)
 * GREEN sau khi áp specs/SEC15b-password-change-edges.spec.md. Cùng "máy chủ" giả với harness SEC15, thêm các kiểu lỗi mạng.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { realModule } from './real-module.mjs'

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
function loadTs(rel, mocks = {}) {
  const src = read(...rel.split('/'))
  if (!src) throw new Error(`chưa có ${rel}`)
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  const req = (s) => {
    if (s in mocks) return mocks[s]
    const real = realModule(s, req)
    if (real) return real
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
  return mod.exports
}
const errMsg = async (fn) => {
  try {
    await fn()
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
}

// ── "Máy chủ" giả ──────────────────────────────────────────────────────────────────────────────────────────────────
const EMAIL = 'sir@example.com'
const server = { password: 'old-pw-ok', mfa: false, sessions: new Map(), seq: 0, rejectNewPassword: null, updates: [], updateMode: 'ok' }
function newSession(aal) {
  const id = `s${++server.seq}`
  const s = { id, aal, access_token: `at-${id}-${aal}`, refresh_token: `rt-${id}` }
  server.sessions.set(id, s)
  return s
}
const log = []
/** Một client Supabase giả. `who` = 'main' | 'probe'. */
function makeClient(who, { failSetSession = 0 } = {}) {
  const c = { session: null, who, setSessionLeftToFail: failSetSession === true ? Infinity : Number(failSetSession) }
  const rec = (what, extra) => log.push(extra === undefined ? `${who}.${what}` : `${who}.${what}:${extra}`)
  c.auth = {
    async signInWithPassword({ email, password }) {
      rec('signIn')
      if (email !== EMAIL || password !== server.password) return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } }
      c.session = newSession('aal1')
      return { data: { session: c.session, user: { id: 'u1', email } }, error: null }
    },
    async getSession() {
      rec('getSession')
      const live = c.session && server.sessions.has(c.session.id) ? c.session : null
      return { data: { session: live }, error: null }
    },
    async setSession({ access_token, refresh_token }) {
      rec('setSession', access_token)
      if (c.setSessionLeftToFail-- > 0) return { data: { session: null, user: null }, error: { message: 'Failed to fetch', status: 0 } }
      const s = [...server.sessions.values()].find((x) => x.access_token === access_token && x.refresh_token === refresh_token)
      if (!s) return { data: { session: null, user: null }, error: { message: 'Invalid Refresh Token' } }
      c.session = s
      return { data: { session: s, user: { id: 'u1', email: EMAIL } }, error: null }
    },
    async updateUser(attrs) {
      rec('updateUser', JSON.stringify(attrs))
      if (!c.session || !server.sessions.has(c.session.id)) return { data: { user: null }, error: { message: 'Auth session missing!' } }
      if (server.mfa && c.session.aal !== 'aal2') return { data: { user: null }, error: { message: 'AAL2 session is required to update email or password when MFA is enabled.' } }
      // SEC15b (vá mock): lỗi máy chủ của auth-js luôn mang mã HTTP.
      if (server.rejectNewPassword) return { data: { user: null }, error: { message: server.rejectNewPassword, status: 422 } }
      // Kiểu lỗi mạng: '503' / 'noStatus' = máy chủ CHƯA đổi; 'lostAfterApply' = đã đổi nhưng mất phản hồi.
      if (server.updateMode === '503') return { data: { user: null }, error: { message: 'Service Unavailable', status: 503 } }
      if (server.updateMode === 'noStatus') return { data: { user: null }, error: { message: 'Unexpected token < in JSON' } }
      server.updates.push(attrs)
      server.password = attrs.password
      for (const id of [...server.sessions.keys()]) if (id !== c.session.id) server.sessions.delete(id) // LogoutAllExceptMe
      if (server.updateMode === 'lostAfterApply') return { data: { user: null }, error: { message: 'Failed to fetch', status: 0 } }
      return { data: { user: { id: 'u1', email: EMAIL } }, error: null }
    },
    async signOut(opts) {
      rec('signOut', opts?.scope ?? 'global')
      if (c.session) {
        if ((opts?.scope ?? 'global') === 'global') server.sessions.clear()
        else server.sessions.delete(c.session.id)
      }
      c.session = null
      return { error: null }
    },
    mfa: {
      async getAuthenticatorAssuranceLevel() {
        rec('aal')
        if (!c.session) return { data: { currentLevel: null, nextLevel: null, currentAuthenticationMethods: [] }, error: null }
        return { data: { currentLevel: c.session.aal, nextLevel: server.mfa ? 'aal2' : c.session.aal, currentAuthenticationMethods: [] }, error: null }
      },
      async listFactors() {
        rec('listFactors')
        const totp = server.mfa ? [{ id: 'f-1', factor_type: 'totp', status: 'verified' }] : []
        return { data: { all: totp, totp, phone: [], webauthn: [], recovery_code: [] }, error: null }
      },
      async challengeAndVerify({ factorId, code }) {
        rec('verify', `${factorId}:${code}`)
        if (factorId !== 'f-1' || code !== '123456') return { data: null, error: { message: 'Invalid TOTP code entered' } }
        const old = c.session
        server.sessions.delete(old.id)
        c.session = { ...old, aal: 'aal2', access_token: `at-${old.id}-aal2` }
        server.sessions.set(old.id, c.session)
        return { data: {}, error: null }
      },
    },
  }
  return c
}

const sessionStore = new Map()
globalThis.chrome = {
  storage: {
    session: {
      async get(k) {
        return typeof k === 'string' ? { [k]: sessionStore.get(k) } : {}
      },
      async set(o) {
        for (const [k, v] of Object.entries(o)) sessionStore.set(k, v)
      },
      async remove() {},
      async clear() {},
    },
    local: { async get() { return {} }, async set() {}, async remove() {} },
  },
}

/** Dựng một lượt: client chính đang đăng nhập (aal2 nếu bật 2FA), nạp auth.service thật. */
function setup({ mfa = false, failSetSession = 0, rejectNewPassword = null, updateMode = 'ok' } = {}) {
  server.password = 'old-pw-ok'
  server.mfa = mfa
  server.sessions.clear()
  server.updates.length = 0
  server.rejectNewPassword = rejectNewPassword
  server.updateMode = updateMode
  sessionStore.clear()
  const main = makeClient('main', { failSetSession })
  main.session = newSession(mfa ? 'aal2' : 'aal1')
  const mainBefore = main.session
  const probes = []
  const mod = loadTs('src/services/auth.service.ts', {
    '@/constants/auth': { AUTH_SESSION_DEADLINE_KEY: 'deadline', SESSION_LOGIN_TIMEOUT_MS: 1000 },
    './supabase': {
      supabase: main,
      createDetachedAuthClient: () => {
        const p = makeClient('probe')
        probes.push(p)
        return p
      },
    },
    './mfa.service': {
      mfaService: {
        // Bản cũ gọi qua đây trên client chính — ghi lại để thấy rõ khi còn dùng.
        async isPending() { log.push('main.mfaService.isPending'); return server.mfa && main.session?.aal !== 'aal2' },
        pendingIn(s) { log.push('main.mfaService.isPending'); return server.mfa && s?.aal !== 'aal2' },
        async verify(code) { log.push(`main.mfaService.verify:${code}`); if (code !== '123456') throw new Error('Invalid TOTP code entered'); main.session = { ...main.session, aal: 'aal2' } },
      },
    },
  })
  log.length = 0
  return { main, mainBefore, probes, svc: mod.authService, mod }
}
const mainCalls = () => log.filter((l) => l.startsWith('main.'))
const idx = (prefix) => log.findIndex((l) => l.startsWith(prefix))

const callsOf = (prefix) => log.filter((l) => l.startsWith(prefix)).length
/** Chạy fn, trả { err, code, isPce } — isPce: đúng lớp PasswordChangeError của module vừa nạp. */
async function run(mod, fn) {
  try {
    await fn()
    return { err: null, code: null, isPce: false }
  } catch (e) {
    return { err: e instanceof Error ? e.message : String(e), code: e?.code ?? null, isPce: typeof mod.PasswordChangeError === 'function' && e instanceof mod.PasswordChangeError }
  }
}
const NEW = 'New-pw-2026x'

console.log('SEC15b — authService.changePassword (CODE THẬT, hai client giả + máy chủ giả)')
let loaded = true
try {
  setup()
} catch (e) {
  loaded = false
  check('SEC15b.1 auth.service.ts nạp được', false, e.message)
}
if (loaded) {
  {
    const { svc, mod, main, mainBefore } = setup()
    const r = await run(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'WRONG', newPassword: NEW }))
    check("SEC15b.1 sai mật khẩu hiện tại → PasswordChangeError mã wrongCurrent, message vẫn 'Mật khẩu hiện tại không đúng.'; phiên chính nguyên",
      r.isPce && r.code === 'wrongCurrent' && r.err === 'Mật khẩu hiện tại không đúng.' && mainCalls().length === 0 && main.session === mainBefore,
      JSON.stringify(r))
  }
  for (const [label, codeIn] of [['rỗng', undefined], ['toàn khoảng trắng', '   ']]) {
    const { svc, mod, main, mainBefore } = setup({ mfa: true })
    const r = await run(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: NEW, mfaCode: codeIn }))
    check(`SEC15b.2 cần aal2 mà mã ${label} → mã mfaRequired; không probe.verify / probe.updateUser; probe.signOut(local); client chính 0 lệnh gọi, phiên chính nguyên`,
      r.isPce && r.code === 'mfaRequired' && callsOf('probe.verify') === 0 && callsOf('probe.updateUser') === 0 && log.includes('probe.signOut:local') &&
        mainCalls().length === 0 && main.session === mainBefore && server.sessions.size === 1 && server.password === 'old-pw-ok',
      `${JSON.stringify(r)} · log=${log.join(',')}`)
  }
  {
    const { svc, mod, main, mainBefore, probes } = setup({ updateMode: 'lostAfterApply' })
    const r = await run(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: NEW }))
    check('SEC15b.3 updateUser MẤT PHẢN HỒI sau khi máy chủ đã đổi → mã uncertain; client tạm KHÔNG signOut; client chính nhận phiên của client tạm (còn hiệu lực); mật khẩu máy chủ = mới',
      r.isPce && r.code === 'uncertain' && r.err === mod.PASSWORD_CHANGE_UNCERTAIN && callsOf('probe.signOut') === 0 && callsOf('main.setSession') === 1 &&
        main.session !== mainBefore && main.session === probes[0]?.session && server.sessions.has(main.session.id) && server.sessions.size === 1 && server.password === NEW,
      `${JSON.stringify(r)} · log=${log.join(',')} · phiên=${[...server.sessions.keys()].join(',')}`)
  }
  {
    const { svc, mod, main, probes } = setup({ updateMode: '503' })
    const r = await run(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: NEW }))
    check('SEC15b.4 updateUser lỗi 503 khi máy chủ CHƯA đổi → mã uncertain; client tạm không signOut; client chính có phiên hợp lệ; mật khẩu máy chủ = cũ',
      r.isPce && r.code === 'uncertain' && callsOf('probe.signOut') === 0 && main.session === probes[0]?.session && server.sessions.has(main.session.id) && server.password === 'old-pw-ok',
      `${JSON.stringify(r)} · log=${log.join(',')}`)
  }
  {
    const { svc, mod, main } = setup({ updateMode: 'noStatus' })
    const r = await run(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: NEW }))
    check('SEC15b.5 updateUser lỗi không có status (không đọc được phản hồi) → cũng uncertain, client tạm không signOut, phiên chính hợp lệ',
      r.isPce && r.code === 'uncertain' && callsOf('probe.signOut') === 0 && !!main.session && server.sessions.has(main.session.id), `${JSON.stringify(r)} · log=${log.join(',')}`)
  }
  {
    const { svc, mod, main, mainBefore } = setup({ rejectNewPassword: 'Password should be at least 10 characters.' })
    const r = await run(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'short' }))
    check('SEC15b.6 updateUser bị từ chối 422 → KHÔNG phải PasswordChangeError; thông báo nguyên văn; probe.signOut(local); client chính 0 lệnh gọi',
      !r.isPce && r.err === 'Password should be at least 10 characters.' && log.includes('probe.signOut:local') && mainCalls().length === 0 && main.session === mainBefore,
      `${JSON.stringify(r)} · log=${log.join(',')}`)
  }
  {
    const { svc, mod, main, probes } = setup({ failSetSession: 2 })
    const r = await run(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: NEW }))
    check('SEC15b.7 setSession hỏng 2 lần rồi được → thành công, đúng 3 lần gọi, phiên chính = phiên mới',
      r.err === null && callsOf('main.setSession') === 3 && main.session === probes[0]?.session && server.password === NEW, `${JSON.stringify(r)} · setSession×${callsOf('main.setSession')}`)
  }
  {
    const { svc, mod } = setup({ failSetSession: true })
    const r = await run(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: NEW }))
    check('SEC15b.8 setSession hỏng mãi → mã relogin, message = PASSWORD_CHANGED_RELOGIN, đúng 3 lần gọi, client tạm không signOut',
      r.isPce && r.code === 'relogin' && r.err === mod.PASSWORD_CHANGED_RELOGIN && callsOf('main.setSession') === 3 && callsOf('probe.signOut') === 0 && server.password === NEW,
      `${JSON.stringify(r)} · setSession×${callsOf('main.setSession')}`)
  }
}

console.log('\nSEC15b — store, i18n, giao diện, tài liệu (đọc mã)')
const store = read('src', 'stores', 'auth.ts')
const cap = (/async function changeAccountPassword\([\s\S]*?\n  \}\n/.exec(store) ?? [''])[0]
check('SEC15b.9 store: bắt PasswordChangeError; mfaRequired → refreshMfa() rồi mfa.err.codeRequired; relogin / uncertain → nạp lại phiên; dịch bằng 3 khóa settings.pwErr*',
  /import\s*\{[^}]*\bPasswordChangeError\b[^}]*\}\s*from\s*'@\/services\/auth\.service'/.test(store) && /e instanceof PasswordChangeError/.test(cap) &&
    /e\.code === 'mfaRequired'[\s\S]{0,200}refreshMfa\(\)[\s\S]{0,200}mfa\.err\.codeRequired/.test(cap) && /e\.code !== 'wrongCurrent'[\s\S]{0,260}applySession\(/.test(cap) &&
    ['settings.pwErrWrongCurrent', 'settings.pwErrRelogin', 'settings.pwErrUncertain'].every((k) => store.includes(`'${k}'`)),
  cap ? 'changeAccountPassword chưa dịch lỗi theo mã' : 'không cắt được changeAccountPassword')
const missing = []
for (const lang of ['en', 'vi']) {
  const dict = read('src', 'i18n', `${lang}.ts`)
  for (const k of ['settings.pwErrWrongCurrent', 'settings.pwErrRelogin', 'settings.pwErrUncertain']) {
    const m = new RegExp(`'${k.replace(/\./g, '\\.')}':\\s*(['"\`])([\\s\\S]*?)\\1,?\\s*\\n`).exec(dict)
    if (!m || m[2].trim().length < 10) missing.push(`${lang}:${k}`)
  }
}
check('SEC15b.10 i18n: settings.pwErrWrongCurrent / pwErrRelogin / pwErrUncertain có ở en + vi', missing.length === 0, missing.join(', '))
const modal = read('src', 'components', 'layout', 'SettingsModal.vue')
check('SEC15b.11 SettingsModal: watcher 3 ô mật khẩu chỉ tắt acctPwOk khi có ô khác rỗng (đổi xong vẫn thấy dòng "đã đổi")',
  /watch\(\[acctPwCurrent, acctPwNew, acctPwConfirm\], \(\[(\w+), (\w+), (\w+)\]\) => \{\s*if \(\1 \|\| \2 \|\| \3\) acctPwOk\.value = false\s*\}\)/.test(modal) &&
    !/watch\(\[acctPwCurrent, acctPwNew, acctPwConfirm\], \(\) => \{/.test(modal),
  'watcher vẫn tắt acctPwOk vô điều kiện')
check('SEC15b.12 DESIGN.md không còn "UTC offset"', read('DESIGN.md') !== '' && !read('DESIGN.md').includes('UTC offset'), 'còn chuỗi UTC offset')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/SEC15b-password-change-edges.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. SEC15b đúng spec.')
