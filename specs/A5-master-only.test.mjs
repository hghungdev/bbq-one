/**
 * FAILING TEST — A5: "Từ mật khẩu gốc" — bỏ bước nhập trang (tên trang thành tùy chọn nâng cao, được phép rỗng).
 *
 * Chạy:   node specs/A5-master-only.test.mjs      (≈ 8 s — 4 lần dẫn khóa Argon2id thật; cần Node ≥ 24.7)
 * GREEN sau khi áp specs/A5-master-only.spec.md.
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
const safe = async (p) => {
  try {
    return await p
  } catch (e) {
    return `LỖI ${e?.code ?? e?.message ?? e}`
  }
}

// Bản tham chiếu độc lập (như A2) cho tên trang rỗng.
const SETS = ['abcdefghijklmnopqrstuvwxyz', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', '0123456789', '!@#$%&*?-_=+']
function refNoSite(master, counter) {
  const context = JSON.stringify(['bbqone-site-password', 1, '', '', counter, 20, 'luds'])
  const salt = nodeCrypto.createHash('sha256').update(context, 'utf8').digest()
  const key = nodeCrypto.argon2Sync('argon2id', { message: Buffer.from(master, 'utf8'), nonce: salt, parallelism: 1, tagLength: 64, memory: 65536, passes: 3 })
  let e = BigInt(`0x${key.toString('hex')}`)
  const take = (n) => {
    const r = Number(e % BigInt(n))
    e /= BigInt(n)
    return r
  }
  const alphabet = SETS.join('')
  const chars = []
  for (let i = 0; i < 16; i++) chars.push(alphabet[take(alphabet.length)])
  const required = SETS.map((s) => s[take(s.length)])
  for (const c of required) chars.splice(take(chars.length + 1), 0, c)
  return chars.join('')
}

console.log('T1 — thuật toán: tên trang được phép rỗng')
const MASTER = 'correct horse battery staple'
let P = null
try {
  P = load('src/utils/sitePassword.ts', { '@noble/hashes/argon2.js': await import('@noble/hashes/argon2.js') })
} catch (e) {
  check('A5.0 nạp src/utils/sitePassword.ts', false, e.message)
}
if (P) {
  const empty = await safe(P.deriveSitePassword({ master: MASTER, site: '' }))
  const blank = await safe(P.deriveSitePassword({ master: MASTER, site: '   ' }))
  const c2 = await safe(P.deriveSitePassword({ master: MASTER, site: '', counter: 2 }))
  const old = await safe(P.deriveSitePassword({ master: MASTER, site: 'facebook.com' }))
  let want2 = ''
  try {
    want2 = refNoSite(MASTER, 2)
  } catch (e) {
    want2 = `LỖI tham chiếu: ${e.message}`
  }
  check('A5.1 không nhập trang (rỗng / chỉ khoảng trắng) → không lỗi, vector mới f?%k!mqPrDxKZ3h*sutd; lần đổi 2 khớp tham chiếu độc lập; vector cũ facebook.com giữ nguyên',
    empty === 'f?%k!mqPrDxKZ3h*sutd' && blank === empty && c2 === want2 && c2 !== empty && old === 'N@@@o%TZ@nQbTQ$f@ti2',
    JSON.stringify([empty, blank, c2, want2, old]))
}
const util = read('src', 'utils', 'sitePassword.ts')
check('A5.2 sitePassword.ts không còn "emptySite" (mã lỗi + nhánh ném)', util !== '' && !/emptySite/.test(util), 'còn emptySite')

console.log('\nT2 — giao diện (tĩnh)')
const panel = read('src', 'components', 'tools', 'SitePasswordPanel.vue')
const tpl = template(panel)
const toggle = (/<button\b(?:(?!<\/button>)[\s\S])*?id="sitepw-advanced"[\s\S]*?<\/button>/.exec(tpl) ?? [''])[0]
const advStart = tpl.indexOf('id="sitepw-advanced-panel"')
const advOpenTag = advStart < 0 ? '' : tpl.slice(tpl.lastIndexOf('<', advStart), tpl.indexOf('>', advStart) + 1)
const pos = (id) => tpl.indexOf(`id="${id}"`)
check('A5.3 nút sitepw-advanced (type=button, aria-expanded, aria-controls) + khối sitepw-advanced-panel dùng v-show, chứa 3 ô trang / tài khoản / lần đổi; mặc định đóng',
  /type="button"/.test(toggle) && /:aria-expanded=/.test(toggle) && /aria-controls="sitepw-advanced-panel"/.test(toggle) &&
    /sitepw\.advanced/.test(toggle) && /v-show=/.test(advOpenTag) && !/v-if=/.test(advOpenTag) &&
    ['sitepw-site', 'sitepw-account', 'sitepw-counter'].every((id) => pos(id) > advStart) &&
    pos('sitepw-master') < advStart && pos('sitepw-length') < advStart && pos('sitepw-run') > advStart &&
    /ref(?:<boolean>)?\(false\)/.test(panel),
  `nút: ${toggle.replace(/\s+/g, ' ').slice(0, 120)} · khối: ${advOpenTag.replace(/\s+/g, ' ').slice(0, 100)}`)
check('A5.4 tóm tắt không có tên trang (summaryNoSite) + dòng nhắc noSiteHint + nhãn "đang dùng"; ERROR_FIELD hết emptySite',
  /'sitepw\.summaryNoSite'/.test(panel) && /'sitepw\.summary'/.test(panel) && /sitepw\.noSiteHint/.test(panel) && /sitepw\.advancedOn/.test(panel) &&
    !/emptySite/.test(panel),
  'SitePasswordPanel.vue chưa đủ')

const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const line = (s, key) => (new RegExp(`^\\s*'${key.replace(/\./g, '\\.')}':\\s*(['"\`])(.*)\\1`, 'm').exec(s) ?? ['', '', ''])[2]
const NEW = ['sitepw.advanced', 'sitepw.advancedOn', 'sitepw.summaryNoSite', 'sitepw.noSiteHint']
const missing = NEW.filter((k) => !line(en, k) || !line(vi, k))
check('A5.5 i18n: chế độ "From master password" / "Từ mật khẩu gốc"; kết quả "Password created" / "Mật khẩu đã tạo"; ghi chú hết "same site"; 4 khóa mới; emptySite đã xóa',
  missing.length === 0 && line(en, 'crypto.mode.site') === 'From master password' && line(vi, 'crypto.mode.site') === 'Từ mật khẩu gốc' &&
    line(en, 'sitepw.output') === 'Password created' && line(vi, 'sitepw.output') === 'Mật khẩu đã tạo' &&
    !/same site/i.test(line(en, 'sitepw.note')) && !/cùng trang/i.test(line(vi, 'sitepw.note')) &&
    /(never|not) (stored|saved)/i.test(line(en, 'sitepw.note')) && /không lưu/i.test(line(vi, 'sitepw.note')) &&
    !line(en, 'sitepw.summaryNoSite').includes('{site}') && line(en, 'sitepw.summaryNoSite').includes('{length}') &&
    /everywhere/i.test(line(en, 'sitepw.noSiteHint')) && /mọi nơi/i.test(line(vi, 'sitepw.noSiteHint')) &&
    !/'sitepw\.error\.emptySite'/.test(en) && !/'sitepw\.error\.emptySite'/.test(vi),
  `thiếu: ${missing.join(', ') || '—'} · ${line(en, 'crypto.mode.site')} / ${line(en, 'sitepw.output')}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/A5-master-only.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. A5 đúng spec.')
