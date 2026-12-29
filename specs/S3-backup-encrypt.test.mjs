/**
 * FAILING TEST — S3: file sao lưu mã hóa bằng mật khẩu (SEC-3).
 *
 * Chạy:   node specs/S3-backup-encrypt.test.mjs      (≈ 25 s — nhiều lần Argon2id thật; cần Node ≥ 24.7)
 * GREEN sau khi áp specs/S3-backup-encrypt.spec.md.
 *
 * Chạy code THẬT của src/utils/backupCrypto.ts (thư viện @noble/hashes thật, WebCrypto của Node) và
 * src/services/backupFile.service.ts. S3.5 giải file bằng API GỐC của Node (argon2Sync, createDecipheriv, diffieHellman,
 * hkdfSync, gunzipSync) — độc lập với module — để chứng minh định dạng đúng như spec.
 */

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import nodeCrypto from 'node:crypto'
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

// ── S3.1 module ────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('S3 — src/utils/backupCrypto.ts (CODE THẬT)')
const src = read('src', 'utils', 'backupCrypto.ts')
let C = null
try {
  const argon2 = await import('@noble/hashes/argon2.js')
  C = load('src/utils/backupCrypto.ts', { '@noble/hashes/argon2.js': argon2, './backupFile': BACKUP_CONSTS, '@/utils/backupFile': BACKUP_CONSTS })
} catch (e) {
  check('S3.1 backupCrypto.ts nạp được', false, e.message)
}
if (C) {
  const imports = [...src.matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1]).sort()
  check('S3.1 module thuần: chỉ import @noble/hashes/argon2.js + ./backupFile; không chrome.* / console / localStorage / Math.random; dùng getRandomValues',
    imports.every((i) => ['@noble/hashes/argon2.js', './backupFile', '@/utils/backupFile'].includes(i)) && imports.includes('@noble/hashes/argon2.js') &&
      !/\bchrome\.|console\.|localStorage|sessionStorage|Math\.random/.test(src) && /getRandomValues/.test(src) && /argon2idAsync/.test(src) &&
      C.BACKUP_ENC_FORMAT === 2 && C.BACKUP_ENC_ALG === 'ECDH-P256+HKDF-SHA256+A256GCM' && JSON.stringify(C.BACKUP_KDF) === JSON.stringify({ kdf: 'argon2id', m: 65536, t: 3, p: 1 }),
    `import: ${imports.join(', ')}`)

  // ── S3.2 tạo cấu hình ──
  const cfg = await C.createBackupCrypto(PW)
  const cfg2 = await C.createBackupCrypto(PW)
  const r = cfg.recipient ?? {}
  check('S3.2 createBackupCrypto: { v: 1, publicJwk đúng 4 trường, recipient argon2id 65536 / 3 / 1, salt 16 byte, iv 12 byte }; không có trường d; hai lần tạo khác nhau; mật khẩu rỗng → emptyPassword',
    cfg.v === 1 && Object.keys(cfg).sort().join(',') === 'publicJwk,recipient,v' && Object.keys(cfg.publicJwk).sort().join(',') === 'crv,kty,x,y' &&
      cfg.publicJwk.kty === 'EC' && cfg.publicJwk.crv === 'P-256' && Object.keys(r).sort().join(',') === 'ct,iv,kdf,m,p,salt,t' &&
      r.kdf === 'argon2id' && r.m === 65536 && r.t === 3 && r.p === 1 && b64(r.salt).length === 16 && b64(r.iv).length === 12 && b64(r.ct).length > 100 &&
      !/"d"\s*:/.test(JSON.stringify(cfg)) && cfg2.recipient.salt !== r.salt && cfg2.publicJwk.x !== cfg.publicJwk.x &&
      (await code(() => C.createBackupCrypto(''))) === 'emptyPassword',
    JSON.stringify(cfg).slice(0, 200))

  // ── S3.3 / S3.4 mã hóa → giải mã ──
  const meta = { exportedAt: '2026-12-23T10:00:00.000Z', appVersion: '2.5.0' }
  const [text1, encMs] = await timed(() => C.encryptBackupText(PLAIN, cfg, meta))
  const text2 = await C.encryptBackupText(PLAIN, cfg, meta)
  const f1 = JSON.parse(text1)
  const f2 = JSON.parse(text2)
  const back = await C.decryptBackupFile(C.detectEncryptedBackup(text1), PW)
  const leak = [TITLE, 'Zebra-7391', 'Việc riêng', Buffer.from(TITLE).toString('base64').slice(0, 16)].filter((s) => text1.includes(s))
  check('S3.3 mã hóa → giải mã ra đúng từng byte; file format 2 không có counts / data, không lộ chữ thường; epk đúng 4 trường; hai lần mã hóa khác epk / iv / ct',
    back === PLAIN && f1.app === 'bbqone' && f1.format === 2 && f1.exported_at === meta.exportedAt && f1.app_version === '2.5.0' && !('counts' in f1) && !('data' in f1) &&
      f1.enc.alg === C.BACKUP_ENC_ALG && f1.enc.zip === 'gzip' && Object.keys(f1.enc.epk).sort().join(',') === 'crv,kty,x,y' && b64(f1.enc.iv).length === 12 &&
      JSON.stringify(f1.enc.recipient) === JSON.stringify(cfg.recipient) && leak.length === 0 &&
      f1.enc.epk.x !== f2.enc.epk.x && f1.enc.iv !== f2.enc.iv && f1.ct !== f2.ct,
    `khớp=${back === PLAIN} · lộ=${leak.join('|') || 'không'} · khóa lớp ngoài=${Object.keys(f1).join(',')}`)
  check('S3.4 encryptBackupText không nhận mật khẩu (3 tham số) và không chạy Argon2id (< 300 ms)',
    C.encryptBackupText.length <= 3 && encMs < 300, `${Math.round(encMs)} ms · ${C.encryptBackupText.length} tham số`)

  // ── S3.5 kiểm chéo bằng API gốc của Node ──
  let cross = ''
  try {
    if (typeof nodeCrypto.argon2Sync !== 'function') throw new Error('cần Node ≥ 24.7 (crypto.argon2Sync)')
    const rc = f1.enc.recipient
    const kek = nodeCrypto.argon2Sync('argon2id', { message: Buffer.from(PW.normalize('NFC'), 'utf8'), nonce: b64(rc.salt), parallelism: 1, tagLength: 32, memory: 65536, passes: 3 })
    const open = (key, iv, ct, aad) => {
      const d = nodeCrypto.createDecipheriv('aes-256-gcm', key, iv)
      d.setAAD(Buffer.from(aad, 'utf8'))
      d.setAuthTag(ct.subarray(ct.length - 16))
      return Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()])
    }
    const pkcs8 = open(kek, b64(rc.iv), b64(rc.ct), 'bbqone-backup-key:1')
    const priv = nodeCrypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' })
    const pub = nodeCrypto.createPublicKey({ key: f1.enc.epk, format: 'jwk' })
    const shared = nodeCrypto.diffieHellman({ privateKey: priv, publicKey: pub })
    const cek = Buffer.from(nodeCrypto.hkdfSync('sha256', shared, Buffer.alloc(0), Buffer.from('bbqone-backup:2', 'utf8'), 32))
    cross = zlib.gunzipSync(open(cek, b64(f1.enc.iv), b64(f1.ct), 'bbqone-backup:2')).toString('utf8')
  } catch (e) {
    cross = `lỗi: ${e.message}`
  }
  check('S3.5 KIỂM CHÉO: Node gốc (argon2Sync + AES-GCM + ECDH + HKDF + gunzip) giải được file của module ra đúng chuỗi gốc', cross === PLAIN, cross.slice(0, 120))

  // ── S3.6 sai mật khẩu / bị sửa ──
  const flip = (s, at = 10) => { const b = b64(s); b[at % b.length] ^= 1; return b.toString('base64') }
  const t1 = clone(f1); t1.ct = flip(f1.ct, 40)
  const t2 = clone(f1); t2.enc.recipient.ct = flip(f1.enc.recipient.ct)
  const t3 = clone(f1); t3.enc.iv = flip(f1.enc.iv, 3)
  const t4 = clone(f1); t4.enc.epk = clone(f2.enc.epk)
  const got6 = [await code(() => C.decryptBackupFile(f1, 'sai mật khẩu 123')), await code(() => C.decryptBackupFile(t1, PW)), await code(() => C.decryptBackupFile(t2, PW)),
    await code(() => C.decryptBackupFile(t3, PW)), await code(() => C.decryptBackupFile(t4, PW)), await code(() => C.decryptBackupFile(f1, ''))]
  check('S3.6 sai mật khẩu → wrongPassword; sửa ct → corrupt; sửa recipient.ct → wrongPassword; sửa iv → corrupt; đổi epk → corrupt; mật khẩu rỗng → emptyPassword',
    got6.join(',') === 'wrongPassword,corrupt,wrongPassword,corrupt,corrupt,emptyPassword', got6.join(','))

  // ── S3.7 từ chối trước khi chạy Argon2id ──
  const mut = (fn) => { const f = clone(f1); fn(f); return f }
  const unsupported = [mut((f) => { f.enc.alg = 'RSA-OAEP' }), mut((f) => { f.enc.zip = 'br' }), mut((f) => { f.enc.recipient.kdf = 'pbkdf2' }),
    mut((f) => { f.enc.recipient.m = 4194304 }), mut((f) => { f.enc.recipient.t = 1000 }), mut((f) => { f.enc.recipient.p = 8 })]
  const corrupt = [mut((f) => { f.enc.recipient.salt = Buffer.alloc(8).toString('base64') }), mut((f) => { f.enc.iv = Buffer.alloc(16).toString('base64') }),
    mut((f) => { f.enc.recipient.ct = Buffer.alloc(5000).toString('base64') }), mut((f) => { delete f.enc.epk.y }), mut((f) => { f.enc.epk.crv = 'P-384' }),
    mut((f) => { f.enc.recipient.iv = 'không phải base64!!' }), mut((f) => { f.ct = Buffer.alloc(8).toString('base64') }), mut((f) => { f.enc.epk = null })]
  const [got7, ms7] = await timed(async () => {
    const out = []
    for (const f of [...unsupported, ...corrupt]) out.push(await code(() => C.decryptBackupFile(f, PW)))
    return out
  })
  check('S3.7 tham số lạ → unsupported (alg, zip, kdf, m, t, p); cấu trúc hỏng → corrupt (salt, iv, recipient.ct, epk…); tất cả bị từ chối TRƯỚC khi chạy Argon2id (14 file < 300 ms)',
    got7.slice(0, 6).every((c) => c === 'unsupported') && got7.slice(6).every((c) => c === 'corrupt') && ms7 < 300, `${got7.join(',')} · ${Math.round(ms7)} ms`)

  // ── S3.8 bom nén ──
  const big = 'a'.repeat(200_000)
  const bomb = JSON.parse(await C.encryptBackupText(big, cfg, meta))
  const small = await code(() => C.decryptBackupFile(bomb, PW, { maxBytes: 1000 }))
  const full = await C.decryptBackupFile(bomb, PW)
  check('S3.8 bom nén: 200.000 ký tự (file < 2 KB) giải với maxBytes 1000 → tooLarge; mặc định → ra đủ',
    small === 'tooLarge' && full === big && b64(bomb.ct).length < 2000, `${small} · ${full.length} ký tự · ct ${b64(bomb.ct).length} byte`)

  // ── S3.9 đổi mật khẩu ──
  const NEW = 'Mật khẩu mới 2027 #2'
  const cfgNew = await C.rewrapBackupCrypto(cfg, PW, NEW)
  const textNew = await C.encryptBackupText(PLAIN, cfgNew, meta)
  const got9 = [await code(() => C.decryptBackupFile(f1, PW)), await code(() => C.decryptBackupFile(f1, NEW)), await code(() => C.decryptBackupFile(JSON.parse(textNew), NEW)),
    await code(() => C.decryptBackupFile(JSON.parse(textNew), PW)), await code(() => C.rewrapBackupCrypto(cfg, 'sai mật khẩu cũ', NEW)), await code(() => C.rewrapBackupCrypto(cfg, PW, ''))]
  // Y2 (đổi có chủ đích): đổi mật khẩu THAY cả cặp khóa — publicJwk phải khác cũ.
  check('S3.9 rewrapBackupCrypto: cặp khóa MỚI (publicJwk đổi — Y2), salt / iv / ct đổi; file cũ mở bằng mật khẩu CŨ (không bằng mới); file mới mở bằng mật khẩu mới; sai mật khẩu cũ → wrongPassword; mật khẩu mới rỗng → emptyPassword',
    JSON.stringify(cfgNew.publicJwk) !== JSON.stringify(cfg.publicJwk) && cfgNew.recipient.salt !== cfg.recipient.salt && cfgNew.recipient.ct !== cfg.recipient.ct &&
      got9.join(',') === 'OK,wrongPassword,OK,wrongPassword,wrongPassword,emptyPassword', got9.join(','))

  // ── S3.10 nhận dạng ──
  const det = [C.detectEncryptedBackup(text1)?.format, C.detectEncryptedBackup(PLAIN), C.detectEncryptedBackup('{"app":"khác","format":2,"enc":{},"ct":"x"}'),
    C.detectEncryptedBackup('không phải json'), C.detectEncryptedBackup('null'), C.detectEncryptedBackup('{"app":"bbqone","format":2}')]
  check('S3.10 detectEncryptedBackup: file format 2 → object; format 1 / app khác / không phải JSON / null / thiếu enc → null (không ném lỗi)',
    det[0] === 2 && det.slice(1).every((d) => d === null), JSON.stringify(det))
}

