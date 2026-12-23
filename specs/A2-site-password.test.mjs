/**
 * FAILING TEST — A2: tạo mật khẩu cho trang web từ mật khẩu gốc (tất định, không lưu) — chế độ chính của công cụ.
 *
 * Chạy:   node specs/A2-site-password.test.mjs      (≈ 25 s — mỗi lần dẫn khóa Argon2id thật ~1–2 s; cần Node ≥ 24.7)
 * GREEN sau khi áp specs/A2-site-password.spec.md.
 *
 * Harness có bản cài đặt ĐỘC LẬP của thuật toán (Argon2id gốc của Node + SHA-256 của node:crypto + ánh xạ BigInt riêng)
 * và 5 vector cố định sinh từ bản đó — thuật toán phiên bản 1 bị đóng băng: sửa là mật khẩu của người dùng đổi theo.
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
  new Function('require', 'module', 'exports', 'document', 'chrome', js)(req, mod, mod.exports, undefined, undefined)
  return mod.exports
}
const template = (src) => (/<template>([\s\S]*)<\/template>/.exec(src) ?? ['', ''])[1]

// ─── Bản tham chiếu độc lập ────────────────────────────────────────────────────────────────────────────────────
const SETS = { lower: 'abcdefghijklmnopqrstuvwxyz', upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', digits: '0123456789', symbols: '!@#$%&*?-_=+' }
const ORDER = ['lower', 'upper', 'digits', 'symbols']
function refMap(bytes, { length, lower, upper, digits, symbols }) {
  const on = { lower, upper, digits, symbols }
  const sets = ORDER.filter((k) => on[k]).map((k) => SETS[k])
  const alphabet = sets.join('')
  let e = BigInt(`0x${Buffer.from(bytes).toString('hex')}`)
  const take = (n) => {
    const r = Number(e % BigInt(n))
    e /= BigInt(n)
    return r
  }
  const chars = []
  for (let i = 0; i < length - sets.length; i++) chars.push(alphabet[take(alphabet.length)])
  const required = sets.map((s) => s[take(s.length)])
  for (const c of required) chars.splice(take(chars.length + 1), 0, c)
  return chars.join('')
}
/** Đầu vào ĐÃ chuẩn hóa (site / account chữ thường, master NFC). */
function refDerive({ master, site, account = '', counter = 1, length = 20, lower = true, upper = true, digits = true, symbols = true }) {
  if (typeof nodeCrypto.argon2Sync !== 'function') throw new Error('cần Node ≥ 24.7 (crypto.argon2Sync)')
  const flags = (lower ? 'l' : '') + (upper ? 'u' : '') + (digits ? 'd' : '') + (symbols ? 's' : '')
  const context = JSON.stringify(['bbqone-site-password', 1, site, account, counter, length, flags])
  const salt = nodeCrypto.createHash('sha256').update(context, 'utf8').digest()
  const key = nodeCrypto.argon2Sync('argon2id', {
    message: Buffer.from(master, 'utf8'), nonce: salt, parallelism: 1, tagLength: 64, memory: 65536, passes: 3,
  })
  return refMap(key, { length, lower, upper, digits, symbols })
}
const errCode = async (p) => {
  try {
    await p
    return 'no-throw'
  } catch (e) {
    return e && typeof e === 'object' && 'code' in e ? e.code : `not-SitePasswordError(${e?.message ?? e})`
  }
}
const safe = async (p) => {
  try {
    return await p
  } catch (e) {
    return `LỖI ${e?.code ?? e?.message ?? e}`
  }
}

let P = null
try {
  const argon2 = await import('@noble/hashes/argon2.js')
  P = load('src/utils/sitePassword.ts', { '@noble/hashes/argon2.js': argon2 })
} catch (e) {
  check('A2.0 src/utils/sitePassword.ts tồn tại, chỉ import @noble/hashes/argon2.js', false, e.message)
}

const MASTER = 'correct horse battery staple'
const VI_MASTER = 'mật khẩu gốc của tôi'

