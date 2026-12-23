/**
 * FAILING TEST — Y1: lỗi nhỏ + dọn tài liệu trước 2.5.0 (B-1 màn chào, B-5 lỗi độ dài thoáng hiện, dấu "đã chép",
 * Test instructions ≤ 500 ký tự, DESIGN.md, .gitattributes).
 *
 * Chạy:   node specs/Y1-small-fixes.test.mjs
 * GREEN sau khi áp specs/Y1-small-fixes.spec.md.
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
const transpile = (src) =>
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
function load(rel, mocks = {}) {
  const src = read(...rel.split('/'))
  if (!src) throw new Error(`chưa có ${rel}`)
  const mod = { exports: {} }
  const req = (s) => {
    if (s in mocks) return mocks[s]
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  new Function('require', 'module', 'exports', transpile(src))(req, mod, mod.exports)
  return mod.exports
}

// ── A. B-1 màn chào ────────────────────────────────────────────────────────────────────────────────────────────────
console.log('Y1 — B-1 màn chào đếm cả kho máy')
let W = null
try {
  W = load('src/utils/welcome.ts')
} catch (e) {
  check('Y1.1 src/utils/welcome.ts nạp được, không import', false, e.message)
}
if (W) {
  const fn = W.storedRowCount
  const got = typeof fn === 'function' ? [fn([]), fn([{ id: 1 }]), fn([1, 2, 3]), fn(undefined), fn(null), fn({ length: 5 }), fn('abc'), fn(7)] : null
  check('Y1.1 storedRowCount: mảng → độ dài; undefined / null / object / chuỗi / số → 0',
    !!got && JSON.stringify(got) === JSON.stringify([0, 1, 3, 0, 0, 0, 0, 0]), got ? JSON.stringify(got) : 'chưa có storedRowCount')
}

const app = read('src', 'pages', 'App.vue')
const maybeSrc = (/async function maybeShowWelcome\(\): Promise<void> \{[\s\S]*?\n  \}\n/.exec(app) ?? [''])[0]
const SEEN = 'bbqone_welcome_seen'
const KEYS = { notes: 'bbqone_local_notes', noteBodies: 'bbqone_local_note_bodies', folders: 'bbqone_local_folders', bookmarks: 'bbqone_local_bookmarks', calendarEvents: 'bbqone_local_calendar_events', metadata: 'bbqone_local_metadata' }
/** Chạy THẬT thân hàm maybeShowWelcome với kho giả. Trả { shown, seenWritten, gets }. */
async function runMaybe({ storage = {}, signedIn = false, ram = { folders: 0, notes: 0, events: 0 } }) {
  const store = { ...storage }
  const gets = []
  const chrome = {
    storage: {
      local: {
        async get(keys) {
          gets.push(keys)
          const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys ?? store)
          return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, store[k]]))
        },
        async set(obj) {
          Object.assign(store, obj)
        },
      },
    },
  }
  const showWelcome = { value: false }
  const js = transpile(`${maybeSrc}\nmodule.exports = maybeShowWelcome`)
  const mod = { exports: null }
  new Function('module', 'chrome', 'BBQ_WELCOME_SEEN_KEY', 'LOCAL_STORAGE_KEYS', 'shouldShowWelcome', 'storedRowCount', 'isAnonymous', 'folders', 'notes', 'calendarEvents', 'showWelcome', js)(
    mod, chrome, SEEN, KEYS, W.shouldShowWelcome, W.storedRowCount, { value: !signedIn },
    { folders: Array(ram.folders).fill({}) }, { notes: Array(ram.notes).fill({}) }, { events: Array(ram.events).fill({}) }, showWelcome,
  )
  await mod.exports()
  return { shown: showWelcome.value, seenWritten: store[SEEN] === true, gets }
}
if (W && maybeSrc) {
  try {
    const a = await runMaybe({})
    const b = await runMaybe({ storage: { [KEYS.notes]: [{ id: 'n1' }] } })
    const c = await runMaybe({ storage: { [KEYS.calendarEvents]: [{ id: 'e1' }, { id: 'e2' }] } })
    const d = await runMaybe({ storage: { [KEYS.folders]: [{ id: 'f1' }] } })
    const e = await runMaybe({ storage: { [SEEN]: true } })
    const f = await runMaybe({ signedIn: true })
    const g = await runMaybe({ ram: { folders: 0, notes: 2, events: 0 } })
    const h = await runMaybe({ storage: { [KEYS.notes]: 'hỏng', [KEYS.folders]: null } })
    const flat = (x) => `${x.shown ? 'hiện' : 'ẩn'}/${x.seenWritten ? 'cờ' : 'chưa'}`
    check('Y1.2 maybeShowWelcome chạy thật: rỗng → hiện; kho máy có ghi chú / sự kiện / thư mục (RAM rỗng) → KHÔNG hiện; đã có cờ → không đọc thêm; đăng nhập / RAM có dữ liệu → không hiện; giá trị hỏng coi như rỗng; luôn ghi cờ',
      a.shown && a.seenWritten && !b.shown && b.seenWritten && !c.shown && c.seenWritten && !d.shown && d.seenWritten &&
        !e.shown && e.gets.length === 1 && !f.shown && f.seenWritten && !g.shown && g.seenWritten && h.shown && h.seenWritten,
      `rỗng ${flat(a)} · kho notes ${flat(b)} · kho events ${flat(c)} · kho folders ${flat(d)} · đã xem ${flat(e)} (${e.gets.length} lần đọc) · đăng nhập ${flat(f)} · RAM ${flat(g)} · hỏng ${flat(h)}`)
  } catch (err) {
    check('Y1.2 maybeShowWelcome chạy thật với kho giả', false, err.message)
  }
} else {
  check('Y1.2 maybeShowWelcome chạy thật với kho giả', false, 'không cắt được maybeShowWelcome / thiếu welcome.ts')
}

