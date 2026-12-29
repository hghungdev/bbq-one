/**
 * FAILING TEST — Y3: khôi phục xong công tắc tự sao lưu bị tắt (lỗi có từ 2.3.2) + writeBackupCrypto ghi một lần +
 * updateUser ném lỗi khi đổi mật khẩu tài khoản.
 *
 * Chạy:   node specs/Y3-restore-auto-switch.test.mjs      (≈ 6 s)
 * GREEN sau khi áp specs/Y3-restore-auto-switch.spec.md.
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
function load(rel, mocks = {}) {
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
/** Mã lỗi của BackupCryptoError (hoặc 'OK' / thông báo lỗi khác). */
const code = async (fn) => {
  try {
    await fn()
    return 'OK'
  } catch (e) {
    return e?.code ?? `khác: ${e?.message}`
  }
}
const timed = async (fn) => {
  const t0 = performance.now()
  const r = await fn()
  return [r, performance.now() - t0]
}
const b64 = (s) => Buffer.from(s, 'base64')
const clone = (o) => JSON.parse(JSON.stringify(o))

const BACKUP_CONSTS = { BACKUP_APP: 'bbqone', BACKUP_MAX_BYTES: 50 * 1024 * 1024 }
const PW = 'mật-khẩu Sao lưu 2026!'
const TITLE = 'Tiêu đề bí mật Zebra-7391 🔐'
const PLAIN = JSON.stringify({ app: 'bbqone', format: 1, exported_at: '2026-12-23T10:00:00.000Z', app_version: '2.5.0',
  counts: { folders: 1, notes: 1, note_bodies: 1, calendar_events: 0, bookmark_backups: 0 },
  data: { folders: [{ id: 'f1', name: 'Việc riêng' }], notes: [{ id: 'n1', title: TITLE }], note_bodies: [{ id: 'b1', content: `<p>${TITLE} — nội dung</p>` }], calendar_events: [], bookmark_backups: [] } }, null, 1)

// Module mật mã THẬT (service import nó; các ca ở đây không chạy Argon2id).
const CRYPTO = load('src/utils/backupCrypto.ts', { '@noble/hashes/argon2.js': await import('@noble/hashes/argon2.js'), './backupFile': BACKUP_CONSTS, '@/utils/backupFile': BACKUP_CONSTS })

const STORAGE = { BBQ_AUTH_LOGGED_IN_KEY: 'bbq_auth_logged_in', BBQ_BACKUP_STATE_KEY: 'bbqone_backup_state', BBQ_NOTE_DRAFT_SESSION_KEY: 'draft', BBQ_PENDING_DELETE_COMMITS_KEY: 'pending',
  BBQ_RESTORE_EPOCH_KEY: 'epoch', BOOKMARKS_CACHE_KEY: 'bookmarks_cache', FOLDERS_CACHE_KEY: 'folders_cache', NOTE_BODIES_CACHE_KEY: 'note_bodies_cache', NOTES_CACHE_KEY: 'notes_cache',
  BBQ_BACKUP_CRYPTO_KEY: 'bbqone_backup_crypto' }
