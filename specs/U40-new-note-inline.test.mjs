/**
 * FAILING TEST — U40: tạo ghi chú ngay trong khung soạn, tên bắt buộc
 *
 * Chạy:   node specs/U40-new-note-inline.test.mjs
 * GREEN sau khi áp specs/U40-new-note-inline.spec.md. Hành vi thật trên Chromium: specs/e2e/u40.mjs.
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
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : ` — ${detail}`}`)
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
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  const req = (s) => {
    if (s in mocks) return mocks[s]
    throw new Error(`Unmocked import in ${path.basename(rel)}: ${s}`)
  }
  new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
  return mod.exports
}
const template = (s) => s.slice(s.indexOf('<template>'), s.lastIndexOf('</template>'))
const script = (s) => s.slice(s.indexOf('<script'), s.indexOf('</script>'))
const en = read('src', 'i18n', 'en.ts')
const vi = read('src', 'i18n', 'vi.ts')
const has = (k) => en.includes(`'${k}':`) && vi.includes(`'${k}':`)
const gone = (k) => !en.includes(`'${k}':`) && !vi.includes(`'${k}':`)

console.log('U40 — stores/notes.ts (CODE THẬT)')
const KEY = { kid: 'k' }
function makeStore({ online = true, secure = false, serviceDelay = null, signedIn = false } = {}) {
  const calls = []
  let n = 0
  const row = (o) => ({ id: `r${++n}`, user_id: 'u', created_at: 't', updated_at: 't', synced_at: 't', ...o })
  const vue = require('vue')
  const pinia = require('pinia')
  pinia.setActivePinia(pinia.createPinia())
  const enc = async (v) => `enc(${v})`
  const store = load('src/stores/notes.ts', {
    pinia, vue,
    '@/constants/storage': load('src/constants/storage.ts'),
    '@/services/noteBodies.service': { noteBodiesService: { create: async (note_id, o) => { calls.push(['body', o.content]); return row({ note_id, ...o }) }, update: async (id, p) => { calls.push(['updateBody', id, p.content]); return p } } },
    '@/services/notes.service': { notesService: { create: async (o) => { calls.push(['note', o.title]); if (serviceDelay) await serviceDelay; return row(o) }, update: async (id, p) => ({ ...p }) } },
    '@/services/localFirst/localNotes.service': { localNotesService: {}, localNoteBodiesService: {} },
    '@/stores/folders': { useFoldersStore: () => ({ folders: [{ id: 'F', is_secure: secure }], alignActiveFolderToNoteFolder: () => {}, isSecureFolder: () => secure }) },
    '@/stores/secureFolder': { useSecureFolderStore: () => ({ getKey: () => (secure ? KEY : null), decryptLoadedSecureRows: async () => {} }) },
    '@/stores/accountCrypto': { useAccountCryptoStore: () => ({ fetched: true, isEnabled: () => false, getContentKey: () => null, getDekId: () => '', markActivity: () => {}, decryptLoadedAccountRows: async () => {} }) },
    '@/stores/auth': { useAuthStore: () => ({ isAuthenticated: signedIn }) },
    '@/utils/secureCrypto': { encryptField: enc, encryptFieldV2: enc, decryptField: async (v) => v.replace(/^enc\((.*)\)$/, '$1'), isEncryptedEnvelope: (v) => /^enc\(/.test(v) },
    '@/utils/withTimeout': { withTimeout: (p) => p },
    '@/utils/networkErrors': { isNetworkError: () => false },
    '@/utils/syncConflict': { isSyncConflictError: () => false, nextLocalUpdatedAt: () => 't2' },
    '@/services/autoSync.service': { scheduleAutoSync: () => {} },
    '@/services/networkReachability.service': { isOnline: () => online },
    '@/services/sync.service': { isRowDirty: () => false, mergeFreshWithDirtyLocal: (f) => f, mergeSnapshotWithStored: (s) => s },
    '@/stores/undoToast': { useUndoToastStore: () => ({}) },
    '@/stores/uiLang': { useLangStore: () => ({ t: (k) => k }) },
    '@/utils/cacheWrite': { safeCacheWrite: async () => {} },
    '@/utils/secureCache': { sealSecureRowsForCache: async (x) => ({ notes: x.notes, bodies: x.bodies, dropped: 0 }) },
    '@/utils/noteBodyIndex': load('src/utils/noteBodyIndex.ts'),
    '@/utils/noteSearch': { filterNotesByText: () => [] },
    '@/utils/rowsEqual': load('src/utils/rowsEqual.ts'),
  }).useNotesStore()
  return { store, calls }
}
globalThis.chrome = { storage: { local: { get: async () => ({}), set: async () => {} } } }
try {
  const { store: s, calls } = makeStore()
  await s.createNote('F', 'Cũ')
  s.startNewNote?.('F')
  const began = { newNote: s.newNote?.folderId, note: s.activeNoteId, body: s.activeBodyId, notes: s.notes.length, calls: calls.length }
  const first = s.newNote
  s.startNewNote?.('F')
  check('U40.1 startNewNote: chỉ mở dòng tên — KHÔNG tạo gì; bỏ chọn ghi chú đang mở; mỗi lần bấm là một lượt mới', began.newNote === 'F' && began.note === null && began.body === null && began.notes === 1 && began.calls === 2 && s.newNote !== first, JSON.stringify(began))
  s.selectNote(s.notes[0].id)
  check('U40.2 chọn ghi chú khác → hết chế độ nhập tên', s.newNote === null && s.activeNoteId === s.notes[0].id, String(s.newNote))
  s.startNewNote?.('F')
  let seen = null
  const made = await s.createNote('F', '  Có tên  ', (n, b) => { seen = [n.title, b.note_id === n.id, s.activeNoteId]; return true })
  check('U40.3 createNote(select → true): chọn ghi chú mới + tắt chế độ nhập tên; select chạy trước khi đổi lựa chọn', s.activeNoteId === made.id && s.newNote === null && JSON.stringify(seen) === JSON.stringify(['Có tên', true, null]), JSON.stringify(seen))
  // Rời đi khi đang tạo
  let go
  const slow = makeStore({ serviceDelay: new Promise((r) => { go = r }) })
  slow.store.startNewNote?.('F')
  const p = slow.store.createNote('F', 'Chậm', () => false)
  slow.store.selectNote(null)
  slow.store.setDirty(true)
  go()
  await p
  check('U40.4 createNote(select → false): ghi chú vẫn được tạo nhưng không giật người dùng về, không xóa dấu "chưa lưu" của ghi chú đang mở', slow.store.notes.length === 1 && slow.store.activeNoteId === null && slow.store.isDirty === true, JSON.stringify([slow.store.activeNoteId, slow.store.isDirty]))
  const sec = makeStore({ secure: true })
  const sn = await sec.store.createNote('F', 'Tên bí mật')
  check('U40.5 thư mục bảo mật: tên gõ lúc tạo được mã hóa và lưu (trước đây lưu chuỗi rỗng → mất tên)', sn.title === 'Tên bí mật' && sec.calls[0][1] === 'enc(Tên bí mật)', JSON.stringify([sn.title, sec.calls[0]]))
} catch (e) {
  check('U40.1 store chạy thật', false, e.message)
}

console.log('\nU40 — khung soạn + danh sách')
const ed = read('src', 'components', 'notes', 'NoteEditor.vue')
const js = script(ed)
const tpl = template(ed)
const input = (/<input\s+ref="titleRef"[\s\S]*?\/>/.exec(tpl) ?? [''])[0]
const fn = (name) => (new RegExp(`function ${name}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(js) ?? ['', ''])[1]
check('U40.6 dòng tên trong khung soạn: aria-required, aria-invalid, có tên; lỗi có role="alert"', /aria-required="true"/.test(input) && /:aria-invalid="titleError !== ''"/.test(input) && /:aria-label="t\('notes\.title'\)"/.test(input) && /v-if="titleError"[^>]*role="alert"/.test(tpl), input ? 'thiếu một phần' : 'chưa có')
check('U40.7 tên bắt buộc: Enter khi trống → báo + ở lại; chưa có tên thì không tạo; ô nội dung khóa tới khi có tên',
  /requireTitle\(\)\s*return/.test(fn('onTitleKeydown')) && /if \(d\.started \|\| title === ''\) return/.test(fn('createFrom')) && /contentLocked = computed\(\(\) => notesStore\.newNote !== null && titleBlank\.value\)/.test(js) && /@mousedown="onContentMousedown"/.test(tpl) && /title === '' \|\| title === note\.title\) return/.test(fn('commitTitle')), 'thiếu nhánh')
const watchBody = (/\(\) => notesStore\.activeBodyId,\s*async \(newId, oldId\) => \{([\s\S]*?)\n {2}\},/.exec(js) ?? ['', ''])[1]
check('U40.8 không mất chữ: ghi chú vừa tạo giữ chữ đã gõ (return trước applyBody); nội dung cũ đã cất thì không lưu đè bằng khung trống',
  watchBody.indexOf('newId === adoptedBodyId') > 0 && watchBody.indexOf('newId === adoptedBodyId') < watchBody.indexOf('applyBody(ed, body)') && /oldId && !stashed && ed && notesStore\.isDirty/.test(watchBody) && /createFrom\(draft\)/.test(fn('flushSave')) && /commitTitle\(\)/.test(fn('flushSave')) && /flushSave\(\)/.test(fn('onPopupHideFlush')), 'watch activeBodyId chưa đủ')
check('U40.9 focus ô nội dung ngay trong phím Enter (không qua commands.focus chờ khung hình → chữ lọt lại ô tên)', /ed\.view\.dom\.focus\(\)/.test(fn('focusContent')) && !/commands\.focus\(/.test(js), 'còn commands.focus')
const list = read('src', 'components', 'layout', 'NoteList.vue')
const app = read('src', 'pages', 'App.vue')
check('U40.10 không còn hộp "Ghi chú mới": ＋ và nút đầu tiên gọi startNewNote; Ctrl+N chỉ ở tab Ghi chú, không khi đang mở hộp thoại',
  !/QuickCreateModal/.test(list + app) && !fs.existsSync(path.join(ROOT, 'src', 'components', 'ui', 'QuickCreateModal.vue')) && (template(list).match(/="startNewNote"/g) ?? []).length === 2 && /activeTab\.value !== 'notes' \|\| isSearchActive\.value \|\| isDialogOpen\(\)/.test(app), 'còn hộp / chưa chặn Ctrl+N')
check('U40.11 đổi tên trong danh sách thành rỗng → giữ tên cũ', /raw !== '' && raw !== prev/.test(read('src', 'components', 'notes', 'NoteItem.vue')), 'còn lưu tên rỗng')
check('U40.12 i18n: notes.title, notes.titleRequired, editor.contentPlaceholder; gỡ khóa của hộp cũ', ['notes.title', 'notes.titleRequired', 'editor.contentPlaceholder'].every(has) && ['notes.modal.createNoteTitle', 'notes.modal.createNoteField', 'notes.modal.createNotePlaceholder', 'editor.bodyLabel'].every(gone), 'i18n chưa khớp')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/U40-new-note-inline.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. U40 đúng spec.')
