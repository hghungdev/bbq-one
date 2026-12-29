/**
 * FAILING TEST — Y2: chỉnh sau audit S3 + SEC15b — đổi mật khẩu sao lưu thay cả cặp khóa, cấu hình hỏng thì dừng (không ghi
 * chữ thường), tự sao lưu lại sau khi bật, hai ca biên của đổi mật khẩu tài khoản.
 *
 * Chạy:   node specs/Y2-audit-followups.test.mjs      (≈ 20 s — Argon2id thật; cần Node ≥ 24.7)
 * GREEN sau khi áp specs/Y2-audit-followups.spec.md.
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

const meta = { exportedAt: '2026-12-23T10:00:00.000Z', appVersion: '2.5.0' }
const NEW = 'Cà-phê Sữa đá 2027 #2'

console.log('Y2 — backupCrypto.ts (CODE THẬT)')
const src = read('src', 'utils', 'backupCrypto.ts')
let C = null
try {
  const argon2 = await import('@noble/hashes/argon2.js')
  C = load('src/utils/backupCrypto.ts', { '@noble/hashes/argon2.js': argon2, './backupFile': BACKUP_CONSTS, '@/utils/backupFile': BACKUP_CONSTS })
} catch (e) {
  check('Y2.1 backupCrypto.ts nạp được', false, e.message)
}
let cfgOld = null
let cfgNew = null
if (C) {
  cfgOld = await C.createBackupCrypto(PW)
  cfgNew = await C.rewrapBackupCrypto(cfgOld, PW, NEW)
  const fOld = JSON.parse(await C.encryptBackupText(PLAIN, cfgOld, meta))
  const fNew = JSON.parse(await C.encryptBackupText(PLAIN, cfgNew, meta))
  // Kẻ tấn công có mật khẩu CŨ + một file cũ: ghép recipient cũ vào file mới rồi thử mật khẩu cũ.
  const spliced = clone(fNew)
  spliced.enc.recipient = clone(fOld.enc.recipient)
  const got = [await code(() => C.decryptBackupFile(fOld, PW)), await code(() => C.decryptBackupFile(fOld, NEW)), await code(() => C.decryptBackupFile(fNew, NEW)),
    await code(() => C.decryptBackupFile(fNew, PW)), await code(() => C.decryptBackupFile(spliced, PW))]
  check('Y2.1 đổi mật khẩu THAY cặp khóa: publicJwk khác cũ; file cũ ↔ mật khẩu cũ, file mới ↔ mật khẩu mới; mật khẩu cũ + recipient cũ ghép vào file mới → corrupt (không giải được)',
    cfgNew.v === 1 && cfgNew.publicJwk.x !== cfgOld.publicJwk.x && cfgNew.recipient.salt !== cfgOld.recipient.salt && got.join(',') === 'OK,wrongPassword,OK,wrongPassword,corrupt',
    `khóa công khai ${cfgNew.publicJwk.x === cfgOld.publicJwk.x ? 'GIỮ NGUYÊN' : 'đổi'} · ${got.join(',')}`)
  const [wrong, wrongMs] = await timed(() => code(() => C.rewrapBackupCrypto(cfgOld, 'sai mật khẩu cũ', NEW)))
  check('Y2.2 sai mật khẩu cũ → wrongPassword (chỉ tốn một lần Argon2id — chưa tạo cặp khóa mới); mật khẩu mới / cũ rỗng → emptyPassword',
    wrong === 'wrongPassword' && (await code(() => C.rewrapBackupCrypto(cfgOld, PW, ''))) === 'emptyPassword' && (await code(() => C.rewrapBackupCrypto(cfgOld, '', NEW))) === 'emptyPassword',
    `${wrong} · ${Math.round(wrongMs)} ms`)
  const dirty = clone(cfgOld)
  dirty.recipient.note = 'TRƯỜNG-LẠ-1'
  dirty.publicJwk.d = 'TRƯỜNG-LẠ-2'
  dirty.extra = 'TRƯỜNG-LẠ-3'
  const dirtyText = await C.encryptBackupText(PLAIN, dirty, meta)
  const noSalt = clone(cfgOld)
  delete noSalt.recipient.salt
  check('Y2.3 encryptBackupText: trường lạ trong cấu hình (recipient.note, publicJwk.d…) KHÔNG vào file; recipient đúng 7 trường; cấu hình thiếu salt → corrupt, không ra file',
    !dirtyText.includes('TRƯỜNG-LẠ') && Object.keys(JSON.parse(dirtyText).enc.recipient).sort().join(',') === 'ct,iv,kdf,m,p,salt,t' &&
      (await code(() => C.decryptBackupFile(JSON.parse(dirtyText), PW))) === 'OK' && (await code(() => C.encryptBackupText(PLAIN, noSalt, meta))) === 'corrupt',
    `lộ trường lạ: ${dirtyText.includes('TRƯỜNG-LẠ')}`)
}

console.log('\nY2 — services/backupFile.service.ts (CODE THẬT)')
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
  S = load('src/services/backupFile.service.ts', { '@/services/noteDraft.service': { clearAllNoteDrafts: async () => {} }, '@/utils/backupFile': B, '@/utils/backupCrypto': C ?? {}, '@/constants/storage': STORAGE, '@/constants/calendar': { CALENDAR_EVENTS_CACHE_KEY: 'calendar_events_cache' }, '@/types/localFirst': LOCAL })
} catch (e) {
  check('Y2.4 service nạp được', false, e.message)
}
if (S && C && cfgOld) {
  const NOTE = { id: '00000000-0000-4000-8000-000000000001', folder_id: null, title: TITLE, tags: [], created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z', synced_at: null, __synced: false }
  const now = new Date(2026, 11, 23, 10, 15)
  const CK = 'bbqone_backup_crypto'
  const stateOf = async () => (typeof S.readBackupCryptoState === 'function' ? (await S.readBackupCryptoState())?.status : 'chưa có readBackupCryptoState')
  try {
    const sOff = await stateOf()
    store.set(CK, cfgOld)
    const on = typeof S.readBackupCryptoState === 'function' ? await S.readBackupCryptoState() : null
    store.set(CK, { v: 1, publicJwk: 'hỏng' })
    const sBroken = await stateOf()
    const cfgWhenBroken = await S.readBackupCrypto()
    check("Y2.4 readBackupCryptoState: không có khóa → 'off'; khóa hợp lệ → 'on' kèm config; khóa sai dạng → 'broken' (readBackupCrypto() = null)",
      sOff === 'off' && on?.status === 'on' && JSON.stringify(on.config) === JSON.stringify(cfgOld) && sBroken === 'broken' && cfgWhenBroken === null,
      `off=${sOff} on=${on?.status} broken=${sBroken} readBackupCrypto=${JSON.stringify(cfgWhenBroken)}`)

    // Y2.5 khóa hỏng → dừng, không ghi chữ thường
    store.set(LOCAL.LOCAL_STORAGE_KEYS.notes, [NOTE])
    store.set(STORAGE.BBQ_BACKUP_STATE_KEY, { autoOptIn: true })
    store.set(STORAGE.BBQ_PENDING_DELETE_COMMITS_KEY, [{ id: 'chờ-xóa' }])
    const d0 = downloads.length
    let manualErr = null
    try { await S.backupNow({ source: 'local', now }) } catch (e) { manualErr = e }
    const auto = await S.maybeAutoBackup({ signedIn: false, now })
    const stAfterAuto = store.get(STORAGE.BBQ_BACKUP_STATE_KEY)
    removed = []
    const notesBefore = JSON.stringify(store.get(LOCAL.LOCAL_STORAGE_KEYS.notes))
    let restoreErr = null
    try { await S.applyRestore({ folders: [], notes: [], note_bodies: [], calendar_events: [], bookmark_backups: [] }, { now }) } catch (e) { restoreErr = e }
    check("Y2.5 khóa hỏng: backupNow ném BackupCryptoBrokenError; maybeAutoBackup = 'failed' không ghi lastCheckDay; applyRestore ném TRƯỚC khi đụng kho (dữ liệu + hàng đợi xóa chờ còn nguyên); 0 file tải",
      typeof S.BackupCryptoBrokenError === 'function' && manualErr instanceof S.BackupCryptoBrokenError && auto === 'failed' && !stAfterAuto?.lastCheckDay &&
        restoreErr instanceof S.BackupCryptoBrokenError && JSON.stringify(store.get(LOCAL.LOCAL_STORAGE_KEYS.notes)) === notesBefore && !removed.includes(STORAGE.BBQ_PENDING_DELETE_COMMITS_KEY) &&
        store.has(STORAGE.BBQ_PENDING_DELETE_COMMITS_KEY) && !store.has(STORAGE.BBQ_RESTORE_EPOCH_KEY) && downloads.length === d0,
      `manual=${manualErr?.constructor?.name ?? 'không ném'} auto=${auto} restore=${restoreErr?.constructor?.name ?? 'không ném'} tải thêm=${downloads.length - d0} xóa=${removed.join(',')}`)

    // Y2.6 bật xong → tự sao lưu ghi lại hôm nay
    store.delete(CK)
    store.delete(STORAGE.BBQ_PENDING_DELETE_COMMITS_KEY)
    store.set(STORAGE.BBQ_BACKUP_STATE_KEY, { autoOptIn: true })
    const first = await S.maybeAutoBackup({ signedIn: false, now })
    const plainAuto = await blobs.at(-1).text()
    const again = await S.maybeAutoBackup({ signedIn: false, now })
    await S.writeBackupCrypto(cfgOld)
    const stReset = store.get(STORAGE.BBQ_BACKUP_STATE_KEY)
    const d1 = downloads.length
    const afterEnable = await S.maybeAutoBackup({ signedIn: false, now })
    const encAuto = await blobs.at(-1).text()
    const stBeforeOff = JSON.stringify(store.get(STORAGE.BBQ_BACKUP_STATE_KEY))
    await S.writeBackupCrypto(null)
    check("Y2.6 writeBackupCrypto(cfg) đặt lại lastBackupDigest + lastCheckDay (giữ autoOptIn, lastBackupAt) → tự sao lưu cùng ngày, dữ liệu không đổi vẫn 'saved' ra file format 2 ghi đè file hôm nay; writeBackupCrypto(null) không đụng trạng thái",
      first === 'saved' && JSON.parse(plainAuto).format === 1 && again === 'skipped' && stReset?.autoOptIn === true && !stReset.lastBackupDigest && !stReset.lastCheckDay && !!stReset.lastBackupAt &&
        afterEnable === 'saved' && downloads.length - d1 === 1 && downloads.at(-1).filename === downloads[d1 - 1].filename && downloads.at(-1).conflictAction === 'overwrite' &&
        JSON.parse(encAuto).format === 2 && !encAuto.includes('Zebra-7391') && JSON.stringify(store.get(STORAGE.BBQ_BACKUP_STATE_KEY)) === stBeforeOff && !store.has(CK),
      `first=${first} again=${again} afterEnable=${afterEnable} state=${JSON.stringify(stReset)}`)
  } catch (e) {
    check('Y2.4–Y2.6 service', false, e.message)
  }
}

console.log('\nY2 — giao diện + i18n (đọc mã)')
const section = read('src', 'components', 'backup', 'BackupSettingsSection.vue')
const i18nMissing = ['en', 'vi'].filter((lang) => !new RegExp(`'backup\\.enc\\.broken':\\s*(['"\`])[^\\n]{20,}\\1`).test(read('src', 'i18n', `${lang}.ts`)))
check("Y2.7 Section dùng readBackupCryptoState, có nhánh 'broken' hiện backup.enc.broken, bắt BackupCryptoBrokenError khi sao lưu; i18n backup.enc.broken ở en + vi",
  /readBackupCryptoState\(/.test(section) && /'broken'/.test(section) && /backup\.enc\.broken/.test(section) && /BackupCryptoBrokenError/.test(section) && i18nMissing.length === 0,
  `thiếu i18n: ${i18nMissing.join(', ') || 'không'}`)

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

console.log('\nY2 — đổi mật khẩu tài khoản: hai ca biên còn lại (CODE THẬT auth.service.ts)')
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
    const { svc, mod, main, probes } = setup({ throwSetSession: 2 })
    const r = await runPw(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'New-pw-2026x' }))
    const a = setup({ throwSetSession: 99 })
    const r2 = await runPw(a.mod, () => a.svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'New-pw-2026x' }))
    check('Y2.8 adoptSession: setSession NÉM lỗi 2 lần rồi được → thành công sau 3 lần gọi; ném mãi → mã relogin sau đúng 3 lần, client tạm không signOut',
      r.err === null && main.session === probes[0]?.session && r2.isPce && r2.code === 'relogin' && callsOf('main.setSession') === 3 && callsOf('probe.signOut') === 0,
      `lần 1: ${JSON.stringify(r)} · ném mãi: ${JSON.stringify(r2)} · setSession×${callsOf('main.setSession')}`)
  }
  {
    const { svc, mod } = setup({ probeGetSessionThrows: true })
    const r = await runPw(mod, () => svc.changePassword({ email: EMAIL, currentPassword: 'old-pw-ok', newPassword: 'New-pw-2026x' }))
    check('Y2.9 updateUser xong mà probe.getSession() ném lỗi → PasswordChangeError mã relogin; client tạm KHÔNG signOut (đó là phiên duy nhất còn sống); mật khẩu máy chủ đã đổi',
      r.isPce && r.code === 'relogin' && callsOf('probe.signOut') === 0 && server.password === 'New-pw-2026x' && server.sessions.size === 1,
      `${JSON.stringify(r)} · log=${log.join(',')}`)
  }
} catch (e) {
  check('Y2.8–Y2.9 auth.service', false, e.message)
}

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/Y2-audit-followups.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. Y2 đúng spec.')