const LOCAL = { LOCAL_STORAGE_KEYS: { notes: 'bbqone_local_notes', noteBodies: 'bbqone_local_note_bodies', folders: 'bbqone_local_folders', bookmarks: 'bbqone_local_bookmarks', calendarEvents: 'bbqone_local_calendar_events', metadata: 'bbqone_local_metadata' } }
const store = new Map()
const downloads = []
const blobs = []
let removed = []
globalThis.chrome = {
  storage: {
    local: {
      get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => store.has(k)).map((k) => [k, structuredClone(store.get(k))])),
      set: async (obj) => { for (const [k, v] of Object.entries(obj)) store.set(k, structuredClone(v)) },
      remove: async (keys) => { for (const k of Array.isArray(keys) ? keys : [keys]) { removed.push(k); store.delete(k) } },
    },
    session: { remove: async () => {} },
  },
  downloads: { download: async (opts) => { downloads.push(opts); return downloads.length } },
  runtime: { getManifest: () => ({ version: '2.5.0' }) },
}
globalThis.URL.createObjectURL = (blob) => { blobs.push(blob); return `blob:mock-${blobs.length}` }
globalThis.URL.revokeObjectURL = () => {}
let S = null
try {
  const B = load('src/utils/backupFile.ts', {
    '@/constants/calendar': { CALENDAR_DESCRIPTION_MAX: 2000, CALENDAR_EVENTS_CACHE_KEY: 'calendar_events_cache', CALENDAR_MAX_EVENTS_PER_DAY: 6, CALENDAR_TITLE_MAX: 200 },
    '@/constants/storage': STORAGE, '@/types/localFirst': LOCAL, '@/utils/secureCrypto': { parseEnvelopeV2: () => null }, '@/utils/controlChars': { stripControlChars: (s) => s }, '@/utils/safeUrl': { isSafeBookmarkUrl: () => true },
  })
  S = load('src/services/backupFile.service.ts', { '@/services/noteDraft.service': { clearAllNoteDrafts: async () => {} }, '@/utils/backupFile': B, '@/utils/backupCrypto': CRYPTO, '@/constants/storage': STORAGE, '@/constants/calendar': { CALENDAR_EVENTS_CACHE_KEY: 'calendar_events_cache' }, '@/types/localFirst': LOCAL })
} catch (e) {
  check('Y3.1 service nạp được', false, e.message)
}
console.log('Y3 — services/backupFile.service.ts (CODE THẬT)')
let setCalls = []
if (S) {
  const realSet = chrome.storage.local.set
  chrome.storage.local.set = async (obj) => { setCalls.push(Object.keys(obj)); return realSet(obj) }
  const SK = STORAGE.BBQ_BACKUP_STATE_KEY
  const now = new Date(2026, 11, 23, 10, 15)
  const EMPTY = { folders: [], notes: [], note_bodies: [], calendar_events: [], bookmark_backups: [] }
  try {
    store.set(SK, { autoOptIn: true, lastBackupAt: '2026-12-20T00:00:00.000Z', lastBackupDigest: 'abc', lastCheckDay: '2026-12-23' })
    setCalls = []
    await S.applyRestore(EMPTY, { now })
    const stOn = store.get(SK)
    const ramOn = await S.readBackupState()
    const callsRestore = setCalls.length
    store.set(SK, { autoOptIn: false })
    await S.applyRestore(EMPTY, { now })
    const ramOff = await S.readBackupState()
    check('Y3.1 applyRestore giữ công tắc tự sao lưu: kho có autoOptIn true, KHÔNG có autoEnabled; readBackupState().autoEnabled vẫn true; lastRestore có, lastCheckDay null, lastBackupAt giữ; đang tắt → vẫn tắt',
      stOn?.autoOptIn === true && !('autoEnabled' in stOn) && ramOn.autoEnabled === true && !!stOn.lastRestore?.at && stOn.lastCheckDay === null &&
        stOn.lastBackupAt === '2026-12-20T00:00:00.000Z' && ramOff.autoEnabled === false && !('autoEnabled' in store.get(SK)),
      `kho: ${JSON.stringify(stOn)} · đọc lại autoEnabled=${ramOn.autoEnabled}`)
    check('Y3.2 applyRestore vẫn chỉ MỘT lần chrome.storage.local.set', callsRestore === 1, `${callsRestore} lần`)
    const cfg = { v: 1, publicJwk: { kty: 'EC', crv: 'P-256', x: 'x'.repeat(43), y: 'y'.repeat(43) }, recipient: { kdf: 'argon2id', m: 65536, t: 3, p: 1, salt: Buffer.alloc(16).toString('base64'), iv: Buffer.alloc(12).toString('base64'), ct: Buffer.alloc(40).toString('base64') } }
    store.set(SK, { autoOptIn: true, lastBackupAt: '2026-12-20T00:00:00.000Z', lastBackupDigest: 'abc', lastCheckDay: '2026-12-23' })
    setCalls = []
    await S.writeBackupCrypto(cfg)
    const one = setCalls.slice()
    const stAfter = store.get(SK)
    setCalls = []
    await S.writeBackupCrypto(null)
    check('Y3.3 writeBackupCrypto(cfg) = MỘT lần set chứa cả cấu hình + trạng thái (digest / ngày kiểm null, autoOptIn giữ, không autoEnabled); writeBackupCrypto(null) không gọi set, xóa khóa cấu hình',
      one.length === 1 && one[0].includes('bbqone_backup_crypto') && one[0].includes(SK) && stAfter.autoOptIn === true && !('autoEnabled' in stAfter) && !stAfter.lastBackupDigest &&
        !stAfter.lastCheckDay && stAfter.lastBackupAt === '2026-12-20T00:00:00.000Z' && setCalls.length === 0 && !store.has('bbqone_backup_crypto'),
      `set: ${JSON.stringify(one)} · trạng thái: ${JSON.stringify(stAfter)}`)
  } catch (e) {
    check('Y3.1–Y3.3 service', false, e.message)
  }
}

