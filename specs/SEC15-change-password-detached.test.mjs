/**
 * FAILING TEST — SEC15: đổi mật khẩu tài khoản không làm tụt phiên đang dùng (dựng trên client tạm, thành công mới thay phiên).
 *
 * Chạy:   node specs/SEC15-change-password-detached.test.mjs
 * GREEN sau khi áp specs/SEC15-change-password-detached.spec.md.
 *
 * Nạp `src/services/auth.service.ts` THẬT với hai Supabase giả (client chính + client tạm) dùng chung một "máy chủ" giả:
 * máy chủ giữ mật khẩu, factor 2FA và danh sách phiên; đổi mật khẩu thu hồi mọi phiên khác (như GoTrue `LogoutAllExceptMe`).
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
const server = { password: 'old-pw-ok', mfa: false, sessions: new Map(), seq: 0, rejectNewPassword: null, updates: [] }
function newSession(aal) {
  const id = `s${++server.seq}`
  const s = { id, aal, access_token: `at-${id}-${aal}`, refresh_token: `rt-${id}` }
  server.sessions.set(id, s)
  return s
}
const log = []
/** Một client Supabase giả. `who` = 'main' | 'probe'. */
function makeClient(who, { failSetSession = false } = {}) {
  const c = { session: null, who }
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
      if (failSetSession) return { data: { session: null, user: null }, error: { message: 'Failed to fetch' } }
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
      server.updates.push(attrs)
      server.password = attrs.password
      for (const id of [...server.sessions.keys()]) if (id !== c.session.id) server.sessions.delete(id) // LogoutAllExceptMe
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
function setup({ mfa = false, failSetSession = false, rejectNewPassword = null } = {}) {
  server.password = 'old-pw-ok'
  server.mfa = mfa
  server.sessions.clear()
  server.updates.length = 0
  server.rejectNewPassword = rejectNewPassword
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

// ── SEC15.1 client tạm ─────────────────────────────────────────────────────────────────────────────────────────────
console.log('SEC15 — services/supabase.ts')
const sb = read('src', 'services', 'supabase.ts')
const mainBlock = (sb.match(/export const supabase = createClient\([\s\S]*?\n\}\)/) || [''])[0]
const detached = (sb.match(/export function createDetachedAuthClient\(\)[\s\S]*?\n\}\n/) || [''])[0]
check('SEC15.1 createDetachedAuthClient: persistSession false, autoRefreshToken false, detectSessionInUrl false, storageKey riêng, không storage / lock; khối client chính đứng trước và không đổi',
  detached !== '' && /persistSession:\s*false/.test(detached) && /autoRefreshToken:\s*false/.test(detached) && /detectSessionInUrl:\s*false/.test(detached) &&
    /storageKey:\s*'bbqone-detached-auth'/.test(detached) && !/\bstorage\s*:/.test(detached) && !/\block\s*:/.test(detached) &&
    /createClient\(SUPABASE_URL, SUPABASE_ANON_KEY,/.test(detached) && mainBlock !== '' && sb.indexOf(mainBlock) < sb.indexOf(detached) &&
    /storage:\s*chromeSessionStorageAdapter/.test(mainBlock) && /persistSession:\s*true/.test(mainBlock) && /autoRefreshToken:\s*true/.test(mainBlock),
  detached ? 'tùy chọn của client tạm chưa đúng' : 'chưa có createDetachedAuthClient')

// ── SEC15.2…7 hành vi ──────────────────────────────────────────────────────────────────────────────────────────────
console.log('\nSEC15 — authService.changePassword (CODE THẬT, hai client giả + máy chủ giả)')
let loaded = true
try {
  setup()
} catch (e) {
  loaded = false
  check('SEC15.2 auth.service.ts nạp được', false, e.message)
}
if (loaded) {
  {
    const { main, mainBefore, probes, svc } = setup()
    const err = await errMsg(() => svc.changePassword({ email: EMAIL, currentPassword: 'WRONG', newPassword: 'New-pw-2026x' }))
    check('SEC15.2 sai mật khẩu hiện tại → "Mật khẩu hiện tại không đúng."; client chính 0 lệnh gọi; phiên chính nguyên',
      err === 'Mật khẩu hiện tại không đúng.' && mainCalls().length === 0 && main.session === mainBefore && server.sessions.has(mainBefore.id) &&
        probes.length === 1 && server.password === 'old-pw-ok',
      `err=${err} · log=${log.join(',')}`)
  }
  {
    const { main, mainBefore, probes, svc } = setup()
    const err = await errMsg(() => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'New-pw-2026x' }))
    const upd = server.updates[0] ?? {}
    const order = [idx('probe.signIn'), idx('probe.updateUser'), idx('main.setSession')]
    check('SEC15.3 không 2FA: probe.signIn → probe.updateUser({ password, current_password }) → main.setSession; client chính chỉ gọi setSession; client tạm không signOut; phiên chính = phiên mới còn hiệu lực; ghi hạn phiên',
      err === null && order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])) && upd.password === 'New-pw-2026x' && upd.current_password === 'old-pw-ok' &&
        mainCalls().every((l) => l.startsWith('main.setSession')) && mainCalls().length === 1 && !log.some((l) => l.startsWith('probe.signOut')) &&
        main.session !== mainBefore && main.session === probes[0]?.session && server.sessions.has(main.session.id) && !server.sessions.has(mainBefore.id) &&
        server.password === 'New-pw-2026x' && typeof sessionStore.get('deadline') === 'number',
      `err=${err} · log=${log.join(',')}`)
  }
  {
    const { main, mainBefore, svc } = setup({ mfa: true })
    const err = await errMsg(() => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'New-pw-2026x', mfaCode: '000000' }))
    check('SEC15.4 có 2FA, SAI mã → lỗi; probe.updateUser không gọi; probe.signOut(local); client chính 0 lệnh gọi, phiên chính vẫn aal2 còn hiệu lực; mật khẩu chưa đổi',
      err !== null && /invalid/i.test(err) && idx('probe.updateUser') === -1 && log.includes('probe.signOut:local') && mainCalls().length === 0 &&
        main.session === mainBefore && main.session.aal === 'aal2' && server.sessions.has(mainBefore.id) && server.sessions.size === 1 && server.password === 'old-pw-ok',
      `err=${err} · log=${log.join(',')} · phiên còn=${[...server.sessions.keys()].join(',')}`)
  }
  {
    const { main, mainBefore, svc } = setup({ mfa: true })
    const err = await errMsg(() => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'New-pw-2026x', mfaCode: ' 123456 ' }))
    const order = [idx('probe.signIn'), idx('probe.verify:f-1:123456'), idx('probe.updateUser'), idx('main.setSession')]
    check('SEC15.5 có 2FA, đúng mã (cắt khoảng trắng): probe.signIn → probe.verify → probe.updateUser → main.setSession; phiên chính sau cùng aal2, phiên cũ bị thu hồi',
      err === null && order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1])) && mainCalls().length === 1 && main.session.aal === 'aal2' &&
        main.session !== mainBefore && !server.sessions.has(mainBefore.id) && server.sessions.size === 1 && server.password === 'New-pw-2026x',
      `err=${err} · log=${log.join(',')}`)
  }
  {
    const { main, mainBefore, svc } = setup({ rejectNewPassword: 'Password should be at least 10 characters.' })
    const err = await errMsg(() => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'short' }))
    check('SEC15.6 máy chủ từ chối mật khẩu mới → lỗi nguyên văn; probe.signOut(local); client chính 0 lệnh gọi, phiên chính nguyên',
      err === 'Password should be at least 10 characters.' && log.includes('probe.signOut:local') && mainCalls().length === 0 && main.session === mainBefore &&
        server.sessions.has(mainBefore.id) && server.sessions.size === 1,
      `err=${err} · log=${log.join(',')}`)
  }
  {
    const { svc, mod } = setup({ failSetSession: true })
    const err = await errMsg(() => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'New-pw-2026x' }))
    check('SEC15.7 setSession lỗi sau khi đã đổi → lỗi PASSWORD_CHANGED_RELOGIN (nhắc đăng nhập lại bằng mật khẩu mới); client tạm KHÔNG signOut',
      typeof mod.PASSWORD_CHANGED_RELOGIN === 'string' && err === mod.PASSWORD_CHANGED_RELOGIN && /đăng nhập lại/i.test(err ?? '') &&
        !log.some((l) => l.startsWith('probe.signOut')) && server.password === 'New-pw-2026x',
      `err=${err} · log=${log.join(',')}`)
  }
}

