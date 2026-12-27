/**
 * QC1 — chữ đã gõ không mất, bản mã hóa khôi phục đọc được, tài khoản khác không thấy (specs/QC1-no-lost-text.spec.md).
 * Chạy: node specs/QC1-no-lost-text.test.mjs — chạy CODE THẬT của các store + dịch vụ với chrome.storage và máy chủ giả trong RAM.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const req = createRequire(path.join(ROOT, 'package.json'))
const ts = req('typescript')
let bad = 0
const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${n}${ok ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`}`) }
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// ── chrome giả ──────────────────────────────────────────────────────────────────────────────────────────────────
const area = () => {
  const m = new Map()
  const pick = (k) => (k === null ? [...m.keys()] : typeof k === 'string' ? [k] : Array.isArray(k) ? k : Object.keys(k)).filter((x) => m.has(x))
  return {
    m,
    get: async (k) => structuredClone(Object.fromEntries(pick(k).map((x) => [x, m.get(x)]))),
    set: async (o) => { for (const [k, v] of Object.entries(o)) m.set(k, structuredClone(JSON.parse(JSON.stringify(v)))) },
    remove: async (k) => { for (const x of [k].flat()) m.delete(x) },
    clear: async () => m.clear(),
  }
}
const local = area(), session = area()
globalThis.chrome = { storage: { local, session, onChanged: { addListener() {}, removeListener() {} } }, runtime: { sendMessage: async () => {} }, alarms: { create() {}, clear() {} } }
const locks = new Set()
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true, locks: { request: (name, a, b) => { const fn = b ?? a; locks.add(name); return Promise.resolve(fn({ name })) }, query: async () => ({ held: [...locks].map((name) => ({ name })) }) } } })

// ── máy chủ giả: bảng + hai RPC có so giờ như 014_optimistic_update_guard.sql ─────────────────────────────────────
const srv = { notes: [], note_bodies: [], folders: [], user: 'A', fail: null, log: [] }
const json = (x) => JSON.parse(JSON.stringify(x)) // như đi qua mạng
let tick = 0
const stamp = () => new Date(Date.UTC(2026, 11, 27, 1) + ++tick * 1000).toISOString()
const NET = { message: 'TypeError: Failed to fetch', code: '', details: '', hint: '' }
function from(table) {
  const q = { eq: [], op: 'select' }
  const run = async (one, maybe) => {
    const why = srv.fail?.(`${q.op} ${table}`)
    if (why) return { data: null, error: why }
    srv.log.push(`${q.op} ${table}`)
    if (q.op === 'insert' || q.op === 'upsert') {
      const cur = srv[table].find((r) => r.id === q.row.id)
      if (cur && q.op === 'insert') return { data: null, error: { code: '23505', message: 'duplicate key' } }
      if (table === 'notes' && q.row.folder_id && !srv.folders.some((f) => f.id === q.row.folder_id)) return { data: null, error: { code: '23503', message: 'fk' } }
      const row = { ...cur, ...q.row, updated_at: stamp() }
      if (cur) Object.assign(cur, row); else srv[table].push(row)
      return { data: row, error: null }
    }
    const hit = srv[table].filter((r) => q.eq.every(([k, v]) => r[k] === v))
    if (q.op === 'delete') { srv[table] = srv[table].filter((r) => !hit.includes(r)); return { data: [], error: null } }
    if (q.op === 'update') for (const r of hit) Object.assign(r, q.row, { updated_at: stamp() })
    if (one && hit.length === 0) return maybe ? { data: null, error: null } : { data: null, error: { code: 'PGRST116', message: '0 rows' } }
    return { data: structuredClone(one ? hit[0] : hit), error: null }
  }
  const b = {
    select: () => b, order: () => b, limit: () => b, range: () => b, in: () => b, textSearch: () => { srv.log.push(`search ${table}`); return b },
    eq: (k, v) => { q.eq.push([k, v]); return b },
    insert: (row) => { q.op = 'insert'; q.row = json(row); return b }, upsert: (row) => { q.op = 'upsert'; q.row = json(row); return b },
    update: (row) => { q.op = 'update'; q.row = json(row); return b }, delete: () => { q.op = 'delete'; return b },
    single: () => run(true), maybeSingle: () => run(true, true), then: (a, c) => run(false).then(a, c),
  }
  return b
}
const supabase = {
  from,
  rpc: async (name, raw) => {
    const a = json(raw)
    const why = srv.fail?.(`rpc ${name}`)
    if (why) return { data: null, error: why }
    const table = name.includes('body') ? 'note_bodies' : 'notes'
    const row = srv[table].find((r) => r.id === a.p_id)
    if (!row || row.updated_at !== a.p_expected_updated_at) return { data: null, error: { code: 'P0001', message: 'BBQ_CONFLICT' } }
    for (const k of ['title', 'folder_id', 'tags', 'label', 'content']) if (`p_${k}` in a) row[k] = a[`p_${k}`]
    row.updated_at = stamp()
    if (table === 'note_bodies') { const n = srv.notes.find((x) => x.id === row.note_id); if (n) n.updated_at = row.updated_at }
    return { data: structuredClone(row), error: null }
  },
  auth: { getSession: async () => ({ data: { session: srv.user ? { user: { id: srv.user } } : null }, error: null }), getUser: async () => ({ data: { user: srv.user ? { id: srv.user } : null }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
}

/** Mỗi lần gọi = một cửa sổ mới (module nạp lại từ đầu, chung chrome.storage). */
function openWindow() {
  const cache = new Map()
  const mocks = {
    '@/services/supabase': { supabase }, './supabase': { supabase },
    '@/services/mfa.service': { mfaService: { isPending: async () => false } },
    '@/services/supabaseAuthRecovery.service': { recoverSupabaseAuthFromStaleSession: async () => {} },
    '@/services/bookmarkAutoBackup.service': { bootstrapBookmarkBaseline: async () => {} },
    '@/services/autoSync.service': { scheduleAutoSync: () => {} },
    '@/services/calendarBannerDismiss.service': { clearUpcomingBannerDismiss: async () => {} },
    '@/stores/uiLang': { useLangStore: () => ({ t: (k) => k }) },
    '@/stores/undoToast': { useUndoToastStore: () => ({ items: [] }) },
  }
  const load = (file) => {
    if (cache.has(file)) return cache.get(file).exports
    const js = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
    const mod = { exports: {} }
    cache.set(file, mod)
    new Function('require', 'module', 'exports', js)((s) => {
      if (s in mocks) return mocks[s]
      if (s.startsWith('@/')) { const p = `src/${s.slice(2)}`; return load(fs.existsSync(path.join(ROOT, `${p}.ts`)) ? `${p}.ts` : `${p}/index.ts`) }
      if (s.startsWith('.')) return load(`${path.posix.join(path.posix.dirname(file), s)}.ts`)
      return req(s)
    }, mod, mod.exports)
    return mod.exports
  }
  req('pinia').setActivePinia(req('pinia').createPinia())
  const st = (n, f) => load(`src/stores/${n}.ts`)[f]()
  const w = { load, notes: st('notes', 'useNotesStore'), folders: st('folders', 'useFoldersStore'), secure: st('secureFolder', 'useSecureFolderStore'), account: st('accountCrypto', 'useAccountCryptoStore'), auth: st('auth', 'useAuthStore'), drafts: load('src/services/noteDraft.service.ts'), restore: load('src/composables/restoreNoteDrafts.ts').restoreNoteDrafts, conflict: load('src/utils/syncConflict.ts'), crypto: load('src/utils/secureCrypto.ts') }
  w.signIn = (id) => { srv.user = id; w.auth.session = id ? { user: { id } } : null; w.auth.user = id ? { id } : null; w.account.fetched = !!id; w.drafts.setDraftAccount(id ?? ''); local.m.set('bbq_auth_logged_in', !!id); if (id) local.m.set('bbqone_data_owner_user_id', id) }
  return w
}
const T = '2026-12-01T00:00:00.000Z'
const folder = (o = {}) => ({ id: 'F', user_id: 'A', name: 'Việc', position: 0, is_secure: false, secure_salt: null, pbkdf2_iterations: 600000, secure_verifier_enc: null, created_at: T, updated_at: T, ...o })
async function reset({ signedIn = 'A', secure = null } = {}) {
  local.m.clear(); session.m.clear(); locks.clear(); srv.fail = null; srv.log = []
  srv.folders = [folder(secure ?? {})]
  srv.notes = ['A', 'B'].map((x) => ({ id: `n${x}`, user_id: 'A', folder_id: 'F', title: `Tên ${x}`, tags: [], created_at: T, updated_at: T, synced_at: T }))
  srv.note_bodies = ['A', 'B'].map((x) => ({ id: `b${x}`, user_id: 'A', note_id: `n${x}`, label: '', content: `<p>gốc ${x}</p>`, position: 0, created_at: T, updated_at: T, synced_at: T }))
  const w = openWindow()
  w.signIn(signedIn)
  if (!signedIn) for (const [k, v] of [['folders', srv.folders], ['notes', srv.notes], ['note_bodies', srv.note_bodies]]) local.m.set(`bbqone_local_${k}`, v.map((r) => ({ ...r, synced_at: null, __synced: false })))
  await w.folders.loadAll(); await w.notes.loadAll()
  return w
}
const body = (w, id) => w.notes.bodies.find((b) => b.id === id)?.content
const kept = async (w) => (await w.conflict.listConflictBackups()).map((e) => `${e.lost}:${e.row.content ?? e.row.title}`)
const section = async (title, fn) => { console.log(`\n${title}`); try { await fn() } catch (e) { check(`${title.split('—')[0].trim()} chạy được`, false, e.stack?.split('\n').slice(0, 3).join(' ')) } }