const loadTs = load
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
function makeClient(who, { failSetSession = 0, throwSetSession = 0 } = {}) {
  const c = { session: null, who, setSessionLeftToFail: failSetSession === true ? Infinity : Number(failSetSession), setSessionLeftToThrow: Number(throwSetSession) }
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
      if (who === 'probe' && server.probeGetSessionThrows && server.updates.length > 0) throw new Error('storage unavailable')
      const live = c.session && server.sessions.has(c.session.id) ? c.session : null
      return { data: { session: live }, error: null }
    },
    async setSession({ access_token, refresh_token }) {
      rec('setSession', access_token)
      if (c.setSessionLeftToThrow-- > 0) throw new TypeError('Failed to fetch')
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
      if (server.updateMode === 'throwNoApply') throw new TypeError('Failed to fetch')
      if (server.updateMode === '503') return { data: { user: null }, error: { message: 'Service Unavailable', status: 503 } }
      if (server.updateMode === 'noStatus') return { data: { user: null }, error: { message: 'Unexpected token < in JSON' } }
      server.updates.push(attrs)
      server.password = attrs.password
      for (const id of [...server.sessions.keys()]) if (id !== c.session.id) server.sessions.delete(id) // LogoutAllExceptMe
      if (server.updateMode === 'throwAfterApply') throw new TypeError('Failed to fetch')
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
function setup({ mfa = false, failSetSession = 0, throwSetSession = 0, rejectNewPassword = null, updateMode = 'ok', probeGetSessionThrows = false } = {}) {
  server.password = 'old-pw-ok'
  server.mfa = mfa
  server.sessions.clear()
  server.updates.length = 0
  server.rejectNewPassword = rejectNewPassword
  server.updateMode = updateMode
  server.probeGetSessionThrows = probeGetSessionThrows
  sessionStore.clear()
  const main = makeClient('main', { failSetSession, throwSetSession })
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

console.log('\nY3 — auth.service.ts: updateUser NÉM lỗi (CODE THẬT)')
const callsOf = (prefix) => log.filter((l) => l.startsWith(prefix)).length
async function runPw(mod, fn) {
  try {
    await fn()
    return { err: null, code: null, isPce: false }
  } catch (e) {
    return { err: e instanceof Error ? e.message : String(e), code: e?.code ?? null, isPce: typeof mod.PasswordChangeError === 'function' && e instanceof mod.PasswordChangeError }
  }
}
try {
  {
    const { svc, mod, main, mainBefore, probes } = setup({ updateMode: 'throwAfterApply' })
    const r = await runPw(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'New-pw-2026x' }))
    check('Y3.4 updateUser NÉM sau khi máy chủ đã đổi → mã uncertain; client tạm KHÔNG signOut; client chính nhận phiên của client tạm (còn hiệu lực); mật khẩu máy chủ = mới',
      r.isPce && r.code === 'uncertain' && callsOf('probe.signOut') === 0 && main.session !== mainBefore && main.session === probes[0]?.session && server.sessions.has(main.session.id) &&
        server.password === 'New-pw-2026x',
      `${JSON.stringify(r)} · log=${log.join(',')}`)
  }
  {
    const { svc, mod, main } = setup({ updateMode: 'throwNoApply' })
    const r = await runPw(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'New-pw-2026x' }))
    check('Y3.5 updateUser NÉM khi máy chủ chưa đổi → cũng uncertain; client tạm không signOut; phiên chính hợp lệ; mật khẩu máy chủ = cũ',
      r.isPce && r.code === 'uncertain' && callsOf('probe.signOut') === 0 && !!main.session && server.sessions.has(main.session.id) && server.password === 'old-pw-ok',
      `${JSON.stringify(r)} · log=${log.join(',')}`)
  }
} catch (e) {
  check('Y3.4–Y3.5 auth.service', false, e.message)
}

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/Y3-restore-auto-switch.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. Y3 đúng spec.')
