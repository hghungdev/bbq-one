/**
 * FAILING TEST — A1: công cụ mã hóa / giải mã văn bản AES-256-GCM (mục thứ 4 trên thanh dọc).
 *
 * Chạy:   node specs/A1-aes-text-tool.test.mjs
 * GREEN sau khi áp specs/A1-aes-text-tool.spec.md.
 *
 * Phần T1–T4 chạy code THẬT của src/utils/textCrypto.ts (không mock mật mã; thư viện @noble/hashes thật): harness tự
 * dẫn khóa ĐỘC LẬP bằng Argon2id gốc của Node (`crypto.argon2Sync`, cần Node ≥ 24.7) để chứng minh đúng tham số, và tự
 * dựng chuỗi theo định dạng công cụ tham khảo (PBKDF2). Mỗi lần dẫn khóa ~1 s → cả file chạy ~20 s.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import nodeCrypto from 'node:crypto'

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
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  const req = (s) => {
    if (s in mocks) return mocks[s]
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  // KHÔNG có document / chrome — module phải thuần (chạy được cả trong service worker).
  new Function('require', 'module', 'exports', 'document', 'chrome', js)(req, mod, mod.exports, undefined, undefined)
  return mod.exports
}

// ─── Mật mã độc lập của harness (KHÔNG dùng code đang kiểm) ────────────────────────────────────────────────────
const enc = new TextEncoder()
const dec = new TextDecoder()
const b64 = (bytes) => Buffer.from(bytes).toString('base64')
const b64url = (bytes) => Buffer.from(bytes).toString('base64url')
const fromB64url = (s) => new Uint8Array(Buffer.from(s, 'base64url'))
/** Argon2id gốc của Node — độc lập với thư viện JS mà extension dùng. */
async function argonKey(password, salt) {
  if (typeof nodeCrypto.argon2Sync !== 'function') throw new Error('cần Node ≥ 24.7 (crypto.argon2Sync)')
  const raw = nodeCrypto.argon2Sync('argon2id', {
    message: Buffer.from(password, 'utf8'), nonce: Buffer.from(salt), parallelism: 1, tagLength: 32, memory: 65536, passes: 3,
  })
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}
async function deriveKey(password, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
/** Chuỗi theo định dạng công cụ tham khảo: Base64 chuẩn của salt(16) || iv(12) || ciphertext+tag; 150.000 vòng; không AAD. */
async function referenceEncrypt(plaintext, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, 150_000)
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext)))
  return b64(new Uint8Array([...salt, ...iv, ...ct]))
}
const errCode = async (p) => {
  try {
    await p
    return 'no-throw'
  } catch (e) {
    return e && typeof e === 'object' && 'code' in e ? e.code : `not-TextCryptoError(${e?.message ?? e})`
  }
}

let C = null
try {
  // Thư viện thật (ESM) — chưa cài thì RED ngay ở đây.
  const argon2 = await import('@noble/hashes/argon2.js')
  C = load('src/utils/textCrypto.ts', { '@noble/hashes/argon2.js': argon2 })
} catch (e) {
  check('A1.0 src/utils/textCrypto.ts tồn tại, chỉ import @noble/hashes/argon2.js (đã cài)', false, e.message)
}

const TEXT = 'Mật khẩu VPS: p@ss\n\tdòng 2 — 日本語 🔐 <b>&amp;</b>  '
const PW = 'correct horse battery staple'