const C = openWindow().crypto
const key = (pw) => C.deriveKeyFromPassword(pw, new Uint8Array(16), 1000)

await section('C1 — bản mã hóa sau khi khôi phục từ file', async () => {
  const K = await key('đúng'), env = await C.encryptField('<p>két sắt</p>', K)
  const { isCiphertext } = openWindow().load('src/utils/backupFile.ts')
  check('C1.1 bản mã THẬT được nhận ra → không bọc <p>; chuỗi giả có thẻ thì vẫn lọc', isCiphertext(env) && !isCiphertext('retronote:1:aXY=:<img src=x>') && !isCiphertext('retronote:1:aXY='))
  const wrapped = `<p>${env}</p>`, twice = await C.encryptField(wrapped, K)
  check('C1.2 đã lỡ khôi phục bằng bản cũ: gỡ <p>, kể cả khi bị mã hóa chồng một lần', (await C.openSealedText(wrapped, K)) === '<p>két sắt</p>' && (await C.openSealedText(twice, K)) === '<p>két sắt</p>')
  check('C1.3 không phải khóa này thì giữ nguyên, không ném', (await C.openSealedText(wrapped, await key('sai'))) === wrapped && (await C.openSealedText('<p>chữ thường</p>', K)) === '<p>chữ thường</p>')
  const w = await reset({ secure: { is_secure: true, secure_salt: btoa('0123456789abcdef'), pbkdf2_iterations: 1000 } })
  const FK = await C.deriveKeyFromPassword('mk', new TextEncoder().encode('0123456789abcdef'), 1000)
  srv.folders[0].secure_verifier_enc = await C.encryptField(C.SECURE_VERIFIER_PLAINTEXT, FK)
  for (const n of srv.notes) n.title = await C.encryptField(n.title, FK)
  for (const b of srv.note_bodies) { b.label = await C.encryptField('', FK); b.content = `<p>${await C.encryptField(b.content, FK)}</p>` }
  await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', 'mk')
  check('C1.4 mở khóa thư mục đã khôi phục bằng bản cũ → đọc được; đĩa không có bản rõ', body(w, 'bA') === '<p>gốc A</p>' && !/gốc A/.test(JSON.stringify([...local.m])), body(w, 'bA'))
})

