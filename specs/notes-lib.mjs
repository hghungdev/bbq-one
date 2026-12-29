/** Dùng chung cho QC1, QC2: chạy CODE THẬT của các store + dịch vụ với chrome.storage và máy chủ giả trong RAM. */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const req = createRequire(path.join(ROOT, 'package.json'))
export const ts = req('typescript')
export const result = { bad: 0 }
export const check = (n, ok, d = '') => { if (!ok) result.bad++; console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${n}${ok ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`}`) }
export const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))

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
export const local = area(), session = area()
globalThis.chrome = { storage: { local, session, onChanged: { addListener() {}, removeListener() {} } }, runtime: { sendMessage: async () => {} }, alarms: { create() {}, clear() {} } }
export const locks = new Set()
/** Khóa có loại trừ nhau, xếp hàng, như Chrome (khóa kế tiếp được cấp ở một nhịp sau, khi nơi vừa nhả đã chạy tiếp)? Mặc định không: nhiều ca chen việc vào giữa lúc đang giữ khóa. */
export const lockMode = { real: false }
const lastOf = new Map(), nextTick = () => new Promise((r) => setTimeout(r, 0))
const queued = (name, fn, ifAvailable) => {
  if (ifAvailable && locks.has(name)) return Promise.resolve(fn(null))
  const run = (lastOf.get(name) ?? Promise.resolve()).then(() => { locks.add(name); return fn({ name }) }), free = () => { locks.delete(name); return nextTick() }
  lastOf.set(name, run.then(free, free))
  return run
}
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true, locks: { request: (name, a, b) => { const fn = b ?? a; if (lockMode.real) return queued(name, fn, b && a?.ifAvailable); locks.add(name); const run = Promise.resolve(fn({ name })), free = () => locks.delete(name); run.then(free, free); return run }, query: async () => ({ held: [...locks].map((name) => ({ name })) }) } } })