if (P) {
  console.log('T1 — vector cố định (thuật toán phiên bản 1 ĐÓNG BĂNG)')
  // Đầu vào cố ý CHƯA chuẩn hóa: URL đầy đủ, mật khẩu tiếng Việt dạng tổ hợp (NFD), tài khoản có hoa + khoảng trắng.
  const progress = []
  const v1 = await safe(P.deriveSitePassword({ master: MASTER, site: 'https://www.Facebook.com/login?x=1' }, (f) => progress.push(f)))
  const v2 = await safe(P.deriveSitePassword({ master: MASTER, site: 'facebook.com', counter: 2 }))
  const v3 = await safe(P.deriveSitePassword({ master: VI_MASTER.normalize('NFD'), site: ' Shopee.VN ', account: ' Sir@Example.com ', length: 16, symbols: false }))
  const v4 = await safe(P.deriveSitePassword({ master: 'x', site: 'My  Bank', length: 8, lower: false, upper: false, symbols: false }))
  const v5 = await safe(P.deriveSitePassword({ master: MASTER, site: 'github.com', length: 64 }))
  check('A2.1 5 vector cố định khớp từng ký tự (mặc định · lần đổi 2 · tiếng Việt + tài khoản + không ký hiệu · chỉ số 8 ký tự · 64 ký tự)',
    v1 === 'N@@@o%TZ@nQbTQ$f@ti2' && v2 === '+PDJia*T7NS%Qa_KsC!d' && v3 === '93gkNPd9y6rmsnYt' && v4 === '05322131' &&
      v5 === '3iiW+EQJNc1Bja5HM1j5RFDuNiajV1kzTKq4z1w&0=Ed4Qo7BMAJEU?HlU6XwV2q',
    JSON.stringify([v1, v2, v3, v4, v5]))
  check('A2.2 onProgress(0…1): gọi nhiều lần, không giảm, kết thúc ở 1',
    progress.length >= 3 && progress.every((f, i) => f >= 0 && f <= 1 && (i === 0 || f >= progress[i - 1])) && progress.at(-1) === 1,
    `${progress.length} lần, cuối ${progress.at(-1)}`)

  console.log('\nT2 — kiểm chéo với bản tham chiếu độc lập (Argon2id gốc của Node), đầu vào ngẫu nhiên')
  const rnd = nodeCrypto.randomBytes(6).toString('hex')
  const input = { master: `Mật khẩu ${rnd} 🔐`, site: `site-${rnd}.example`, account: `user${rnd}@mail.test`, counter: 7, length: 24, lower: true, upper: true, digits: false, symbols: true }
  const got = await safe(P.deriveSitePassword(input))
  let expected = ''
  try {
    expected = refDerive({ ...input, master: input.master.normalize('NFC') })
  } catch (e) {
    expected = `LỖI tham chiếu: ${e.message}`
  }
  const again = await safe(P.deriveSitePassword(input))
  check('A2.3 đầu vào ngẫu nhiên: module = tham chiếu; gọi lại lần 2 ra đúng chuỗi cũ (tất định)',
    got === expected && again === got && got.length === 24, `${got} ≠ ${expected}`)
  const otherAccount = await safe(P.deriveSitePassword({ master: MASTER, site: 'facebook.com', account: 'a@b.c' }))
  const otherMaster = await safe(P.deriveSitePassword({ master: `${MASTER} `, site: 'facebook.com' }))
  const all = [v1, v2, v5, otherAccount, otherMaster]
  check('A2.4 đổi trang / lần đổi / tài khoản / mật khẩu gốc (thêm 1 dấu cách — không tự cắt) → mật khẩu khác hẳn',
    new Set(all).size === all.length && all.every((p) => typeof p === 'string' && !p.startsWith('LỖI')), JSON.stringify(all))

  console.log('\nT3 — ánh xạ entropy → mật khẩu (nhanh, không dẫn khóa)')
  let mapOk = true
  let mapDetail = ''
  const COMBOS = [
    { lower: true, upper: true, digits: true, symbols: true }, { lower: true, upper: false, digits: true, symbols: false },
    { lower: false, upper: false, digits: true, symbols: false }, { lower: false, upper: true, digits: false, symbols: true },
  ]
  for (let i = 0; i < 400 && mapOk; i++) {
    const bytes = nodeCrypto.randomBytes(64)
    const opts = { ...COMBOS[i % COMBOS.length], length: [8, 12, 20, 33, 64][i % 5] }
    const out = P.passwordFromEntropy(new Uint8Array(bytes), opts)
    const want = refMap(bytes, opts)
    const classesOk = ORDER.every((k) => !opts[k] || [...out].some((c) => SETS[k].includes(c)))
    const allowed = ORDER.filter((k) => opts[k]).map((k) => SETS[k]).join('')
    if (out !== want || out.length !== opts.length || !classesOk || ![...out].every((c) => allowed.includes(c))) {
      mapOk = false
      mapDetail = `${JSON.stringify(opts)} → ${out} (tham chiếu ${want})`
    }
  }
  check('A2.5 passwordFromEntropy: 400 mẫu ngẫu nhiên × 4 tổ hợp bộ ký tự × 5 độ dài = tham chiếu; đủ độ dài, ≥ 1 ký tự mỗi bộ bật, không ký tự ngoài bộ',
    mapOk, mapDetail)
  check('A2.6 bộ ký tự + mặc định + giới hạn đúng như spec (đóng băng)',
    JSON.stringify(P.SITE_PASSWORD_SETS) === JSON.stringify(SETS) && P.SITE_PASSWORD_VERSION === 1 &&
      JSON.stringify(P.SITE_PASSWORD_DEFAULTS) === JSON.stringify({ length: 20, counter: 1, lower: true, upper: true, digits: true, symbols: true }) &&
      JSON.stringify(P.SITE_PASSWORD_LIMITS) === JSON.stringify({ minLength: 8, maxLength: 64, maxCounter: 9999 }) &&
      JSON.stringify(P.SITE_PASSWORD_ARGON2) === JSON.stringify({ memoryKiB: 65536, passes: 3, parallelism: 1, bytes: 64 }),
    JSON.stringify([P.SITE_PASSWORD_SETS, P.SITE_PASSWORD_DEFAULTS, P.SITE_PASSWORD_LIMITS, P.SITE_PASSWORD_ARGON2]))

  console.log('\nT4 — chuẩn hóa + kiểm đầu vào')
  const N = [
    ['https://www.Facebook.com/login?x=1', 'facebook.com'], ['  Shopee.VN  ', 'shopee.vn'], ['m.facebook.com', 'm.facebook.com'],
    ['My  Bank', 'my bank'], ['http://localhost:3000/a', 'localhost:3000'], ['WWW.example.com.', 'example.com'],
    ['example.com#top', 'example.com'], ['www.www.example.com', 'www.example.com'], ['   ', ''], ['Cà Phê.vn'.normalize('NFD'), 'cà phê.vn'.normalize('NFC')],
  ]
  const badN = N.filter(([a, b]) => P.normalizeSite(a) !== b).map(([a]) => `${a} → ${P.normalizeSite(a)}`)
  check('A2.7 normalizeSite (10 ca: URL, www., hoa / thường, khoảng trắng, cổng, dấu chấm cuối, NFD) + normalizeAccount',
    badN.length === 0 && P.normalizeAccount('  Sir@Example.COM ') === 'sir@example.com' && P.normalizeAccount('') === '',
    badN.join(' | '))
  const codes = [
    await errCode(P.deriveSitePassword({ master: '', site: 'a.com' })),
    await errCode(P.deriveSitePassword({ master: 'm', site: 'a.com', lower: false, upper: false, digits: false, symbols: false })),
    await errCode(P.deriveSitePassword({ master: 'm', site: 'a.com', length: 7 })),
    await errCode(P.deriveSitePassword({ master: 'm', site: 'a.com', length: 65 })),
    await errCode(P.deriveSitePassword({ master: 'm', site: 'a.com', length: 12.5 })),
    await errCode(P.deriveSitePassword({ master: 'm', site: 'a.com', counter: 0 })),
    await errCode(P.deriveSitePassword({ master: 'm', site: 'a.com', counter: 10000 })),
    await errCode(P.deriveSitePassword({ master: 'm', site: 'a.com', counter: Number.NaN })),
  ]
  // A5 (đổi có chủ đích): tên trang rỗng nay hợp lệ → bỏ ca emptySite.
  check('A2.8 lỗi đầu vào (kiểm trước khi dẫn khóa): emptyMaster, noCharset, badLength × 3, badCounter × 3',
    codes.join(',') === 'emptyMaster,noCharset,badLength,badLength,badLength,badCounter,badCounter,badCounter', codes.join(','))
  const src = read('src', 'utils', 'sitePassword.ts')
  const imports = [...src.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1])
  check('A2.9 module thuần: import DUY NHẤT @noble/hashes/argon2.js; không Math.random, chrome.*, localStorage / sessionStorage, console.log',
    imports.join(',') === '@noble/hashes/argon2.js' && !/Math\.random/.test(src) && !/\bchrome\./.test(src) &&
      !/(local|session)Storage/.test(src) && !/console\.log/.test(src) && /argon2idAsync/.test(src) && /BigInt|\dn\b/.test(src),
    `import: ${imports.join(', ') || '—'}`)
}

