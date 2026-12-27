/**
 * FAILING TEST — R11: phát hành 2.5.0 (bảo mật + nâng công cụ build) — phiên bản, README, mô tả Store en + vi, PERMISSIONS,
 * DESIGN, docs/DEPLOY-2.5.0.md.
 *
 * Chạy:   node specs/R11-release-2.5.0.test.mjs
 * GREEN sau khi áp specs/R11-release-2.5.0.spec.md.
 * R12 (đổi có chủ đích, 2.5.1): chỗ ghi "phiên bản hiện tại" kiểm theo manifest (≥ 2.5.0); 6 dòng của 2.5.0 nay nằm trong khối "Earlier".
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
const read = (...p) => {
  try {
    return fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n')
  } catch {
    return ''
  }
}
const json = (...p) => {
  try {
    return JSON.parse(read(...p))
  } catch {
    return {}
  }
}

console.log('R11 — phát hành 2.5.0')
const manifest = json('public', 'manifest.json')
const V = manifest.version ?? ''
const atLeast250 = V.localeCompare('2.5.0', 'en', { numeric: true }) >= 0
const pkg = json('package.json')
const lock = json('package-lock.json')
// Bản các gói phải y như lúc viết spec (R11 chỉ được đổi hai dòng version của lock).
const PINNED = { 'vue-tsc': '3.4.2', '@tiptap/core': '3.35.2', 'vue-router': '4.6.5', '@noble/hashes': '2.5.1', typescript: '5.6.3', vite: '6.4.6' }
const drift = Object.entries(PINNED).filter(([n, v]) => lock.packages?.[`node_modules/${n}`]?.version !== v).map(([n, v]) => `${n} ${lock.packages?.[`node_modules/${n}`]?.version} ≠ ${v}`)
check('R11.1 manifest / package.json / lock cùng phiên bản hiện tại (≥ 2.5.0); quyền + host + commands + default_locale y như 2.4.0; lock không đổi bản gói nào',
  atLeast250 && pkg.version === V && lock.version === V && lock.packages?.['']?.version === V &&
    JSON.stringify(manifest.permissions) === JSON.stringify(['storage', 'unlimitedStorage', 'contextMenus', 'alarms', 'clipboardWrite', 'offscreen', 'bookmarks', 'downloads']) &&
    JSON.stringify(manifest.host_permissions) === JSON.stringify(['https://*.supabase.co/*']) && (manifest.optional_permissions ?? []).length === 0 && !manifest.content_scripts &&
    manifest.commands?._execute_action?.suggested_key?.default === 'Alt+Shift+O' && manifest.default_locale === 'en' && drift.length === 0,
  `${manifest.version}/${pkg.version}/${lock.version} · lệch gói: ${drift.join(', ') || 'không'}`)

const readme = read('README.md')
const sec = readme.slice(readme.indexOf('## What changed in 2.5.0'), readme.indexOf('## What changed in 2.4.0'))
const backupRow = readme.split('\n').find((l) => l.startsWith('|') && /back up now|backup file/i.test(l)) ?? ''
check('R11.2 README: Version hiện tại; mục lục + "What changed in 2.5.0" trước 2.4.0 — mã hóa file sao lưu (ECDH P-256, AES-256-GCM, Argon2id, tùy chọn / mặc định tắt, quên mật khẩu), đổi mật khẩu tài khoản, 2FA, npm audit, commit SHA, No new permission; bảng Features nhắc mã hóa sao lưu',
  readme.includes(`**Version:** ${V}`) && /\[What changed in 2\.5\.0\]\(#what-changed-in-250\)/.test(readme) &&
    readme.indexOf('- [What changed in 2.5.0]') > 0 && readme.indexOf('- [What changed in 2.5.0]') < readme.indexOf('- [What changed in 2.4.0]') &&
    readme.indexOf('## What changed in 2.5.0') > 0 && sec.length > 400 &&
    /encrypt/i.test(sec) && /backup/i.test(sec) && /ECDH P-256/.test(sec) && /AES-256-GCM/.test(sec) && /Argon2id/.test(sec) && /optional/i.test(sec) && /off by default/i.test(sec) &&
    /forget/i.test(sec) && /account password/i.test(sec) && /two-step/i.test(sec) && /npm audit/.test(sec) && /commit SHA/i.test(sec) && /No new permission/.test(sec) &&
    /no database migration/i.test(sec) && /specs\/S3-backup-encrypt\.spec\.md/.test(sec) && /encrypt/i.test(backupRow),
  sec ? sec.slice(0, 140).replace(/\n/g, ' ') : 'chưa có mục 2.5.0')

const NEW_EN = [
  'New: Optional password encryption for backup files — set a backup password in Settings; restoring needs only the file and that password',
  // Y4 (đổi có chủ đích): thêm dòng ngôn ngữ mặc định ở vị trí thứ hai.
  'New: BBQOne opens in Vietnamese when your browser language is Vietnamese — you can switch language at any time',
  'Fix: Changing your account password no longer signs you out when the 6-digit code is mistyped or the connection drops, and it now confirms when done',
  'Safer: Turning on two-step verification asks you to confirm that you saved the secret',
  'Fix: The welcome card no longer shows when you already have data; the password length box no longer flashes an error while typing',
  'Security: Editor, router and build tools updated; automated checks are pinned and now block medium-severity issues too',
]
const OLD_240 = ['New: Random passwords —', 'New: Passwords from a master password —', 'New: Encrypt and decrypt text with a password (AES-256-GCM, Argon2id)', 'New: Alt+Shift+O opens BBQOne from anywhere in Chrome',
  'New: Welcome tips and clearer empty lists', 'New: Vietnamese Store listing']
const en = read('docs', 'chrome-store-detailed-description.txt')
const enLocale = json('public', '_locales', 'en', 'messages.json').extDescription?.message ?? '(thiếu)'
const at = en.indexOf(`WHAT'S NEW IN ${V}`)
const NEXT = 'New: Random passwords —' // dòng đầu của 2.4.0 — 6 dòng của 2.5.0 đứng ngay trước nó
const first250 = en.indexOf(NEW_EN[0], at)
const earlierAt = en.indexOf(NEXT, at)
const newest = first250 < 0 || earlierAt < 0 ? '' : en.slice(first250, earlierAt)
const earlier = earlierAt < 0 ? '' : en.slice(earlierAt, en.indexOf('PRIVACY POLICY', earlierAt))
const newestLines = newest.split('\n').map((l) => l.trim()).filter((l) => /^(New|Fix|Safer|Security|Changed|Privacy): /.test(l))
const enBackupLine = en.slice(0, Math.max(at, 0)).split('\n').find((l) => /backup file/i.test(l) && /encrypt/i.test(l) && /password/i.test(l)) ?? ''
check("R11.3 mô tả Store (en): khối WHAT'S NEW còn ĐÚNG 6 dòng của 2.5.0 (5 của R11 + 1 của Y4) ngay trước các dòng 2.4.0; 6 dòng New: của 2.4.0 + dòng cũ còn đủ; không còn tiêu đề 2.4.0; dòng đầu = extDescription; phần giới thiệu (trước WHAT'S NEW) có câu file sao lưu mã hóa được bằng mật khẩu; ≤ 16.000 ký tự",
  at > 0 && JSON.stringify(newestLines) === JSON.stringify(NEW_EN) && OLD_240.every((l) => earlier.includes(l)) && OLD_240.every((l) => !newest.includes(l)) &&
    /Alt\+Enter copies just that section/.test(earlier) && /two-step verification/i.test(earlier) && /Backup files for use without an account/.test(earlier) &&
    !en.includes("WHAT'S NEW IN 2.4.0") && !en.includes('Earlier (2.1 – 2.3.2):') && !en.includes('Earlier (2.1 – 2.4.0):') && en.split('\n')[0].trim() === enLocale &&
    enBackupLine !== '' && en.length <= 16000,
  `6 dòng mới: ${JSON.stringify(newestLines) === JSON.stringify(NEW_EN)} (${newestLines.length} dòng) · dài ${en.length}`)

const vi = read('docs', 'chrome-store-detailed-description.vi.txt')
const viAt = vi.indexOf(`CÓ GÌ MỚI TRONG ${V}`)
const vi250 = vi.indexOf('Mới: Mã hóa file sao lưu bằng mật khẩu', viAt)
const viEarlierAt = vi.indexOf('Mới: Mật khẩu ngẫu nhiên —', viAt)
const viNewest = vi250 < 0 || viEarlierAt < 0 ? '' : vi.slice(vi250, viEarlierAt)
const viEarlier = viEarlierAt < 0 ? '' : vi.slice(viEarlierAt, vi.indexOf('CHÍNH SÁCH RIÊNG TƯ', viEarlierAt))
const viLines = viNewest.split('\n').map((l) => l.trim()).filter((l) => /^(Mới|Sửa|An toàn hơn|Bảo mật|Thay đổi|Riêng tư): /.test(l))
const viBackupLine = vi.slice(0, Math.max(viAt, 0)).split('\n').find((l) => /file sao lưu/i.test(l) && /mã hóa/i.test(l) && /mật khẩu/i.test(l)) ?? ''
check('R11.4 mô tả Store (vi): khối CÓ GÌ MỚI còn 6 dòng của 2.5.0 (Mới / Mới / Sửa / An toàn hơn / Sửa / Bảo mật — dòng 2 của Y4) ngay trước các dòng 2.4.0; 6 dòng Mới: của 2.4.0 còn trong khối cũ; phần giới thiệu có câu file sao lưu mã hóa được bằng mật khẩu; ≤ 16.000 ký tự',
  viAt > 0 && viLines.length === 6 && viLines.map((l) => l.split(':')[0]).join('|') === 'Mới|Mới|Sửa|An toàn hơn|Sửa|Bảo mật' && /mã hóa/i.test(viLines[0]) && /sao lưu/i.test(viLines[0]) &&
    /tiếng Việt/.test(viLines[1]) && /trình duyệt/.test(viLines[1]) && /mật khẩu tài khoản/i.test(viLines[2]) && /(2 bước|hai bước)/i.test(viLines[3]) && (viEarlier.match(/^Mới: /gm) ?? []).length >= 6 && /Mật khẩu ngẫu nhiên/.test(viEarlier) &&
    /Alt\+Shift\+O/.test(viEarlier) && !vi.includes('CÓ GÌ MỚI TRONG 2.4.0') && viBackupLine !== '' && vi.length <= 16000,
  `dòng mới: ${viLines.map((l) => l.split(':')[0]).join('|') || '(không)'} · dài ${vi.length}`)

const listing = read('docs', 'CHROME-STORE-LISTING.md')
const perms = read('docs', 'CHROME-STORE-PERMISSIONS.md')
const rel = (/\*\*Release 2\.5\.0 \(highlights\):\*\*[^\n]*/.exec(listing) ?? [''])[0]
const permRow = (name) => (new RegExp('\\n### `' + name + '`\\n([\\s\\S]*?)(?=\\n### |$)').exec(perms) ?? ['', ''])[1]
check('R11.5 listing: "Release 2.5.0 (highlights)" trước 2.4.0 (mã hóa sao lưu, đổi mật khẩu, No new permission); permissions ghi phiên bản hiện tại, ô downloads + storage nhắc mã hóa, nói rõ không thêm quyền',
  rel.length > 150 && /encrypt/i.test(rel) && /password/i.test(rel) && /No new permission/.test(rel) && listing.indexOf('Release 2.5.0') < listing.indexOf('Release 2.4.0') &&
    perms.includes(`**v${V}**`) && /encrypt/i.test(permRow('downloads')) && /encrypt/i.test(permRow('storage')) && /(no new permission|does not add any permission|adds no permission)/i.test(perms),
  `listing: ${rel.length} ký tự · downloads: ${/encrypt/i.test(permRow('downloads'))} · storage: ${/encrypt/i.test(permRow('storage'))}`)

