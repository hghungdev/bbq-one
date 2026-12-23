/**
 * FAILING TEST — R10: phát hành 2.4.0 (A4 mật khẩu ngẫu nhiên, A2 / A5 mật khẩu từ mật khẩu gốc, A1 mã hóa văn bản, X1 phím tắt, X2 màn chào + trạng thái trống, X3 _locales).
 *
 * Chạy:   node specs/R10-release-2.4.0.test.mjs
 * GREEN sau khi áp specs/R10-release-2.4.0.spec.md.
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
    return fs.readFileSync(path.join(ROOT, ...p), 'utf8')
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

console.log('R10 — phát hành 2.4.0')
const manifest = json('public', 'manifest.json')
// R11 (đổi có chủ đích, 2.5.0): chỗ ghi "phiên bản hiện tại" kiểm theo manifest (≥ 2.4.0); phần lịch sử 2.4.0 (README
// "What changed in 2.4.0", "Release 2.4.0 (highlights)", 6 dòng New: của 2.4.0) vẫn kiểm như cũ — từ 2.5.0 sáu dòng đó nằm
// trong khối "Earlier (2.1 – 2.4.0):".
const V = manifest.version ?? ''
const verOf = (v) => String(v).split('.').map((n) => parseInt(n, 10) || 0)
const atLeast240 = (() => { const a = verOf(V); const b = [2, 4, 0]; for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return true })()
const pkg = json('package.json')
const lockRoot = json('package-lock.json')
check('R10.1 manifest / package.json / lock cùng phiên bản hiện tại (≥ 2.4.0); quyền + host không đổi; có commands + default_locale (X1, X3)',
  atLeast240 && manifest.version === V && pkg.version === V && lockRoot.version === V && lockRoot.packages?.['']?.version === V &&
    JSON.stringify(manifest.permissions) === JSON.stringify(['storage', 'unlimitedStorage', 'contextMenus', 'alarms', 'clipboardWrite', 'offscreen', 'bookmarks', 'downloads']) &&
    JSON.stringify(manifest.host_permissions) === JSON.stringify(['https://*.supabase.co/*']) &&
    manifest.commands?._execute_action?.suggested_key?.default === 'Alt+Shift+O' && manifest.default_locale === 'en',
  `${manifest.version}/${pkg.version}/${lockRoot.version}`)

const readme = read('README.md')
const sec = readme.slice(readme.indexOf('## What changed in 2.4.0'), readme.indexOf('## What changed in 2.3.2'))
const featureRow = readme.split('\n').find((l) => l.startsWith('| **Passwords & encryption** |')) ?? ''
const shortcuts = readme.slice(readme.indexOf('## Keyboard shortcuts'), readme.indexOf('## Development'))
check('R10.2 README: Version 2.4.0 + "What changed in 2.4.0" (mục lục, trước 2.3.2) nói AES-256-GCM / Argon2id / bbqaes:1: / Alt+Shift+O / chào + trạng thái trống / tiếng Việt',
  readme.includes(`**Version:** ${V}`) && /\[What changed in 2\.4\.0\]\(#what-changed-in-240\)/.test(readme) &&
    readme.indexOf('- [What changed in 2.4.0]') < readme.indexOf('- [What changed in 2.3.2]') && sec.length > 0 &&
    /AES-256-GCM/.test(sec) && /Argon2id/.test(sec) && /bbqaes:1:/.test(sec) && /Alt\+Shift\+O/.test(sec) &&
    /welcome/i.test(sec) && /empty/i.test(sec) && /Vietnamese/i.test(sec) && /(never|not) (stored|saved)/i.test(sec) &&
    /random password/i.test(sec) && /master password/i.test(sec),
  sec.slice(0, 160).replace(/\n/g, ' '))
check('R10.3 README: bảng Features có dòng **Passwords & encryption** (sau Secure folders); bảng Keyboard shortcuts có Alt+Shift+O + Ctrl+Enter',
  /AES-256-GCM/.test(featureRow) && /Argon2id/.test(featureRow) && /random/i.test(featureRow) && /master password/i.test(featureRow) &&
    readme.indexOf('| **Secure folders** |') < readme.indexOf('| **Passwords & encryption** |') &&
    /Alt\+Shift\+O/.test(shortcuts) && /Ctrl\+Enter/.test(shortcuts) && /chrome:\/\/extensions\/shortcuts/.test(shortcuts),
  featureRow.slice(0, 120))

const en = read('docs', 'chrome-store-detailed-description.txt')
const enLocale = json('public', '_locales', 'en', 'messages.json').extDescription?.message ?? '(chưa có X3)'
const viLocale = json('public', '_locales', 'vi', 'messages.json').extDescription?.message ?? '(chưa có X3)'
const at = en.indexOf(`WHAT'S NEW IN ${V}`)
const earlierRel = en.slice(Math.max(at, 0)).search(/Earlier \(2\.1 – 2\.\d+\.\d+\):/)
const earlierAt = at < 0 || earlierRel < 0 ? -1 : at + earlierRel
// 2.4.0: sáu dòng New: đứng trước "Earlier"; từ 2.5.0: nằm trong khối Earlier → kiểm trên cả khối WHAT'S NEW.
const newest = at < 0 || earlierAt < 0 ? '' : V === '2.4.0' ? en.slice(at, earlierAt) : en.slice(at, en.indexOf('PRIVACY POLICY', at))
const earlier = earlierAt < 0 ? '' : en.slice(earlierAt, en.indexOf('PRIVACY POLICY', earlierAt))
const features = en.slice(en.indexOf('KEY FEATURES'), en.indexOf('PRIVACY-FIRST'))
check("R10.4 mô tả Store (en): dòng đầu = extDescription; khối PASSWORDS & ENCRYPTION sau NOTES; WHAT'S NEW IN 2.4.0 có 6 dòng New: trước \"Earlier (2.1 – 2.3.2):\" (giữ dòng cũ, không còn tiêu đề 2.3.2)",
  en.split('\n')[0].trim() === enLocale && features.indexOf('\nNOTES\n') >= 0 && features.indexOf('\nNOTES\n') < features.indexOf('\nPASSWORDS & ENCRYPTION\n') && /master password/i.test(features) && /random password/i.test(features) &&
    /AES-256-GCM/.test(features) && /Argon2id/.test(features) && /Alt\+Shift\+O/.test(en) &&
    (V === '2.4.0' ? (newest.match(/^New: /gm) ?? []).length === 6 : (newest.match(/^New: /gm) ?? []).length >= 6) && /random password/i.test(newest) && /master password/i.test(newest) && /encrypt/i.test(newest) && /Alt\+Shift\+O/.test(newest) && /welcome/i.test(newest) &&
    /Vietnamese/i.test(newest) && /Alt\+Enter copies just that section/.test(earlier) && /No automatic downloads/.test(earlier) &&
    /two-step verification/i.test(earlier) && !en.includes("WHAT'S NEW IN 2.3.2"),
  `dòng đầu "${en.split('\n')[0].slice(0, 60)}…" · New: ${(newest.match(/^New: /gm) ?? []).length}`)

const vi = read('docs', 'chrome-store-detailed-description.vi.txt')
const VI_HEADS = ['TÍNH NĂNG CHÍNH', 'RIÊNG TƯ TRƯỚC HẾT', `CÓ GÌ MỚI TRONG ${V}`, 'CHÍNH SÁCH RIÊNG TƯ', 'HỖ TRỢ', 'BẮT ĐẦU']
const viOrder = VI_HEADS.map((h) => vi.indexOf(h))
const diacritics = (vi.match(/[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/gi) ?? []).length
check('R10.5 mô tả Store tiếng Việt (file .vi.txt mới): dòng đầu = extDescription (vi); đủ 6 khối đúng thứ tự; bản dịch đầy đủ (không sót tiêu đề tiếng Anh), giữ thuật ngữ',
  vi.split('\n')[0].trim() === viLocale && viOrder.every((i, n) => i > 0 && (n === 0 || i > viOrder[n - 1])) &&
    !/KEY FEATURES|PRIVACY-FIRST|WHAT'S NEW|GETTING STARTED/.test(vi) && diacritics > 400 &&
    ['AES-256-GCM', 'Argon2id', 'Alt+Shift+O', 'Row Level Security', 'Google Calendar', 'bbq', 'mật khẩu gốc', 'ngẫu nhiên', 'hghungdev.github.io/bbq-one/privacy-policy.html']
      .every((k) => vi.includes(k)) &&
    vi.length > en.length * 0.75,
  `khối: ${viOrder.join(',')} · dấu: ${diacritics} · dài ${vi.length}/${en.length}`)

const listing = read('docs', 'CHROME-STORE-LISTING.md')
const perms = read('docs', 'CHROME-STORE-PERMISSIONS.md')
check('R10.6 listing: Short Description = extDescription (en + vi), "Release 2.4.0 (highlights)" trước 2.3.2, Language có Vietnamese; permissions **v2.4.0** nói commands + default_locale không phải quyền',
  listing.includes(enLocale) && listing.includes(viLocale) && /Release 2\.4\.0 \(highlights\)/.test(listing) &&
    listing.indexOf('Release 2.4.0') < listing.indexOf('Release 2.3.2') && /Vietnamese/.test(listing.slice(listing.indexOf('## Language'))) &&
    /chrome-store-detailed-description\.vi\.txt/.test(listing) &&
    perms.includes(`**v${V}**`) && /`commands`/.test(perms) && /`default_locale`/.test(perms) && /@noble\/hashes/.test(perms),
  'docs/CHROME-STORE-LISTING.md / PERMISSIONS.md')

const policy = read('docs', 'privacy-policy.html')
const toolPara = (/<p>\s*<strong>Password and encryption tools\.<\/strong>[\s\S]*?<\/p>/.exec(policy) ?? [''])[0]
const security = read('SECURITY.md')
const secTool = security.slice(security.indexOf('## Công cụ mã hóa văn bản (A1, 2.4.0)'))
const secSite = security.slice(security.indexOf('## Mật khẩu từ mật khẩu gốc (A2 / A5, 2.4.0)'))
const secRandom = security.slice(security.indexOf('## Mật khẩu ngẫu nhiên (A4, 2.4.0)'))
const design = read('DESIGN.md')
check('R10.7 privacy policy có đoạn "Password and encryption tools." (không lưu / không gửi); SECURITY.md có mục A1 (bbqaes:1:, Argon2id 64 MiB, giới hạn) + mục A2 / A5 (đặc tả thuật toán v1 đóng băng, tên trang không bắt buộc) + mục A4 (ngẫu nhiên); DESIGN 2.4.0 nhắc AesTool / EmptyState / WelcomeCard',
  /(never|not) (stored|saved)/i.test(toolPara) && /(never|not) (sent|transmitted|synced)/i.test(toolPara) &&
    policy.includes('applies to extension version 2.1.0 and later') &&
    security.includes('## Công cụ mã hóa văn bản (A1, 2.4.0)') && /bbqaes:1:/.test(secTool) && /Argon2id/.test(secTool) && /64 MiB/.test(secTool) &&
    /150[.,]000/.test(secTool) && /mật khẩu yếu/i.test(secTool) &&
    security.includes('## Mật khẩu từ mật khẩu gốc (A2 / A5, 2.4.0)') && /bbqone-site-password/.test(secSite) && /ĐÓNG BĂNG/.test(secSite) &&
    /không bắt buộc|được phép rỗng|để trống/i.test(secSite) && security.includes('## Mật khẩu ngẫu nhiên (A4, 2.4.0)') &&
    /getRandomValues/.test(secRandom) && /lấy mẫu loại bỏ/i.test(secRandom) && /không lưu/i.test(secRandom) &&
    /SHA-256/.test(secSite) && /BigInt|số nguyên/i.test(secSite) && secSite.includes('!@#$%&*?-_=+') &&
    design.includes(`\nversion: ${V}\n`) && /AesTool\.vue/.test(design) && /SitePasswordPanel\.vue/.test(design) && /RandomPasswordPanel\.vue/.test(design) && /EmptyState\.vue/.test(design) && /WelcomeCard\.vue/.test(design),
  `privacy: ${toolPara.length} ký tự · SECURITY: ${secTool.length > 40}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/R10-release-2.4.0.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. R10 đúng spec.')