if (C) {
  console.log('T1 — mã hóa: định dạng + tham số')
  const out1 = await C.encryptText(TEXT, PW)
  const out2 = await C.encryptText(TEXT, PW)
  const body1 = typeof out1 === 'string' ? out1.slice('bbqaes:1:'.length) : ''
  const raw1 = fromB64url(body1)
  check('A1.1 chuỗi ra = "bbqaes:1:" + base64url KHÔNG đệm của salt(16) || iv(12) || ciphertext + tag(16)',
    typeof out1 === 'string' && out1.startsWith('bbqaes:1:') && /^[A-Za-z0-9_-]+$/.test(body1) &&
      raw1.length === 16 + 12 + enc.encode(TEXT).length + 16 && C.TEXT_CRYPTO_PREFIX === 'bbqaes:1:',
    `${String(out1).slice(0, 40)}… (${raw1.length} byte)`)
  const raw2 = fromB64url(String(out2).slice('bbqaes:1:'.length))
  check('A1.2 mỗi lần mã hóa một salt + IV ngẫu nhiên mới (cùng chữ + cùng mật khẩu → chuỗi khác nhau)',
    out1 !== out2 && b64(raw1.slice(0, 16)) !== b64(raw2.slice(0, 16)) && b64(raw1.slice(16, 28)) !== b64(raw2.slice(16, 28)),
    'salt / IV lặp lại')
  let independent = ''
  try {
    const key = await argonKey(PW, raw1.slice(0, 16))
    independent = dec.decode(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: raw1.slice(16, 28), additionalData: enc.encode('bbqaes:1') }, key, raw1.slice(28)))
  } catch (e) {
    independent = `LỖI: ${e.message}`
  }
  const A = C.TEXT_CRYPTO_ARGON2 ?? {}
  check('A1.3 harness tự giải được bằng Argon2id GỐC của Node (64 MiB, 3 lượt, 1 luồng) + AES-256-GCM + AAD "bbqaes:1"',
    independent === TEXT && A.memoryKiB === 65536 && A.passes === 3 && A.parallelism === 1, independent.slice(0, 60))

  console.log('\nT2 — giải mã')
  const progress = []
  const back = await C.decryptText(out1, PW, (f) => progress.push(f)).catch((e) => ({ text: `LỖI ${e.code ?? e.message}` }))
  check('A1.4 khứ hồi: tiếng Việt, emoji, xuống dòng, tab, khoảng trắng cuối giữ nguyên từng ký tự; format "bbq1"',
    back.text === TEXT && back.format === 'bbq1', JSON.stringify(back).slice(0, 80))
  check('A1.4b tham số thứ 3 onProgress(0…1): gọi nhiều lần, không giảm, kết thúc ở 1 (để vẽ thanh tiến độ ~1 s)',
    progress.length >= 3 && progress.every((f, i) => f >= 0 && f <= 1 && (i === 0 || f >= progress[i - 1])) && progress.at(-1) === 1,
    `${progress.length} lần, cuối ${progress.at(-1)}`)
  const wrapped = `  ${out1.slice(0, 30)}\n${out1.slice(30, 70)}\r\n ${out1.slice(70)}\n`
  const backWrapped = await C.decryptText(wrapped, PW).catch((e) => ({ text: `LỖI ${e.code ?? e.message}` }))
  check('A1.5 chuỗi dán bị ngắt dòng / thừa khoảng trắng (thư, chat) vẫn giải được',
    backWrapped.text === TEXT, String(backWrapped.text).slice(0, 40))
  const flipped = out1.slice(0, -3) + (out1.at(-3) === 'A' ? 'B' : 'A') + out1.slice(-2)
  const noAadKey = await argonKey(PW, raw1.slice(0, 16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const noAad = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, noAadKey, enc.encode('x')))
  const forged = `bbqaes:1:${b64url(new Uint8Array([...raw1.slice(0, 16), ...iv, ...noAad]))}`
  const codes = [
    await errCode(C.decryptText(out1, `${PW}!`)),
    await errCode(C.decryptText(flipped, PW)),
    await errCode(C.decryptText(forged, PW)),
  ]
  check('A1.6 sai mật khẩu / chuỗi bị sửa 1 ký tự / thiếu AAD → TextCryptoError code "auth" (không trả chữ rác)',
    codes.every((c) => c === 'auth'), codes.join(','))
  const nfd = 'mật khẩu dài'.normalize('NFD')
  const nfc = 'mật khẩu dài'.normalize('NFC')
  const outNfd = await C.encryptText('x', nfd)
  const backNfc = await C.decryptText(outNfd, nfc).catch((e) => ({ text: `LỖI ${e.code ?? e.message}` }))
  check('A1.7 mật khẩu tiếng Việt gõ bằng bộ gõ khác nhau (NFD / NFC) mở được cùng một chuỗi',
    nfd !== nfc && backNfc.text === 'x', String(backNfc.text))

  console.log('\nT3 — tương thích định dạng công cụ tham khảo (Base64 của salt || iv || ciphertext, 150.000 vòng)')
  const ref = await referenceEncrypt('This is a secret message. — tiếng Việt', 'hunter2-hunter2')
  const refBack = await C.decryptText(ref, 'hunter2-hunter2').catch((e) => ({ text: `LỖI ${e.code ?? e.message}` }))
  check('A1.8 chuỗi KHÔNG tiền tố, Base64 chuẩn → tự nhận "compat" và giải được; sai mật khẩu → "auth"',
    refBack.text === 'This is a secret message. — tiếng Việt' && refBack.format === 'compat' &&
      (await errCode(C.decryptText(ref, 'hunter3'))) === 'auth' && C.TEXT_CRYPTO_COMPAT_ITERATIONS === 150_000,
    JSON.stringify(refBack).slice(0, 80))
  check('A1.9 detectTextCryptoFormat: "bbq1" / "compat" / null (chữ thường, phiên bản lạ, quá ngắn, rỗng)',
    C.detectTextCryptoFormat(out1) === 'bbq1' && C.detectTextCryptoFormat(wrapped) === 'bbq1' &&
      C.detectTextCryptoFormat(ref) === 'compat' && C.detectTextCryptoFormat('hello world') === null &&
      C.detectTextCryptoFormat('bbqaes:2:' + body1) === null && C.detectTextCryptoFormat('bbqaes:1:QUJD') === null &&
      C.detectTextCryptoFormat(b64(new Uint8Array(20))) === null && C.detectTextCryptoFormat('') === null &&
      C.detectTextCryptoFormat('bbqaes:1:' + body1.slice(0, 20) + '+/' + body1.slice(22)) === null,
    'nhận nhầm định dạng')
  const formatCodes = [
    await errCode(C.decryptText('hello world', PW)),
    await errCode(C.decryptText('bbqaes:2:' + body1, PW)),
  ]
  // P20 (đổi có chủ đích): ô trống là "chưa dán gì", không phải "sai định dạng".
  const blank = await errCode(C.decryptText('', PW))
  check('A1.10 không phải chuỗi mã hóa → code "format", rỗng → "emptyText" (không thử dẫn khóa)',
    formatCodes.every((c) => c === 'format') && blank === 'emptyText', [...formatCodes, blank].join(','))

  console.log('\nT4 — đầu vào + tạo mật khẩu')
  const inputCodes = [
    await errCode(C.encryptText('', PW)),
    await errCode(C.encryptText('abc', '')),
    await errCode(C.decryptText(out1, '')),
    await errCode(C.encryptText('a'.repeat((C.TEXT_CRYPTO_MAX_CHARS ?? 0) + 1), PW)),
  ]
  // A2 Phần C (đổi có chủ đích): giới hạn 1.000.000 → 200.000 ký tự; chuỗi cần giải dài quá TEXT_CRYPTO_MAX_PAYLOAD_CHARS → "tooLong".
  inputCodes.push(await errCode(C.decryptText(`bbqaes:1:${'A'.repeat((C.TEXT_CRYPTO_MAX_PAYLOAD_CHARS ?? 0) + 1)}`, PW)))
  check('A1.11 chữ rỗng → "emptyText"; mật khẩu rỗng → "emptyPassword"; dài quá TEXT_CRYPTO_MAX_CHARS (200.000) / chuỗi giải quá TEXT_CRYPTO_MAX_PAYLOAD_CHARS (810.000) → "tooLong"',
    inputCodes.join(',') === 'emptyText,emptyPassword,emptyPassword,tooLong,tooLong' && C.TEXT_CRYPTO_MAX_CHARS === 200_000 &&
      C.TEXT_CRYPTO_MAX_PAYLOAD_CHARS === 810_000,
    inputCodes.join(','))
  const spaces = await C.decryptText(await C.encryptText('   ', PW), PW).catch((e) => ({ text: `LỖI ${e.code}` }))
  check('A1.12 chữ chỉ gồm khoảng trắng vẫn mã hóa được (không tự cắt) ', spaces.text === '   ', JSON.stringify(spaces.text))
  const gen = Array.from({ length: 50 }, () => C.generatePassword())
  const alphabetOk = gen.every((p) => /^[A-HJ-NP-Za-km-z2-9]{20}$/.test(p))
  check('A1.13 generatePassword(): 20 ký tự, chữ + số không gây nhầm (bỏ 0 O 1 l I), 50 lần không trùng; kẹp 12…64',
    alphabetOk && new Set(gen).size === 50 && C.generatePassword(4).length === 12 && C.generatePassword(500).length === 64 &&
      C.generatePassword(32).length === 32 && C.generatePassword(Number.NaN).length === 20, // A2 Phần C: NaN → 20
    gen.slice(0, 2).join(' | '))
  const src = read('src', 'utils', 'textCrypto.ts')
  const imports = [...src.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])
  check('A1.14 module thuần: không Math.random, không chrome.* / localStorage / sessionStorage / console.log; import DUY NHẤT @noble/hashes/argon2.js',
    !/Math\.random/.test(src) && !/\bchrome\./.test(src) && !/(local|session)Storage/.test(src) && !/console\.log/.test(src) &&
      imports.join(',') === '@noble/hashes/argon2.js' && /getRandomValues/.test(src) && /argon2idAsync/.test(src),
    `import: ${imports.join(', ') || '—'}`)
  const pkg = JSON.parse(read('package.json') || '{}')
  const lock = JSON.parse(read('package-lock.json') || '{}')
  const locked = lock.packages?.['node_modules/@noble/hashes']
  check('A1.14b package.json: "@noble/hashes" ở dependencies (≥ 2.5.1) + có trong package-lock, KHÔNG kéo thêm gói phụ thuộc nào',
    /^\^?2\.(?:[5-9]|\d\d)\./.test(pkg.dependencies?.['@noble/hashes'] ?? '') && !!locked && !locked.dependencies && !locked.dev,
    `${pkg.dependencies?.['@noble/hashes']} / lock ${locked?.version}`)
}