const deploy = read('docs', 'DEPLOY-2.5.0.md')
const heads = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => deploy.search(new RegExp(`^## ${n}\\. `, 'm')))
const sec55 = (/\n### 5\.5\.[^\n]*\n([\s\S]*?)(?=\n### 5\.6\.)/.exec(deploy) ?? ['', ''])[1]
const instr = (/```text\n([\s\S]*?)\n```/.exec(sec55) ?? ['', ''])[1]
check('R11.6 docs/DEPLOY-2.5.0.md: đủ 8 mục theo thứ tự; khối npm ci + npm run build:store (không khối npm run build trần); 5.5 Test instructions ≤ 500 ký tự nhắc 2.5.0 + "format": 2 + Permissions unchanged; nhắc đóng PR #11 / #12 / #15, "Require current password", SEC16, feat/2.5.0',
  deploy !== '' && heads.every((h, i) => h >= 0 && (i === 0 || h > heads[i - 1])) && /```powershell\nnpm ci\n```/.test(deploy) && /```powershell\nnpm run build:store\n```/.test(deploy) &&
    !/```powershell\nnpm run build\n```/.test(deploy) && instr.length > 150 && instr.length <= 500 && instr.includes('2.5.0') && instr.includes('"format": 2') && /Permissions unchanged/.test(instr) &&
    /500 ký tự/.test(sec55) && /#11/.test(deploy) && /#12/.test(deploy) && /#15/.test(deploy) && /Require current password/.test(deploy) && /SEC16/.test(deploy) && /feat\/2\.5\.0/.test(deploy) &&
    /CSP/.test(deploy) && /Sir/.test(deploy),
  deploy ? `mục: ${heads.join(',')} · Test instructions ${instr.length} ký tự` : 'chưa có file')

const design = read('DESIGN.md')
const security = read('SECURITY.md')
check('R11.7 DESIGN.md version hiện tại; SECURITY.md có mục file sao lưu mã hóa (ECDH P-256, Argon2id, format 2) + đổi mật khẩu trên phiên tạm (SEC15)',
  design.includes(`\nversion: ${V}\n`) && /ECDH P-256/.test(security) && /bbqone-backup:2/.test(security) && /Argon2id/.test(security) && /SEC15/.test(security) && /phiên tạm/.test(security),
  `DESIGN: ${design.includes(`\nversion: ${V}\n`)}`)

const enDict = read('src', 'i18n', 'en.ts')
const viDict = read('src', 'i18n', 'vi.ts')
const savedEn = (/'mfa\.savedSecret':\s*(['"`])([^\n]*)\1/.exec(enDict) ?? ['', '', ''])[2]
const savedVi = (/'mfa\.savedSecret':\s*(['"`])([^\n]*)\1/.exec(viDict) ?? ['', '', ''])[2]
check('R11.8 mfa.savedSecret (en + vi) nhắc quản trị viên, không còn nói "cách duy nhất" (khớp mfa.lostPhone)',
  /administrator/i.test(savedEn) && !/only way/i.test(savedEn) && /quản trị viên/i.test(savedVi) && !/cách duy nhất/i.test(savedVi),
  `en: ${savedEn} · vi: ${savedVi}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/R11-release-2.5.0.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. R11 đúng spec.')