// ── B. B-5 ─────────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\nY1 — B-5 lỗi độ dài chờ 300 ms')
const rand = read('src', 'components', 'tools', 'RandomPasswordPanel.vue')
const gen = (/\nfunction generate\(\): void \{[\s\S]*?\n\}\n/.exec(rand) ?? [''])[0]
const unmount = (/onBeforeUnmount\(\(\) => \{[\s\S]*?\n\}\)/.exec(rand) ?? [''])[0]
const badBranch = (/if \(code === 'badLength'\) \{[\s\S]*?\n {4}\}/.exec(gen) ?? [''])[0]
check('Y1.3 RandomPasswordPanel: BAD_LENGTH_DELAY_MS = 300; generate() hủy badLengthTimer ở đầu; nhánh badLength hẹn giờ rồi return, chưa xóa mật khẩu ngay; onBeforeUnmount hủy timer',
  /const BAD_LENGTH_DELAY_MS = 300\b/.test(rand) && /clearTimeout\(badLengthTimer\)/.test(gen.slice(0, gen.indexOf('try {'))) &&
    /badLengthTimer = setTimeout\(/.test(badBranch) && /\}, BAD_LENGTH_DELAY_MS\)/.test(badBranch) && /\n\s+return\n/.test(badBranch) &&
    /if \(unmounted\) return/.test(badBranch) && /error\.value = 'badLength'/.test(badBranch) &&
    gen.indexOf("if (code === 'badLength')") > 0 && gen.indexOf("if (code === 'badLength')") < gen.lastIndexOf("password.value = ''") &&
    /clearTimeout\(badLengthTimer\)/.test(unmount),
  gen ? `nhánh badLength: ${badBranch ? 'có' : 'chưa'} · hằng số: ${/BAD_LENGTH_DELAY_MS/.test(rand)}` : 'không cắt được generate()')