// ── S3.11 parseBackup không đổi ────────────────────────────────────────────────────────────────────────────────────
console.log('\nS3 — parseBackup giữ nguyên')
const bf = read('src', 'utils', 'backupFile.ts')
check('S3.11 backupFile.ts: BACKUP_FORMAT vẫn 1, BACKUP_APP được export, parseBackup vẫn trả newer_format khi format > BACKUP_FORMAT; không import backupCrypto',
  /export const BACKUP_FORMAT = 1\b/.test(bf) && /export const BACKUP_APP = 'bbqone'/.test(bf) &&
    /if \(\(file\.format as number\) > BACKUP_FORMAT\) return \{ ok: false, error: 'newer_format' \}/.test(bf) && !/backupCrypto/.test(bf),
  'backupFile.ts bị đổi')

// ── S3.12 service ──────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\nS3 — services/backupFile.service.ts (CODE THẬT, kho + tải file giả)')
const STORAGE = { BBQ_AUTH_LOGGED_IN_KEY: 'bbq_auth_logged_in', BBQ_BACKUP_STATE_KEY: 'bbqone_backup_state', BBQ_NOTE_DRAFT_SESSION_KEY: 'draft', BBQ_PENDING_DELETE_COMMITS_KEY: 'pending',
  BBQ_RESTORE_EPOCH_KEY: 'epoch', BOOKMARKS_CACHE_KEY: 'bookmarks_cache', FOLDERS_CACHE_KEY: 'folders_cache', NOTE_BODIES_CACHE_KEY: 'note_bodies_cache', NOTES_CACHE_KEY: 'notes_cache',
  BBQ_BACKUP_CRYPTO_KEY: 'bbqone_backup_crypto' }