// ── máy chủ giả: bảng + hai RPC có so giờ như 014_optimistic_update_guard.sql ─────────────────────────────────────
/** `clock` → giờ máy chủ (mặc định chậm hơn máy này) · `fail(op)` → lỗi, máy chủ không nhận · `lose(op)` → máy chủ NHẬN nhưng mất trả lời · `during(op)` → chạy xen vào giữa lượt. */ // `late` → xem bbq_rekey_secure_folder
export const srv = { notes: [], note_bodies: [], folders: [], calendar_events: [], user_crypto: [], bookmark_backups: [], user: 'A', fail: null, lose: null, twice: null, during: null, log: [] }
const json = (x) => JSON.parse(JSON.stringify(x)) // như đi qua mạng
let tick = 0
export const stamp = () => new Date((srv.clock ?? Date.UTC(2026, 11, 27, 1)) + ++tick * 1000).toISOString()
export const NET = { message: 'TypeError: Failed to fetch', code: '', details: '', hint: '' }
function from(table) {
  const q = { eq: [], op: 'select' }
  const run = async (one, maybe) => {
    const why = srv.fail?.(`${q.op} ${table}`)
    if (why) return { data: null, error: why }
    srv.log.push(`${q.op} ${table}`)
    if (srv.hide) return q.op === 'select' ? { data: one ? null : [], error: one && !maybe ? { code: 'PGRST116', message: '0 rows' } : null } : { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } } // như 019_mfa_enforce.sql: phiên aal1 của tài khoản có 2FA
    await srv.during?.(`${q.op} ${table}`)
    if (q.op === 'insert' || q.op === 'upsert') {
      const cur = srv[table].find((r) => r.id === q.row.id)
      if (cur && q.op === 'insert') return { data: null, error: { code: '23505', message: 'duplicate key' } }
      if (table === 'notes' && q.row.folder_id && !srv.folders.some((f) => f.id === q.row.folder_id)) return { data: null, error: { code: '23503', message: 'fk' } }
      if (cur && q.skip) return { data: [], error: null } // ON CONFLICT DO NOTHING
      const row = { ...cur, ...q.row, updated_at: stamp() }
      if (cur) Object.assign(cur, row); else srv[table].push(row)
      if (srv.lose?.(`${q.op} ${table}`)) return { data: null, error: NET }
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
    insert: (row) => { q.op = 'insert'; q.row = json(row); return b }, upsert: (row, o) => { q.op = 'upsert'; q.row = json(row); q.skip = o?.ignoreDuplicates; return b },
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
    if (name === 'bbq_rekey_secure_folder') { // như 020_secure_folder_rekey.sql
      const f = srv.folders.find((x) => x.id === a.p_folder_id), mine = srv.notes.filter((n) => n.folder_id === a.p_folder_id), theirs = srv.note_bodies.filter((b) => mine.some((n) => n.id === b.note_id))
      if (!f) return { data: null, error: { code: 'P0001', message: 'BBQ_REKEY_NOT_FOUND' } }
      if ((f.secure_salt ?? null) !== a.p_expected_salt) return { data: null, error: { code: 'P0001', message: 'BBQ_REKEY_STALE' } }
      if (mine.some((n) => !a.p_notes.some((x) => x.id === n.id)) || theirs.some((b) => !a.p_bodies.some((x) => x.id === b.id))) return { data: null, error: { code: 'P0001', message: 'BBQ_REKEY_INCOMPLETE' } }
      if (srv.late) { srv.late = false; srv.apply = () => supabase.rpc(name, raw); return { data: null, error: NET } } // app hết chờ, máy chủ sẽ nhận sau (`srv.apply`)
      const at = stamp(), meta = (r) => ({ id: r.id, updated_at: r.updated_at, synced_at: r.synced_at })
      for (const n of mine) Object.assign(n, { title: a.p_notes.find((x) => x.id === n.id).title, updated_at: at, synced_at: at })
      for (const b of theirs) { const { label, content } = a.p_bodies.find((x) => x.id === b.id); Object.assign(b, { label, content, updated_at: at, synced_at: at }) }
      Object.assign(f, { is_secure: true, secure_salt: a.p_salt, pbkdf2_iterations: a.p_iterations, secure_verifier_enc: a.p_verifier, updated_at: at })
      srv.log.push('rpc rekey')
      await srv.during?.('rpc rekey')
      if (srv.lose?.('rpc rekey')) return { data: null, error: NET }
      return { data: structuredClone({ folder: f, notes: mine.map(meta), bodies: theirs.map(meta) }), error: null }
    }
    const table = name.includes('body') ? 'note_bodies' : name.includes('calendar') ? 'calendar_events' : 'notes'
    srv.log.push(`rpc ${name}`)
    if (srv.hide) return { data: null, error: { code: 'P0001', message: 'BBQ_CONFLICT' } } // không thấy hàng nào khớp
    const row = srv[table].find((r) => r.id === a.p_id)
    if (!row || row.updated_at !== a.p_expected_updated_at) return { data: null, error: { code: 'P0001', message: 'BBQ_CONFLICT' } }
    for (const k of ['title', 'folder_id', 'tags', 'label', 'content', 'description', 'event_date', 'is_done', 'position', 'color']) if (`p_${k}` in a) row[k] = a[`p_${k}`]
    row.updated_at = stamp()
    if (table === 'note_bodies') { const n = srv.notes.find((x) => x.id === row.note_id); if (n) n.updated_at = row.updated_at }
    await srv.during?.(`rpc ${name}`)
    if (srv.lose?.(`rpc ${name}`)) return { data: null, error: NET }
    if (srv.twice?.(`rpc ${name}`)) return { data: null, error: { code: 'P0001', message: 'BBQ_CONFLICT' } } // Chrome tự gửi lại: lần đầu đã nhận, app chỉ nghe câu trả lời lần hai
    return { data: structuredClone(row), error: null }
  },
  auth: { getSession: async () => ({ data: { session: srv.user ? { user: { id: srv.user } } : null }, error: null }), getUser: async () => ({ data: { user: srv.user ? { id: srv.user } : null }, error: null }), signOut: async () => ({ error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
}

/** Mỗi lần gọi = một cửa sổ mới (module nạp lại từ đầu, chung chrome.storage). */
export function openWindow() {
  const cache = new Map()
  // Mỗi cửa sổ một pinia: `useXStore()` gọi trong code của cửa sổ nào thì ra store của cửa sổ đó, dù cửa sổ khác mở sau.
  const pinia = req('pinia').createPinia(), defineStore = (...a) => { const use = req('pinia').defineStore(...a); return Object.assign((p) => use(p ?? pinia), use) }
  const mocks = {
    pinia: { ...req('pinia'), defineStore },
    '@/services/supabase': { supabase }, './supabase': { supabase }, 'src/services/supabase.ts': { supabase },
    '@/services/mfa.service': { mfaService: { isPending: async () => !!srv.mfa, pendingIn: () => !!srv.mfa, levelIn: () => (srv.totp ? 'aal1' : 'aal2'), currentLevel: async () => (srv.totp ? 'aal1' : 'aal2'), onHidden: null, hidesRows: async () => { if (srv.totp === 'lỗi mạng') throw new Error('Failed to fetch'); return !!srv.totp }, listVerifiedTotp: async () => { if (srv.totp === 'lỗi mạng') throw new Error('Failed to fetch'); return srv.totp ? [{ id: 't' }] : [] } } },
    '@/services/supabaseAuthRecovery.service': { recoverSupabaseAuthFromStaleSession: async () => {} },
    '@/services/bookmarkAutoBackup.service': { bootstrapBookmarkBaseline: async () => {} },
    '@/services/autoSync.service': { scheduleAutoSync: () => {} },
    '@/services/calendarBannerDismiss.service': { clearUpcomingBannerDismiss: async () => {} },
    '@/stores/uiLang': { useLangStore: () => ({ t: (k) => k }) },
    '@/stores/undoToast': { useUndoToastStore: () => ({ items: [], schedule: async (action) => { srv.undo = action } }) },
  }
  const load = (file) => {
    if (file in mocks) return mocks[file]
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
  req('pinia').setActivePinia(pinia)
  const st = (n, f) => load(`src/stores/${n}.ts`)[f]()
  const w = { load, notes: st('notes', 'useNotesStore'), folders: st('folders', 'useFoldersStore'), secure: st('secureFolder', 'useSecureFolderStore'), account: st('accountCrypto', 'useAccountCryptoStore'), marks: st('bookmarks', 'useBookmarksStore'), auth: st('auth', 'useAuthStore'), drafts: load('src/services/noteDraft.service.ts'), restore: load('src/composables/restoreNoteDrafts.ts').restoreNoteDrafts, conflict: load('src/utils/syncConflict.ts'), sync: load('src/services/sync.service.ts').syncService, calendar: st('calendarEvents', 'useCalendarEventsStore'), crypto: load('src/utils/secureCrypto.ts') }
  w.signIn = (id) => { srv.user = id; w.auth.session = id ? { user: { id } } : null; w.auth.user = id ? { id } : null; w.account.fetched = !!id; w.drafts.setDraftAccount(id ?? ''); local.m.set('bbq_auth_logged_in', !!id); if (id) local.m.set('bbqone_data_owner_user_id', id) }
  return w
}
export const T = '2026-12-01T00:00:00.000Z'
export const folder = (o = {}) => ({ id: 'F', user_id: 'A', name: 'Việc', position: 0, is_secure: false, secure_salt: null, pbkdf2_iterations: 600000, secure_verifier_enc: null, created_at: T, updated_at: T, ...o })
export async function reset({ signedIn = 'A', secure = null } = {}) {
  local.m.clear(); session.m.clear(); locks.clear(); lockMode.real = false; lastOf.clear(); srv.hide = srv.totp = srv.late = srv.fail = srv.lose = srv.twice = srv.during = srv.clock = null; srv.log = []; srv.calendar_events = []; srv.bookmark_backups = []
  srv.folders = [folder(secure ?? {})]
  srv.notes = ['A', 'B'].map((x) => ({ id: `n${x}`, user_id: 'A', folder_id: 'F', title: `Tên ${x}`, tags: [], created_at: T, updated_at: T, synced_at: T }))
  srv.note_bodies = ['A', 'B'].map((x) => ({ id: `b${x}`, user_id: 'A', note_id: `n${x}`, label: '', content: `<p>gốc ${x}</p>`, position: 0, created_at: T, updated_at: T, synced_at: T }))
  const w = openWindow()
  w.signIn(signedIn)
  if (!signedIn) for (const [k, v] of [['folders', srv.folders], ['notes', srv.notes], ['note_bodies', srv.note_bodies]]) local.m.set(`bbqone_local_${k}`, v.map((r) => ({ ...r, synced_at: null, __synced: false })))
  await w.folders.loadAll(); await w.notes.loadAll()
  return w
}
export const body = (w, id) => w.notes.bodies.find((b) => b.id === id)?.content
export const kept = async (w) => (await w.conflict.listConflictBackups()).map((e) => `${e.lost}:${e.row.content ?? e.row.title}`)
/** `CHI=H4,O7`: chỉ chạy vài mục khi thử nhanh. Cổng kiểm không đặt biến này. */
export const section = async (title, fn) => { if (process.env.CHI && !process.env.CHI.split(',').some((x) => title.startsWith(`${x} `))) return; console.log(`\n${title}`); try { await fn() } catch (e) { check(`${title.split('—')[0].trim()} chạy được`, false, e.stack?.split('\n').slice(0, 3).join(' ')) } }
