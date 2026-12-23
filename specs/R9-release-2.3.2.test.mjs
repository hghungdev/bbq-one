/**
 * FAILING TEST — R9: phát hành 2.3.2 (F4 thanh địa chỉ theo section + B2 sao lưu ra file mặc định bằng tay). Quyền không đổi.
 *
 * Chạy:   node specs/R9-release-2.3.2.test.mjs
 * GREEN sau khi áp specs/R9-release-2.3.2.spec.md.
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

console.log('R9 — phát hành 2.3.2')
// R10 (đổi có chủ đích, 2.4.0): chỗ ghi "phiên bản hiện tại" kiểm theo manifest (≥ 2.3.2); phần lịch sử 2.3.2 (README
// "What changed in 2.3.2", "Release 2.3.2 (highlights)", hai dòng section / sao lưu trong WHAT'S NEW) vẫn kiểm như cũ —
// từ 2.4.0 hai dòng đó nằm trong phần "Earlier (2.1 – 2.3.2):".
const manifest = JSON.parse(read('public', 'manifest.json') || '{}')
const V = manifest.version ?? ''
const atLeast232 = /^2\.3\.([2-9]|\d\d+)$|^2\.([4-9]|\d\d+)\.\d+$|^([3-9]|\d\d+)\.\d+\.\d+$/.test(V)
const pkg = JSON.parse(read('package.json') || '{}')
const lockRoot = JSON.parse(read('package-lock.json') || '{}')
check('R9.1 manifest / package.json / lock cùng phiên bản ≥ 2.3.2 (R10); quyền không đổi',
  atLeast232 && pkg.version === V && lockRoot.version === V && lockRoot.packages?.['']?.version === V &&
    JSON.stringify(manifest.permissions) === JSON.stringify(['storage', 'unlimitedStorage', 'contextMenus', 'alarms', 'clipboardWrite', 'offscreen', 'bookmarks', 'downloads']),
  `${manifest.version}/${pkg.version}/${lockRoot.version}`)
const readme = read('README.md')
const sec = readme.slice(readme.indexOf('## What changed in 2.3.2'), readme.indexOf('## What changed in 2.3.1'))
check('R9.2 README: Version hiện tại + "What changed in 2.3.2" (mục lục, trước 2.3.1) nói section / Alt+Enter / Back up now / off by default',
  readme.includes(`**Version:** ${V}`) && /\[What changed in 2\.3\.2\]\(#what-changed-in-232\)/.test(readme) &&
    readme.indexOf('- [What changed in 2.3.2]') < readme.indexOf('- [What changed in 2.3.1]') &&
    readme.indexOf('## What changed in 2.3.2') > 0 && sec.length > 0 && /section/i.test(sec) && /Alt\+Enter/.test(sec) &&
    /Back up now/.test(sec) && /off by default/i.test(sec),
  'README')
const txt = read('docs', 'chrome-store-detailed-description.txt')
const at = txt.indexOf(`WHAT'S NEW IN ${V}`)
// 2.3.2: hai dòng đứng trước "Earlier (2.1 – 2.3.1)"; từ 2.4.0: nằm trong "Earlier (2.1 – 2.3.2):" (tới hết khối WHAT'S NEW).
const newest = at < 0 ? '' : V === '2.3.2' ? txt.slice(at, txt.indexOf('Earlier (2.1', at)) : txt.slice(txt.indexOf('Earlier (2.1', at), txt.indexOf('PRIVACY POLICY', at))
const listing = read('docs', 'CHROME-STORE-LISTING.md')
check("R9.3 Store: WHAT'S NEW của bản hiện tại còn 2 dòng 2.3.2 (section, sao lưu mặc định tắt); Release 2.3.2 (highlights) trước 2.3.1; permissions + DESIGN ghi phiên bản hiện tại",
  at > 0 && newest.length > 0 && /section/i.test(newest) && /Alt\+Enter/.test(newest) && /Back up now/.test(newest) && /off by default/i.test(newest) &&
    /Release 2\.3\.2 \(highlights\)/.test(listing) && listing.indexOf('Release 2.3.2') < listing.indexOf('Release 2.3.1') &&
    read('docs', 'CHROME-STORE-PERMISSIONS.md').includes(`**v${V}**`) && read('DESIGN.md').includes(`\nversion: ${V}\n`),
  'docs')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/R9-release-2.3.2.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. R9 đúng spec.')