// ── C. dấu "đã chép" ───────────────────────────────────────────────────────────────────────────────────────────────
console.log('\nY1 — dấu "đã chép"')
const aes = read('src', 'components', 'tools', 'AesTool.vue')
const clearAll = (/\nfunction clearAll\(\): void \{[\s\S]*?\n\}\n/.exec(aes) ?? [''])[0]
check('Y1.4 AesTool.clearAll(): hủy copiedTimer + copied.value = null (dấu ✓ mật khẩu không còn sau khi Xóa)',
  /clearTimeout\(copiedTimer\)/.test(clearAll) && /copied\.value = null/.test(clearAll) && /password\.value = ''/.test(clearAll),
  clearAll ? 'clearAll chưa xóa dấu đã chép' : 'không cắt được clearAll()')
const mfa = read('src', 'components', 'account', 'MfaSettingsSection.vue')
const mfaImport = (/import\s*\{([^}]*)\}\s*from\s*'vue'/.exec(mfa) ?? ['', ''])[1]
const mfaWatch = (/watch\(enroll,\s*\(\)\s*=>\s*\{[\s\S]*?\n\}\)/.exec(mfa) ?? [''])[0]
check('Y1.5 MfaSettingsSection: watch(enroll) hủy copiedTimer + copied.value = false; import watch',
  /\bwatch\b/.test(mfaImport) && /clearTimeout\(copiedTimer\)/.test(mfaWatch) && /copied\.value = false/.test(mfaWatch),
  `import vue: {${mfaImport.trim()}} · watch(enroll): ${mfaWatch ? 'có' : 'chưa'}`)

// ── D. tài liệu ────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('\nY1 — tài liệu')
const deploy = read('docs', 'DEPLOY-2.4.0.md').replace(/\r\n/g, '\n')
const sec55 = (/\n### 5\.5\.[^\n]*\n([\s\S]*?)(?=\n### 5\.6\.)/.exec(deploy) ?? ['', ''])[1]
const instr = (/```text\n([\s\S]*?)\n```/.exec(sec55) ?? ['', ''])[1]
check('Y1.6 DEPLOY-2.4.0 mục 5.5: Test instructions ≤ 500 ký tự, còn nhắc Alt+Shift+O + "Passwords & encryption" + 60 s; có dòng nhắc giới hạn 500',
  instr.length > 100 && instr.length <= 500 && instr.includes('Alt+Shift+O') && instr.includes('Passwords & encryption') && /60 s/.test(instr) &&
    /500 ký tự/.test(sec55.replace(instr, '')),
  `${instr.length} ký tự`)
const design = read('DESIGN.md')
const staleDesign = ['720', 'BookmarkPinModal', 'bookmark PIN', 'UTC offset, bookmark'].filter((s) => design.includes(s))
check('Y1.7 DESIGN.md: không còn 720 / BookmarkPinModal / "bookmark PIN"; ghi popup 800 px',
  design !== '' && staleDesign.length === 0 && /800\s?(×|x)\s?600/.test(design) && /width: 800px \(--popup-width\)/.test(design),
  staleDesign.join(' | ') || 'thiếu "800×600" / "width: 800px (--popup-width)"')
const attrs = read('.gitattributes').replace(/\r\n/g, '\n')
check('Y1.8 .gitattributes: "* text=auto eol=lf"', /(^|\n)\* text=auto eol=lf(\n|$)/.test(attrs), attrs ? attrs.trim() : 'chưa có file')
const profile = read('specs', 'REDTEAM-PROFILE.md')
check('Y1.9 REDTEAM-PROFILE: nâng phiên bản = sửa public/manifest.json rồi npm run sync-version (không phải package.json →)',
  /`public\/manifest\.json` → `npm run sync-version`/.test(profile) && !/\(`package\.json` → `npm run sync-version`\)/.test(profile),
  'còn ghi ngược chiều')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/Y1-small-fixes.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. Y1 đúng spec.')
