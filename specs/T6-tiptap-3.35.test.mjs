/**
 * FAILING TEST — T6: Tiptap 3.32.1 → 3.35.2 (PR Dependabot #10). Schema ghi chú phải GIỮ Y NHƯ 2.x.
 *
 * Chạy:   node specs/T6-tiptap-3.35.test.mjs
 * GREEN sau khi áp specs/T6-tiptap-3.35.spec.md. (Không gọi mạng.)
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(path.join(ROOT, 'package.json'))
const ts = require('typescript')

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
function load(rel, mocks = {}) {
  const src = read(...rel.split('/'))
  if (!src) throw new Error(`chưa có ${rel}`)
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  const req = (s) => {
    if (s in mocks) return mocks[s]
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
  return mod.exports
}
const ver = (v) => String(v ?? '0.0.0').split(/[.-]/).map((n) => parseInt(n, 10) || 0)
const gte = (v, min) => {
  const a = ver(v)
  const b = ver(min)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return true
}

const pkg = JSON.parse(read('package.json') || '{}')
const lock = JSON.parse(read('package-lock.json') || '{}').packages ?? {}

console.log('T6 — gói')
const TIPTAP = ['@tiptap/core', '@tiptap/pm', '@tiptap/starter-kit', '@tiptap/vue-3']
const ranges = TIPTAP.map((n) => pkg.dependencies?.[n] ?? '(thiếu)')
check('T6.1 package.json: bốn gói @tiptap/* khai cùng một dải ^3.x.y, x.y ≥ 35.2',
  new Set(ranges).size === 1 && /^\^3\.\d+\.\d+$/.test(ranges[0]) && gte(ranges[0].slice(1), '3.35.2'),
  TIPTAP.map((n, i) => `${n}@${ranges[i]}`).join(', '))
const tiptapLock = Object.entries(lock).filter(([k]) => /^node_modules\/@tiptap\/[^/]+$/.test(k)).map(([k, x]) => [k.slice(13), x.version])
const tiptapVers = [...new Set(tiptapLock.map(([, v]) => v))]
check('T6.2 lock: mọi @tiptap/* cùng một bản, bản 3, ≥ 3.35.2',
  tiptapLock.length >= 4 && tiptapVers.length === 1 && ver(tiptapVers[0])[0] === 3 && gte(tiptapVers[0], '3.35.2'),
  `${tiptapLock.length} gói · bản: ${tiptapVers.join(', ') || '(không có)'}`)
const nested = Object.keys(lock).filter((k) => /node_modules\/.+\/node_modules\/(@tiptap\/|prosemirror-)/.test(k))
const pm = Object.keys(lock).filter((k) => /^node_modules\/prosemirror-[^/]+$/.test(k))
check('T6.3 lock không lồng bản thứ hai của @tiptap/* / prosemirror-* (một bản ProseMirror duy nhất)',
  nested.length === 0 && pm.includes('node_modules/prosemirror-view') && pm.includes('node_modules/prosemirror-model'),
  nested.join(', ') || 'thiếu prosemirror-view / prosemirror-model ở gốc')

console.log('\nT6 — schema ghi chú trên bản đang cài')
const NODES = ['blockquote', 'bulletList', 'codeBlock', 'doc', 'hardBreak', 'heading', 'horizontalRule', 'listItem', 'orderedList', 'paragraph', 'text']
const MARKS = ['bold', 'code', 'italic', 'strike']
let schema = null
let schemaErr = ''
let installed = ''
try {
  // (gói không export './package.json' → đọc thẳng file)
  installed = JSON.parse(read('node_modules', '@tiptap', 'core', 'package.json') || '{}').version ?? ''
  const core = require('@tiptap/core')
  const ext = load('src/utils/noteEditorExtensions.ts', { '@tiptap/starter-kit': require('@tiptap/starter-kit') })
  schema = core.getSchema(ext.noteEditorExtensions())
} catch (e) {
  schemaErr = e.message
}
const nodes = schema ? Object.keys(schema.nodes).sort() : []
const marks = schema ? Object.keys(schema.marks).sort() : []
check('T6.4 bản đang cài ≥ 3.35.2 và getSchema(noteEditorExtensions()): nodes / marks ĐÚNG BẰNG 2.x (không link, không underline)',
  schema && gte(installed, '3.35.2') && JSON.stringify(nodes) === JSON.stringify([...NODES].sort()) && JSON.stringify(marks) === JSON.stringify([...MARKS].sort()),
  schemaErr || `@tiptap/core đang cài ${installed} · nodes=${nodes.join(',')} · marks=${marks.join(',')}`)
const RISKY = /^(a|u|img|iframe|script|style|object|embed|form|input|svg|video|audio|source|link|meta|base)\b/i
const rules = []
if (schema) {
  for (const t of [...Object.values(schema.nodes), ...Object.values(schema.marks)]) {
    for (const r of t.spec.parseDOM || []) if (r.tag) rules.push([t.name, r.tag])
  }
}
const risky = rules.filter(([, tag]) => RISKY.test(tag))
check('T6.5 bản đang cài ≥ 3.35.2: không parseDOM nào nhận <a> / <u> / <img> / <iframe> / <script> / <svg>…',
  schema && gte(installed, '3.35.2') && rules.length > 0 && risky.length === 0,
  schemaErr || `@tiptap/core đang cài ${installed} · ${risky.map(([n, t]) => `${n}:${t}`).join(', ') || 'không quy tắc nguy hiểm'}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/T6-tiptap-3.35.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. T6 đúng spec.')
