/**
 * FAILING TEST — SEC17: action CI ghim theo commit SHA + Dependabot bỏ qua các bản lớn đã quyết không nâng.
 *
 * Chạy:   node specs/SEC17-pin-actions-sha.test.mjs
 * GREEN sau khi áp specs/SEC17-pin-actions-sha.spec.md. (Không gọi mạng — Writer đối chiếu SHA với GitHub khi audit.)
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

console.log('SEC17 — workflow')
const wfDir = path.join(ROOT, '.github', 'workflows')
const wfFiles = fs.existsSync(wfDir) ? fs.readdirSync(wfDir).filter((f) => /\.ya?ml$/.test(f)) : []
const usesLines = wfFiles.flatMap((f) =>
  read('.github', 'workflows', f)
    .split(/\r?\n/)
    .filter((l) => /^\s*-?\s*uses:/.test(l))
    .map((l) => `${f}: ${l.trim()}`),
)
const pinned = (l) => /uses:\s*actions\/[\w-]+@[0-9a-f]{40}\s+#\s*v\d+\.\d+\.\d+\s*$/.test(l)
check('SEC17.1 mọi uses: = actions/<tên>@<SHA 40 ký tự> kèm chú thích # vX.Y.Z; không còn nhãn @v<số>',
  usesLines.length >= 2 && usesLines.every(pinned) && !usesLines.some((l) => /@v\d/.test(l)),
  usesLines.filter((l) => !pinned(l)).join(' | ') || 'không thấy dòng uses nào')
const ci = read('.github', 'workflows', 'ci.yml')
check('SEC17.2 ci.yml vẫn dùng actions/checkout (persist-credentials: false) + actions/setup-node (node-version: 24, cache: npm)',
  /uses:\s*actions\/checkout@[^\n]*\n\s+with:\s*\n\s+persist-credentials:\s*false/.test(ci) &&
    /uses:\s*actions\/setup-node@[^\n]*\n\s+with:\s*\n\s+node-version:\s*24\s*\n\s+cache:\s*npm/.test(ci),
  'thiếu checkout / setup-node hoặc đổi tham số')

console.log('\nSEC17 — dependabot')
const bot = read('.github', 'dependabot.yml')
const eco = (name) => (new RegExp(`- package-ecosystem: ${name}\\n([\\s\\S]*?)(?=\\n  - package-ecosystem:|$)`).exec(bot) ?? ['', ''])[1]
const ignoreBlock = (block) => (/(?:^|\n) {4}ignore:\n((?: {6,}.*(?:\n|$))+)/.exec(block) ?? ['', ''])[1]
const entries = [...ignoreBlock(eco('npm')).matchAll(/- dependency-name:\s*['"]?([^'"\s#]+)['"]?[^\n]*\n\s+update-types:\s*\[([^\]]*)\]/g)].map((m) => ({
  name: m[1],
  types: m[2].split(',').map((s) => s.trim().replace(/['"]/g, '')).filter(Boolean),
}))
const WANT = ['@crxjs/vite-plugin', '@types/node', '@vitejs/plugin-vue', 'typescript', 'vite', 'vue-router']
const names = entries.map((e) => e.name).sort()
check('SEC17.3 dependabot npm: ignore đủ 6 gói, mỗi gói chỉ chặn version-update:semver-major; github-actions không có ignore',
  names.join(',') === WANT.join(',') && entries.every((e) => e.types.length === 1 && e.types[0] === 'version-update:semver-major') &&
    ignoreBlock(eco('github-actions')) === '' && (ignoreBlock(eco('npm')).match(/dependency-name:/g) ?? []).length === 6,
  `ignore: ${entries.map((e) => `${e.name}[${e.types.join('+')}]`).join(', ') || '(chưa có)'}`)
const mustFollow = /^(@noble\/hashes|@supabase\/supabase-js|@tiptap\/.*|vue-tsc|vue|pinia|shiki)$/
check('SEC17.4 không chặn gói phải theo sát (@noble/hashes, supabase-js, @tiptap/*, vue-tsc, vue, pinia, shiki); không chặn bằng versions / toàn bộ',
  entries.length > 0 && !entries.some((e) => mustFollow.test(e.name)) && !/\n\s+versions:/.test(ignoreBlock(eco('npm'))),
  entries.filter((e) => mustFollow.test(e.name)).map((e) => e.name).join(', ') || 'chưa có ignore / có khóa versions')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/SEC17-pin-actions-sha.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. SEC17 đúng spec.')