const LOCAL = { LOCAL_STORAGE_KEYS: { notes: 'bbqone_local_notes', noteBodies: 'bbqone_local_note_bodies', folders: 'bbqone_local_folders', bookmarks: 'bbqone_local_bookmarks', calendarEvents: 'bbqone_local_calendar_events', metadata: 'bbqone_local_metadata' } }
const storageSrc = read('src', 'constants', 'storage.ts')
check("S3.12a constants/storage.ts: BBQ_BACKUP_CRYPTO_KEY = 'bbqone_backup_crypto'", /export const BBQ_BACKUP_CRYPTO_KEY = 'bbqone_backup_crypto'/.test(storageSrc), 'chưa có hằng số')
const store = new Map()
const downloads = []
const blobs = []
globalThis.chrome = {
  storage: {
    local: {
      get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => store.has(k)).map((k) => [k, structuredClone(store.get(k))])),
      set: async (obj) => { for (const [k, v] of Object.entries(obj)) store.set(k, structuredClone(v)) },
      remove: async (keys) => { for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k) },
    },
    session: { remove: async () => {} },
  },
  downloads: { download: async (opts) => { downloads.push(opts); return downloads.length } },
  runtime: { getManifest: () => ({ version: '2.5.0' }) },
}
globalThis.URL.createObjectURL = (blob) => { blobs.push(blob); return `blob:mock-${blobs.length}` }
globalThis.URL.revokeObjectURL = () => {}
const lastText = async () => blobs.at(-1).text()
let S = null
let B = null
try {
  B = load('src/utils/backupFile.ts', {
    '@/constants/calendar': { CALENDAR_DESCRIPTION_MAX: 2000, CALENDAR_EVENTS_CACHE_KEY: 'calendar_events_cache', CALENDAR_MAX_EVENTS_PER_DAY: 6, CALENDAR_TITLE_MAX: 200 },
    '@/constants/storage': STORAGE,
    '@/types/localFirst': LOCAL,
    '@/utils/secureCrypto': { parseEnvelopeV2: () => null },
    '@/utils/controlChars': { stripControlChars: (s) => s },
    '@/utils/safeUrl': { isSafeBookmarkUrl: () => true },
  })
  S = load('src/services/backupFile.service.ts', { '@/services/localFirst/oldStore.service': { oldRowsNotice: async () => null }, '@/services/noteDraft.service': { clearAllNoteDrafts: async () => {} },
    '@/utils/backupFile': B,
    '@/utils/backupCrypto': C ?? {},
    '@/constants/storage': STORAGE,
    '@/constants/calendar': { CALENDAR_EVENTS_CACHE_KEY: 'calendar_events_cache' },
    '@/types/localFirst': LOCAL,
  })
} catch (e) {
  check('S3.12 service nạp được', false, e.message)
}
if (S && B && C) {
  const NOTE = { id: '00000000-0000-4000-8000-000000000001', folder_id: null, title: TITLE, tags: [], created_at: '2026-12-01T00:00:00.000Z', updated_at: '2026-12-01T00:00:00.000Z', synced_at: null, __synced: false }
  store.set(LOCAL.LOCAL_STORAGE_KEYS.notes, [NOTE])
  const now = new Date(2026, 11, 23, 10, 15)
  try {
    const r1 = await S.backupNow({ source: 'local', now })
    const plainText = await lastText()
    const cfg = await C.createBackupCrypto(PW)
    await S.writeBackupCrypto(cfg)
    const stored = store.get('bbqone_backup_crypto')
    const r2 = await S.backupNow({ source: 'local', now })
    const encText = await lastText()
    const encFile = C.detectEncryptedBackup(encText)
    const inner = encFile ? JSON.parse(await C.decryptBackupFile(encFile, PW)) : null
    // tự sao lưu: bật công tắc, ngày mới, dữ liệu đổi → file format 2, không cần mật khẩu
    store.set(STORAGE.BBQ_BACKUP_STATE_KEY, { autoOptIn: true })
    store.set(LOCAL.LOCAL_STORAGE_KEYS.notes, [NOTE, { ...NOTE, id: '00000000-0000-4000-8000-000000000002', title: 'Ghi chú hai' }])
    const before = downloads.length
    const auto = await S.maybeAutoBackup({ signedIn: false, now })
    const autoText = await lastText()
    const autoDownloads = downloads.length - before
    // bản an toàn trước khi khôi phục
    await S.applyRestore({ folders: [], notes: [], note_bodies: [], calendar_events: [], bookmark_backups: [] }, { now })
    const safetyName = downloads.at(-1)?.filename
    const safetyText = await lastText()
    store.set(LOCAL.LOCAL_STORAGE_KEYS.notes, [NOTE])
    await S.writeBackupCrypto(null)
    const cleared = !store.has('bbqone_backup_crypto')
    const r3 = await S.backupNow({ source: 'local', now })
    const plainAgain = await lastText()
    store.set('bbqone_backup_crypto', { v: 1, publicJwk: 'hỏng' })
    const broken = await S.readBackupCrypto()
    // Y2 (đổi có chủ đích): khóa hỏng KHÔNG còn bị coi là "chưa bật" — backupNow ném, không tải file nào.
    const dBroken = downloads.length
    let brokenErr = null
    try {
      await S.backupNow({ source: 'local', now })
    } catch (e) {
      brokenErr = e
    }
    check('S3.12 service: chưa bật → format 1, encrypted false; đã bật → format 2 không lộ chữ thường, encrypted true, giải ra đúng ghi chú; tự sao lưu ra format 2 không hỏi mật khẩu; bản before-restore format 2; tắt → lại format 1; khóa hỏng → backupNow ném, không tải file (Y2)',
      r1.encrypted === false && JSON.parse(plainText).format === 1 && plainText.includes(TITLE) && JSON.stringify(stored) === JSON.stringify(cfg) &&
        r2.encrypted === true && !!encFile && !encText.includes('Zebra-7391') && inner?.format === 1 && inner.data.notes[0].title === TITLE && r2.filename === r1.filename &&
        auto === 'saved' && autoDownloads === 1 && JSON.parse(autoText).format === 2 && !autoText.includes('Ghi chú hai') &&
        /bbqone-before-restore-/.test(safetyName ?? '') && JSON.parse(safetyText).format === 2 && !safetyText.includes('Zebra-7391') &&
        cleared && r3.encrypted === false && JSON.parse(plainAgain).format === 1 && broken === null && brokenErr !== null && downloads.length === dBroken,
      `r1=${r1.encrypted} r2=${r2.encrypted} auto=${auto} safety=${safetyName} cleared=${cleared} broken=${JSON.stringify(broken)}`)
  } catch (e) {
    check('S3.12 service: đường ghi file có / không mã hóa', false, e.message)
  }
} else if (S && B) {
  check('S3.12 service: đường ghi file có / không mã hóa', false, 'thiếu backupCrypto')
}

