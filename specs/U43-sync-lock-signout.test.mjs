// U43 — chạy: node specs/U43-sync-lock-signout.test.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (...p) => fs.readFileSync(path.join(ROOT, 'src', ...p), 'utf8')
let bad = 0
const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${n}${ok ? '' : ` — ${d}`}`) }
const run = (code, args = {}) => { const m = {}; new Function('exports', ...Object.keys(args), ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(m, ...Object.values(args)); return m }
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error(`thiếu ${a}`); return s.slice(i, j) }
try {
  const sync = read('services', 'sync.service.ts')
  // QC2 (đổi có chủ đích): settleStored + mergeSnapshotWithStored gộp thành mergeAfterPush — cùng kết quả, không còn so giờ máy với giờ máy chủ.
  const { mergeAfterPush, isRowDirty } = run(cut(sync, 'export function isRowDirty', '/**') + cut(sync, 'export function mergeAfterPush', '/**') + cut(sync, 'export function mergeFreshWithDirtyLocal', '/**'))
  const r = (id, u, s) => ({ id, updated_at: `2026-01-0${u}T00:00:00Z`, synced_at: s ? `2026-01-0${s}T00:00:00Z` : null })
  const start = new Map(['thua', 'suaTiep', 'loi'].map((id) => [id, r(id, 5).updated_at]))
  const out = mergeAfterPush([r('thua', 9, 9), r('suaTiep', 9, 9), r('loi', 9, 9)], [r('thua', 5, 5), r('suaTiep', 5, 5), r('loi', 5, 1)], [r('thua', 5, 1), r('suaTiep', 6, 1), r('loi', 5, 1), r('moi', 5)], start)
  check('U43.1 bản thua xung đột hết "chưa đồng bộ"; sửa tiếp trong lúc đẩy, đẩy lỗi, hàng mới tạo thì vẫn giữ', out.map(isRowDirty).join() === 'false,true,true,true', out.map(isRowDirty).join())
  check('U43.2 áp cho cả ghi chú, nội dung, lịch', (sync.match(/settle\((NOTES|NOTE_BODIES|CALENDAR_EVENTS)_CACHE_KEY/g) ?? []).length === 3)
  const calls = []
  // QC1 (đổi có chủ đích): mọi yêu cầu đều có hạn chờ, đăng xuất vẫn là 5 giây.
  const { fetchWithLimits: f } = run(cut(read('services', 'supabase.ts'), 'const LOGOUT_MS', 'export const supabase'), { fetch: async () => ({ status: 200 }), setTimeout: (_, ms) => { calls.push(ms) }, clearTimeout: () => {} })
  await f('https://x.test/auth/v1/logout?scope=global', { method: 'POST' }); await f('https://x.test/rest/v1/notes', { method: 'GET' }); await f('https://x.test/auth/v1/token', { method: 'POST' }); await f('https://x.test/rest/v1/notes', { method: 'POST', body: 'x'.repeat(100_000) })
  check('U43.3 hạn chờ: đăng xuất 5 giây, đọc 15, đăng nhập 20, ghi 12 + 1 giây mỗi 50 KB', calls.join() === '5000,15000,20000,14000', calls.join())
} catch (e) { check('U43 chạy code thật', false, e.message) }
const app = read('pages', 'App.vue'), notes = read('stores', 'notes.ts')
check('U43.4 tự khóa 3 giây, chỉ đăng xuất 15 giây', /await notes\.flushEditor\(3_000\)/.test(app) && /async function onLogout\(\): Promise<void> \{\s*await markSigningOut\(true\)\s*await Promise\.all\(\[notes\.flushEditor\(15_000\)/.test(app) && (app.match(/flushEditor\(/g) ?? []).length === 2)
check('U43.5 đăng xuất: cờ ghi xong rồi mới nạp lại kho trên máy, cả ba kho', /await persistLoggedInForContextMenu\(false\)/.test(read('stores', 'auth.ts')) && /await auth\.logout\(\)\s*await showSignedOut\(\)/.test(app) && /async function showSignedOut\(\): Promise<void> \{\s*await leaveAccount\(\)/.test(app) && (app.match(/loadAll\(true\)/g) ?? []).length === 3 && ['folders', 'notes', 'calendarEvents'].every((s) => /if \(!isOnline\(\) && !signedOut\) return/.test(read('stores', `${s}.ts`))))
check('U43.6 xóa trong lúc tải không hiện lại; khóa thư mục giữa lúc lưu giữ bản mã hóa', /mergeFreshWithDirtyLocal\(keptNotes/.test(notes) && /mergeFreshWithDirtyLocal\(keptBodies/.test(notes) && /folderKeyGone \|\|/.test(notes))
check('U43.7 hộp chuyển thư mục đóng được khi máy chủ treo', !/function closeMoveModal\(\): void \{\s*if \(busy/.test(read('components', 'layout', 'NoteList.vue')))
console.log(bad ? `❌ ${bad} lỗi` : '✅ PASS — mọi case đạt. U43 đúng spec.')
process.exit(bad ? 1 : 0)
