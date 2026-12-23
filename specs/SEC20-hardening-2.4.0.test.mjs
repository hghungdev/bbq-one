/**
 * FAILING TEST — SEC20: vá trước khi phát hành 2.4.0 (SEC-20 cảnh báo tên trang, SEC-21 ghim thư viện mật mã + cooldown,
 * SEC-22 ghim host Supabase trong CSP lúc build, SEC-23 ẩn mật khẩu ngẫu nhiên + clipboard tự xóa).
 *
 * Chạy:   node specs/SEC20-hardening-2.4.0.test.mjs      (≈ 10 s — 3 lần Argon2id thật; cần Node ≥ 24.7)
 * GREEN sau khi áp specs/SEC20-hardening-2.4.0.spec.md.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import nodeCrypto from 'node:crypto'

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
const json = (...p) => {
  try {
    return JSON.parse(read(...p))
  } catch {
    return {}
  }
}
function load(rel, { mocks = {}, chrome = undefined } = {}) {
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
  new Function('require', 'module', 'exports', 'document', 'chrome', js)(req, mod, mod.exports, undefined, chrome)
  return mod.exports
}
const template = (src) => (/<template>([\s\S]*)<\/template>/.exec(src) ?? ['', ''])[1]
const script = (src) => src.slice(0, src.indexOf('<template>'))
const line = (s, key) => (new RegExp(`^\\s*'${key.replace(/\./g, '\\.')}':\\s*(['"\`])(.*)\\1`, 'm').exec(s) ?? ['', '', ''])[2]

console.log('A — SEC-21: thư viện mật mã')
const pkg = json('package.json')
const lock = json('package-lock.json')
check('SEC20.1 @noble/hashes ghim đúng "2.5.1" (không ^ / ~) trong package.json + lock (cả khai báo gốc lẫn bản cài)',
  pkg.dependencies?.['@noble/hashes'] === '2.5.1' && lock.packages?.['']?.dependencies?.['@noble/hashes'] === '2.5.1' &&
    lock.packages?.['node_modules/@noble/hashes']?.version === '2.5.1',
  `package.json ${pkg.dependencies?.['@noble/hashes']} · lock gốc ${lock.packages?.['']?.dependencies?.['@noble/hashes']} · cài ${lock.packages?.['node_modules/@noble/hashes']?.version}`)
const bot = read('.github', 'dependabot.yml')
const eco = (name) => (new RegExp(`- package-ecosystem: ${name}\\n([\\s\\S]*?)(?=\\n  - package-ecosystem:|$)`).exec(bot) ?? ['', ''])[1]
const cooldown = (block) => (/(?:^|\n) {4}cooldown:\n((?: {6,}.*(?:\n|$))+)/.exec(block) ?? ['', ''])[1]
check('SEC20.2 dependabot.yml: npm cooldown default-days 7 + semver-major-days 30; github-actions cooldown default-days 7; khóa cũ còn nguyên',
  /default-days:\s*7\b/.test(cooldown(eco('npm'))) && /semver-major-days:\s*30\b/.test(cooldown(eco('npm'))) &&
    /default-days:\s*7\b/.test(cooldown(eco('github-actions'))) && !/semver-/.test(cooldown(eco('github-actions'))) &&
    /interval: weekly/.test(eco('npm')) && /open-pull-requests-limit: 5/.test(eco('npm')) && /tiptap:/.test(eco('npm')) &&
    /build-tools:/.test(eco('npm')) && /interval: monthly/.test(eco('github-actions')),
  `npm: ${cooldown(eco('npm')).replace(/\s+/g, ' ')} · actions: ${cooldown(eco('github-actions')).replace(/\s+/g, ' ')}`)
let diffOk = false
let diffDetail = ''
try {
  const { argon2idAsync } = await import('@noble/hashes/argon2.js')
  diffOk = true
  for (const [pwLen, dkLen] of [[1, 32], [37, 64], [200, 64]]) {
    const message = nodeCrypto.randomBytes(pwLen)
    const nonce = nodeCrypto.randomBytes(32)
    const lib = Buffer.from(await argon2idAsync(new Uint8Array(message), new Uint8Array(nonce), { m: 65536, t: 3, p: 1, dkLen })).toString('hex')
    const native = nodeCrypto.argon2Sync('argon2id', { message, nonce, parallelism: 1, tagLength: dkLen, memory: 65536, passes: 3 }).toString('hex')
    if (lib !== native) {
      diffOk = false
      diffDetail = `mật khẩu ${pwLen} byte, ra ${dkLen} byte: ${lib.slice(0, 16)}… ≠ ${native.slice(0, 16)}…`
    }
  }
} catch (e) {
  diffDetail = e.message
}
check('SEC20.3 kiểm chéo ngẫu nhiên: Argon2id của @noble/hashes = Argon2id gốc của Node (3 đầu vào: 1 / 37 / 200 byte, ra 32 / 64 byte)', diffOk, diffDetail)

console.log('\nB — SEC-22: ghim host Supabase trong CSP lúc build')
let B = null
try {
  B = load('build/pinSupabaseCsp.ts')
} catch (e) {
  check('SEC20.4 build/pinSupabaseCsp.ts tồn tại, không import', false, e.message)
}
const REF = 'abcdefghijklmnopqrst'
const manifestSrc = json('public', 'manifest.json')
if (B) {
  const cases = [
    [`https://${REF}.supabase.co`, `https://${REF}.supabase.co`],
    [`  https://${REF.toUpperCase()}.supabase.co/  `, `https://${REF}.supabase.co`],
    [`https://${REF}.supabase.co/rest/v1?select=*`, `https://${REF}.supabase.co`],
    ['https://ab-12.supabase.co', 'https://ab-12.supabase.co'],
    ['https://YOUR_PROJECT_REF.supabase.co', null],
    [`http://${REF}.supabase.co`, null],
    [`https://${REF}.supabase.co:8443`, null],
    [`https://user:pw@${REF}.supabase.co`, null],
    ['https://a.b.supabase.co', null],
    [`https://${REF}.supabase.co.evil.example`, null],
    ['https://evil.example/?x=.supabase.co', null],
    ['https://-abc.supabase.co', null],
    ['https://supabase.co', null],
    ['not a url', null],
    ['', null],
    [undefined, null],
    [null, null],
  ]
  const bad = cases.filter(([input, want]) => B.supabaseCspSource(input) !== want).map(([input]) => `${input} → ${B.supabaseCspSource(input)}`)
  check('SEC20.4 supabaseCspSource: 17 ca — chỉ https + đúng một nhãn hợp lệ trước .supabase.co mới được ghim (mẫu .env.example có "_" → null)',
    bad.length === 0 && B.SUPABASE_CSP_WILDCARD === 'https://*.supabase.co', bad.join(' | '))
  const before = JSON.stringify(manifestSrc)
  const r = B.pinSupabaseCsp(manifestSrc, `https://${REF}.supabase.co`)
  const csp = r.manifest?.content_security_policy?.extension_pages ?? ''
  const srcCsp = manifestSrc.content_security_policy?.extension_pages ?? ''
  const none = B.pinSupabaseCsp(manifestSrc, 'https://YOUR_PROJECT_REF.supabase.co')
  const noCsp = B.pinSupabaseCsp({ name: 'x' }, `https://${REF}.supabase.co`)
  check('SEC20.5 pinSupabaseCsp: connect-src thành đúng host, phần còn lại của CSP + host_permissions + mọi khóa khác y nguyên; không sửa đối tượng vào; host không hợp lệ → giữ wildcard',
    r.pinned === true && r.source === `https://${REF}.supabase.co` && csp === srcCsp.split('https://*.supabase.co').join(`https://${REF}.supabase.co`) &&
      /connect-src 'self' https:\/\/abcdefghijklmnopqrst\.supabase\.co(;|$)/.test(csp) && !csp.includes('*.supabase.co') &&
      JSON.stringify(r.manifest.host_permissions) === JSON.stringify(['https://*.supabase.co/*']) &&
      JSON.stringify({ ...r.manifest, content_security_policy: 0 }) === JSON.stringify({ ...manifestSrc, content_security_policy: 0 }) &&
      JSON.stringify(manifestSrc) === before && r.manifest !== manifestSrc &&
      none.pinned === false && none.source === null && JSON.stringify(none.manifest) === before &&
      noCsp.pinned === false && JSON.stringify(noCsp.manifest) === '{"name":"x"}',
    `pinned ${r.pinned} · ${csp.match(/connect-src[^;]*/)?.[0]} · none ${none.pinned}`)
}
const vite = read('vite.config.ts')
check('SEC20.6 vite.config.ts: loadEnv + pinSupabaseCsp(manifest, env.VITE_SUPABASE_URL), crx nhận manifest ĐÃ ghim, in dòng [bbqone] CSP; tsconfig.node include; public/manifest.json còn wildcard',
  /loadEnv\(/.test(vite) && /from '\.\/build\/pinSupabaseCsp(?:\.ts)?'/.test(vite) && /pinSupabaseCsp\(\s*manifest\s*,[^)]*VITE_SUPABASE_URL/.test(vite) &&
    !/crx\(\{\s*manifest\s*\}\)/.test(vite) && /crx\(\{\s*manifest:\s*\w+/.test(vite) && /\[bbqone\] CSP connect-src/.test(vite) && /console\.warn\(/.test(vite) &&
    (json('tsconfig.node.json').include ?? []).includes('build/pinSupabaseCsp.ts') &&
    (manifestSrc.content_security_policy?.extension_pages ?? '').includes("connect-src 'self' https://*.supabase.co") &&
    JSON.stringify(manifestSrc.host_permissions) === JSON.stringify(['https://*.supabase.co/*']),
  'vite.config.ts / tsconfig.node.json chưa nối')

console.log('\nC — SEC-23: ẩn mật khẩu ngẫu nhiên + clipboard tự xóa')
const rnd = read('src', 'components', 'tools', 'RandomPasswordPanel.vue')
check('SEC20.7 RandomPasswordPanel: mật khẩu ẩn mặc định (showPassword = ref(false)), vẫn tạo sẵn khi mở',
  /const showPassword = ref\(false\)/.test(rnd) && /onMounted\(/.test(rnd) && /:type="showPassword \? 'text' : 'password'"/.test(rnd),
  (/const showPassword = ref\([^)]*\)/.exec(rnd) ?? ['chưa thấy'])[0])
let svcOk = false
let svcDetail = ''
try {
  const calls = { create: [], send: [] }
  const chromeMock = {
    alarms: { create: (...a) => { calls.create.push(a); return Promise.resolve() } },
    runtime: { sendMessage: (m) => { calls.send.push(m); return Promise.reject(new Error('Receiving end does not exist')) } },
  }
  const S = load('src/services/clipboardClear.service.ts', { chrome: chromeMock })
  await S.scheduleClipboardClear()
  await S.scheduleClipboardClear()
  let threw = false
  try {
    await S.requestClipboardClear()
  } catch {
    threw = true
  }
  svcOk = S.CLIPBOARD_CLEAR_ALARM === 'bbqone-clipboard-clear' && S.CLIPBOARD_CLEAR_DELAY_MINUTES === 1 && S.CLIPBOARD_CLEAR_MESSAGE === 'schedule-clipboard-clear' &&
    calls.create.length === 2 && calls.create.every(([name, info]) => name === 'bbqone-clipboard-clear' && info?.delayInMinutes === 1 && !('periodInMinutes' in info)) &&
    calls.send.length === 1 && JSON.stringify(calls.send[0]) === '{"type":"schedule-clipboard-clear"}' && threw === false &&
    S.isScheduleClipboardClearMessage({ type: 'schedule-clipboard-clear' }) === true && S.isScheduleClipboardClearMessage({ type: 'copy-to-os-clipboard' }) === false &&
    S.isScheduleClipboardClearMessage(null) === false && S.isScheduleClipboardClearMessage('schedule-clipboard-clear') === false
  svcDetail = JSON.stringify(calls)
} catch (e) {
  svcDetail = e.message
}
check('SEC20.8 clipboardClear.service (chạy thật, chrome giả): alarm "bbqone-clipboard-clear" 1 phút, tạo lại = đặt lại; message không mang nội dung; requestClipboardClear nuốt lỗi', svcOk, svcDetail)
const clip = read('src', 'utils', 'clipboard.ts')
const bg = read('src', 'background.ts')
const onMsg = (/chrome\.runtime\.onMessage\.addListener\([\s\S]*?\n\}\)\n/.exec(bg) ?? [''])[0]
const onAlarm = (/chrome\.alarms\.onAlarm\.addListener\([\s\S]*?\n\}\)\n/.exec(bg) ?? [''])[0]
const site = read('src', 'components', 'tools', 'SitePasswordPanel.vue')
const aes = read('src', 'components', 'tools', 'AesTool.vue')
const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
check('SEC20.9a clipboard.ts: copySecretToClipboard = copyTextToClipboard + (thành công) requestClipboardClear; background: nhánh message (trước "Unknown message type") + nhánh alarm ghi đè bằng một dấu cách',
  // SEC20b (đổi có chủ đích): phần ghi clipboard tách thành writeToClipboard.
  /export async function copySecretToClipboard\(text: string\): Promise<boolean>/.test(clip) && /(?:copyTextToClipboard|writeToClipboard)\(text\)/.test(clip) && /requestClipboardClear\(\)/.test(clip) &&
    /isScheduleClipboardClearMessage\(msg\)/.test(onMsg) && /scheduleClipboardClear\(\)/.test(onMsg) &&
    onMsg.indexOf('isScheduleClipboardClearMessage(msg)') < onMsg.indexOf('Unknown message type') &&
    /alarm\.name === CLIPBOARD_CLEAR_ALARM/.test(onAlarm) && /copyViaOffscreen\(' '\)/.test(onAlarm),
  'clipboard.ts / background.ts chưa nối')
check('SEC20.9b 3 panel chép bí mật bằng copySecretToClipboard (mật khẩu ngẫu nhiên, mật khẩu đã tạo, mật khẩu mã hóa + văn bản đã giải mã); chuỗi ĐÃ mã hóa vẫn copyTextToClipboard; có dòng crypto.clipboardClears',
  /copySecretToClipboard\(/.test(script(rnd)) && !/copyTextToClipboard\(/.test(script(rnd)) &&
    /copySecretToClipboard\(/.test(script(site)) && !/copyTextToClipboard\(/.test(script(site)) &&
    /copySecretToClipboard\(/.test(script(aes)) && /copyTextToClipboard\(/.test(script(aes)) &&
    [rnd, site, aes].every((s) => /crypto\.clipboardClears/.test(s)) &&
    /60/.test(line(en, 'crypto.clipboardClears')) && /60/.test(line(vi, 'crypto.clipboardClears')) && /clipboard/i.test(line(vi, 'crypto.clipboardClears')),
  `${line(en, 'crypto.clipboardClears')} | ${line(vi, 'crypto.clipboardClears')}`)

console.log('\nD — SEC-20: cảnh báo "chưa có tên trang"')
const siteTpl = template(site)
const warnAt = siteTpl.indexOf('id="sitepw-no-site"')
const warnTag = warnAt < 0 ? '' : siteTpl.slice(siteTpl.lastIndexOf('<', warnAt), siteTpl.indexOf('>', warnAt) + 1)
const addBtn = (/<button\b(?:(?!<\/button>)[\s\S])*?id="sitepw-add-site"[\s\S]*?<\/button>/.exec(siteTpl) ?? [''])[0]
check('SEC20.10 khối sitepw-no-site (role="note") hiện theo "chưa có tên trang" — KHÔNG phụ thuộc đã có kết quả; nút sitepw-add-site; chữ cảnh báo mới (en + vi) nhắc Ngẫu nhiên',
  /role="note"/.test(warnTag) && /v-if="[^"]*"/.test(warnTag) && !/output/.test((/v-if="([^"]*)"/.exec(warnTag) ?? ['', ''])[1]) &&
    siteTpl.indexOf('sitepw.noSiteHint') > warnAt && /type="button"/.test(addBtn) && /sitepw\.addSite/.test(addBtn) && /@click=/.test(addBtn) &&
    (siteTpl.match(/sitepw\.noSiteHint/g) ?? []).length === 1 &&
    /everywhere/i.test(line(en, 'sitepw.noSiteHint')) && /Random/.test(line(en, 'sitepw.noSiteHint')) &&
    /mọi nơi/i.test(line(vi, 'sitepw.noSiteHint')) && /Ngẫu nhiên/.test(line(vi, 'sitepw.noSiteHint')) &&
    line(en, 'sitepw.addSite') !== '' && line(vi, 'sitepw.addSite') !== '',
  `khối: ${warnTag.replace(/\s+/g, ' ').slice(0, 120)} · nút: ${addBtn.replace(/\s+/g, ' ').slice(0, 80)}`)

console.log('\nTài liệu + PoC')
const seed = json('specs', 'redteam', 'seed.json')
const deploy = read('docs', 'DEPLOY-2.4.0.md')
const security = read('SECURITY.md')
check('SEC20.11 seed PoC có bbqone_welcome_seen; DEPLOY kiểm dòng "CSP connect-src ghim"; SECURITY.md ghi ghim host lúc build + clipboard tự xóa "mù" + Clipboard History',
  seed.bbqone_welcome_seen === true && /CSP connect-src ghim/.test(deploy) && /pinSupabaseCsp|ghim.*host|host.*ghim/i.test(security) &&
    /60 giây/.test(security) && /Clipboard History|lịch sử clipboard/i.test(security) && /cooldown/.test(security),
  `seed ${seed.bbqone_welcome_seen} · deploy ${/CSP connect-src ghim/.test(deploy)}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/SEC20-hardening-2.4.0.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. SEC20 đúng spec.')