// ── S3.13 giao diện (đọc mã) ───────────────────────────────────────────────────────────────────────────────────────
console.log('\nS3 — giao diện + i18n')
const section = read('src', 'components', 'backup', 'BackupSettingsSection.vue')
const panel = read('src', 'components', 'backup', 'BackupEncryptPanel.vue')
const pwInputs = [...panel.matchAll(/<(?:input|RetroInput)\b[\s\S]*?\/>/g)].map((m) => m[0]).filter((t) => /\stype="password"/.test(t))
const iDetect = section.indexOf('detectEncryptedBackup(')
const iDecrypt = section.indexOf('decryptBackupFile(')
check('S3.13 giao diện: BackupEncryptPanel có ≥ 3 ô type="password" đều tắt tự điền, kiểm bằng secureFolderPasswordIssue, ô tick bắt buộc, onBeforeUnmount xóa ô; Section: detectEncryptedBackup → decryptBackupFile → parseBackup(…, sanitizeNoteHtml); backup.warnPlain chỉ hiện khi chưa bật',
  panel !== '' && pwInputs.length >= 3 && pwInputs.every((t) => /autocomplete="(new-password|off|current-password)"/.test(t)) && /secureFolderPasswordIssue\(/.test(panel) &&
    /type="checkbox"/.test(panel) && /backup\.enc\.understand/.test(panel) && /onBeforeUnmount\(/.test(panel) && /createBackupCrypto\(/.test(panel) && /rewrapBackupCrypto\(/.test(panel) &&
    !/console\.(log|info|debug)/.test(panel) &&
    iDetect > 0 && iDecrypt > iDetect && /parseBackup\([^)]*sanitizeNoteHtml\)/.test(section) && /<BackupEncryptPanel\b/.test(section) &&
    /v-if="[^"]*!\s*\w*[cC]rypto\w*[^"]*"[^>]*>[\s\S]{0,200}backup\.warnPlain|backup\.warnPlain[\s\S]{0,400}backup\.enc\.setup/.test(section) && /backup\.enc\.on/.test(section),
  panel ? `ô mật khẩu: ${pwInputs.length} · detect@${iDetect} decrypt@${iDecrypt}` : 'chưa có BackupEncryptPanel.vue')
const KEYS = ['setup', 'on', 'change', 'off', 'password', 'confirm', 'oldPassword', 'forgetWarn', 'understand', 'changeNote', 'save', 'working', 'enabled', 'changed', 'disabled',
  'offConfirm', 'mismatch', 'askTitle', 'askMessage', 'savedEncrypted', 'err.wrongPassword', 'err.corrupt', 'err.unsupported', 'err.tooLarge'].map((k) => `backup.enc.${k}`)
const missing = []
for (const lang of ['en', 'vi']) {
  const dict = read('src', 'i18n', `${lang}.ts`)
  for (const k of KEYS) {
    const m = new RegExp(`'${k.replace(/\./g, '\\.')}':\\s*(['"\`])([\\s\\S]*?)\\1,?\\s*\\n`).exec(dict)
    if (!m || m[2].trim() === '') missing.push(`${lang}:${k}`)
  }
}
check(`S3.14 i18n: đủ ${KEYS.length} khóa backup.enc.* ở en + vi, không khóa nào trống`, missing.length === 0, missing.slice(0, 8).join(', '))

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/S3-backup-encrypt.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. S3 đúng spec.')
