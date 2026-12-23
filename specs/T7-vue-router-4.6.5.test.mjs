/**
 * FAILING TEST — T7: vue-router 4.6.4 → 4.6.5 (ở lại dòng 4; KHÔNG lên bản 5 — PR Dependabot #15).
 *
 * Chạy:   node specs/T7-vue-router-4.6.5.test.mjs
 * GREEN sau khi áp specs/T7-vue-router-4.6.5.spec.md. (Không gọi mạng.)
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
const json = (...p) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, ...p), 'utf8'))
  } catch {
    return {}
  }
}
const ver = (v) => String(v ?? '0.0.0').split(/[.-]/).map((n) => parseInt(n, 10) || 0)
const gte = (v, min) => {
  const a = ver(v)
  const b = ver(min)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return true
}

console.log('T7 — vue-router')
const pkg = json('package.json')
const packages = json('package-lock.json').packages ?? {}
const range = pkg.dependencies?.['vue-router'] ?? '(thiếu)'
const locked = packages['node_modules/vue-router']?.version
check('T7.1 package.json: vue-router khai ^4.x.y với x.y ≥ 6.5 (vẫn dòng 4)',
  /^\^4\.\d+\.\d+$/.test(range) && gte(range.slice(1), '4.6.5'), `vue-router ${range}`)
check('T7.2 lock: vue-router bản 4, ≥ 4.6.5', ver(locked)[0] === 4 && gte(locked, '4.6.5'), `vue-router ${locked}`)
// Bản 5 gộp unplugin-vue-router → kéo công cụ build vào phụ thuộc CHÍNH. Các gói dưới đây chỉ xuất hiện khi lỡ lên bản 5.
const V5_ONLY = ['unplugin', 'unplugin-utils', 'chokidar', '@vue-macros/common', 'ast-walker-scope', 'mlly', 'local-pkg', 'scule', 'webpack-virtual-modules']
const crept = V5_ONLY.filter((n) => packages[`node_modules/${n}`])
check('T7.3 lock không có gói công cụ của vue-router 5 (unplugin, chokidar, @vue-macros/common, ast-walker-scope, mlly…)',
  crept.length === 0, crept.join(', '))
const prodCount = Object.entries(packages).filter(([k, v]) => k !== '' && !v.dev && !v.devOptional).length
check('T7.4 số gói phụ thuộc CHÍNH trong lock không phình (≤ 150) — bản đóng gói chỉ gánh gói thật sự dùng',
  prodCount > 0 && prodCount <= 150, `${prodCount} gói không phải dev`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/T7-vue-router-4.6.5.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. T7 đúng spec.')