console.log('\nT5 — giao diện (tĩnh)')
const app = read('src', 'pages', 'App.vue')
const tabsDecl = (/const HEADER_TABS = \[([\s\S]*?)\] as const/.exec(app) ?? ['', ''])[1]
check('A1.15 App.vue: mục thứ 4 trên thanh dọc { id: "crypto", label: "app.tabs.crypto", icon: "lock" }, đứng sau bookmarks',
  (tabsDecl.match(/id: '/g) ?? []).length === 4 &&
    /id: 'bookmarks'[\s\S]*\{ id: 'crypto', label: 'app\.tabs\.crypto', icon: 'lock' \}/.test(tabsDecl) &&
    /activeTab = ref<[^>]*'crypto'[^>]*>/.test(app),
  tabsDecl.replace(/\s+/g, ' ').slice(0, 200))
check('A1.16 App.vue: <AesTool> chỉ mount khi mở tab (v-if, không v-show) → rời tab là chữ + mật khẩu biến khỏi RAM của trang',
  /<div v-if="activeTab === 'crypto'"[^>]*>\s*<AesTool\b/.test(app) && /import AesTool from '@\/components\/tools\/AesTool\.vue'/.test(app),
  'chưa mount AesTool bằng v-if')
const keydown = (/function onGlobalKeydown\(e: KeyboardEvent\): void \{[\s\S]*?\n  \}\n/.exec(app) ?? [''])[0]
// U40 (đổi có chủ đích): Ctrl+N chỉ chạy ở tab Ghi chú (gồm cả việc không chạy ở tab crypto).
check('A1.17 App.vue: ở tab crypto, Ctrl+F không mở ô tìm ghi chú và Ctrl+N không tạo ghi chú',
  /else if \(activeTab\.value === 'notes'\) notes\.requestSearchFocus\(\)/.test(keydown) &&
    /key\.toLowerCase\(\) === 'n'\) \{\s*e\.preventDefault\(\)\s*(?:\/\/[^\n]*\s*)?if \(activeTab\.value !== 'notes' \|\|[^\n]*\) return/.test(keydown),
  'onGlobalKeydown chưa phân biệt tab crypto')

const tool = read('src', 'components', 'tools', 'AesTool.vue')
check('A1.18 AesTool.vue: gọi encryptText / decryptText / detectTextCryptoFormat / generatePassword của utils/textCrypto',
  /from '@\/utils\/textCrypto'/.test(tool) && ['encryptText', 'decryptText', 'detectTextCryptoFormat', 'generatePassword'].every((n) => tool.includes(n)),
  'chưa nối utils/textCrypto')
check('A1.19 AesTool.vue: KHÔNG lưu / gửi gì — không chrome.storage, localStorage, sessionStorage, fetch, supabase, store ghi chú, console.log',
  tool !== '' && !/chrome\.storage|localStorage|sessionStorage|\bfetch\(|supabase|useNotesStore|noteDraft|console\.log/.test(tool),
  'AesTool.vue chạm kho / mạng')
const spellOff = (tool.match(/spellcheck="false"/g) ?? []).length
check('A1.20 AesTool.vue: mọi ô chữ tắt kiểm chính tả (≥ 3: ô nhập, ô kết quả, mật khẩu) + mật khẩu autocomplete="off", ẩn / hiện được',
  spellOff >= 3 && /autocomplete="off"/.test(tool) && /:type="[^"]*\? 'text' : 'password'"/.test(tool),
  `spellcheck="false" × ${spellOff}`)
check('A1.21 AesTool.vue: lỗi đọc được (role="alert"), nút chạy khóa + thanh tiến độ khi đang chạy, Ctrl / ⌘ + Enter chạy, nút sao chép dùng copyTextToClipboard',
  /role="alert"/.test(tool) && /:disabled="[^"]*busy[^"]*"/.test(tool) && /role="progressbar"/.test(tool) && /(ctrlKey|metaKey)[\s\S]{0,80}Enter|Enter[\s\S]{0,80}(ctrlKey|metaKey)/.test(tool) &&
    /copyTextToClipboard/.test(tool),
  'thiếu role=alert / busy / Ctrl+Enter / sao chép')
check('A1.22 AesTool.vue: hai chế độ là tablist (role="tab" + aria-selected), cảnh báo mật khẩu yếu bằng secureFolderPasswordIssue (không chặn)',
  /role="tablist"/.test(tool) && /role="tab"/.test(tool) && /aria-selected/.test(tool) && /secureFolderPasswordIssue/.test(tool),
  'thiếu tablist / cảnh báo mật khẩu')

const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const keysOf = (src) => new Set([...src.matchAll(/^\s*'((?:crypto|app\.tabs)\.[\w.]+)':/gm)].map((m) => m[1]))
const enKeys = keysOf(en)
const viKeys = keysOf(vi)
const REQUIRED = [
  'app.tabs.crypto', 'crypto.title', 'crypto.mode.encrypt', 'crypto.mode.decrypt', 'crypto.input.plaintext',
  'crypto.input.ciphertext', 'crypto.output.encrypted', 'crypto.output.decrypted', 'crypto.password', 'crypto.password.show',
  'crypto.password.hide', 'crypto.password.generate', 'crypto.password.copy', 'crypto.run.encrypt', 'crypto.run.decrypt',
  'crypto.clear', 'crypto.copy', 'crypto.copied', 'crypto.error.format', 'crypto.error.auth', 'crypto.error.emptyText',
  'crypto.error.emptyPassword', 'crypto.error.tooLong', 'crypto.weak.tooShort', 'crypto.weak.common', 'crypto.format.bbq1',
  'crypto.format.compat', 'crypto.looksEncrypted', 'crypto.switchToDecrypt', 'crypto.note',
]
const missing = REQUIRED.filter((k) => !enKeys.has(k) || !viKeys.has(k))
const usedInTool = REQUIRED.filter((k) => k.startsWith('crypto.') && !tool.includes(`'${k}'`) && !tool.includes(`crypto.${k.split('.')[1]}.`))
check('A1.23 i18n: đủ khóa crypto.* ở en + vi (cùng bộ khóa), AesTool.vue dùng chúng (không chữ cứng)',
  missing.length === 0 && [...enKeys].every((k) => viKeys.has(k)) && [...viKeys].every((k) => enKeys.has(k)) && usedInTool.length === 0,
  `thiếu: ${missing.join(', ') || '—'}; chưa dùng: ${usedInTool.join(', ') || '—'}`)
const line = (src, key) => (new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*(['"\`])(.*)\\1`).exec(src) ?? ['', '', ''])[2]
check('A1.24 i18n: lỗi "auth" nói cả hai khả năng (sai mật khẩu HOẶC chuỗi bị sửa); ghi chú chân nói không lưu + quên mật khẩu là mất',
  /password/i.test(line(en, 'crypto.error.auth')) && /(changed|modified|altered|damaged)/i.test(line(en, 'crypto.error.auth')) &&
    /mật khẩu/i.test(line(vi, 'crypto.error.auth')) && /(bị sửa|bị thay đổi|hỏng)/i.test(line(vi, 'crypto.error.auth')) &&
    /AES-256-GCM/.test(line(en, 'crypto.note')) && /Argon2id/.test(line(en, 'crypto.note')) && /(never|not) (stored|saved)/i.test(line(en, 'crypto.note')) &&
    /AES-256-GCM/.test(line(vi, 'crypto.note')) && /Argon2id/.test(line(vi, 'crypto.note')) && /không lưu/i.test(line(vi, 'crypto.note')),
  `${line(en, 'crypto.error.auth')} | ${line(en, 'crypto.note')}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/A1-aes-text-tool.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. A1 đúng spec.')