// ── SEC15.8 mã nguồn ───────────────────────────────────────────────────────────────────────────────────────────────
console.log('\nSEC15 — mã nguồn')
const svcSrc = read('src', 'services', 'auth.service.ts')
const cp = (/async changePassword\(params: \{[\s\S]*?\n  \},\n/.exec(svcSrc) ?? [''])[0]
check("SEC15.8 changePassword: không còn supabase.auth.signInWithPassword / supabase.auth.updateUser / mfaService; signOut của client tạm dùng scope: 'local'",
  cp !== '' && !/supabase\.auth\.signInWithPassword/.test(cp) && !/supabase\.auth\.updateUser/.test(cp) && !/mfaService\./.test(cp) &&
    /createDetachedAuthClient\(\)/.test(cp) && /signOut\(\{\s*scope:\s*'local'\s*\}\)/.test(cp) &&
    // SEC15b (đổi có chủ đích): setSession nằm trong hàm adoptSession (có thử lại) — vẫn phải ở cùng file.
    (/supabase\.auth\.setSession\(/.test(cp) || /adoptSession\(/.test(cp)) && /supabase\.auth\.setSession\(/.test(svcSrc),
  cp ? 'còn gọi trên client chính / thiếu client tạm' : 'không cắt được changePassword')
const store = read('src', 'stores', 'auth.ts')
const cap = (/async function changeAccountPassword\([\s\S]*?\n  \}\n/.exec(store) ?? [''])[0]
check('SEC15.9 store changeAccountPassword: bật 2FA mà thiếu mã → báo mfa.err.codeRequired TRƯỚC khi gọi authService.changePassword',
  cap !== '' && cap.indexOf("t('mfa.err.codeRequired')") > 0 && cap.indexOf("t('mfa.err.codeRequired')") < cap.indexOf('authService.changePassword('),
  'thứ tự kiểm mã / gọi service')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/SEC15-change-password-detached.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. SEC15 đúng spec.')
