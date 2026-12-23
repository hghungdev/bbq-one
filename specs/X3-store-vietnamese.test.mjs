/**
 * FAILING TEST — X3: listing tiếng Việt — `_locales/en` + `_locales/vi`, manifest dùng `__MSG_…__`.
 *
 * Chạy:   node specs/X3-store-vietnamese.test.mjs
 * GREEN sau khi áp specs/X3-store-vietnamese.spec.md (làm sau X1 — cùng đụng manifest).
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const failures = []
function check(name, ok, detail) {
  const mark = ok ? 'PASS' : 'FAIL'
  console.log(`  [${mark}] ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(`${name}: ${detail}`)
}
const readBuf = (...p) => {
  try {
    return fs.readFileSync(path.join(ROOT, ...p))
  } catch {
    return null
  }
}
const parse = (buf) => {
  try {
    return JSON.parse(buf.toString('utf8'))
  } catch {
    return null
  }
}

const manifestRaw = readBuf('public', 'manifest.json')?.toString('utf8') ?? '{}'
const manifest = JSON.parse(manifestRaw)
const enBuf = readBuf('public', '_locales', 'en', 'messages.json')
const viBuf = readBuf('public', '_locales', 'vi', 'messages.json')
const en = enBuf ? parse(enBuf) : null
const vi = viBuf ? parse(viBuf) : null

console.log('X3 — _locales + manifest')
check('X3.1 manifest: default_locale "en", description "__MSG_extDescription__", name vẫn "BBQOne"; commands của X1 còn nguyên',
  manifest.default_locale === 'en' && manifest.description === '__MSG_extDescription__' && manifest.name === 'BBQOne' &&
    manifest.commands?._execute_action?.suggested_key?.default === 'Alt+Shift+O',
  JSON.stringify([manifest.default_locale, manifest.description, manifest.name, manifest.commands ?? null]))

const clean = (buf) => !!buf && !(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) && !buf.includes('\r\n')
const keys = (o) => Object.keys(o ?? {}).sort().join(',')
const filled = (o) => !!o && Object.values(o).every((v) => typeof v?.message === 'string' && v.message.trim() !== '')
check('X3.2 public/_locales/en + vi/messages.json: JSON hợp lệ, cùng bộ khóa, mọi message không rỗng, không BOM / CRLF',
  !!en && !!vi && keys(en) === keys(vi) && keys(en) !== '' && filled(en) && filled(vi) && clean(enBuf) && clean(viBuf),
  `en [${keys(en)}] · vi [${keys(vi)}]`)

const EN_DESC = 'Local-first notes, bookmarks, calendar, a site-password generator and AES encryption. Optional cloud sync. Private, works offline.'
const VI_DESC = 'Ghi chú, bookmark, lịch, tạo mật khẩu cho trang web và mã hóa AES ngay trên máy. Đồng bộ tùy chọn. Riêng tư, dùng được khi mất mạng.'
const used = [...manifestRaw.matchAll(/__MSG_([A-Za-z0-9_@]+)__/g)].map((m) => m[1])
const undefinedKeys = used.filter((k) => !en?.[k]?.message || !vi?.[k]?.message)
check('X3.3 mô tả ngắn đúng chuỗi đã chốt (en + vi), ≤ 132 ký tự; mọi __MSG_x__ trong manifest có khóa x ở cả hai file',
  en?.extDescription?.message === EN_DESC && vi?.extDescription?.message === VI_DESC &&
    [...EN_DESC].length <= 132 && [...VI_DESC].length <= 132 && used.length >= 1 && undefinedKeys.length === 0,
  `en "${en?.extDescription?.message ?? ''}" · vi "${vi?.extDescription?.message ?? ''}" · thiếu khóa: ${undefinedKeys.join(', ') || '—'}`)

const CSP_232 =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://*.supabase.co; frame-src 'none'; base-uri 'none'; form-action 'none'"
check('X3.4 quyền / host / CSP y như 2.3.2',
  JSON.stringify(manifest.permissions) === JSON.stringify(['storage', 'unlimitedStorage', 'contextMenus', 'alarms', 'clipboardWrite', 'offscreen', 'bookmarks', 'downloads']) &&
    JSON.stringify(manifest.optional_permissions) === '[]' &&
    JSON.stringify(manifest.host_permissions) === JSON.stringify(['https://*.supabase.co/*']) &&
    manifest.content_security_policy?.extension_pages === CSP_232,
  JSON.stringify(manifest.permissions))

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/X3-store-vietnamese.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. X3 đúng spec.')
