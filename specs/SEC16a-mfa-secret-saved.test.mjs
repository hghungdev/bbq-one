/**
 * FAILING TEST — SEC16a: bật 2FA phải xác nhận "đã lưu chuỗi bí mật" trước khi xác minh.
 *
 * Chạy:   node specs/SEC16a-mfa-secret-saved.test.mjs
 * GREEN sau khi áp specs/SEC16a-mfa-secret-saved.spec.md.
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

console.log('SEC16a — MfaSettingsSection.vue')
const mfa = read('src', 'components', 'account', 'MfaSettingsSection.vue')
const tpl = mfa.slice(mfa.indexOf('<template>'))
const enrollBlock = (/<template v-if="enroll">[\s\S]*?<\/template>\s*\n\s*<!-- Tắt/.exec(tpl) ?? [''])[0]
const box = (/<input\b[^>]*id="mfa-enroll-saved"[^>]*\/>/.exec(enrollBlock) ?? [''])[0]
const iBox = enrollBlock.indexOf('id="mfa-enroll-saved"')
const iCode = enrollBlock.indexOf('id="mfa-enroll-code"')
check('SEC16a.1 ô tick #mfa-enroll-saved (v-model="savedSecret", type="checkbox") trong khối bật, đứng TRƯỚC ô mã, nhãn mfa.savedSecret; savedSecret = ref(false)',
  /const savedSecret = ref\(false\)/.test(mfa) && box !== '' && /v-model="savedSecret"/.test(box) && /type="checkbox"/.test(box) && iBox > 0 && iCode > iBox &&
    /t\('mfa\.savedSecret'\)/.test(enrollBlock),
  enrollBlock ? `ô tick: ${box ? 'có' : 'chưa'} · vị trí tick ${iBox} / ô mã ${iCode}` : 'không cắt được khối bật')
const verifyBtn = (/<RetroButton\b[^>]*@click="onConfirm"[^>]*>/.exec(enrollBlock) ?? [''])[0]
const onConfirm = (/\nfunction onConfirm\(\): Promise<void> \{[\s\S]*?\n\}\n/.exec(mfa) ?? [''])[0]
check('SEC16a.2 nút Verify khóa khi chưa tick; onConfirm chốt !savedSecret.value TRƯỚC auth.confirmTotpEnroll',
  /:disabled="[^"]*!savedSecret[^"]*"/.test(verifyBtn) && /busy/.test(verifyBtn) && onConfirm.indexOf('!savedSecret.value') > 0 &&
    onConfirm.indexOf('!savedSecret.value') < onConfirm.indexOf('auth.confirmTotpEnroll('),
  `nút: ${verifyBtn.replace(/\s+/g, ' ').slice(0, 120) || '(không thấy)'} · onConfirm có chốt: ${onConfirm.includes('!savedSecret.value')}`)
const w = (/watch\(enroll,\s*\(\)\s*=>\s*\{[\s\S]*?\n\}\)/.exec(mfa) ?? [''])[0]
check('SEC16a.3 watch(enroll) đặt lại savedSecret.value = false và vẫn xóa dấu "đã chép"',
  /savedSecret\.value = false/.test(w) && /copied\.value = false/.test(w) && /clearTimeout\(copiedTimer\)/.test(w), w ? w.replace(/\s+/g, ' ') : 'không thấy watch(enroll)')
const missing = ['en', 'vi'].filter((lang) => !/'mfa\.savedSecret':\s*(['"`])[^\n]{20,}\1/.test(read('src', 'i18n', `${lang}.ts`)))
check('SEC16a.4 i18n mfa.savedSecret có ở en + vi', missing.length === 0, `thiếu: ${missing.join(', ')}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/SEC16a-mfa-secret-saved.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. SEC16a đúng spec.')