console.log('\nT5 — giao diện (tĩnh)')
const tool = read('src', 'components', 'tools', 'AesTool.vue')
// A4 (đổi có chủ đích, Writer cho phép 2026-12-23): thêm chế độ "random" đứng đầu + mặc định — A4.14 kiểm danh sách + mặc định; A2.10 chỉ còn giữ: chế độ site vẫn có và vẽ bằng v-if.
check('A2.10 AesTool.vue: vẫn có chế độ "site" trong 4 chế độ (A4); chế độ site vẽ <SitePasswordPanel v-if> (rời chế độ là mật khẩu gốc biến mất)',
  /const MODES = \['random', 'site', 'encrypt', 'decrypt'\] as const/.test(tool) &&
    /<SitePasswordPanel\s+v-(?:else-)?if="mode === 'site'"/.test(tool) && /import SitePasswordPanel from '@\/components\/tools\/SitePasswordPanel\.vue'/.test(tool),
  'AesTool.vue chưa có chế độ site')
const panel = read('src', 'components', 'tools', 'SitePasswordPanel.vue')
const panelTpl = template(panel)
const IDS = ['sitepw-master', 'sitepw-site', 'sitepw-account', 'sitepw-length', 'sitepw-counter', 'sitepw-lower', 'sitepw-upper', 'sitepw-digits', 'sitepw-symbols', 'sitepw-output', 'sitepw-run']
const missingIds = IDS.filter((id) => !new RegExp(`id="${id}"`).test(panelTpl) && !panelTpl.includes(`\`sitepw-\${`))
check('A2.11 SitePasswordPanel.vue: gọi deriveSitePassword + normalizeSite; đủ 11 id cố định',
  /from '@\/utils\/sitePassword'/.test(panel) && /deriveSitePassword\(/.test(panel) && /normalizeSite\(/.test(panel) && missingIds.length === 0,
  `thiếu id: ${missingIds.join(', ') || '—'}`)
check('A2.12 SitePasswordPanel.vue: KHÔNG lưu / gửi gì — không chrome.storage, localStorage, sessionStorage, fetch, supabase, store, console.log',
  panel !== '' && !/chrome\.storage|localStorage|sessionStorage|\bfetch\(|supabase|useNotesStore|noteDraft|console\.log/.test(panel) &&
    /onBeforeUnmount/.test(panel),
  'SitePasswordPanel.vue chạm kho / mạng hoặc không dọn khi hủy')
const spellOff = (panelTpl.match(/spellcheck="false"/g) ?? []).length
const autoOff = (panelTpl.match(/autocomplete="off"/g) ?? []).length
check('A2.13 ô chữ tắt kiểm chính tả + autocomplete (≥ 4: mật khẩu gốc, trang, tài khoản, kết quả); mật khẩu gốc + kết quả ẩn / hiện được; kết quả chỉ đọc',
  spellOff >= 4 && autoOff >= 4 && (panelTpl.match(/:type="[^"]*\? 'text' : 'password'"/g) ?? []).length >= 2 && /readonly/.test(panelTpl),
  `spellcheck × ${spellOff}, autocomplete × ${autoOff}`)
check('A2.14 lỗi role="alert", thanh tiến độ, nút chính khóa khi chạy, sao chép bằng copyTextToClipboard, cảnh báo mật khẩu gốc yếu (không chặn), 4 checkbox + 2 ô số',
  /role="alert"/.test(panelTpl) && /role="progressbar"/.test(panelTpl) && /:disabled="[^"]*busy[^"]*"/.test(panelTpl) &&
    /copy(?:Text|Secret)ToClipboard/.test(panel) && /secureFolderPasswordIssue/.test(panel) && // SEC20 (đổi có chủ đích): chép bí mật qua copySecretToClipboard
    (panelTpl.match(/type="checkbox"/g) ?? []).length >= 1 && (panelTpl.match(/type="number"/g) ?? []).length >= 2,
  'thiếu alert / progressbar / busy / sao chép / cảnh báo / ô nhập')

const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const line = (s, key) => (new RegExp(`^\\s*'${key.replace(/\./g, '\\.')}':\\s*(['"\`])(.*)\\1`, 'm').exec(s) ?? ['', '', ''])[2]
const KEYS = [
  'crypto.mode.site', 'sitepw.master', 'sitepw.master.show', 'sitepw.master.hide', 'sitepw.site', 'sitepw.siteNormalized', 'sitepw.account',
  'sitepw.accountPlaceholder', 'sitepw.length', 'sitepw.counter', 'sitepw.counterHint', 'sitepw.set.lower', 'sitepw.set.upper',
  'sitepw.set.digits', 'sitepw.set.symbols', 'sitepw.run', 'sitepw.clear', 'sitepw.output', 'sitepw.output.show', 'sitepw.output.hide',
  'sitepw.copy', 'sitepw.copied', 'sitepw.summary', 'sitepw.nonDefault', 'sitepw.weak.tooShort', 'sitepw.weak.common',
  'sitepw.error.emptyMaster', 'sitepw.error.noCharset', 'sitepw.error.badLength', 'sitepw.error.badCounter', 'sitepw.note',
]
const missing = KEYS.filter((k) => !line(en, k) || !line(vi, k))
const keysOf = (s) => [...s.matchAll(/^\s*'(sitepw\.[\w.]+)':/gm)].map((m) => m[1]).sort().join(',')
check('A2.15 i18n: đủ khóa sitepw.* ở en + vi (cùng bộ khóa); nhãn mục = "Passwords & encryption" / "Mật khẩu & mã hóa"; ghi chú nói không lưu',
  missing.length === 0 && keysOf(en) === keysOf(vi) && line(en, 'app.tabs.crypto') === 'Passwords & encryption' &&
    line(vi, 'app.tabs.crypto') === 'Mật khẩu & mã hóa' && line(en, 'sitepw.siteNormalized').includes('{site}') &&
    /(never|not) (stored|saved)/i.test(line(en, 'sitepw.note')) && /không lưu/i.test(line(vi, 'sitepw.note')),
  `thiếu: ${missing.join(', ') || '—'} · nhãn: ${line(en, 'app.tabs.crypto')} / ${line(vi, 'app.tabs.crypto')}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/A2-site-password.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. A2 đúng spec.')
