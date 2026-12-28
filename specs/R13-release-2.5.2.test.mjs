/**
 * FAILING TEST — R13: phát hành 2.5.2 (đăng xuất an toàn, mật khẩu thư mục đổi ở nơi khác, chuỗi sự kiện) — phiên bản, README, mô tả Store en + vi, trang chính sách.
 *
 * Chạy:   node specs/R13-release-2.5.2.test.mjs
 * GREEN sau khi áp specs/R13-release-2.5.2.spec.md.
 * (Bản sau 2.5.2: đổi các ca "phiên bản hiện tại" sang ≥ 2.5.2 như R12 đã làm.)
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
function check(name, ok, detail) {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(name)
}
const read = (...p) => {
  try {
    return fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n')
  } catch {
    return ''
  }
}
console.log('R13 — phát hành 2.5.2')
const V = '2.5.2'
const [manifest, pkg, lock] = [read('public', 'manifest.json'), read('package.json'), read('package-lock.json')].map((s) => JSON.parse(s))
check('R13.1 manifest / package.json / lock / README / DESIGN / permissions = 2.5.2',
  [manifest.version, pkg.version, lock.version, lock.packages[''].version].every((v) => v === V) && read('README.md').includes(`**Version:** ${V}`) && read('DESIGN.md').includes(`\nversion: ${V}\n`) && read('docs', 'CHROME-STORE-PERMISSIONS.md').includes(`**v${V}**`),
  `${manifest.version}/${pkg.version}/${lock.version}`)
check('R13.2 quyền, host, CSP, omnibox, phím tắt y như 2.5.1',
  JSON.stringify(manifest.permissions) === JSON.stringify(['storage', 'unlimitedStorage', 'contextMenus', 'alarms', 'clipboardWrite', 'offscreen', 'bookmarks', 'downloads']) && JSON.stringify(manifest.host_permissions) === '["https://*.supabase.co/*"]' &&
    (manifest.optional_permissions ?? []).length === 0 && !manifest.content_scripts && !manifest.externally_connectable && !manifest.web_accessible_resources && /connect-src 'self' https:\/\/\*\.supabase\.co; frame-src 'none'/.test(manifest.content_security_policy.extension_pages), 'manifest đổi')
const readme = read('README.md'), sec = readme.slice(readme.indexOf('## What changed in 2.5.2'), readme.indexOf('## What changed in 2.5.1'))
check('R13.3 README: mục lục + "What changed in 2.5.2" trước 2.5.1, đủ các lỗi, nói không thêm quyền / migration',
  readme.includes('- [What changed in 2.5.2](#what-changed-in-252)\n- [What changed in 2.5.1]') && /No new permission, no database migration/.test(sec) && ['Signing out', 'Secure folder password', 'Text typed before', 'Shared computers', 'Sign out ends the session', 'Repeating events', 'QC8-sign-out-and-former-key', 'QC9-shared-machine'].every((s) => sec.includes(s)), sec.slice(0, 200))
const block = (text, head, tail) => { const a = text.indexOf(head), b = text.indexOf(tail, a); return a < 0 || b < 0 ? [] : text.slice(a, b).split('\n').filter((l) => /^(Security|Fix|Bảo mật|Sửa): /.test(l)) }
const en = read('docs', 'chrome-store-detailed-description.txt'), vi = read('docs', 'chrome-store-detailed-description.vi.txt')
const e = block(en, "WHAT'S NEW IN 2.5.2", "WHAT'S NEW IN 2.5.1"), v = block(vi, 'CÓ GÌ MỚI TRONG 2.5.2', 'CÓ GÌ MỚI TRONG 2.5.1')
check('R13.4 mô tả Store en + vi: bốn dòng mới cùng nội dung, dưới 16.000 ký tự', e.length === 4 && v.length === 4 && /Signing out/.test(e[0]) && /Đăng xuất/.test(v[0]) && /old password/.test(e[1]) && /mật khẩu cũ/.test(v[1]) && /shared computer/.test(e[2]) && /máy dùng chung/.test(v[2]) && [en, vi].every((t) => [...t].length < 16_000), [e.length, v.length, [...vi].length].join())
check('R13.5 listing, trang chính sách, hướng dẫn nộp', /\*\*Release 2\.5\.2 \(highlights\):\*\*[^\n]*No new permission/.test(read('docs', 'CHROME-STORE-LISTING.md')) && /not sent yet stay on this device,\s*hidden/.test(read('docs', 'privacy-policy.html')) && /Version 2\.5\.2/.test(read('docs', 'DEPLOY-2.5.2.md')), 'thiếu')
console.log(failures.length ? `\n❌ FAIL (${failures.length})` : '\n✅ PASS — mọi case đạt. R13 đúng spec.')
process.exit(failures.length ? 1 : 0)
