/**
 * FAILING TEST — R12: phát hành 2.5.1 (ngày âm lịch, ngày lễ thế giới, hộp sự kiện gọn, header chỉ logo) — phiên bản, README, mô tả Store en + vi.
 *
 * Chạy:   node specs/R12-release-2.5.1.test.mjs
 * GREEN sau khi áp specs/R12-release-2.5.1.spec.md.
 * R13 (đổi có chủ đích, 2.5.2): chỗ ghi "phiên bản hiện tại" kiểm theo manifest (≥ 2.5.1).
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const failures = []
function check(name, ok, detail) {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(`${name}: ${detail}`)
}
const read = (...p) => {
  try {
    return fs.readFileSync(path.join(ROOT, ...p), 'utf8')
  } catch {
    return ''
  }
}

console.log('R12 — phát hành 2.5.1')
const manifest = JSON.parse(read('public', 'manifest.json'))
const V = manifest.version
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
check('R12.1 manifest / package.json / lock / README / DESIGN / permissions cùng phiên bản hiện tại (≥ 2.5.1); 8 quyền + host không đổi; thư viện không đổi',
  V.localeCompare('2.5.1', 'en', { numeric: true }) >= 0 && pkg.version === V && lock.version === V && lock.packages[''].version === V && read('README.md').includes(`**Version:** ${V}`) && read('DESIGN.md').includes(`\nversion: ${V}\n`) &&
    read('docs', 'CHROME-STORE-PERMISSIONS.md').includes(`**v${V}**`) && manifest.permissions.length === 8 && JSON.stringify(manifest.host_permissions) === '["https://*.supabase.co/*"]' && lock.packages['node_modules/vue'].version === '3.5.44',
  `${manifest.version}/${pkg.version}/${lock.version} · vue ${lock.packages['node_modules/vue']?.version}`)

const readme = read('README.md')
const sec = readme.slice(readme.indexOf('## What changed in 2.5.1'), readme.indexOf('## What changed in 2.5.0'))
check('R12.2 README: mục lục + "What changed in 2.5.1" trước 2.5.0, dẫn đủ 4 spec, nói không thêm quyền / migration',
  readme.indexOf('- [What changed in 2.5.1](#what-changed-in-251)') > 0 && /No new permission/.test(sec) && /no database migration/.test(sec) && ['L1-lunar-dates', 'L2-solar-holidays', 'U37-event-form-simple', 'U38-header-logo-only'].every((s) => sec.includes(`specs/${s}.spec.md`)), sec.slice(0, 120))

const block = (text, head, tail) => {
  const a = text.indexOf(head)
  const b = text.indexOf(tail, a)
  return a < 0 || b < 0 ? [] : text.slice(a, b).split('\n').filter((l) => /^(New|Changed|Fix|Mới|Thay đổi|Sửa): /.test(l))
}
const en = block(read('docs', 'chrome-store-detailed-description.txt'), "WHAT'S NEW IN 2.5.1", 'Earlier (2.1 – 2.5.0):')
const vi = block(read('docs', 'chrome-store-detailed-description.vi.txt'), 'CÓ GÌ MỚI TRONG 2.5.1', 'Trước đó (2.1 – 2.5.0):')
check('R12.3 mô tả Store en + vi: 6 dòng mới (âm lịch tắt được, ngày của thế giới, hộp gọn, ba dòng sửa lỗi — QC1) trước khối cũ',
  en.map((l) => l.split(':')[0]).join('|') === 'New|New|Changed|Fix|Fix|Fix' && vi.map((l) => l.split(':')[0]).join('|') === 'Mới|Mới|Thay đổi|Sửa|Sửa|Sửa' && /lunar/i.test(en[0]) && /turn them off/.test(en[0]) && /âm lịch/.test(vi[0]) && /tắt được/.test(vi[0]), JSON.stringify({ en, vi }))
const rel = (/\*\*Release 2\.5\.1 \(highlights\):\*\*[^\n]*/.exec(read('docs', 'CHROME-STORE-LISTING.md')) ?? [''])[0]
check('R12.4 listing: "Release 2.5.1 (highlights)" + No new permission; không tài liệu Store nào gọi lễ riêng của Việt Nam', /lunar/i.test(rel) && /No new permission/.test(rel) && ![...en, ...vi, rel, sec].some((l) => /Reunification|National Day|Quốc khánh|30\/4|2\/9/.test(l)), rel || 'chưa có')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/R12-release-2.5.1.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. R12 đúng spec.')
