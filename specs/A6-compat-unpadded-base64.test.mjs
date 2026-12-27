/**
 * FAILING TEST — A6: Giải mã nhận chuỗi của công cụ tham khảo khi Base64 KHÔNG có dấu '=' đệm.
 *
 * Chạy:   node specs/A6-compat-unpadded-base64.test.mjs      (≈ 8 s — PBKDF2 150.000 vòng × ~25 lần + 2 lần Argon2id)
 * GREEN sau khi áp specs/A6-compat-unpadded-base64.spec.md.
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
const enc = new TextEncoder()
/** Mã hóa theo định dạng công cụ tham khảo: Base64 của salt(16) ‖ iv(12) ‖ ciphertext+tag; PBKDF2-SHA256 150.000 vòng; không AAD. */
async function referenceEncrypt(text, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 150_000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(text)))
  return Buffer.concat([salt, iv, ct]).toString('base64')
}
const outcome = async (p) => {
  try {
    const r = await p
    return r
  } catch (e) {
    return { error: e?.code ?? `khác: ${e?.message}` }
  }
}

console.log('A6 — src/utils/textCrypto.ts (CODE THẬT)')
const src = read('src', 'utils', 'textCrypto.ts')
let C = null
try {
  C = load('src/utils/textCrypto.ts', { '@noble/hashes/argon2.js': await import('@noble/hashes/argon2.js') })
} catch (e) {
  check('A6.1 textCrypto.ts nạp được', false, e.message)
}
if (C) {
  const PW = 'reference-pw-2026'
  const texts = ['a', 'ab', 'abc', 'abcd', 'abcde', 'abcdef', 'abcdefg', 'abcdefgh', 'abcdefghi', 'tiếng Việt ơi 🔐']
  const padded = []
  for (const t of texts) padded.push(await referenceEncrypt(t, PW))
  const bare = padded.map((s) => s.replace(/=+$/, ''))
  const offFour = bare.filter((s) => s.length % 4 !== 0).length
  const r1 = []
  for (let i = 0; i < texts.length; i++) r1.push(await outcome(C.decryptText(bare[i], PW)))
  check('A6.1 chuỗi tham khảo BỎ dấu đệm (chữ gốc 1 … 9 byte + tiếng Việt, đủ ba kiểu dư) → giải được, format "compat"',
    offFour >= 6 && r1.every((r, i) => r.text === texts[i] && r.format === 'compat') && bare.every((s) => C.detectTextCryptoFormat(s) === 'compat'),
    `không chia hết cho 4: ${offFour}/${texts.length} · ${r1.map((r, i) => (r.text === texts[i] ? 'ok' : r.error ?? 'sai')).join(',')}`)
  const r2 = []
  for (let i = 0; i < texts.length; i++) r2.push(await outcome(C.decryptText(padded[i], PW)))
  check('A6.2 cùng các chuỗi CÓ đệm vẫn giải được như trước', r2.every((r, i) => r.text === texts[i] && r.format === 'compat'), r2.map((r) => r.error ?? 'ok').join(','))
  const pick = bare.find((s) => s.length % 4 === 2) ?? bare[0]
  const wrapped = `  ${pick.slice(0, 20)}\n${pick.slice(20, 41)} \r\n\t${pick.slice(41)}\n`
  const r3 = await outcome(C.decryptText(wrapped, PW))
  check('A6.3 chuỗi bỏ đệm bị ngắt dòng / có khoảng trắng → vẫn giải được', r3.format === 'compat' && texts.includes(r3.text), r3.error ?? r3.text)
  const r4 = await outcome(C.decryptText(pick, 'sai-mat-khau'))
  check('A6.4 sai mật khẩu với chuỗi bỏ đệm → "auth" (đã nhận đúng định dạng, không còn "format")', r4.error === 'auth', JSON.stringify(r4))

  const long = bare.find((s) => s.length % 4 === 0) ?? bare[2]
  const bad = {
    'dư 1 ký tự': `${long}A`,
    '= ở giữa': `${long.slice(0, 30)}=${long.slice(30)}`,
    'ba dấu =': `${long.slice(0, -1)}===`,
    'base64url không tiền tố': `${long.slice(0, 10)}-_${long.slice(12)}`,
    'quá ngắn': Buffer.alloc(20).toString('base64').replace(/=+$/, ''),
    'chữ thường': 'hello world',
  }
  const r5 = {}
  for (const [k, v] of Object.entries(bad)) r5[k] = [(await outcome(C.decryptText(v, PW))).error, C.detectTextCryptoFormat(v)]
  // P20 (đổi có chủ đích): rỗng → "emptyText" (giao diện nhắc dán chuỗi), không còn "format".
  const blank = [(await outcome(C.decryptText('', PW))).error, C.detectTextCryptoFormat('')]
  check('A6.5 vẫn từ chối ("format", detect = null): dư 1 ký tự, "=" ở giữa, ba dấu "=", base64url không tiền tố, quá ngắn, chữ thường; rỗng → "emptyText"',
    Object.values(r5).every(([e, d]) => e === 'format' && d === null) && blank[0] === 'emptyText' && blank[1] === null, JSON.stringify({ ...r5, blank }))

  const own = await C.encryptText('BBQOne giữ nguyên', PW)
  const back = await outcome(C.decryptText(own, PW))
  const ownPadded = await outcome(C.decryptText(`${own}=`, PW))
  check('A6.6 bbqaes:1: không bị ảnh hưởng: mã hóa → giải mã đúng, format "bbq1"; thêm "=" vào cuối chuỗi bbqaes:1: vẫn bị từ chối',
    own.startsWith('bbqaes:1:') && back.text === 'BBQOne giữ nguyên' && back.format === 'bbq1' && ownPadded.error === 'format' && C.detectTextCryptoFormat(`${own}=`) === null,
    JSON.stringify({ back, ownPadded }))
  const readme = read('README.md')
  const sec = readme.slice(readme.indexOf('## What changed in 2.5.0'), readme.indexOf('## What changed in 2.4.0'))
  check('A6.7 hằng số giữ nguyên (tiền tố bbqaes:1:, Argon2id 65536 / 3 / 1, tương thích 150.000 vòng); README 2.5.0 có gạch **Decrypt fix**',
    C.TEXT_CRYPTO_PREFIX === 'bbqaes:1:' && JSON.stringify(C.TEXT_CRYPTO_ARGON2) === JSON.stringify({ memoryKiB: 65536, passes: 3, parallelism: 1 }) &&
      C.TEXT_CRYPTO_COMPAT_ITERATIONS === 150_000 && /const AAD = 'bbqaes:1'/.test(src) && /\*\*Decrypt fix[^*]*\*\*/.test(sec) && /A6-compat-unpadded-base64/.test(sec),
    `README: ${/\*\*Decrypt fix/.test(sec)}`)
}

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/A6-compat-unpadded-base64.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. A6 đúng spec.')
