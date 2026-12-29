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
import { realModule } from './real-module.mjs'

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
    const real = realModule(s, req)
    if (real) return real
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
function makeStore({ bodyFails = false, online = true, secure = false, serviceDelay = null, signedIn = false } = {}) {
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
    '@/services/noteBodies.service': { noteBodiesService: { create: async (note_id, o) => { calls.push(['body', o.content]); if (bodyFails) throw new Error('từ chối'); return row({ note_id, ...o }) }, update: async (id, p) => { calls.push(['updateBody', id, p]); return p } } },
    '@/services/notes.service': { notesService: { create: async (o) => { calls.push(['note', o.title]); if (serviceDelay) await serviceDelay; return row(o) }, update: async (id, p) => { calls.push(['updateNote', id, p]); return { ...p } }, delete: async (id) => { calls.push(['delete', id]) } } },
    '@/services/localFirst/localNotes.service': { localNotesService: {}, localNoteBodiesService: {} },
    '@/stores/folders': { useFoldersStore: () => ({ folders: [{ id: 'F', is_secure: secure }], alignActiveFolderToNoteFolder: () => {}, isSecureFolder: () => secure }) },
    '@/stores/secureFolder': { useSecureFolderStore: () => ({ getKey: () => (secure ? KEY : null), decryptLoadedSecureRows: async () => {}, followUndecided: async () => {}, isUndecided: () => false }) },
    '@/stores/accountCrypto': { useAccountCryptoStore: () => ({ fetched: true, isEnabled: () => false, getContentKey: () => null, getDekId: () => '', markActivity: () => {}, decryptLoadedAccountRows: async () => {} }) },
    '@/stores/auth': { useAuthStore: () => ({ isAuthenticated: signedIn }) },
    '@/utils/secureCrypto': { encryptField: enc, encryptFieldV2: enc, decryptField: async (v) => v.replace(/^enc\((.*)\)$/, '$1'), isEncryptedEnvelope: (v) => /^enc\(/.test(v) },
    '@/utils/withTimeout': { withTimeout: (p) => p },
    '@/utils/networkErrors': { isNetworkError: () => false, isSessionGoneError: () => false },
    '@/utils/syncConflict': { FolderSealedError: class extends Error {}, isSyncConflictError: () => false, nextLocalUpdatedAt: () => 't2' },
    '@/services/autoSync.service': { scheduleAutoSync: () => {} }, '@/utils/text': { textCovers: () => true },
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
  check('U40.4 createNote(select → false): ghi chú vẫn được tạo nhưng không giật người dùng về, không xóa dấu "chưa lưu" của ghi chú đang mở', slow.store.notes.length === 1 && slow.store.activeNoteId === null && slow.store.isDirty === true && typeof slow.store.flushEditor === 'function', JSON.stringify([slow.store.activeNoteId, slow.store.isDirty]))
  const half = makeStore({ bodyFails: true })
  const err = await half.store.createNote('F', 'Trùng').then(() => '', (e) => e.message)
  check('U40.21 ghi chú tạo được mà phần nội dung bị từ chối → gỡ ghi chú đó, báo lỗi (thử lại không đẻ thêm)', err === 'từ chối' && half.calls.some((c) => c[0] === 'delete') && half.store.notes.length === 0, JSON.stringify([err, half.calls]))
  const sec = makeStore({ secure: true })
  const sn = await sec.store.createNote('F', 'Tên bí mật')
  check('U40.5 thư mục bảo mật: tên gõ lúc tạo được mã hóa và lưu (trước đây lưu chuỗi rỗng → mất tên)', sn.title === 'Tên bí mật' && sec.calls[0][1] === 'enc(Tên bí mật)', JSON.stringify([sn.title, sec.calls[0]]))
} catch (e) {
  check('U40.1 store chạy thật', false, e.message)
}

try {
  const { store: s, calls } = makeStore({ secure: true })
  const n = await s.createNote('F', 'Kín')
  const b = s.bodiesForNote(n.id)[0]
  await s.updateBody(b.id, { content: 'chữ' })
  await s.updateNote(n.id, { tags: ['x'] })
  const sent = calls.filter((c) => c[0].startsWith('update')).map((c) => c[2])
  check('U40.22 thư mục bảo mật: lưu nội dung gửi kèm nhãn ĐÃ mã hóa, đổi thẻ / chuyển gửi kèm tên ĐÃ mã hóa (trước đây bản rõ từ RAM)', sent[0]?.content === 'enc(chữ)' && sent[0]?.label === 'enc()' && sent[1]?.title === 'enc(Kín)', JSON.stringify(sent))
  const st = read('src', 'stores', 'notes.ts')
  const js2 = ts.transpileModule(read('src', 'services', 'sync.service.ts').match(/export function stampsOf[\s\S]*?\n\}\n/)[0].replace('export ', '') + st.slice(st.indexOf('function changedSince'), st.indexOf('/**', st.indexOf('function changedSince'))) + '\nexports.f = [stampsOf, changedSince]', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const m = { exports: {} }
  new Function('exports', js2)(m.exports)
  const [stamps, changed] = m.exports.f
  const start = stamps([{ id: 'a', updated_at: '1' }, { id: 'thua', updated_at: '9' }])
  const got = [{ id: 'a', updated_at: '2' }, { id: 'mới', updated_at: '2' }, { id: 'thua', updated_at: '9' }].map((r) => changed(start, r)).join()
  check('U40.23 tải về: chỉ giữ hàng tạo / lưu TRONG LÚC đang tải; bản thua xung đột (giờ mới hơn nhưng không đổi) vẫn nhường máy chủ', got === 'true,true,false' && (st.match(/changedSince\(before\./g) ?? []).length === 2 && !/isNewer/.test(read('src', 'services', 'sync.service.ts')), got)
} catch (e) {
  check('U40.22 mã hóa kèm + trộn', false, e.message)
}
const sf = read('src', 'stores', 'secureFolder.ts')
check('U40.24 mở khóa: giải mã từng trường (hàng có nhãn rỗng không mã hóa của bản cũ vẫn đọc được); mật khẩu đổi ở máy khác → đóng ghi chú; tự khóa chờ tối đa 3 giây', /sealedContent \? await open\(note\.id, async \(\) => openSealedText\(/.test(sf) && (sf.match(/selectNote\(null\)/g) ?? []).length === 2 && /await notes\.flushEditor\(3_000\)/.test(read('src', 'pages', 'App.vue')), 'chưa đủ')

check('U40.25 thư mục tạo trong lúc đang tải không biến mất', /const known = new Set\(folders\.value\.map[\s\S]{0,1900}!known\.has\(f\.id\) && !onServer\.has\(f\.id\)/.test(read('src', 'stores', 'folders.ts')), 'chưa giữ')

console.log('\nU40 — utils/saveQueue.ts (CODE THẬT)')
try {
  const Q = load('src/utils/saveQueue.ts').createSaveQueue
  const tick = () => new Promise((r) => setTimeout(r, 0))
  const make = (onError = () => true) => {
    const log = []
    const gates = []
    let live = 0
    let peak = 0
    const q = Q({ write: (id, v) => new Promise((res, rej) => { live++; peak = Math.max(peak, live); log.push(`${id}:${v}`); gates.push({ ok: () => { live--; res() }, bad: (e) => { live--; rej(e) } }) }), onSaved: () => {}, onError })
    return { q, log, gates, peak: () => peak }
  }
  const a = make()
  void a.q.save('A', '1'); void a.q.save('A', '2'); void a.q.save('A', '3')
  const during = [a.log.join(), a.q.unsaved('A')]
  a.gates[0].ok(); await tick()
  const second = a.log.join()
  a.gates[1].ok(); await tick()
  check('U40.16 cùng một ghi chú: một lượt ghi tại một thời điểm, lượt sau lấy bản mới nhất; đang ghi thì đọc lại được bản mới', during.join('|') === 'A:1|3' && second === 'A:1,A:3' && !a.q.hasUnsaved() && a.peak() === 1, JSON.stringify([during, second]))
  const b = make()
  void b.q.save('A', 'x'); void b.q.save('B', 'y')
  check('U40.17 hai ghi chú khác nhau ghi song song, không lẫn', b.log.join() === 'A:x,B:y' && b.q.unsaved('A') === 'x' && b.q.unsaved('B') === 'y', b.log.join())
  const c = make()
  void c.q.save('A', 'x'); c.gates[0].bad(new Error('mạng')); await tick()
  const kept = c.q.unsaved('A')
  const r = c.q.retry(); c.gates[1].ok(); await r
  check('U40.18 ghi lỗi → giữ bản đó, retry ghi lại; onError trả false → bỏ', kept === 'x' && !c.q.hasUnsaved() && c.log.join() === 'A:x,A:x', JSON.stringify([kept, c.log]))
  const d = make(() => false)
  void d.q.save('A', 'x'); d.gates[0].bad(new Error('Folder locked')); await tick()
  const e = make()
  void e.q.save('A', 'x'); void e.q.save('B', 'y'); e.q.forget((id) => id === 'A')
  check('U40.19 thư mục khóa: không giữ bản rõ (onError false / forget)', !d.q.hasUnsaved() && e.q.unsaved('A') === undefined && e.q.unsaved('B') === 'y', 'còn giữ')
  // save gọi đúng lúc lượt trước vừa xong
  const log = []
  let q2 = null
  let again = 1
  q2 = Q({ write: async (id, v) => { log.push(v) }, onSaved: () => { if (again-- > 0) void Promise.resolve().then(() => q2.save('A', 'sau')) }, onError: () => true })
  await q2.save('A', 'trước'); await tick(); await tick()
  check('U40.20 save rơi đúng khe vừa ghi xong không bị bỏ quên', log.join() === 'trước,sau' && !q2.hasUnsaved(), log.join())
} catch (e) {
  check('U40.16 nạp được saveQueue', false, e.message)
}

console.log('\nU40 — khung soạn + danh sách')
const ed = read('src', 'components', 'notes', 'NoteEditor.vue')
const js = script(ed)
const tpl = template(ed)
const input = (/<input\s+ref="titleRef"[\s\S]*?\/>/.exec(tpl) ?? [''])[0]
const fn = (name) => (new RegExp(`function ${name}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(js) ?? ['', ''])[1]
check('U40.6 dòng tên trong khung soạn: aria-required, aria-invalid, có tên; lỗi có role="alert"', /aria-required="true"/.test(input) && /:aria-invalid="titleError !== ''"/.test(input) && /:aria-label="t\('notes\.title'\)"/.test(input) && /v-if="titleError"[^>]*role="alert"/.test(tpl), input ? 'thiếu một phần' : 'chưa có')
check('U40.7 tên bắt buộc: Enter khi trống → báo + ở lại; chưa có tên thì không tạo; ô nội dung khóa tới khi có tên',
  /requireTitle\(\)\s*return/.test(fn('onTitleKeydown')) && /if \(d\.started \|\| title === ''\) return/.test(fn('createFrom')) && /contentLocked = computed\(\(\) => notesStore\.newNote !== null && titleBlank\.value\)/.test(js) && /@mousedown="onContentMousedown"/.test(tpl) && /title === '' \|\| title === saved\) return/.test(fn('commitTitle')), 'thiếu nhánh')
const sel = (/watch\(\[\(\) => notesStore\.newNote, \(\) => notesStore\.activeNoteId, \(\) => notesStore\.activeBodyId\], \(\) => \{([\s\S]*?)\n\}\)/.exec(js) ?? ['', ''])[1]
check('U40.8 không mất chữ, không ghi nhầm: khung soạn nhớ ĐÍCH DANH phần nó đang giữ (heldId); lưu theo heldId + heldDirty, không theo activeBodyId / isDirty chung',
  /if \(!ed \|\| !heldId \|\| !heldDirty\) return/.test(fn('saveHeld')) && /saveBody\(heldId,/.test(fn('saveHeld')) && /keepBodyDraft\(id, content\)\s*return bodySaves\.save\(id, content\)/.test(fn('saveBody')) && !/activeBodyId|isDirty/.test(fn('saveHeld')) && /^\s*void saveHeld\(\)\s*heldId = bodyId/.test(fn('loadIntoEditor')) &&
    !/notesStore\.isDirty/.test(js.replace(/\/\*[\s\S]*?\*\//g, '')) && !/updateBody\(/.test(js.replace(/await notesStore\.updateBody\(id, \{ content \}, bodyBases\.get\(id\)\)/, '')), 'còn đường lưu không qua heldId')
check('U40.13 đổi lựa chọn: một watch duy nhất, đúng thứ tự (rời dòng tên → tên → nội dung → dòng tên mới); ghi chú vừa tạo giữ chữ đã gõ',
  sel.indexOf('leaveDraft(d)') > 0 && sel.indexOf('leaveDraft(d)') < sel.indexOf('commitTitle()') && sel.indexOf('commitTitle()') < sel.indexOf('adoptedBodyId') && sel.indexOf('adoptedBodyId') < sel.indexOf('loadIntoEditor(activeBodyId)') && sel.indexOf('loadIntoEditor(activeBodyId)') < sel.indexOf('startDraft(newNote)'), 'thứ tự sai / tách nhiều watch')
check('U40.14 lưu hết trước khi đóng popup / khóa: tạo dở, tên, nội dung, bản treo; đổi ghi chú thì quên lịch sử Ctrl+Z',
  /createFrom\(draft\)/.test(fn('flushSave')) && (fn('flushSave').match(/commitTitle\(\)/g) ?? []).length === 2 && /bodySaves\.retry\(\), titleSaves\.retry\(\)/.test(fn('flushSave')) && /flushSave\(\)/.test(fn('onPopupHideFlush')) && /unregisterPlugin\('history'\)[\s\S]*registerPlugin\(history\)/.test(fn('showContent')), 'thiếu')
const lock = (/async function lockFolder\([\s\S]*?\n {2}\}/.exec(read('src', 'stores', 'secureFolder.ts')) ?? [''])[0]
check('U40.15 khóa thư mục: lưu nốt khi còn khóa → đóng ghi chú → mới bỏ khóa (trước đây nội dung vẫn nằm trên màn hình)',
  lock.indexOf('await notes.flushEditor()') > 0 && lock.indexOf('flushEditor') < lock.indexOf('selectNote(null)') && lock.indexOf('selectNote(null)') < lock.indexOf('deleteKey(folderId)') && /bodySaves\.forget/.test(js) && /titleSaves\.forget/.test(js), lock ? 'sai thứ tự' : 'không thấy lockFolder')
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
