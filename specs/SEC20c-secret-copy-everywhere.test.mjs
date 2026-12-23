/**
 * FAILING TEST — SEC20c: mọi nội dung bí mật chép qua copySecretToClipboard; build:store thất bại thì xóa dist/ cũ.
 *
 * Chạy:   node specs/SEC20c-secret-copy-everywhere.test.mjs
 * GREEN sau khi áp specs/SEC20c-secret-copy-everywhere.spec.md.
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
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(ts|vue)$/.test(e.name)) out.push(p)
  }
  return out
}
const script = (src) => src.slice(0, src.indexOf('<template>'))

console.log('SEC20c — lượt chốt')
const mfa = read('src', 'components', 'account', 'MfaSettingsSection.vue')
check('SEC20c.1 MfaSettingsSection: chuỗi bí mật 2FA chép bằng copySecretToClipboard (tự xóa sau 60 giây), nhãn giữ 4000 ms, có dòng crypto.clipboardClears',
  /copySecretToClipboard\(enroll\.value\.secret\)/.test(script(mfa)) && !/copyTextToClipboard\(/.test(script(mfa)) && /4000/.test(script(mfa)) &&
    /crypto\.clipboardClears/.test(mfa),
  (/copy\w+ToClipboard\([^)]*\)/.exec(script(mfa)) ?? ['chưa thấy'])[0])
const setup = read('src', 'components', 'account', 'AccountEncryptionSetupModal.vue')
const direct = walk(path.join(ROOT, 'src'))
  .filter((f) => /navigator\.clipboard\??\.writeText\(/.test(fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')))
  .map((f) => path.relative(ROOT, f).replace(/\\/g, '/'))
check('SEC20c.2 recovery key chép bằng copySecretToClipboard; cả src/ chỉ utils/clipboard.ts gọi navigator.clipboard.writeText',
  /copySecretToClipboard\(recovery\.value\.display\)/.test(script(setup)) && direct.join(',') === 'src/utils/clipboard.ts', direct.join(', '))
const aes = script(read('src', 'components', 'tools', 'AesTool.vue'))
const setPw = (/function setPassword\(value: string\): void \{[\s\S]*?\n\}\n/.exec(aes) ?? [''])[0]
check('SEC20c.3 AesTool.setPassword xóa dấu "đã chép" (copied.value = null)', /copied\.value = null/.test(setPw), setPw.replace(/\s+/g, ' ').slice(0, 160))
const vite = read('vite.config.ts')
const storeBranch = (/mode === 'store'\) \{[\s\S]*?\n {2}\}/.exec(vite) ?? [''])[0]
check('SEC20c.4 vite.config: build:store chưa ghim → xóa dist/ (rmSync, recursive + force) TRƯỚC khi throw; import rmSync từ node:fs',
  /import \{[^}]*\brmSync\b[^}]*\} from 'node:fs'/.test(vite) && /rmSync\([\s\S]*?recursive: true[\s\S]*?force: true/.test(storeBranch) &&
    storeBranch.indexOf('rmSync(') > 0 && storeBranch.indexOf('rmSync(') < storeBranch.indexOf('throw new Error('),
  storeBranch.replace(/\s+/g, ' ').slice(0, 200))

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/SEC20c-secret-copy-everywhere.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. SEC20c đúng spec.')
