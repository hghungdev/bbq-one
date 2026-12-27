/**
 * FAILING TEST — X2: màn hình chào lần đầu + trạng thái trống có nút hành động.
 *
 * Chạy:   node specs/X2-welcome-empty-states.test.mjs
 * GREEN sau khi áp specs/X2-welcome-empty-states.spec.md (làm sau A1, X1).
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
function load(rel) {
  const src = read(...rel.split('/'))
  if (!src) throw new Error(`chưa có ${rel}`)
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  const req = (s) => {
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  new Function('require', 'module', 'exports', 'document', 'chrome', js)(req, mod, mod.exports, undefined, undefined)
  return mod.exports
}
const template = (src) => (/<template>([\s\S]*)<\/template>/.exec(src) ?? ['', ''])[1]

console.log('T1 — khi nào hiện màn chào (code thật)')
let W = null
try {
  W = load('src/utils/welcome.ts')
} catch (e) {
  check('X2.1 src/utils/welcome.ts tồn tại, không import', false, e.message)
}
if (W) {
  const fresh = { seen: false, signedIn: false, folderCount: 0, noteCount: 0, eventCount: 0 }
  const cases = [
    [fresh, true],
    [{ ...fresh, seen: true }, false],
    [{ ...fresh, signedIn: true }, false],
    [{ ...fresh, folderCount: 1 }, false],
    [{ ...fresh, noteCount: 3 }, false],
    [{ ...fresh, eventCount: 1 }, false],
    [{ seen: true, signedIn: true, folderCount: 2, noteCount: 9, eventCount: 4 }, false],
  ]
  const got = cases.map(([s]) => W.shouldShowWelcome(s))
  check('X2.1 shouldShowWelcome: chỉ true khi chưa xem + chưa đăng nhập + chưa có thư mục / ghi chú / sự kiện nào',
    got.every((g, i) => g === cases[i][1]), JSON.stringify(got))
}
let K = null
try {
  K = load('src/constants/storage.ts')
} catch (e) {
  K = { __error: e.message }
}
check('X2.2 constants/storage.ts: BBQ_WELCOME_SEEN_KEY = "bbqone_welcome_seen"',
  K.BBQ_WELCOME_SEEN_KEY === 'bbqone_welcome_seen', K.__error ?? String(K.BBQ_WELCOME_SEEN_KEY))

console.log('\nT2 — nối dây màn chào (tĩnh)')
const app = read('src', 'pages', 'App.vue')
const maybe = (/async function maybeShowWelcome\(\): Promise<void> \{[\s\S]*?\n  \}\n/.exec(app) ?? [''])[0]
const onClose = (/async function onWelcomeClose\(\): Promise<void> \{[\s\S]*?\n  \}\n/.exec(app) ?? [''])[0]
const SET_SEEN = /chrome\.storage\.local\.set\(\{ \[BBQ_WELCOME_SEEN_KEY\]: true \}\)/
check('X2.3 App.vue: maybeShowWelcome đọc khóa + hỏi shouldShowWelcome (đăng nhập, số thư mục / ghi chú / sự kiện); không đủ điều kiện → ghi "đã xem", không hiện; đóng → ghi khóa',
  /chrome\.storage\.local\.get\(BBQ_WELCOME_SEEN_KEY\)/.test(maybe) && /shouldShowWelcome\(\{/.test(maybe) &&
    /signedIn: !isAnonymous\.value/.test(maybe) && /folderCount: folders\.folders\.length/.test(maybe) &&
    /noteCount: notes\.notes\.length/.test(maybe) && /eventCount: calendarEvents\.events\.length/.test(maybe) &&
    /showWelcome\.value = true/.test(maybe) && SET_SEEN.test(maybe) &&
    /showWelcome\.value = false/.test(onClose) && SET_SEEN.test(onClose) &&
    /<WelcomeCard v-if="showWelcome" @close="onWelcomeClose" \/>/.test(app) &&
    /dataReady\.value = true[\s\S]{0,400}maybeShowWelcome\(\)/.test(app),
  'App.vue chưa nối màn chào')
check('X2.3b App.vue: mở qua thanh địa chỉ / ?restore= (route có query) → lần đó không hiện màn chào',
  /Object\.keys\(route\.query\)\.length/.test(app) && /maybeShowWelcome/.test(app), 'chưa kiểm route.query')
const card = read('src', 'components', 'ui', 'WelcomeCard.vue')
const cardTpl = template(card)
check('X2.4 WelcomeCard.vue: role="dialog" aria-modal + aria-labelledby; Esc và ✕ đóng; bấm nền KHÔNG đóng (U31); 5 mẹo v-for; phím tắt lấy từ DEFAULT_GLOBAL_SHORTCUT; không chữ cứng',
  /role="dialog"/.test(cardTpl) && /aria-modal="true"/.test(cardTpl) && /aria-labelledby=/.test(cardTpl) &&
    /@mousedown\.self\.prevent/.test(cardTpl) && !/@click\.self/.test(cardTpl) && /'Escape'/.test(card) && /emit\('close'\)/.test(card) &&
    /v-for="[^"]* in [A-Za-z_]+"/.test(cardTpl) &&
    ['welcome.tip.local', 'welcome.tip.sections', 'welcome.tip.omnibox', 'welcome.tip.shortcut', 'welcome.tip.backup', 'welcome.title', 'welcome.start']
      .every((k) => card.includes(`'${k}'`)) &&
    /DEFAULT_GLOBAL_SHORTCUT/.test(card) && !/Alt\+Shift\+O/.test(card) && !/chrome\.storage/.test(card),
  'WelcomeCard.vue chưa đủ')

console.log('\nT3 — trạng thái trống (tĩnh)')
const es = read('src', 'components', 'ui', 'EmptyState.vue')
check('X2.5 EmptyState.vue: props title / hint / icon / actionLabel / actionDisabled / compact; nút type="button" chỉ khi có actionLabel, phát "action"',
  /title: string/.test(es) && /hint\?: string/.test(es) && /icon\?: AppIconName/.test(es) && /actionLabel\?: string/.test(es) &&
    /actionDisabled\?: boolean/.test(es) && /compact\?: boolean/.test(es) && /action: \[\]/.test(es) &&
    /<button[^>]*v-if="actionLabel"[^>]*>|<button[\s\S]{0,200}v-if="actionLabel"/.test(template(es)) && /type="button"/.test(template(es)) &&
    /emit\('action'\)/.test(es),
  'EmptyState.vue chưa đủ')
const sidebar = template(read('src', 'components', 'layout', 'Sidebar.vue'))
const list = template(read('src', 'components', 'layout', 'NoteList.vue'))
const editor = template(read('src', 'components', 'notes', 'NoteEditor.vue'))
const bmSrc = read('src', 'components', 'bookmarks', 'BookmarkTab.vue')
const bm = template(bmSrc)
const tag = (tpl, key) => (tpl.match(/<EmptyState\b[\s\S]*?\/>/g) ?? []).find((t) => t.includes(key)) ?? ''
const sbTag = tag(sidebar, 'sidebar.noFolders')
check('X2.6a Sidebar: 0 thư mục → EmptyState có gợi ý + nút "tạo thư mục đầu tiên" gọi startNewFolder (U42: nhập tại chỗ)',
  /v-if="folders\.folders\.length === 0 && !creatingFolder"/.test(sbTag) && /sidebar\.emptyHint/.test(sbTag) && /sidebar\.createFirst/.test(sbTag) &&
    /@action="startNewFolder"/.test(sbTag) && /compact/.test(sbTag),
  sbTag.replace(/\s+/g, ' ').slice(0, 200) || 'chưa có')
const emptyTag = tag(list, "'notes.noNotes'")
const searchTag = tag(list, 'notes.noSearchResults')
check('X2.6b NoteList: thư mục trống → nút "tạo ghi chú đầu tiên" gọi startNewNote (U40); đang tìm 0 kết quả → câu riêng có chữ đang tìm; dòng thư mục khóa còn',
  /notes\.emptyHint/.test(emptyTag) && /notes\.createFirst/.test(emptyTag) && /@action="startNewNote"/.test(emptyTag) &&
    /notes\.searchQuery\.trim\(\)/.test(searchTag) && /q:\s*notes\.searchQuery\.trim\(\)/.test(searchTag) && !/@action/.test(searchTag) &&
    list.indexOf('notes.noSearchResults') < list.indexOf("'notes.noNotes'") && /t\('notes\.folderLocked'\)/.test(list) &&
    /notes\.createFolderFirst/.test(list) && /notes\.selectFolderFirst/.test(list),
  `${emptyTag.replace(/\s+/g, ' ').slice(0, 120)} | ${searchTag.replace(/\s+/g, ' ').slice(0, 120)}`)
const edTag = tag(editor, 'editor.noNoteSelected')
check('X2.6c NoteEditor: chưa chọn ghi chú → EmptyState có mẹo thanh địa chỉ (editor.emptyHint)',
  /editor\.emptyHint/.test(edTag), edTag.replace(/\s+/g, ' ').slice(0, 160) || 'chưa có')
const bmTag = tag(bm, 'bookmark.noneYet')
const cloudBtn = (/<(?:button|IconButton)\b(?:(?!<\/(?:button|IconButton)>)[\s\S])*?<AppIcon name="upload-cloud"/.exec(bm) ?? [''])[0]
const cloudHandler = (/@click="([^"]+)"/.exec(cloudBtn) ?? ['', ''])[1]
const bmHandler = (/@action="([^"]+)"/.exec(bmTag) ?? ['', ''])[1]
check('X2.6d BookmarkTab: chưa có bản sao lưu → EmptyState có nút "Sao lưu ngay" gọi ĐÚNG handler của nút ☁↑',
  /bookmark\.emptyHint/.test(bmTag) && /bookmark\.backupNow/.test(bmTag) && cloudHandler !== '' && bmHandler === cloudHandler,
  `☁↑ "${cloudHandler}" · ô trống "${bmHandler}"`)

console.log('\nT4 — i18n + icon')
const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const line = (src, key) => (new RegExp(`^\\s*'${key.replace(/\./g, '\\.')}':\\s*(['"\`])(.*)\\1`, 'm').exec(src) ?? ['', '', ''])[2]
const KEYS = [
  'sidebar.emptyHint', 'sidebar.createFirst', 'notes.emptyHint', 'notes.createFirst', 'notes.noSearchResults', 'editor.emptyHint',
  'bookmark.emptyHint', 'welcome.title', 'welcome.start', 'welcome.tip.local', 'welcome.tip.sections', 'welcome.tip.omnibox',
  'welcome.tip.shortcut', 'welcome.tip.backup',
]
const missing = KEYS.filter((k) => !line(en, k) || !line(vi, k))
check('X2.7 i18n: đủ khóa ở en + vi; noSearchResults có {q}; mẹo phím tắt có {shortcut}; mẹo mục nhắc mục Mật khẩu & mã hóa; icon "folder" có trong icons.ts',
  missing.length === 0 && [en, vi].every((s) => line(s, 'notes.noSearchResults').includes('{q}') &&
    line(s, 'welcome.tip.shortcut').includes('{shortcut}') && /(password|mật khẩu)/i.test(line(s, 'welcome.tip.sections')) && /bbq/.test(line(s, 'welcome.tip.omnibox'))) &&
    /^\s*folder: \[/m.test(read('src', 'components', 'ui', 'icons.ts')),
  `thiếu: ${missing.join(', ') || '—'}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/X2-welcome-empty-states.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. X2 đúng spec.')
