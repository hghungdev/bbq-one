/**
 * FAILING TEST — T4: vá lỗ hổng công cụ build (vite 6.4.6 + overrides node-html-parser 9).
 *
 * Chạy:   node specs/T4-build-tools-audit.test.mjs
 * GREEN sau khi áp specs/T4-build-tools-audit.spec.md. (Không gọi mạng: chỉ đọc package.json + package-lock.json.)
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
const ver = (v) => String(v ?? '0.0.0').split('.').map((n) => parseInt(n, 10) || 0)
const gte = (v, min) => {
  const a = ver(v)
  const b = ver(min)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return true
}

console.log('T4 — công cụ build')
const pkg = json('package.json')
const lock = json('package-lock.json')
const packages = lock.packages ?? {}
const at = (name) => packages[`node_modules/${name}`]?.version
check('T4.1 package.json: vite ^6.4.6; overrides node-html-parser ^9.0.22; dependencies không đổi',
  pkg.devDependencies?.vite === '^6.4.6' && pkg.overrides?.['node-html-parser'] === '^9.0.22' && Object.keys(pkg.overrides ?? {}).length === 1 &&
    Object.keys(pkg.dependencies ?? {}).sort().join(',') ===
      '@noble/hashes,@supabase/supabase-js,@tiptap/core,@tiptap/pm,@tiptap/starter-kit,@tiptap/vue-3,pinia,shiki,vue,vue-router',
  `vite ${pkg.devDependencies?.vite} · overrides ${JSON.stringify(pkg.overrides ?? null)}`)
check('T4.2 lock: vite ≥ 6.4.6 (< 7), node-html-parser ≥ 9.0.20, css-select ≥ 7, domutils ≥ 4.1, css-what ≥ 8.1',
  gte(at('vite'), '6.4.6') && ver(at('vite'))[0] === 6 && gte(at('node-html-parser'), '9.0.20') && gte(at('css-select'), '7.0.0') &&
    gte(at('domutils'), '4.1.0') && gte(at('css-what'), '8.1.0'),
  ['vite', 'node-html-parser', 'css-select', 'domutils', 'css-what'].map((n) => `${n} ${at(n)}`).join(' · '))
const stale = Object.entries(packages)
  .filter(([k, v]) => (/(^|\/)node_modules\/css-select$/.test(k) && !gte(v.version, '7.0.0')) || (/(^|\/)node_modules\/domutils$/.test(k) && !gte(v.version, '4.1.0')) ||
    (/(^|\/)node_modules\/node-html-parser$/.test(k) && !gte(v.version, '9.0.20')))
  .map(([k, v]) => `${k}@${v.version}`)
check('T4.3 lock không còn bản cũ của css-select / domutils / node-html-parser lồng ở đâu khác', stale.length === 0, stale.join(', '))
// T5 (đổi có chủ đích, 2.5.0): vue-tsc lên 3.x để hết 3 cảnh báo mức vừa; hai gói còn lại vẫn không được nâng lớn.
check('T4.4 không nâng lớn lén: vue-tsc 3.x (T5), @crxjs/vite-plugin 2.x, typescript 5.6.x',
  ver(at('vue-tsc'))[0] === 3 && ver(at('@crxjs/vite-plugin'))[0] === 2 && ver(at('typescript'))[0] === 5 && ver(at('typescript'))[1] === 6,
  `vue-tsc ${at('vue-tsc')} · crxjs ${at('@crxjs/vite-plugin')} · typescript ${at('typescript')}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/T4-build-tools-audit.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. T4 đúng spec.')
