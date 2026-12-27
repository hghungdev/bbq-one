/**
 * Các file test chặn mọi import chưa giả lập. Những mô-đun dưới đây tự nó không gọi mạng, không cần giả → nạp MÃ THẬT; thứ chúng import tiếp vẫn lấy
 * bản giả của chính file test (`req`), trừ hằng số.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ts = createRequire(path.join(ROOT, 'package.json'))('typescript')
const REAL = {
  '@/utils/text': 'utils/text',
  '@/utils/webLock': 'utils/webLock',
  './guardedUpdate': 'services/guardedUpdate',
  '@/services/guardedUpdate': 'services/guardedUpdate',
  './ownWrites.service': 'services/ownWrites.service',
  '@/services/ownWrites.service': 'services/ownWrites.service',
  '@/services/noteDraft.service': 'services/noteDraft.service',
}
const loaded = new WeakMap()

export function realModule(spec, req) {
  const constants = spec === '@/constants/storage' && 'constants/storage'
  const rel = constants || REAL[spec]
  if (!rel) return null
  const mine = loaded.get(req) ?? new Map()
  loaded.set(req, mine)
  if (!mine.has(rel)) {
    const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, 'src', `${rel}.ts`), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
    const mod = { exports: {} }
    mine.set(rel, mod)
    new Function('require', 'module', 'exports', js)((s) => (s === '@/constants/storage' ? realModule(s, req) : req(s)), mod, mod.exports)
  }
  return mine.get(rel).exports
}
