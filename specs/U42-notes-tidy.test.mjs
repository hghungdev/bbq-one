/**
 * FAILING TEST — U42: tab Ghi chú gọn — thư mục mới tại chỗ, mở sẵn ghi chú, tô màu trong khối code, kết quả tìm gọn
 *
 * Chạy:   node specs/U42-notes-tidy.test.mjs
 * GREEN sau khi áp specs/U42-notes-tidy.spec.md. Hành vi thật trên Chromium: specs/e2e/u40.mjs.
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

const ed = read('src', 'components', 'notes', 'NoteEditor.vue')
const list = read('src', 'components', 'layout', 'NoteList.vue')
const side = read('src', 'components', 'layout', 'Sidebar.vue')
const item = read('src', 'components', 'notes', 'NoteItem.vue')
const app = read('src', 'pages', 'App.vue')

console.log('U42 — chữ (CODE THẬT)')
try {
  const strip = (h) => h.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  globalThis.document = { implementation: { createHTMLDocument: () => ({ createElement: () => ({ set innerHTML(v) { this.textContent = strip(v) }, textContent: '' }) }) } }
  const F = load('src/utils/text.ts', { '@/types': {} }).firstBlockText
  const cases = [['<p>một</p><p>hai</p>', 'một'], ['<p></p><p> </p><ul><li><p>mục</p></li><li><p>x</p></li></ul>', 'mục'], ['<pre class="retro-code-block"><code class="language-sql">SELECT 1\nFROM t</code></pre>', 'SELECT 1'], ['<p>a<br>b</p>', 'a'], ['<p>1 &lt; 2</p>', '1 < 2'], ['', ''], ['<p></p>', '']]
  const bad = cases.filter(([h, w]) => F(h) !== w).map(([h, w]) => `${h} → "${F(h)}" ≠ "${w}"`)
  check('U42.1 firstBlockText: nhãn một phần nội dung = khối đầu tiên có chữ, code thì dòng đầu', bad.length === 0, bad.join(' | '))
  delete globalThis.document
} catch (e) {
  check('U42.1 firstBlockText', false, e.message)
}
check('U42.2 khung soạn: danh sách phần chỉ hiện khi có từ 2 phần; nhãn dùng firstBlockText; ＋ ở phần đang trống không thêm phần rỗng', /v-if="bodiesForEditor\.length > 1"\s+class="note-editor__tabs"/.test(ed) && /firstBlockText\(b\.content\)/.test(ed) && /bodiesForEditor\.value\.length > 0 && editor\.value\?\.isEmpty/.test(ed), 'chưa đủ')

console.log('\nU42 — tô màu trong khối code')
const plug = read('src', 'utils', 'codeHighlightPlugin.ts')
check('U42.3 bỏ khối "CODE BLOCKS" lặp (component, trích JSON, chữ cứng); tô bằng decoration — không đổi nội dung, không vào lịch sử hoàn tác',
  !/CODE BLOCKS|codeBlocks/.test(ed) && !read('src', 'components', 'notes', 'CodeBlock.vue') && !read('src', 'utils', 'tiptapJson.ts') && /registerPlugin\(codeHighlightPlugin\(\)\)/.test(ed) && /Decoration\.inline/.test(plug) && /setMeta\('addToHistory', false\)/.test(plug) && !/insertText|replaceWith|setNodeMarkup/.test(plug), 'chưa đủ')
check('U42.4 không có khối code có ngôn ngữ thì không nạp Shiki; đổi sáng / tối thì tô lại; chữ đã đổi trong lúc chờ thì bỏ', /if \(lang\) blocks\.push/.test(plug) && /blocks\.length === 0/.test(plug) && /attributeFilter: \['data-theme'\]/.test(plug) && /view\.isDestroyed \|\| view\.state\.doc !== doc\) return/.test(plug) && /disconnect\(\)/.test(plug), 'chưa đủ')

console.log('\nU42 — bớt bước')
const auto = (/\[\(\) => props\.active, \(\) => folders\.activeFolderId, firstReadable, searching\][\s\S]*?\n\)/.exec(list) ?? [''])[0]
check('U42.5 vào thư mục → mở sẵn ghi chú đầu; chỉ khi đang ở tab Ghi chú, không giành ghi chú đang mở / dòng tên đang nhập / lúc đang tìm / ghi chú còn khóa',
  /!active \|\| !folderId \|\| !readable \|\| isSearching \|\| notes\.activeNoteId \|\| notes\.newNote\) return/.test(auto) && /firstReadable = computed\([\s\S]{0,160}!isEncryptedEnvelope\(first\.title\)/.test(list) && /:active="activeTab === 'notes'"/.test(app), auto ? 'thiếu điều kiện' : 'chưa có watch')
const sTpl = template(side)
const body = (name) => (new RegExp(`function ${name}\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(side) ?? ['', ''])[1]
check('U42.6 thư mục mới: nhập tên ngay trong danh sách (không hộp thoại), Enter tạo, Esc thôi, bỏ trống → báo; tạo xong mở sẵn dòng tên ghi chú',
  !/QuickCreateModal/.test(side) && /v-if="creatingFolder" class="sidebar__new-folder"/.test(sTpl) && /id="new-folder-name"/.test(sTpl) && /role="alert"/.test(sTpl) && /'Enter'/.test(body('onNewFolderKeydown')) && /'Escape'/.test(body('onNewFolderKeydown')) && /notes\.startNewNote\(folder\.id\)/.test(body('onCreateFolder')), 'chưa đủ')
check('U42.7 chọn thư mục trống → mở sẵn dòng tên; thư mục đang khóa thì không; bấm lại cùng thư mục không xóa tên đang gõ', /!secure\.isFolderLocked\(id\) && notes\.notesForFolder\(id\)\.length === 0 && notes\.newNote\?\.folderId !== id/.test(body('onSelectFolder')), 'chưa đủ')
check('U42.8 kết quả tìm: dưới tên chỉ còn tên thư mục (trước: "Ghi chú · thư mục · tên")', /class="note-item__search-path">\{\{ folderNameForNote \}\}/.test(item) && !/noteSearchBreadcrumbPath/.test(item + read('src', 'utils', 'text.ts')), 'còn lặp')
check('U42.9 dọn i18n của hộp thư mục cũ; ô tìm tiếng Việt vừa khung', ['sidebar.modal.createFolderTitle', 'sidebar.modal.createFolderField'].every(gone) && vi.includes("'search.placeholderAllNotes': 'Tìm mọi ghi chú…'"), 'chưa dọn')

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/U42-notes-tidy.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. U42 đúng spec.')