await section('Q4 — máy chủ lỗi / treo = mất mạng', async () => {
  const src = read('src/services/supabase.ts'), a = src.indexOf('const LOGOUT_MS'), m = {}
  let reply
  new Function('exports', 'fetch', ts.transpileModule(src.slice(a, src.indexOf('export const supabase')), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText.replace('12_000', '30').replace('WRITE_MS = 12000', 'WRITE_MS = 30'))(m, (u, i) => reply(u, i))
  const { isNetworkError } = openWindow().load('src/utils/networkErrors.ts')
  const fails = async (method, r) => { reply = r; try { return (await m.fetchWithLimits('https://x/rest/v1/notes', { method })).status } catch (e) { return `${e.name}/${isNetworkError(e)}` } }
  const hang = (_, i) => new Promise((_ok, no) => i.signal.addEventListener('abort', () => no(i.signal.reason)))
  check('Q4.1 500 → lỗi mạng; 400 → giữ nguyên; đọc bị 503 → để thư viện tự thử lại', (await fails('POST', async () => ({ status: 500 }))) === 'AbortError/true' && (await fails('POST', async () => ({ status: 400 }))) === 400 && (await fails('GET', async () => ({ status: 503 }))) === 503)
  check('Q4.2 không trả lời → tự dừng, tính là lỗi mạng', (await fails('POST', hang)) === 'AbortError/true')
  check('Q4.3 lỗi mạng của postgrest-js là object thường → vẫn nhận ra', isNetworkError(NET) && !isNetworkError({ message: 'violates check', code: '23514' }))
  const w = await reset()
  srv.fail = (op) => /rpc|insert/.test(op) && NET
  await w.notes.updateBody('bA', { content: '<p>gốc A chữ-A</p>' }); await w.notes.updateBody('bB', { content: '<p>gốc B chữ-B</p>' })
  const again = openWindow(); again.signIn('A'); srv.fail = null; await again.folders.loadAll(); await again.notes.loadAll()
  check('Q4.4 sửa hai ghi chú rồi đóng: mở lại còn cả hai', body(again, 'bA') === '<p>gốc A chữ-A</p>' && body(again, 'bB') === '<p>gốc B chữ-B</p>', [body(again, 'bA'), body(again, 'bB')])
  srv.fail = (op) => /rpc/.test(op) && { code: 'PGRST301', message: 'JWT expired' }
  await again.notes.updateBody('bA', { content: '<p>hết phiên</p>' })
  check('Q4.5 phiên hết hạn lúc lưu: giữ trên máy, không báo mất', JSON.stringify(local.m.get('note_bodies_cache')).includes('hết phiên'))
})

await section('Q1, N8 — ghi chú mới', async () => {
  let w = await reset()
  const ids = { note: 'nM', body: 'bM' }
  srv.fail = (op) => op === 'insert note_bodies' && NET
  await w.notes.createNote('F', 'Mua sữa', () => true, ids)
  srv.fail = null
  check('Q1.1 máy chủ nhận ghi chú mà nội dung hỏng: kho máy giữ đúng hai id đó để ghi tiếp (không gỡ, không đẻ bản trùng)', srv.notes.filter((n) => n.title === 'Mua sữa').length === 1 && local.m.get('bbqone_local_notes')?.[0].id === 'nM' && local.m.get('bbqone_local_note_bodies')?.[0].id === 'bM')
  srv.log = []
  await w.notes.updateBody('bM', { content: '<p>hai hộp</p>' })
  check('Q1.2 gõ tiếp vào ghi chú chưa lên máy chủ: giữ trên máy, không gọi cập nhật thẳng', body(w, 'bM') === '<p>hai hộp</p>' && !srv.log.some((x) => /note_bodies/.test(x)), srv.log)
  w = await reset()
  srv.notes.push({ id: 'nG', user_id: 'A', folder_id: 'F', title: 'Gamma', tags: [], created_at: T, updated_at: T })
  await w.notes.createNote('F', 'Gamma', () => true, { note: 'nG', body: 'bG' })
  const f1 = w.load('src/services/folders.service.ts').foldersService, before = srv.folders.length
  await f1.create('Mới', 1, 'fM'); await f1.create('Mới', 1, 'fM')
  check('N8b thư mục, sự kiện: gửi lại cũng chỉ một bản', srv.folders.length === before + 1 && /insertOnce<CalendarEvent>/.test(read('src/services/calendarEvents.service.ts')) && (read('src/stores/calendarEvents.ts').match(/\.\.\.input,\s*id,/g) ?? []).length === 2)
  check('N8 mất phản hồi, Chrome gửi lại → máy chủ báo trùng id của mình: nhận lại hàng đó', srv.notes.filter((n) => n.title === 'Gamma').length === 1 && srv.note_bodies.some((b) => b.id === 'bG') && w.notes.notes.some((n) => n.id === 'nG'))
  srv.folders = []
  const refused = await w.notes.createNote('F', 'Thư mục đã xóa', () => true).then(() => '', (e) => e.code)
  check('Q1.3b thư mục đã bị xóa ở máy khác → báo lỗi, không âm thầm giữ một ghi chú không bao giờ gửi được', refused === '23503' && !local.m.get('bbqone_local_notes')?.some((n) => n.title === 'Thư mục đã xóa'), refused)
  local.m.set('bbqone_local_folders', [folder({ __synced: false })])
  await w.notes.createNote('F', 'Thư mục chưa lên', () => true, { note: 'nP', body: 'bP' })
  check('Q1.3 thư mục còn chờ đẩy → ghi chú cũng tạo trên máy, không báo lỗi', local.m.get('bbqone_local_notes')?.some((n) => n.id === 'nP'))
})

await section('Q1 — nháp khi popup đóng sớm', async () => {
  const w = await reset()
  const D = w.drafts, at = (s) => new Date(Date.UTC(2027, 0, 1, 0, 0, s)).toISOString()
  await D.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', content: '<p>gốc A thêm</p>', at: at(1), baselineUpdatedAt: T })
  await D.saveNoteDraft({ kind: 'title', noteId: 'nB', title: 'Tên B mới', base: 'Tên B', at: at(2) })
  await D.saveNoteDraft({ kind: 'new', noteId: 'nM', bodyId: 'bM', folderId: 'F', title: 'Mua sữa cho bé', content: '<p>hai hộp</p>', at: at(3) })
  check('Q1.4 mỗi thứ một nháp, "ghi chú mới" xử lý trước', (await D.readNoteDrafts()).map((d) => d.kind).join() === 'new,body,title')
  check('Q1.5 chữ khung soạn này còn đang giữ thì không áp', (await D.readNoteDrafts((d) => d.kind === 'body')).map((d) => d.kind).join() === 'new,title')
  let v = openWindow(); v.signIn('A'); await v.folders.loadAll(); await v.notes.loadAll()
  check('Q1.6 cửa sổ gõ còn mở → cửa sổ khác không đụng vào nháp', (await v.drafts.readNoteDrafts()).length === 0)
  locks.clear() // popup đóng
  await v.restore('no')
  check('Q1.7 mở lại, chưa tải xong: nội dung và tên áp ngay, ghi chú mới còn chờ', body(v, 'bA') === '<p>gốc A thêm</p>' && v.notes.notes.find((n) => n.id === 'nB').title === 'Tên B mới' && !v.notes.notes.some((n) => n.id === 'nM'))
  await v.restore('yes'); await v.restore('yes')
  check('Q1.8 tải xong: tạo ghi chú mới đủ tên + nội dung, đúng một bản; hết nháp', srv.notes.filter((n) => n.title === 'Mua sữa cho bé').length === 1 && srv.note_bodies.find((b) => b.id === 'bM')?.content === '<p>hai hộp</p>' && [...session.m.keys()].length === 0, [srv.notes.map((n) => n.title), [...session.m.keys()]])
  // máy chủ kịp nhận tên gõ dở trước khi popup chết
  v = await reset()
  srv.notes.push({ id: 'nM', user_id: 'A', folder_id: 'F', title: 'Mua s', tags: [], created_at: T, updated_at: stamp() })
  await v.drafts.saveNoteDraft({ kind: 'new', noteId: 'nM', bodyId: 'bM', folderId: 'F', title: 'Mua sữa', content: '<p>hai hộp</p>', at: at(4) })
  locks.clear(); await v.notes.loadAll(); await v.restore('yes')
  check('Q1.9 máy chủ có tên cụt: điền nốt tên + nội dung, không thêm ghi chú', srv.notes.filter((n) => /^Mua/.test(n.title)).map((n) => n.title).join() === 'Mua sữa' && srv.note_bodies.find((b) => b.id === 'bM')?.content === '<p>hai hộp</p>')
  // thứ tự ghi / xóa
  v = await reset()
  const slow = v.drafts.saveNoteDraft(async () => { await wait(30); return { kind: 'body', noteId: 'nA', bodyId: 'bA', content: 'x', at: at(5) } })
  await Promise.all([slow, v.drafts.clearNoteDraft({ kind: 'body', noteId: '', bodyId: 'bA' })])
  check('Q1.10 lưu xong rồi thì nháp còn mã hóa dở không được ghi lại', session.m.size === 0)
  // máy chủ có bản mới hơn
  v = await reset()
  await v.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', content: '<p>bản nháp cũ</p>', at: '2026-11-01T00:00:00.000Z', baselineUpdatedAt: 'khác' })
  locks.clear(); await v.restore('yes')
  check('Q1.11 nháp cũ hơn bản đang có: không đè, cất vào "Xung đột đồng bộ"', body(v, 'bA') === '<p>gốc A</p>' && (await kept(v)).join() === 'mine:<p>bản nháp cũ</p>', await kept(v))
  // của ai người nấy
  v = await reset()
  await v.drafts.saveNoteDraft({ kind: 'new', noteId: 'nM', bodyId: 'bM', folderId: 'F', title: 'Của A', content: '', at: at(6) })
  locks.clear(); v.signIn('B'); await v.restore('yes')
  check('Q1.12 người B đăng nhập: nháp của A không được áp, vẫn nằm chờ A', !srv.notes.some((n) => n.title === 'Của A') && session.m.size === 1)
})

await section('Q1 — thư mục bảo mật: nháp là bản mã', async () => {
  const w = await reset({ secure: { is_secure: true, secure_salt: btoa('0123456789abcdef'), pbkdf2_iterations: 1000 } })
  check('Q1.13 đang khóa → không có cách ghi nháp', w.notes.sealerFor('F') === null)
  const FK = await C.deriveKeyFromPassword('mk', new TextEncoder().encode('0123456789abcdef'), 1000)
  srv.folders[0].secure_verifier_enc = await C.encryptField(C.SECURE_VERIFIER_PLAINTEXT, FK)
  for (const n of srv.notes) n.title = await C.encryptField(n.title, FK)
  for (const b of srv.note_bodies) { b.label = await C.encryptField('', FK); b.content = await C.encryptField(b.content, FK) }
  await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', 'mk')
  const seal = w.notes.sealerFor('F')
  await w.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', folderId: 'F', content: await seal('<p>bí mật mới</p>'), at: new Date(Date.UTC(2027, 0, 1)).toISOString(), baselineUpdatedAt: w.notes.bodies.find((b) => b.id === 'bA').updated_at })
  check('Q1.14 nháp không có chữ đọc được', !/bí mật mới/.test(JSON.stringify([...session.m])))
  locks.clear()
  const v = openWindow(); v.signIn('A'); await v.folders.loadAll(); await v.notes.loadAll(); await v.restore('yes')
  const before = session.m.size
  await v.secure.unlockFolder('F', 'mk'); await v.restore('yes')
  check('Q1.15 còn khóa thì chờ; mở khóa xong thì áp, máy chủ chỉ nhận bản mã', before === 1 && session.m.size === 0 && body(v, 'bA') === '<p>bí mật mới</p>' && !/bí mật mới/.test(JSON.stringify([srv.note_bodies, ...local.m])), body(v, 'bA'))
})

await section('Q3 — hai nơi sửa cùng ghi chú', async () => {
  let w = await reset()
  const other = (c) => { const b = srv.note_bodies.find((x) => x.id === 'bA'); b.content = c; b.updated_at = stamp() }
  other('<p>gốc A máy-1</p>')
  await w.notes.updateBody('bA', { content: '<p>gốc A máy-2</p>' }, '<p>gốc A</p>')
  check('Q3.1 máy khác đã lưu bản khác: bản đó được cất trước khi ghi đè', srv.note_bodies.find((b) => b.id === 'bA').content === '<p>gốc A máy-2</p>' && (await kept(w)).join() === 'theirs:<p>gốc A máy-1</p>', await kept(w))
  w = await reset(); other('<p>gốc A m</p>')
  await w.notes.updateBody('bA', { content: '<p>gốc A một hai</p>' }, '<p>gốc A</p>')
  check('Q3.2 bản mới chứa trọn bản cũ (chính mình lưu dở) → không cất, không làm phiền', (await kept(w)).length === 0, await kept(w))
  w = await reset({ signedIn: null })
  const v = openWindow(); v.signIn(null); await v.folders.loadAll(); await v.notes.loadAll()
  await w.notes.updateBody('bA', { content: '<p>gốc A cửa sổ 1</p>' }, '<p>gốc A</p>')
  await v.notes.updateBody('bA', { content: '<p>gốc A cửa sổ 2</p>' }, '<p>gốc A</p>')
  check('Q3.3 chưa đăng nhập, hai cửa sổ: bản bị đè cũng được cất', (await kept(v)).join() === 'theirs:<p>gốc A cửa sổ 1</p>', await kept(v))
  await wait(5); await w.notes.updateBody('bB', { content: '<p>gốc B mới</p>' })
  v.notes.setEditorFlush(async () => {}, () => false)
  await v.notes.adoptFromDisk({ notes: local.m.get('notes_cache'), bodies: local.m.get('note_bodies_cache') })
  check('Q3.4 cửa sổ khác vừa lưu → cửa sổ này nhận ngay', body(v, 'bB') === '<p>gốc B mới</p>', body(v, 'bB'))
  await wait(5); await w.notes.updateBody('bB', { content: '<p>gốc B mới nữa</p>' })
  v.notes.setEditorFlush(async () => {}, (d) => d?.bodyId === 'bB')
  await v.notes.adoptFromDisk({ notes: local.m.get('notes_cache'), bodies: local.m.get('note_bodies_cache') })
  check('Q3.5 đang gõ dở ghi chú đó → không đụng', body(v, 'bB') === '<p>gốc B mới</p>')
})

await section('N4, N11 — tài khoản khác, từ khóa tìm', async () => {
  const w = await reset()
  srv.fail = (op) => /rpc/.test(op) && NET
  await w.notes.updateBody('bA', { content: '<p>của A chưa gửi</p>' })
  srv.fail = null
  await w.load('src/services/localFirst/dataOwner.service.ts').ensureLocalDataOwnership('B')
  const seen = async (id) => (await w.conflict.listConflictBackups(id)).map((e) => e.row.content).join()
  check('N4.1 đổi tài khoản: bản chưa gửi của A được cất cho A, B và người chưa đăng nhập không thấy', (await seen('A')) === '<p>của A chưa gửi</p>' && (await seen('B')) === '' && (await seen('')) === '', [await seen('A'), await seen('B')])
  check('N4.2 cache của A đã dọn', !local.m.has('note_bodies_cache'))
  const v = await reset()
  await v.notes.runSearch('gốc'); const plain = srv.log.some((x) => /search/.test(x))
  srv.log = []; v.account.isEnabled = () => true; await v.notes.runSearch('gốc').catch(() => {})
  check('N11 tìm: tài khoản thường hỏi thêm máy chủ', plain)
  check('N11b mã nguồn: tài khoản bật mã hóa dừng trước khi gọi máy chủ', /useAccountCryptoStore\(\)\.isEnabled\(\)\) \{\s*searchLoading\.value = false\s*return/.test(read('src/stores/notes.ts')))
})

console.log('\nGiao diện')
const ed = read('src/components/notes/NoteEditor.vue'), app = read('src/pages/App.vue')
check('Q2 mở ghi chú không làm sạch, không tự lưu; khi dán thì xét thuộc tính thật', !/noteHtmlNeedsPlainSanitize|sanitizeHtmlToNoteContent/.test(ed) && /querySelector\('\[style\], font, style/.test(read('src/utils/pastePlainText.ts')))
check('Q1.16 cửa sổ ẩn → ghi nháp TRƯỚC rồi mới gửi', /async function flushSave\(\): Promise<void> \{\s*writeDrafts\(\)/.test(ed))
check('Q4.6 đăng xuất còn chữ chưa lưu được → hỏi trước', /editorHoldsDraft\(\) \|\| \(await readNoteDrafts\(\)\)\.length > 0\) signOutLosesText\.value = true\s*else await signOutNow\(\)/.test(app))
check('N3, N9 không có yêu cầu nào không giới hạn', /global: \{ fetch: fetchWithLimits \}/.test(read('src/services/supabase.ts')))
check('SQL mẫu không còn mật khẩu viết sẵn', !/v_password|INSERT INTO auth\.users/.test(read('supabase/bbqone_setup.sql')))
console.log(bad ? `\n❌ ${bad} lỗi` : '\n✅ PASS — mọi case đạt. QC1 đúng spec.')
process.exit(bad ? 1 : 0)
