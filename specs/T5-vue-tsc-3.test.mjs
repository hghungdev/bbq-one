/**
 * FAILING TEST — T5: vue-tsc 2 → 3 (hết 3 cảnh báo mức vừa của npm audit) + CI chặn công cụ build từ mức vừa.
 *
 * Chạy:   node specs/T5-vue-tsc-3.test.mjs
 * GREEN sau khi áp specs/T5-vue-tsc-3.spec.md. (Không gọi mạng: chỉ đọc package.json, package-lock.json, mã nguồn.)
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
const ver = (v) => String(v ?? '0.0.0').split('.').map((n) => parseInt(n, 10) || 0)
const gte = (v, min) => {
  const a = ver(v)
  const b = ver(min)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return true
}

console.log('T5 — gói')
const pkg = json('package.json')
const packages = json('package-lock.json').packages ?? {}
const at = (name) => packages[`node_modules/${name}`]?.version
check('T5.1 package.json: vue-tsc khai ^3.x; typescript vẫn ~5.6.3; script build / build:store / type-check không đổi',
  /^\^3\.\d+\.\d+$/.test(pkg.devDependencies?.['vue-tsc'] ?? '') && pkg.devDependencies?.typescript === '~5.6.3' &&
    pkg.scripts?.build === 'vue-tsc -b && vite build' && pkg.scripts?.['build:store'] === 'vue-tsc -b && vite build --mode store' &&
    pkg.scripts?.['type-check'] === 'vue-tsc --noEmit -p tsconfig.app.json',
  `vue-tsc ${pkg.devDependencies?.['vue-tsc']} · typescript ${pkg.devDependencies?.typescript}`)
const badMinimatch = Object.entries(packages)
  .filter(([k, v]) => /(^|\/)node_modules\/minimatch$/.test(k) && gte(v.version, '7.0.0') && !gte(v.version, '11.0.8'))
  .map(([k, v]) => `${k}@${v.version}`)
check('T5.2 lock: vue-tsc bản 3 (≥ 3.4.2); @vue/language-core cùng bản; không còn minimatch 7.0.0 – 11.0.7 ở đâu',
  ver(at('vue-tsc'))[0] === 3 && gte(at('vue-tsc'), '3.4.2') && at('@vue/language-core') === at('vue-tsc') && badMinimatch.length === 0,
  `vue-tsc ${at('vue-tsc')} · @vue/language-core ${at('@vue/language-core')} · minimatch lỗi: ${badMinimatch.join(', ') || 'không'}`)

console.log('\nT5 — NoteList.vue')
const list = read('src', 'components', 'layout', 'NoteList.vue')
const vueImport = (/import\s*\{([^}]*)\}\s*from\s*'vue'/.exec(list) ?? ['', ''])[1]
const alias = (/\bsentinel\s*:\s*(\w+)\s*\}\s*=\s*useProgressiveList\(/.exec(list) ?? [])[1]
const tplRef = (/const\s+(\w+)\s*=\s*useTemplateRef<HTMLElement>\(\s*'sentinel'\s*\)/.exec(list) ?? [])[1]
const feeds = !!alias && !!tplRef && new RegExp(`watch\\(\\s*${tplRef}\\s*,[\\s\\S]{0,120}?\\b${alias}\\.value\\s*=`).test(list)
check("T5.3 NoteList: useTemplateRef<HTMLElement>('sentinel') → watch gán vào ref sentinel (đã đổi tên) của useProgressiveList; template còn ref=\"sentinel\"; không né bằng void / @ts-ignore",
  /\buseTemplateRef\b/.test(vueImport) && feeds && /<div v-if="hasMore" ref="sentinel"/.test(list) &&
    !/void\s+sentinel|@ts-ignore|@ts-expect-error|@ts-nocheck/.test(list),
  `import vue: {${vueImport.trim()}} · tên mới của sentinel: ${alias ?? '(chưa đổi)'} · useTemplateRef: ${tplRef ?? '(chưa có)'} · watch gán: ${feeds}`)

console.log('\nT5 — CI')
const ci = read('.github', 'workflows', 'ci.yml')
check('T5.4 ci.yml: audit bản đóng gói + audit công cụ build đều chặn từ mức vừa; không còn --audit-level=high',
  ci.includes('npm audit --omit=dev --audit-level=moderate') && /run:\s*npm audit --audit-level=moderate\s*(\n|$)/.test(ci) && !ci.includes('--audit-level=high'),
  (ci.match(/npm audit[^\n]*/g) ?? []).join(' | ') || 'không thấy bước audit')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/T5-vue-tsc-3.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. T5 đúng spec.')
