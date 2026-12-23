/**
 * FAILING TEST — A4: tạo mật khẩu NGẪU NHIÊN (chế độ đầu tiên, mặc định của mục Mật khẩu & mã hóa).
 *
 * Chạy:   node specs/A4-random-password.test.mjs
 * GREEN sau khi áp specs/A4-random-password.spec.md.
 *
 * T1–T4 chạy code THẬT của src/utils/randomPassword.ts với bộ sinh số ngẫu nhiên thật của Node (crypto.getRandomValues)
 * và kiểm bằng thống kê (ngưỡng rộng — xác suất đỏ oan < 1e-9).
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
function load(rel) {
  const src = read(...rel.split('/'))
  if (!src) throw new Error(`chưa có ${rel}`)
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  const req = (s) => {
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  new Function('require', 'module', 'exports', 'document', 'chrome', js)(req, mod, mod.exports, undefined, undefined)
  return mod.exports
}
const template = (src) => (/<template>([\s\S]*)<\/template>/.exec(src) ?? ['', ''])[1]
const code = (fn) => {
  try {
    fn()
    return 'no-throw'
  } catch (e) {
    return e && typeof e === 'object' && 'code' in e ? e.code : `not-RandomPasswordError(${e?.message ?? e})`
  }
}

const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const DIGITS = '0123456789'
const SYMBOLS = '!@#$%^&*()+'
const SIMILAR = 'iI1loO0'
const strip = (s) => [...s].filter((c) => !SIMILAR.includes(c)).join('')
const has = (p, set) => [...p].some((c) => set.includes(c))

let R = null
try {
  R = load('src/utils/randomPassword.ts')
} catch (e) {
  check('A4.0 src/utils/randomPassword.ts tồn tại, không import', false, e.message)
}

if (R) {
  console.log('T1 — mặc định')
  const D = R.RANDOM_PASSWORD_DEFAULTS ?? {}
  check('A4.1 bộ ký tự + mặc định + giới hạn: 16 ký tự, bật 4 bộ, loại ký tự dễ nhầm, cho phép lặp; ký hiệu !@#$%^&*()+',
    JSON.stringify(R.RANDOM_PASSWORD_SETS) === JSON.stringify({ lower: LOWER, upper: UPPER, digits: DIGITS, symbols: SYMBOLS }) &&
      R.RANDOM_PASSWORD_SIMILAR === SIMILAR &&
      JSON.stringify(D) === JSON.stringify({ length: 16, lower: true, upper: true, digits: true, symbols: true, excludeSimilar: true, noDuplicates: false, extra: '' }) &&
      JSON.stringify(R.RANDOM_PASSWORD_LIMITS) === JSON.stringify({ minLength: 8, maxLength: 64, maxExtra: 32 }),
    JSON.stringify([R.RANDOM_PASSWORD_SETS, D, R.RANDOM_PASSWORD_LIMITS]))
  const N = 20000
  const sample = Array.from({ length: N }, () => R.generateRandomPassword())
  const alphabet = strip(LOWER) + strip(UPPER) + strip(DIGITS) + SYMBOLS
  const bad = sample.find((p) => p.length !== 16 || !has(p, LOWER) || !has(p, UPPER) || !has(p, DIGITS) || !has(p, SYMBOLS) || has(p, SIMILAR) || ![...p].every((c) => alphabet.includes(c)))
  check(`A4.2 ${N} mật khẩu mặc định: đúng 16 ký tự, có đủ thường / HOA / số / ký hiệu, không có ${SIMILAR}, không ký tự lạ; không trùng nhau`,
    bad === undefined && new Set(sample).size === N, `mẫu sai: ${bad}`)
  const count = {}
  const firstClass = { lower: 0, upper: 0, digits: 0, symbols: 0 }
  for (const p of sample) {
    for (const c of p) count[c] = (count[c] ?? 0) + 1
    const f = p[0]
    firstClass[LOWER.includes(f) ? 'lower' : UPPER.includes(f) ? 'upper' : DIGITS.includes(f) ? 'digits' : 'symbols']++
  }
  // Mỗi bộ có 1 ký tự bắt buộc + 12 ký tự tự do chia đều trên 66 ký tự → tần suất kỳ vọng theo từng bộ.
  const groups = [strip(LOWER), strip(UPPER), strip(DIGITS), SYMBOLS]
  const expected = (c) => { const g = groups.find((s) => s.includes(c)); return (1 / g.length + 12 / alphabet.length) / 16 }
  const worst = [...alphabet].map((c) => (count[c] ?? 0) / (N * 16) / expected(c)).reduce((a, r) => (Math.abs(r - 1) > Math.abs(a - 1) ? r : a), 1)
  const expFirst = (g) => (1 + 12 * (g.length / alphabet.length)) / 16
  const firstOff = Object.entries({ lower: groups[0], upper: groups[1], digits: groups[2], symbols: groups[3] })
    .map(([k, g]) => firstClass[k] / N / expFirst(g)).reduce((a, r) => (Math.abs(r - 1) > Math.abs(a - 1) ? r : a), 1)
  check('A4.3 phân bố: mọi ký tự xuất hiện đúng tần suất kỳ vọng (±12 %); ký tự bắt buộc KHÔNG dồn về đầu chuỗi (đã xáo, vị trí đầu ±10 %)',
    Math.abs(worst - 1) < 0.12 && Math.abs(firstOff - 1) < 0.10, `lệch ký tự ${worst.toFixed(3)}, lệch vị trí đầu ${firstOff.toFixed(3)}`)

  console.log('\nT2 — tùy chọn')
  const digitsOnly = { lower: false, upper: false, digits: true, symbols: false, excludeSimilar: false }
  const d8 = Array.from({ length: 300 }, () => R.generateRandomPassword({ ...digitsOnly, length: 8 }))
  const perm = Array.from({ length: 300 }, () => R.generateRandomPassword({ ...digitsOnly, length: 10, noDuplicates: true }))
  check('A4.4 chỉ số: 8 chữ số; "không lặp ký tự" + 10 chữ số → luôn là hoán vị của 0–9; 11 → lỗi tooFewChars',
    d8.every((p) => /^\d{8}$/.test(p)) && perm.every((p) => [...p].sort().join('') === DIGITS) && new Set(perm).size > 250 &&
      code(() => R.generateRandomPassword({ ...digitsOnly, length: 11, noDuplicates: true })) === 'tooFewChars',
    `${d8[0]} ${perm[0]}`)
  const noSim = Array.from({ length: 300 }, () => R.generateRandomPassword({ ...digitsOnly, excludeSimilar: true, length: 8, noDuplicates: true }))
  check('A4.5 loại ký tự dễ nhầm áp vào từng bộ: chỉ số + loại dễ nhầm → chỉ còn 2–9 (8 ký tự không lặp = hoán vị; 9 → tooFewChars)',
    noSim.every((p) => [...p].sort().join('') === '23456789') &&
      code(() => R.generateRandomPassword({ ...digitsOnly, excludeSimilar: true, length: 9, noDuplicates: true })) === 'tooFewChars',
    noSim[0])
  const unique = Array.from({ length: 2000 }, () => R.generateRandomPassword({ length: 40, noDuplicates: true }))
  check('A4.6 "không lặp ký tự" với đủ 4 bộ, 40 ký tự: không ký tự nào lặp, vẫn đủ 4 bộ',
    unique.every((p) => new Set(p).size === 40 && has(p, LOWER) && has(p, UPPER) && has(p, DIGITS) && has(p, SYMBOLS)), unique[0])

  console.log('\nT3 — ký hiệu khác (ô tự gõ)')
  const S = R.sanitizeExtraSymbols
  check('A4.7 sanitizeExtraSymbols: chỉ giữ ký hiệu ASCII in được (bỏ chữ, số, khoảng trắng, ký tự ngoài ASCII), bỏ trùng, tối đa 32',
    S('~`[];?, ~~ab1\n€é') === '~`[];?,' && S('') === '' && S('  ') === '' && S('!!@@') === '!@' &&
      S('!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~').length === 32 && S(`${'~'.repeat(50)}[`) === '~[',
    JSON.stringify([S('~`[];?, ~~ab1\n€é'), S('!!@@'), S('!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~').length]))
  const withExtra = Array.from({ length: 3000 }, () => R.generateRandomPassword({ extra: '~`[];?,!@' }))
  const extraOnly = '~`[];?,'
  const extraShare = withExtra.join('').split('').filter((c) => extraOnly.includes(c)).length / (3000 * 16)
  // nhóm "khác" = 7 ký tự (bỏ !@ đã có trong bộ ký hiệu): 1 bắt buộc + 11 tự do × 7/73.
  const extraExpected = (1 + 11 * (7 / 73)) / 16
  check('A4.8 có "ký hiệu khác" → mỗi mật khẩu có ≥ 1 ký tự từ ô đó; ký tự trùng bộ ký hiệu chuẩn không bị tính hai lần',
    withExtra.every((p) => has(p, extraOnly) && has(p, SYMBOLS) && has(p, LOWER)) && Math.abs(extraShare / extraExpected - 1) < 0.1,
    `tỉ lệ ${extraShare.toFixed(4)} kỳ vọng ${extraExpected.toFixed(4)}`)
  const onlyExtra = { lower: false, upper: false, digits: false, symbols: false, extra: '~`' }
  check('A4.9 tắt cả 4 bộ, chỉ còn "ký hiệu khác" → vẫn tạo được; không còn gì → noCharset',
    /^[~`]{8}$/.test(R.generateRandomPassword({ ...onlyExtra, length: 8 })) &&
      code(() => R.generateRandomPassword({ ...onlyExtra, length: 8, noDuplicates: true })) === 'tooFewChars' &&
      code(() => R.generateRandomPassword({ ...onlyExtra, extra: 'abc 123' })) === 'noCharset',
    R.generateRandomPassword({ ...onlyExtra, length: 8 }))

  console.log('\nT4 — lỗi, nguồn ngẫu nhiên, độ mạnh')
  const lenCodes = [7, 65, 12.5, Number.NaN].map((length) => code(() => R.generateRandomPassword({ length })))
  check('A4.10 độ dài ngoài 8…64 / không nguyên → badLength', lenCodes.join(',') === 'badLength,badLength,badLength,badLength', lenCodes.join(','))
  const calls = []
  const zero = R.generateRandomPassword({ length: 12 }, (n) => { calls.push(n); return 0 })
  const last = R.generateRandomPassword({ length: 12 }, (n) => n - 1)
  check('A4.11 nguồn ngẫu nhiên tiêm được (tham số thứ 2): chỉ gọi với n nguyên ≥ 1; nguồn "luôn 0" / "luôn n−1" vẫn ra mật khẩu hợp lệ đủ 4 bộ',
    calls.length >= 12 && calls.every((n) => Number.isInteger(n) && n >= 1) && zero.length === 12 && last.length === 12 &&
      [zero, last].every((p) => has(p, LOWER) && has(p, UPPER) && has(p, DIGITS) && has(p, SYMBOLS)),
    `${zero} | ${last} | ${calls.length} lần gọi`)
  const src = read('src', 'utils', 'randomPassword.ts')
  check('A4.12 module thuần: crypto.getRandomValues + lấy mẫu loại bỏ (vòng lặp), không Math.random, không import, không chrome.* / lưu trữ / console',
    /getRandomValues/.test(src) && /\b(while|do)\b/.test(src) && !/Math\.random/.test(src) && !/^\s*import\s/m.test(src) &&
      !/\bchrome\./.test(src) && !/(local|session)Storage/.test(src) && !/console\./.test(src),
    'randomPassword.ts')
  const bits = [R.randomPasswordBits(), R.randomPasswordBits({ ...digitsOnly, length: 8 }), R.randomPasswordBits({ ...digitsOnly, length: 10, noDuplicates: true })]
  check('A4.13 randomPasswordBits: mặc định 96 (16 × log2 66), 8 chữ số 26, hoán vị 10 chữ số 21 (log2 10!) — làm tròn xuống',
    bits.join(',') === '96,26,21', bits.join(','))
}

console.log('\nT5 — giao diện (tĩnh)')
const tool = read('src', 'components', 'tools', 'AesTool.vue')
check('A4.14 AesTool.vue: 4 chế độ, "random" đứng đầu + mặc định; vẽ <RandomPasswordPanel v-if="mode === \'random\'">',
  /const MODES = \['random', 'site', 'encrypt', 'decrypt'\] as const/.test(tool) && /const mode = ref<Mode>\('random'\)/.test(tool) &&
    /<RandomPasswordPanel\s+v-if="mode === 'random'"/.test(tool) && /import RandomPasswordPanel from '@\/components\/tools\/RandomPasswordPanel\.vue'/.test(tool),
  'AesTool.vue chưa có chế độ random')
const panel = read('src', 'components', 'tools', 'RandomPasswordPanel.vue')
const tpl = template(panel)
const IDS = ['randpw-output', 'randpw-run', 'randpw-copy', 'randpw-length', 'randpw-lower', 'randpw-upper', 'randpw-digits', 'randpw-symbols', 'randpw-similar', 'randpw-unique', 'randpw-extra']
const missingIds = IDS.filter((id) => !new RegExp(`id="${id}"`).test(tpl) && !tpl.includes('`randpw-${'))
check('A4.15 RandomPasswordPanel.vue: gọi generateRandomPassword + sanitizeExtraSymbols + randomPasswordBits; đủ 11 id cố định',
  /from '@\/utils\/randomPassword'/.test(panel) && /generateRandomPassword\(/.test(panel) && /sanitizeExtraSymbols\(/.test(panel) &&
    /randomPasswordBits\(/.test(panel) && missingIds.length === 0,
  `thiếu id: ${missingIds.join(', ') || '—'}`)
check('A4.16 tạo sẵn khi mở (onMounted) + tạo lại khi đổi thiết lập (watch); sao chép bằng copyTextToClipboard; lỗi role="alert"; dọn khi hủy',
  // SEC20 (đổi có chủ đích): chép bí mật qua copySecretToClipboard.
  /onMounted\(/.test(panel) && /watch\(/.test(panel) && /copy(?:Text|Secret)ToClipboard/.test(panel) && /role="alert"/.test(tpl) && /onBeforeUnmount/.test(panel),
  'thiếu onMounted / watch / sao chép / alert / dọn')
check('A4.17 KHÔNG lưu / gửi gì: không chrome.storage, localStorage, sessionStorage, fetch, supabase, store, console; ô chữ spellcheck=false + autocomplete=off',
  panel !== '' && !/chrome\.storage|localStorage|sessionStorage|\bfetch\(|supabase|useNotesStore|console\./.test(panel) &&
    (tpl.match(/spellcheck="false"/g) ?? []).length >= 2 && (tpl.match(/autocomplete="off"/g) ?? []).length >= 2,
  'RandomPasswordPanel.vue chạm kho / mạng hoặc thiếu spellcheck / autocomplete')
const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const line = (s, key) => (new RegExp(`^\\s*'${key.replace(/\./g, '\\.')}':\\s*(['"\`])(.*)\\1`, 'm').exec(s) ?? ['', '', ''])[2]
const KEYS = [
  'crypto.mode.random', 'randpw.output', 'randpw.run', 'randpw.copy', 'randpw.copied', 'randpw.length', 'randpw.set.lower', 'randpw.set.upper',
  'randpw.set.digits', 'randpw.set.symbols', 'randpw.similar', 'randpw.unique', 'randpw.extra', 'randpw.strength', 'randpw.strength.weak',
  'randpw.strength.fair', 'randpw.strength.strong', 'randpw.error.noCharset', 'randpw.error.badLength', 'randpw.error.tooFewChars', 'randpw.note',
]
const missing = KEYS.filter((k) => !line(en, k) || !line(vi, k))
const keysOf = (s) => [...s.matchAll(/^\s*'(randpw\.[\w.]+)':/gm)].map((m) => m[1]).sort().join(',')
check('A4.18 i18n: đủ khóa randpw.* ở en + vi (cùng bộ khóa); ghi chú nói mật khẩu ngẫu nhiên KHÔNG tạo lại được → phải lưu, và không lưu trong BBQOne',
  missing.length === 0 && keysOf(en) === keysOf(vi) && line(en, 'randpw.strength').includes('{bits}') &&
    /(cannot|can't|can not) be (re)?created|not be created again/i.test(line(en, 'randpw.note')) && /(save|store) it/i.test(line(en, 'randpw.note')) &&
    /không tạo lại được/i.test(line(vi, 'randpw.note')) && /lưu/i.test(line(vi, 'randpw.note')),
  `thiếu: ${missing.join(', ') || '—'} · ${line(en, 'randpw.note')}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/A4-random-password.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. A4 đúng spec.')
