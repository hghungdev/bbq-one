/**
 * QC10 — kho do bản ≤ 2.5.1 để lại, bỏ dở bước mã, tên ghi chú của phiên trước (specs/QC10-old-store.spec.md).
 * Sir quyết 2026-12-29: phần không rõ của ai thì KHÔNG AI được lấy, kể cả tài khoản dùng máy gần nhất.
 * Chạy: node specs/QC10-old-store.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs).
 * Kho cũ dưới đây chép đúng hình dạng mà mã 2.5.1 (13dd268) để lại, đo bằng cách chạy chính mã đó.
 */
import { createRequire } from 'node:module'
import { NET, check, local, locks, openWindow, read, reset, result, section, session, srv, ts } from './notes-lib.mjs'

/** Nạp một mô-đun mà notes-lib giả sẵn, bằng mã thật (không gọi máy chủ). */
const realModule = (file) => { const mod = { exports: {} }; new Function('require', 'module', 'exports', ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)((s) => (s.endsWith('supabase') ? { supabase: {} } : s.endsWith('withTimeout') ? { withTimeout: (p) => p } : createRequire(import.meta.url)(s)), mod, mod.exports); return mod.exports }

const OWNER = 'bbqone_data_owner_user_id', MARK = 'bbqone_account_rows', STASH = 'bbqone_foreign_stash_v1', OLD = 'bbqone_old_rows', FLAG = 'bbq_auth_logged_in', BACKUPS = 'bbqone_conflict_backups'
const TABLES = ['folders', 'notes', 'note_bodies', 'calendar_events'], server = () => JSON.stringify(TABLES.map((t) => srv[t]))
const T1 = '2026-12-20T03:00:00.000Z', T2 = '2026-12-24T03:00:00.000Z', TS = '2026-12-01T00:00:00.000Z'
const unsent = { synced_at: null, __synced: false }, both = (r) => [r, { ...r, user_id: '' }]
const note = (id, title, folder_id, at = T1) => ({ id, title, folder_id, tags: [], created_at: at, updated_at: at, ...unsent }), text = (id, note_id, content, at = T1) => ({ id, note_id, label: '', content, position: 0, created_at: at, updated_at: at, ...unsent })
const event = (id, title, at = T1) => ({ id, event_date: '2026-12-30', title, description: '', is_done: false, position: 0, color: null, start_time: null, end_time: null, created_at: at, updated_at: at, ...unsent })
/** A dùng 2.5.1. `rows`: A còn đồ chưa gửi · `older`: sau đó có người viết lúc chưa đăng nhập, vẫn ở bản cũ. */
async function store251({ flag = false, rows = false, older = false, owner = 'A', book = true } = {}) {
  local.m.clear(); session.m.clear(); locks.clear(); srv.fail = null; srv.user = null; srv.mfa = false
  const put = (key, cacheKey, pairs) => { local.m.set(key, pairs.map(([r]) => r)); local.m.set(cacheKey, pairs.map(([, c]) => c)) }
  put('bbqone_local_folders', 'folders_cache', older ? [both({ id: 'fK', name: 'CŨ-K-mục', position: 0, is_secure: false, secure_salt: null, pbkdf2_iterations: 600000, secure_verifier_enc: null, created_at: T2, updated_at: T2, __synced: false })] : [])
  put('bbqone_local_notes', 'notes_cache', [...(rows ? [both(note('nOff', 'CŨ-A-tên', 'F'))] : []), ...(older ? [both(note('nK', 'CŨ-K-tên', 'fK', T2))] : [])])
  put('bbqone_local_note_bodies', 'note_bodies_cache', [...(rows ? [[text('bOff', 'nOff', ''), { ...text('bOff', 'nOff', '<p>CŨ-A-thân</p>'), updated_at: T2, user_id: '' }]] : []), ...(older ? [both(text('bK', 'nK', '<p>CŨ-K-thân</p>', T2))] : [])])
  put('bbqone_local_calendar_events', 'calendar_events_cache', [...(rows ? [both(event('eA', 'CŨ-A-lịch'))] : []), ...(older ? [both(event('eK', 'CŨ-K-lịch', T2))] : [])])
  if (rows) { // sửa lúc mất mạng một ghi chú đã có trên máy chủ
    local.m.get('notes_cache').push({ ...srv.notes[0], updated_at: T1, synced_at: srv.notes[0].updated_at }); local.m.get('note_bodies_cache').push({ ...srv.note_bodies[0], content: '<p>CŨ-A-sửa</p>', updated_at: T1, synced_at: srv.note_bodies[0].updated_at })
    const known = { ...event('eS', 'gốc', TS), user_id: 'A', synced_at: TS }; delete known.__synced; srv.calendar_events = [known]; local.m.get('calendar_events_cache').push({ ...known, title: 'CŨ-A-đổi', updated_at: T1 }) // sự kiện có sẵn, đổi tên lúc mất mạng
  }
  if (owner) local.m.set(OWNER, owner)
  local.m.set(FLAG, flag)
  // 2.5.1 ghi sổ trước mỗi lượt gửi, cả khi mất mạng → lần sửa của A có dấu vết; 2.5.0 thì không.
  if (rows && book) { const { rememberRow } = openWindow().load('src/services/guardedUpdate.ts'); for (const [key, table] of [['notes_cache', 'notes'], ['note_bodies_cache', 'note_bodies'], ['calendar_events_cache', 'calendar_events']]) for (const r of local.m.get(key)) if (r.synced_at) await rememberRow(table, r) }
}
/** `clearSearch` = một action của cửa sổ đó → Pinia lấy đúng bộ store của nó. */
const owners = (w) => { w.notes.clearSearch(); return w.load('src/composables/settleDataOwner.ts') }, oldStore = (w) => w.load('src/services/localFirst/oldStore.service.ts')
const as = (w, id) => { const last = local.m.get(OWNER); w.signIn(id); if (last) local.m.set(OWNER, last); else local.m.delete(OWNER) }
const signedOut = (w) => Promise.all([w.folders.loadAll(true), w.notes.loadAll(true), w.calendar.loadAll(true)])
/** Như App.vue: mở app khi không có phiên. */
const open = async () => { locks.clear(); const w = openWindow(); w.auth.session = w.auth.user = null; await w.auth.init(); await owners(w).leaveAccount(); await signedOut(w); return w }
const push = async (w) => { w.notes.clearSearch(); await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local'); await w.sync.syncFromCache(w.load('src/utils/accountSession.ts').resolveAccountForPush); await Promise.all([w.folders.loadAll(), w.notes.loadAll(), w.calendar.loadAll()]) }
const signIn = async (w, id) => { as(w, id); await w.load('src/utils/accountSession.ts').writeAccountStatus(id, null); await owners(w).settleDataOwner(id); await push(w) }
const signOut = async (w) => { owners(w); await w.auth.logout(); srv.user = null; await owners(w).leaveAccount(); await signedOut(w) }
const swap = () => { const mine = TABLES.map((t) => srv[t]); for (const t of TABLES) srv[t] = []; return () => TABLES.forEach((t, i) => { srv[t] = mine[i] }) }
const NEW = ['MỚI-mục', 'MỚI-tên', 'MỚI-thân', 'MỚI-lịch'], hits = (s) => NEW.filter((x) => s.includes(x)).length
const writes = async (w) => { owners(w); const f = await w.folders.createFolder(NEW[0]); await w.notes.createNote(f.id, NEW[1], () => false, { note: 'new-n', body: 'new-b' }); await w.notes.updateBody('new-b', { content: `<p>${NEW[2]}</p>` }); await w.calendar.createEvent({ event_date: '2026-12-31', title: NEW[3], description: '' }) }
const ram = (w) => JSON.stringify([w.folders.folders, w.notes.notes, w.notes.bodies, w.calendar.events])
/** Mọi thứ màn hình, thanh địa chỉ, sao lưu, đồng bộ đọc được: cả kho trừ ngăn mang tên người và phần cất riêng. */
const openStore = () => JSON.stringify([...local.m].filter(([k]) => ![STASH, OLD, BACKUPS].includes(k)))
const box = () => JSON.stringify(local.m.get(OLD) ?? null), stashOf = (id) => JSON.stringify(local.m.get(STASH)?.[id] ?? null)

for (const flag of [true, false]) for (const rows of [false, true]) for (const again of [false, true]) {
  await section(`O1 — 2.5.1 ${flag ? 'còn đăng nhập' : 'đã đăng xuất'}, ${rows ? 'còn' : 'không còn'} đồ chưa gửi, ${again ? 'đóng mở lại' : 'giữ cửa sổ'} (ca của Astra)`, async () => {
    await reset(); await store251({ flag, rows })
    let w = await open(); check('chưa ai đăng nhập: không thấy gì của A', !/CŨ-A/.test(ram(w) + openStore()), (ram(w) + openStore()).match(/.{30}CŨ-A.{9}/)?.[0]); check('kho mới có dấu', local.m.get(MARK) === '', local.m.get(MARK))
    await writes(w); if (again) w = await open(); check('viết được, đóng mở lại vẫn thấy', hits(ram(w)) === 4, hits(ram(w)))
    const back = swap(); await signIn(w, 'B'); check('B đăng nhập: thấy đủ, máy chủ nhận dưới tên B', hits(ram(w)) === 4 && hits(server()) === 4 && !/"user_id":"A"/.test(server()), [hits(ram(w)), hits(server())]); check('B không nhận gì của A', !/CŨ-A/.test(ram(w) + server() + openStore())); check('không có chữ nào của B trong phần của A', hits(stashOf('A') + box()) === 0)
    await signOut(w); back(); await signIn(w, 'A'); check('A về: không có chữ nào của B', hits(ram(w) + server()) === 0); if (rows) check('A về: ghi chú viết trong thư mục trên máy chủ và lần sửa ghi chú có sẵn tự về', ['CŨ-A-tên', 'CŨ-A-thân', 'CŨ-A-sửa', 'CŨ-A-đổi'].every((x) => server().includes(x)), ['CŨ-A-tên', 'CŨ-A-thân', 'CŨ-A-sửa', 'CŨ-A-đổi'].filter((x) => !server().includes(x)))
    if (rows) check(flag ? 'A về: sự kiện cũng tự về' : 'sự kiện không rõ của ai: chưa tự vào A', /CŨ-A-lịch/.test(server()) === flag && /CŨ-A-lịch/.test(box()) === !flag)
  })
}

const LEFT = ['CŨ-K-mục', 'CŨ-K-tên', 'CŨ-K-thân', 'CŨ-K-lịch', 'CŨ-A-lịch'], guestCopy = { id: 'x', kind: 'note', row: { id: 'nK', title: 'CŨ-K bản cất' }, at: T2, lost: 'mine', owner: '' }, copyOfA = { ...guestCopy, id: 'y', row: { id: 'nA', title: 'BẢN CẤT CỦA A' }, owner: 'A' }
await section('O2 — phần không rõ của ai: giữ riêng, không ai lấy được', async () => {
  await reset(); await store251({ rows: true, older: true }); local.m.set(BACKUPS, [guestCopy, copyOfA]); let w = await open(); const S = oldStore(w), whole = () => LEFT.every((x) => box().includes(x)) && /CŨ-K bản cất/.test(box())
  check('O2.1 cất riêng đủ, gồm cả bản xung đột, không xóa', whole(), LEFT.filter((x) => !box().includes(x))); check('O2.2 không hiện, không nằm trong kho đang mở', !/CŨ-/.test(ram(w) + openStore()))
  check('O2.3 cái chắc của A thì vào ngăn của A, không nằm trong phần chưa rõ', /CŨ-A-đổi/.test(stashOf('A')) && /CŨ-A-tên/.test(stashOf('A')) && /CŨ-A-thân/.test(stashOf('A')) && /CŨ-A-sửa/.test(stashOf('A')) && !/CŨ-A-(tên|thân|sửa|đổi)/.test(box()) && !/CŨ-K/.test(stashOf('A')))
  check('O2.4 danh sách xung đột: của A còn nguyên, của lúc chưa đăng nhập đã rời đi', JSON.stringify(local.m.get(BACKUPS).map((e) => e.id)) === '["y"]' && (await w.conflict.listConflictBackups('')).length === 0)
  const file = w.load('src/services/backupFile.service.ts'); check('O2.5 file sao lưu không có phần này', !/CŨ-/.test(JSON.stringify(await file.readBackupData('local'))))
  globalThis.URL.createObjectURL ??= () => 'blob:x'; chrome.downloads = { download: async () => 1 }; const before = box(); await file.applyRestore(await file.readBackupData('local'), { now: new Date() }); check('O2.6 khôi phục từ file không đụng tới', box() === before && local.m.get(MARK) === '')
  for (const who of ['', 'A', 'B']) check(`O2.7 ${who || 'chưa đăng nhập'}: chỉ biết là còn giữ, không số mục, ngày, tên`, JSON.stringify(await S.oldRowsNotice(who)) === '{"hidden":false}', await S.oldRowsNotice(who))
  const back = swap(); await signIn(w, 'B'); check('O2.8 tài khoản khác vào: không thấy, không gửi', !/CŨ-/.test(server() + ram(w)) && whole()); await signOut(w); back()
  await signIn(w, 'A'); check('O2.9 đúng tài khoản dùng máy trước khi cập nhật vào: cũng không thấy, không gửi', !/CŨ-K|CŨ-A-lịch/.test(server() + ram(w) + openStore()) && whole(), (server() + ram(w)).match(/.{20}CŨ-(K|A-lịch).{10}/)?.[0]); check('O2.10 … nhưng phần chắc của A đã về đủ', ['CŨ-A-tên', 'CŨ-A-thân', 'CŨ-A-sửa', 'CŨ-A-đổi'].every((x) => server().includes(x)))
  await S.hideOldRowsNotice('A'); check('O2.11 bấm ×: ẩn với người đó, người khác vẫn thấy, dữ liệu còn', (await S.oldRowsNotice('A')).hidden && !(await S.oldRowsNotice('')).hidden && whole()); await signOut(w); w = await open(); await signIn(w, 'A'); await signOut(w); check('O2.12 ra vào, đóng mở lại: vẫn còn nguyên', whole() && !/CŨ-K|CŨ-A-lịch/.test(server() + openStore() + stashOf('A')))
  const code = ['composables/settleDataOwner', 'App', 'pages/App', 'stores/oldRows', 'services/localFirst/dataOwner.service', 'services/localFirst/syncEngine.service', 'background'].map((f) => { try { return read(`src/${f}.ts`) } catch { return read(`src/${f}.vue`) } }).join('\n'); check('O2.13 trong mã chỉ oldStore.service đọc và ghi khóa này (store giao diện chỉ nghe nó đổi)', (code.match(/BBQ_OLD_ROWS_KEY/g) ?? []).length === 2 && !/\.get\(BBQ_OLD_ROWS_KEY/.test(code), code.match(/BBQ_OLD_ROWS_KEY/g))
})

await section('O6 — chỉ còn bản xung đột (ca của Astra)', async () => {
  for (const flag of [false, true]) {
    await reset(); await store251({ flag }); local.m.set(BACKUPS, [guestCopy, copyOfA]); let w = await open(); const name = flag ? 'A còn đăng nhập ở bản cũ' : 'A đã đăng xuất'
    check(`O6.1 ${name}: giữ riêng, và có báo là còn giữ`, /CŨ-K bản cất/.test(box()) && (await oldStore(w).oldRowsNotice('')) !== null, box()); check(`O6.2 ${name}: không ai thấy trong danh sách xung đột`, (await w.conflict.listConflictBackups('')).length === 0); await signIn(w, 'A'); const list = await w.conflict.listConflictBackups('A'); check(`O6.3 ${name}: A chỉ thấy bản của A`, list.length === 1 && list[0].id === 'y', list)
  }
  await reset(); await store251(); local.m.set(BACKUPS, [copyOfA]); const w = await open(); check('O6.4 không có gì chưa rõ: không báo gì, bản của A còn', box() === 'null' && (await oldStore(w).oldRowsNotice('')) === null && local.m.get(BACKUPS).length === 1)
})

await section('H4 — bản cũ: phần sửa chưa gửi trên ghi chú có sẵn của A, không rõ ai sửa (Astra, 11A)', async () => {
  const cloud = () => server().includes('gốc A') && server().includes('Tên A'), back = async (w) => { await signIn(w, 'A'); return server() + ram(w) }
  await reset(); await store251({ rows: true, book: false }); let w = await open(); check('H4.1 kho 2.5.0, A đã đăng xuất: phần sửa ghi chú và sự kiện có sẵn được giữ riêng, có báo', /CŨ-A-sửa/.test(box()) && /CŨ-A-đổi/.test(box()) && !/CŨ-A-(sửa|đổi)/.test(stashOf('A')) && (await oldStore(w).oldRowsNotice('')) !== null, stashOf('A').slice(0, 200)); const seen = await back(w)
  check('H4.2 A vào: bản trên mây còn nguyên, trên máy chủ và trên màn hình; phần sửa không tự ghi đè, không hiện, không mất', !/CŨ-A-(sửa|đổi)/.test(seen) && cloud() && srv.calendar_events.some((e) => e.id === 'eS' && e.title === 'gốc') && /CŨ-A-sửa/.test(box()) && /CŨ-A-đổi/.test(box()), seen.match(/CŨ-A-[^"<]*/g)); check('H4.3 … ghi chú A viết mới, gõ nội dung lúc đang đăng nhập: vẫn về A như trước', /CŨ-A-tên/.test(seen) && /CŨ-A-thân/.test(seen))
  await reset(); await store251({ rows: true }); w = await open(); const own = await back(w); check('H4.4 kho 2.5.1, sổ lượt gửi có đúng nội dung đó: là A tự sửa, tự về và gửi đi', /CŨ-A-sửa/.test(server()) && /CŨ-A-đổi/.test(server()) && !/CŨ-A-(sửa|đổi)/.test(box()), own.match(/CŨ-A-[^"<]*/g))
  await reset(); await store251({ rows: true }); local.m.set('note_bodies_cache', local.m.get('note_bodies_cache').map((b) => (b.id === 'bA' ? { ...b, content: '<p>CŨ-A-sửa CŨ-K-gõ-đè</p>', updated_at: T2 } : b))); w = await open(); const over = await back(w); check('H4.5 A đã sửa, rồi người khác sửa đè lên: nội dung không còn khớp sổ → giữ riêng cả, bản trên mây còn nguyên', !/CŨ-K/.test(over) && !/CŨ-A-sửa/.test(over) && cloud() && /CŨ-K-gõ-đè/.test(box()), over.match(/CŨ-[^"<]*/g))
  await reset(); await store251(); for (const key of ['bbqone_local_notes', 'notes_cache']) local.m.set(key, [{ ...note('nT', 'CŨ-chỉ tên', 'F'), ...(key === 'notes_cache' ? { user_id: '' } : {}) }]); for (const key of ['bbqone_local_note_bodies', 'note_bodies_cache']) local.m.set(key, [{ ...text('bT', 'nT', ''), ...(key === 'note_bodies_cache' ? { user_id: '' } : {}) }]); w = await open(); const only = await back(w); check('H4.6 ghi chú mới trong thư mục trên mây mà chỉ có tên, không dấu vết ai viết: giữ riêng', !/CŨ-chỉ tên/.test(only) && /CŨ-chỉ tên/.test(box()), stashOf('A').slice(0, 200))
  const PASS = 'Khoa-thu-muc-2026'; let v = await reset(); await v.load('src/utils/accountSession.ts').writeAccountStatus('A', null); await owners(v).settleDataOwner('A'); await v.secure.enableSecureFolder('F', PASS, PASS); srv.fail = () => NET; await v.notes.updateBody('bA', { content: '<p>MẬT sửa</p>' }, '<p>gốc A</p>').catch(() => {}); srv.fail = null; for (const k of [...local.m.keys()]) if (/^bbqone_(own_writes|account_rows)/.test(k)) local.m.delete(k); local.m.set(FLAG, false); session.m.clear(); srv.user = null; w = await open(); await signIn(w, 'A'); await w.secure.unlockFolder('F', PASS); check('H4.7 bản mã của thư mục bảo mật: phải có mật khẩu mới viết được → vẫn về A', /MẬT sửa/.test(ram(w)) && !/MẬT/.test(server()) && box() === 'null', [box().slice(0, 120), ram(w).slice(0, 200)])
  await reset(); await store251({ rows: true, book: false }); local.m.set('notes_cache', local.m.get('notes_cache').map((n) => (n.id === 'nA' ? { ...n, title: 'CŨ-tên bị đổi' } : n))); w = await open(); const named = await back(w); check('H4.9 tên ghi chú có sẵn bị sửa, không rõ ai sửa: tên trên mây còn nguyên, bản sửa giữ riêng', !/CŨ-tên bị đổi/.test(named) && /Tên A/.test(server()) && /CŨ-tên bị đổi/.test(box()))
  const two = (own) => { local.m.get('bbqone_local_note_bodies').push({ ...text('bOff2', 'nOff', '<p>CŨ-K-phần hai</p>'), updated_at: T2 }); local.m.get('note_bodies_cache').push({ ...text('bOff2', 'nOff', '<p>CŨ-K-phần hai</p>'), updated_at: T2, user_id: '' }); void own }
  await reset(); await store251({ rows: true }); two(); w = await open(); const both2 = await back(w); check('H4.10 ghi chú mới có một phần do A gõ, một phần do người khác gõ lúc chưa đăng nhập: giữ riêng cả ghi chú', !/CŨ-K-phần hai/.test(both2) && !/CŨ-A-tên/.test(both2) && /CŨ-A-thân/.test(box()) && /CŨ-K-phần hai/.test(box()), both2.match(/CŨ-[^"<]*/g))
  await reset(); await store251({ rows: true }); for (const [key, own] of [['bbqone_local_folders', {}], ['folders_cache', { user_id: '' }]]) local.m.set(key, [{ id: 'fM', name: 'CŨ-mục máy', position: 0, is_secure: false, secure_salt: null, pbkdf2_iterations: 600000, secure_verifier_enc: null, created_at: T1, updated_at: T1, __synced: false, ...own }]); for (const key of ['bbqone_local_notes', 'notes_cache']) local.m.set(key, local.m.get(key).map((n) => (n.id === 'nOff' ? { ...n, folder_id: 'fM' } : n))); w = await open(); const there = await back(w); check('H4.11 ghi chú nằm trong thư mục tạo trên máy, không rõ thư mục của ai: giữ riêng cùng thư mục', !/CŨ-A-tên|CŨ-mục máy/.test(there) && /CŨ-A-tên/.test(box()) && /CŨ-mục máy/.test(box()), there.match(/CŨ-[^"<]*/g))
  for (const what of ['thư mục', 'thẻ']) { v = await reset(); await v.load('src/utils/accountSession.ts').writeAccountStatus('A', null); await owners(v).settleDataOwner('A'); await v.secure.enableSecureFolder('F', PASS, PASS); await v.notes.persistCache(); srv.folders.push({ ...srv.folders[0], id: 'G', name: 'Khác' }); for (const k of [...local.m.keys()]) if (/^bbqone_(own_writes|account_rows)/.test(k)) local.m.delete(k); const sealed = local.m.get('notes_cache').find((n) => n.id === 'nA').title; local.m.set('notes_cache', local.m.get('notes_cache').map((n) => (n.id === 'nA' ? { ...n, ...(what === 'thẻ' ? { tags: ['CŨ-K-thẻ'] } : { folder_id: 'G' }), updated_at: new Date().toISOString() } : n))); local.m.set(FLAG, false); session.m.clear(); srv.user = null; w = await open(); await back(w); const nA = srv.notes.find((n) => n.id === 'nA')
    check(`H4.12 tên là bản mã mà chỉ ${what} bị đổi: bản mã chỉ chứng minh cái tên, không chứng minh ${what} → trên mây giữ nguyên, phần đổi giữ riêng (11A H11)`, sealed !== 'Tên A' && nA.folder_id === 'F' && nA.tags.length === 0 && new RegExp(what === 'thẻ' ? 'CŨ-K-thẻ' : '"folder_id":"G"').test(box()), [nA.folder_id, nA.tags, box().slice(0, 160)]) }
  v = await reset(); await v.load('src/utils/accountSession.ts').writeAccountStatus('A', null); await owners(v).settleDataOwner('A'); await v.secure.enableSecureFolder('F', PASS, PASS); srv.fail = () => NET; await v.notes.createNote('F', 'MẬT mới', () => false, { note: 'nM', body: 'bM' }); srv.fail = null; for (const k of [...local.m.keys()]) if (/^bbqone_(own_writes|account_rows)/.test(k)) local.m.delete(k); local.m.set(FLAG, false); session.m.clear(); srv.user = null; w = await open(); await back(w); await w.secure.unlockFolder('F', PASS); check('H4.13 ghi chú mới chỉ có tên, là bản mã, chưa ai đụng từ lúc tạo: vẫn về A', /MẬT mới/.test(ram(w)) && box() === 'null', box().slice(0, 160))
  await reset(); await store251({ flag: true, rows: true, book: false }); w = await open(); await back(w); check('H4.8 lần cuối ở bản cũ A còn đăng nhập: của A, về đủ', /CŨ-A-sửa/.test(server()) && /CŨ-A-đổi/.test(server()) && box() === 'null')
})

await section('O8 — bản xung đột do 2.5.0 cất, không ghi chủ (11A H1)', async () => {
  const nameless = (id, row) => ({ id, kind: 'note_body', row: { id: `r${id}`, note_id: 'nA', content: '<p>BÍ MẬT CỦA A</p>', ...row }, at: T1 }), ids = async (w, who) => (await w.conflict.listConflictBackups(who)).map((e) => e.id).sort().join()
  for (const flag of [true, false]) {
    await reset(); await store251({ flag }); local.m.set(BACKUPS, [nameless('p', { user_id: 'A' }), nameless('q', {}), copyOfA]); const name = flag ? 'A còn đăng nhập ở bản cũ' : 'A đã đăng xuất ở bản cũ'
    let w = await open(); check(`O8.1 ${name}: chưa ai đăng nhập không thấy`, (await ids(w, '')) === ''); check(`O8.2 ${name}: bản nào cũng có tên chủ ngay sau khi nâng cấp`, local.m.get(BACKUPS).every((e) => e.owner === 'A') && box() === 'null', local.m.get(BACKUPS).map((e) => e.owner))
    const back = swap(); await signIn(w, 'B'); const now = await ids(w, 'B'); w = openWindow(); as(w, 'B'); await owners(w).settleDataOwner('B'); check(`O8.3 ${name}, B vào rồi mở lại app: không thấy bản của A`, now === '' && (await ids(w, 'B')) === '' && (await ids(w)) === '', [now, await ids(w, 'B')])
    await signOut(w); back(); await signIn(w, 'A'); check(`O8.4 ${name}, A về: còn đủ`, (await ids(w, 'A')) === 'p,q,y', await ids(w, 'A'))
  }
  await reset(); await store251({ owner: null }); local.m.set(BACKUPS, [nameless('p', { user_id: 'A' }), nameless('q', {})]); let w = await open(); await signIn(w, 'B'); check('O8.5 máy không ghi chủ, bản cất có mang tên: theo tên đó', (await ids(w, 'B')) === '' && local.m.get(BACKUPS).every((e) => e.owner === 'A'))
  await reset(); await store251({ owner: null }); local.m.set(BACKUPS, [nameless('q', {}), { ...guestCopy, id: 'k' }]); w = await open(); check('O8.6 không có gì cho biết của ai: giữ riêng, có báo; bản của lúc chưa đăng nhập vẫn thấy', /BÍ MẬT/.test(box()) && (await oldStore(w).oldRowsNotice('')) !== null && (await ids(w, '')) === 'k', [box(), await ids(w, '')]); await signIn(w, 'B'); check('O8.7 … B vào: không thấy', (await ids(w, 'B')) === 'k')
  await reset(); await store251(); local.m.set(BACKUPS, [nameless('p', { user_id: 'B' }), nameless('q', {})]); w = await open(); check('O8.9 bản cất mang tên người khác chủ máy: theo tên trên hàng', JSON.stringify(local.m.get(BACKUPS).map((e) => e.owner)) === '["B","A"]', local.m.get(BACKUPS).map((e) => e.owner))
  await reset(); await store251(); local.m.delete(MARK); local.m.set(BACKUPS, [nameless('q', {})]); w = openWindow(); check('O8.8 chưa kịp định đoạt: không hiện cho ai', (await ids(w, 'A')) === '' && (await ids(w, 'B')) === '' && (await ids(w, '')) === '')
})

await section('O9 — danh sách bản sao lưu dấu trang trên mây (11A H2)', async () => {
  const CACHE = 'bookmarks_cache', mark = (who, label) => ({ id: `k${label}`, user_id: who, label, tree_json: [{ id: '1', title: 'Thanh', children: [{ id: '2', title: `${label} trang`, url: 'https://example.com/' }] }], browser_hint: 'chrome', created_at: T1, encrypted: false }), ofA = mark('A', 'RIÊNG-A'), ofB = mark('B', 'RIÊNG-B')
  const offline = async (fn) => { navigator.onLine = false; try { return await fn() } finally { navigator.onLine = true } }, sees = (w) => w.marks.backups.map((b) => b.label).join(), onDisk = () => /RIÊNG-A/.test(JSON.stringify(local.m.get(CACHE) ?? null))
  const bIn = async (w) => { srv.bookmark_backups = [ofB]; await signIn(w, 'B'); return w }
  const aIn = async () => { const w = await reset(); await owners(w).settleDataOwner('A'); srv.bookmark_backups = [ofA]; await w.marks.loadBackups(); return w }
  let w = await aIn(); check('O9.1 A thấy bản của mình, mất mạng vẫn thấy', sees(w) === 'RIÊNG-A' && (await offline(async () => { w.marks.backups = []; await w.marks.loadBackups(); return sees(w) })) === 'RIÊNG-A')
  session.m.clear(); srv.user = null; w = await open(); check('O9.2 tắt Chrome (hết phiên), mở lại: không còn trên đĩa', !onDisk()); await bIn(w); await offline(() => w.marks.loadBackups()); check('O9.3 … B vào, mất mạng, mở tab: không thấy bản của A', !/RIÊNG-A/.test(sees(w)), sees(w)); await w.marks.loadBackups(); check('O9.4 … có mạng: thấy bản của B', sees(w) === 'RIÊNG-B')
  for (const flag of [true, false]) { await reset(); await store251({ flag }); local.m.set(CACHE, [ofA]); w = await open(); const gone = !onDisk(); await bIn(w); await offline(() => w.marks.loadBackups()); check(`O9.5 nâng cấp, ${flag ? 'A còn đăng nhập' : 'A đã đăng xuất'} ở bản cũ, B vào, mất mạng: không thấy, không còn trên đĩa`, gone && !/RIÊNG-A/.test(sees(w)), [gone, sees(w)]) }
  w = await aIn(); w.marks.selectedBackupId = ofA.id; await signOut(w); check('O9.6 đăng xuất: màn hình và đĩa đều hết', sees(w) === '' && w.marks.selectedBackupId === null && !onDisk(), [sees(w), onDisk()])
  w = await aIn(); const w2 = openWindow(); as(w2, 'B'); srv.bookmark_backups = [ofB]; await owners(w2).settleDataOwner('B'); as(w, 'B'); await owners(w).settleDataOwner('B'); check('O9.7 B vào ở cửa sổ khác: cửa sổ này cũng quên danh sách của A', sees(w) === '', sees(w))
  w = await aIn(); srv.during = async (op) => { if (op === 'select bookmark_backups') { srv.during = null; await signOut(w) } }; await w.marks.loadBackups(); check('O9.8 đăng xuất lúc danh sách đang tải: kết quả về muộn bị bỏ', sees(w) === '' && !onDisk(), [sees(w), onDisk()])
  w = await aIn(); await signOut(w); local.m.set(CACHE, [ofA]); await signIn(w, 'B'); check('O9.9 cửa sổ cũ ghi muộn lên đĩa: lượt đăng nhập sau dọn', !onDisk()); local.m.set(CACHE, [ofA, ofB]); await offline(() => w.marks.loadBackups()); check('O9.10 … còn sót nữa thì cũng chỉ hiện hàng mang đúng tên', sees(w) === 'RIÊNG-B', sees(w))
  // 11B B1: đăng nhập ngay tại tab Dấu trang, danh sách của lúc chưa đăng nhập còn trên màn hình
  for (const [name, when] of [['đăng nhập rồi mới xóa', 'trước'], ['xóa rồi đăng nhập ngay', 'sau']]) for (const how of ['hoàn tác', 'máy chủ không cho xóa']) {
    await reset({ signedIn: null }); w = await open(); local.m.set('bbqone_local_bookmarks', [{ ...mark('', 'KHÁCH'), __synced: false }]); await w.marks.loadBackups(); const enter = async () => { as(w, 'B'); await owners(w).settleDataOwner('B') }
    if (when === 'trước') await enter(); await w.marks.deleteBackup('kKHÁCH'); if (when === 'sau') await enter(); if (how === 'hoàn tác') await srv.undo.undo(); else { w.load('src/services/bookmarks.service.ts').bookmarksService.deleteBackup = async () => { throw new Error('máy chủ từ chối') }; await srv.undo.commit() }
    check(`O9.12 ${name}, ${how}: dòng hiện lại, mang tên người vừa vào`, sees(w) === 'KHÁCH' && w.marks.backups[0].user_id === 'B' && (how === 'hoàn tác' || !!w.marks.error), [sees(w), w.marks.backups[0]?.user_id, w.marks.error])
  }
  await reset({ signedIn: null }); w = await open(); local.m.set('bbqone_local_bookmarks', [{ ...mark('', 'KHÁCH'), __synced: false }]); await w.marks.loadBackups(); as(w, 'B'); await owners(w).settleDataOwner('B'); check('O9.16 đăng nhập tại chỗ: dòng còn đó, giờ mang tên người vừa vào', sees(w) === 'KHÁCH' && w.marks.backups[0].user_id === 'B')
  w = await aIn(); local.m.set('bbqone_local_bookmarks', [{ ...mark('', 'RIÊNG-A-chưa-gửi'), __synced: false }]); w.auth.session = w.auth.user = null; srv.user = null; local.m.set(FLAG, false); await w.marks.loadBackups(); check('O9.14 phiên vừa mất, kho chưa cất xong: bản chưa gửi của A không hiện như của khách', sees(w) === '', sees(w)); await owners(w).leaveAccount(); await w.marks.loadBackups(); check('O9.15 … cất xong: danh sách của khách, trống', sees(w) === '' && /RIÊNG-A-chưa-gửi/.test(stashOf('A')))
  w = await aIn(); await w.marks.deleteBackup(ofA.id); await signOut(w); await srv.undo.undo(); check('O9.13 A xóa rồi đăng xuất, người khác bấm Hoàn tác: không hiện lại bản của A', sees(w) === '', sees(w))
  w = await aIn(); w = openWindow(); w.auth.session = { __offlineHydrated: true }; w.auth.user = null; await offline(() => w.marks.loadBackups()); check('O9.11 A mở app lúc mất mạng (chưa đọc được tên): vẫn thấy bản của mình', sees(w) === 'RIÊNG-A', sees(w))
})

await section('O10 — sổ kiểm mọi khóa trên máy: người vào sau không nhận gì của người trước', async () => {
  // Thêm khóa mới mà chưa xếp loại → test đỏ. 'chung' = của máy, không có chữ của ai · 'dọn' = phải hết khi người đó rời đi · 'tên' = mỗi mục ghi chủ hoặc id thư mục, có test riêng.
  const KIND = {
    chung: ['last_sync', 'active_tab', 'bookmark_last_tree_hash', 'bbqone_bookmark_restore', 'bbq_pending_route', FLAG, 'ui_lang', 'bbqone_welcome_seen', 'bbqone_omnibox_mode', 'bbqone_lunar_calendar', 'bbqone_ui_theme', OWNER, MARK, 'bbqone_backup_state', 'bbqone_backup_crypto', 'bbqone_restore_epoch', 'bbqone_local_metadata'],
    dọn: ['notes_cache', 'note_bodies_cache', 'folders_cache', 'calendar_events_cache', 'bookmarks_cache', 'bbqone_local_notes', 'bbqone_local_note_bodies', 'bbqone_local_folders', 'bbqone_local_bookmarks', 'bbqone_local_calendar_events', 'bbqone_pending_delete_commits', 'bbqone_own_writes:0', 'bbqone_own_writes:63'],
    tên: [STASH, OLD, BACKUPS, 'bbqone_folder_key_changes', 'bbqone_former_salts', 'bbqone_held_drafts'],
    phiên: ['bbqone_calendar_upcoming_banner_dismissed', 'bbqone_note_editor_draft', 'bbqone_signing_out', 'bookmark_aes_raw_key_b64'], // chrome.storage.session
  }, w0 = openWindow(), keys = [...['storage', 'calendar', 'bookmark'].flatMap((f) => Object.entries(w0.load(`src/constants/${f}.ts`)).filter(([k, v]) => /_KEY$/.test(k) && typeof v === 'string').map(([, v]) => v)), ...Object.values(w0.load('src/types/localFirst.ts').LOCAL_STORAGE_KEYS), w0.conflict.BBQ_CONFLICT_BACKUPS_KEY], known = [...new Set(Object.values(KIND).flat().map((k) => k.replace(/:\d+$/, '')))] // sổ gửi chia ngăn: tên khóa thật có thêm số
  check('O10.1 khóa nào cũng đã xếp loại', keys.every((k) => known.includes(k)) && known.every((k) => keys.includes(k)), [keys.filter((k) => !known.includes(k)), known.filter((k) => !keys.includes(k))])
  const row = (key) => ({ id: `dấu-${key}`, note_id: 'x', folder_id: null, user_id: 'A', title: 'DẤU-A', label: 'DẤU-A', name: 'DẤU-A', content: 'DẤU-A', updated_at: T1, synced_at: T1, created_at: T1, __synced: true }), left = () => KIND.dọn.filter((k) => /dấu-|DẤU-A/.test(JSON.stringify(local.m.get(k) ?? null)))
  const fill = () => { for (const k of KIND.dọn) local.m.set(k, [row(k)]) }
  for (const [name, go] of [['đăng xuất rồi B vào', async (w) => { await signOut(w); return w }], ['tắt Chrome, mở lại rồi B vào', async () => { srv.user = null; session.m.clear(); return open() }], ['B vào thẳng', async (w) => w], ['nâng cấp khi A đã đăng xuất, rồi B vào', async () => { local.m.delete(MARK); local.m.set(FLAG, false); srv.user = null; return open() }], ['nâng cấp khi A còn đăng nhập, rồi B vào', async () => { local.m.delete(MARK); local.m.set(FLAG, true); srv.user = null; return open() }]]) {
    let w = await reset(); await owners(w).settleDataOwner('A'); fill(); w = await go(w); const back = swap(); as(w, 'B'); await owners(w).settleDataOwner('B'); check(`O10.2 ${name}: không khóa nào còn gì của A`, left().length === 0, left()); back()
  }
})

await section('O7 — ghi chú của A có chữ người khác gõ thêm lúc chưa đăng nhập, ở bản cũ', async () => {
  const add = (id, more) => { for (const key of ['bbqone_local_note_bodies', 'note_bodies_cache']) local.m.set(key, local.m.get(key).map((b) => (b.id === id ? { ...b, content: `<p>${more}</p>`, updated_at: '2026-12-25T03:00:00.000Z' } : b))) }
  await reset(); await store251({ rows: true }); add('bOff', 'CŨ-A-thân CŨ-K-gõ-thêm'); let w = await open(); check('O7.1 cả ghi chú được giữ riêng, không chia đôi', ['CŨ-A-tên', 'CŨ-A-thân', 'CŨ-K-gõ-thêm'].every((x) => box().includes(x)) && !/CŨ-A-tên|CŨ-K/.test(stashOf('A')), stashOf('A').slice(0, 200)); await signIn(w, 'A'); check('O7.2 A vào: không nhận chữ người khác; lần sửa của chính A ở ghi chú có sẵn vẫn về', !/CŨ-K/.test(server() + ram(w)) && /CŨ-A-sửa/.test(server()) && /CŨ-A-đổi/.test(server()))
  await reset(); await store251({ rows: true }); local.m.get('bbqone_local_note_bodies').push(text('bN', 'nA', '')); local.m.get('note_bodies_cache').push({ ...text('bN', 'nA', '<p>CŨ-A-phần mới</p>'), updated_at: T2, user_id: '' }); w = await open(); await signIn(w, 'A'); check('O7.3 phần mới A viết trong ghi chú trên máy chủ, không ai đụng: về đủ', /CŨ-A-phần mới/.test(server()))
  await reset(); await store251({ rows: true }); local.m.get('bbqone_local_note_bodies').push(text('bN', 'nA', '')); local.m.get('note_bodies_cache').push({ ...text('bN', 'nA', ''), user_id: '' }); add('bN', 'CŨ-K-phần mới'); w = await open(); await signIn(w, 'A'); check('O7.4 phần mới có người gõ lúc chưa đăng nhập: giữ riêng, ghi chú của A không bị ảnh hưởng', !/CŨ-K/.test(server()) && /CŨ-K-phần mới/.test(box()) && /CŨ-A-sửa/.test(server()))
})

await section('O3 — máy chưa ai đăng nhập, kho rất cũ', async () => {
  await reset({ signedIn: null }); let w = await open(); check('O3.1 chưa ai từng đăng nhập: giữ nguyên, thấy như cũ, không báo gì', w.notes.notes.length === 2 && w.notes.bodies.length === 2 && w.folders.folders.length === 1 && box() === 'null' && local.m.get(MARK) === '')
  await writes(w); const back = swap(); await signIn(w, 'B'); check('O3.2 … đăng nhập lần đầu: mọi thứ theo về tài khoản', hits(server()) === 4 && /Tên A/.test(server()) && box() === 'null'); back()
  await reset(); await store251({ owner: null, flag: true, rows: true }); w = await open(); check('O3.3 bản ≤ 1.3.1 chưa ghi tên chủ, còn đăng nhập: theo tên trên hàng tải về', !/CŨ-A/.test(ram(w) + openStore()) && /CŨ-A-lịch/.test(stashOf('A')))
  await reset(); await store251({ owner: null, rows: true }); w = await open(); check('O3.4 … đã đăng xuất: cất riêng', !/CŨ-A/.test(ram(w) + openStore()) && /CŨ-A-lịch/.test(box()) && local.m.get(OLD).last === 'A')
})

await section('O4 — một lần ghi, nhiều cửa sổ', async () => {
  await reset(); await store251({ rows: true, older: true }); local.m.set(BACKUPS, [guestCopy, copyOfA]); const was = JSON.stringify([...local.m]), real = local.set, touched = []
  local.set = async (o) => { if (MARK in o || OLD in o || BACKUPS in o || 'notes_cache' in o) { touched.push(Object.keys(o)); throw new Error('hết chỗ') } return real(o) }
  let w = openWindow(); const failed = await oldStore(w).settleOldStore().then(() => false, () => true); local.set = real; const kept = JSON.stringify([...local.m].filter(([k]) => k !== 'bbqone_former_salts'))
  check('O4.1 ghi hỏng (đóng app giữa chừng): chưa đổi gì, chỉ một lần ghi chứa mọi thứ', failed && kept === was && touched.length === 1 && [MARK, OLD, STASH, BACKUPS, 'notes_cache', 'bbqone_local_notes', 'folders_cache'].every((k) => touched[0].includes(k)), touched)
  w = await open(); check('O4.2 lần mở sau làm lại từ đầu, đủ', /CŨ-K-tên/.test(box()) && /CŨ-K bản cất/.test(box()) && /CŨ-A-tên/.test(stashOf('A')) && !/CŨ-/.test(openStore()))
  await reset(); await store251({ rows: true, older: true }); let sets = 0; local.set = async (o) => { if (MARK in o) sets++; return real(o) }; const [a, b] = [openWindow(), openWindow()]; await Promise.all([oldStore(a).settleOldStore(), oldStore(b).settleOldStore(), oldStore(a).settleOldStore()]); local.set = real
  check('O4.3 hai cửa sổ mở cùng lúc: chỉ cất, không trộn, không mất', /CŨ-K-tên/.test(box()) && !/CŨ-/.test(openStore()), sets); w = await open(); await writes(w); await oldStore(openWindow()).settleOldStore(); check('O4.4 chạy lại sau khi đã có chữ mới: không đụng tới chữ mới', hits(openStore()) === 4 && hits(box() + stashOf('A')) === 0)
  await reset(); await store251({ rows: true, older: true }); const slow = openWindow(), fast = openWindow(), get = local.get; local.get = async (k) => { if (Array.isArray(k) && k.includes(MARK) && k.includes('notes_cache')) { local.get = get; await oldStore(fast).settleOldStore(); await owners(fast).leaveAccount(); await writes(fast) } return get(k) }
  await oldStore(slow).settleOldStore(); local.get = get; check('O4.7 cửa sổ chậm vào khóa sau khi cửa sổ kia đã làm xong và có chữ mới: thôi', hits(openStore()) === 4 && hits(box() + stashOf('A')) === 0, hits(openStore()))
})

await section('O5 — đăng nhập nhận kho của lúc chưa đăng nhập trong một lần ghi', async () => {
  await reset(); await store251({ rows: true }); let w = await open(); await writes(w); await w.conflict.stashConflictBackup('note', { id: 'new-n', title: 'BẢN CẤT' }, 'mine'); check('O5.1 người viết thấy bản cất của mình', (await w.conflict.listConflictBackups('')).length === 1)
  const was = JSON.stringify([...local.m].filter(([k]) => k !== FLAG && k !== 'bbqone_account_crypto_status')), real = local.set; let n = 0; local.set = async (o) => { if (MARK in o || STASH in o || BACKUPS in o) { n++; throw new Error('đóng app') } return real(o) }
  as(w, 'A'); await owners(w).settleDataOwner('A').catch(() => {}); local.set = real; check('O5.2 đóng app đúng lúc ghi: chưa đổi gì, chỉ một lần ghi', n === 1 && JSON.stringify([...local.m].filter(([k]) => k !== FLAG && k !== 'bbqone_account_crypto_status')) === was, n)
  srv.user = null; w = await open(); check('O5.3 … mở lại: chữ và bản cất vẫn của lúc chưa đăng nhập', hits(ram(w)) === 4 && (await w.conflict.listConflictBackups('')).length === 1); const back = swap(); await signIn(w, 'B'); check('O5.4 đăng nhập B: bản cất đi theo hàng của nó', (await w.conflict.listConflictBackups('B')).length === 1 && hits(server()) === 4)
  await signOut(w); back(); check('O5.5 B thoát: người ngồi sau không thấy', (await w.conflict.listConflictBackups('')).length === 0); await signIn(w, 'A'); check('O5.6 A vào: đủ phần chắc của A, một lần, không có chữ của B', server().split('CŨ-A-tên').length === 2 && hits(server() + ram(w)) === 0 && (await w.conflict.listConflictBackups('A')).length === 0)
})

await section('E4 — tài khoản bật xác thực hai bước, bỏ dở ở bước nhập mã', async () => {
  const w = await reset({ signedIn: null }); await owners(w).leaveAccount(); await signedOut(w); await writes(w); owners(w)
  const flips = []; const stop = w.auth.$subscribe(() => flips.push(w.auth.isAuthenticated), { flush: 'sync' }); srv.user = 'A'; srv.mfa = true
  const { authService } = w.load('src/services/auth.service.ts'), login = authService.login; authService.login = async () => ({ session: { user: { id: 'A' } } }); const r = await w.auth.login('a@x', 'p'); authService.login = login
  check('E4.1 mới qua mật khẩu: báo cần mã, chưa một nhịp nào tính là đã đăng nhập', r.mfaRequired && !w.auth.isAuthenticated && !flips.includes(true), flips); await w.auth.cancelMfa(); srv.user = null; srv.mfa = false; await owners(w).leaveAccount(); await signedOut(w)
  check('E4.2 bấm Hủy: chữ vẫn thấy', hits(ram(w)) === 4 && hits(openStore()) === 4 && !stashOf('A').includes('MỚI'), hits(ram(w))); stop()
  const app = read('src/App.vue'); check('E4.3 App.vue: còn chờ mã thì không nhận kho; nhập đúng mã thì chạy', /if \(signedIn && session && !mfaService\.pendingIn\(session\)\) \{\s*void runSyncFlow/.test(app) && /event === 'SIGNED_IN' \|\| \(event === 'MFA_CHALLENGE_VERIFIED' && !settledHere\(session\?\.user\.id\)\)/.test(app))
  const real = realModule('src/services/mfa.service.ts').mfaService, jwt = (o) => `h.${Buffer.from(JSON.stringify(o)).toString('base64url')}.s`, ses = (aal, factors, access_token = jwt({ aal, sub: 'người dùng tiếng Việt ?>' })) => ({ access_token, user: { id: 'A', factors } }), ON = [{ status: 'verified' }]
  check('E4.4 đọc từ chính phiên: có 2FA + aal1 → chờ; aal2, không 2FA, 2FA chưa bật xong → không chờ; đọc không ra → chờ', real.pendingIn(ses('aal1', ON)) && !real.pendingIn(ses('aal2', ON)) && !real.pendingIn(ses('aal1', [])) && !real.pendingIn(ses('aal1', undefined)) && !real.pendingIn(ses('aal1', [{ status: 'unverified' }])) && real.pendingIn(ses('', ON, 'hỏng')))
  check('E4.5 gán phiên không chờ gì ở giữa', /function applySession\(next: Session \| null\): void \{/.test(read('src/stores/auth.ts')))
})

await section('E2, E3, N1 và thanh địa chỉ', async () => {
  const w = await reset(); await owners(w).settleDataOwner('A'); const mark = w.notes.sessionMark(); w.notes.loadError = 'Chưa lưu được ghi chú “TÊN CỦA A”'; w.folders.loadError = w.calendar.loadError = 'x'; await signOut(w)
  check('E2.1 đăng xuất: dòng lỗi của phiên trước không ở lại, dấu phiên đổi', !w.notes.loadError && !w.folders.loadError && !w.calendar.loadError && w.notes.sessionMark() !== mark)
  const ed = read('src/components/notes/NoteEditor.vue'); check('E2.2 khung soạn: lượt tạo của phiên trước hỏng muộn thì không in tên; chưa gửi thì không tạo trong kho người sau', /d\.started = false\s*if \(abandoned\(d\)\) return/.test(ed) && /if \(abandoned\(d\)\) \{\s*titleDraft\.value = ''\s*loadIntoEditor\(null\)\s*return/.test(ed) && /if \(unsent && abandoned\(unsent\)\) unsent = null/.test(ed))
  const salts = w.load('src/services/formerSalts.service.ts'); for (let i = 0; i < 20; i++) await salts.rememberFormerSalts([{ id: 'F', is_secure: true, secure_salt: `s${i}`, pbkdf2_iterations: 600000 }]); check('E3 đổi mật khẩu 20 lần, lần nào cũng để sau: salt lúc viết vẫn còn', (await salts.formerSalts('F')).some((s) => s.salt === 's0'), (await salts.formerSalts('F')).length)
  check('S1b lượt tạo của phiên cũ kết thúc (được hay hỏng): không xóa nháp, báo App áp lại', /if \(!d\.left \|\| abandoned\(d\)\) return\s*dropNewDraft\(d\)/.test(ed) && /creatingIds\.delete\(d\.noteId\)\s*if \(abandoned\(d\)\) notesStore\.freedDrafts\+\+/.test(ed) && /watch\(\(\) => notes\.freedDrafts, \(\) => void maybeRestoreNoteDraft\(\)\)/.test(read('src/pages/App.vue')))
  const page = read('src/pages/App.vue'); check('S1 nháp ghi lúc phiên vừa hết mà kho chưa cất xong vẫn mang tên người đó; cất xong mới là của lúc chưa đăng nhập', /if \(!isAuthenticated\.value\) return setDraftAccount\(storeOpenedFor\(\) \?\? ''\)/.test(page) && /if \(isAuthenticated\.value\) return\s*await noteDraftAccount\(\)\s*await Promise\.all/.test(page))
  const app = read('src/pages/App.vue'); check('N1 hộp hỏi đang mở thì chưa ghi là đang đăng xuất; chọn rồi mới ghi', /await markSigningOut\(false\)\s*signOutLosesText\.value = true/.test(app) && /async function signOutNow\(\): Promise<void> \{\s*await markSigningOut\(true\)/.test(app))
  const bg = read('src/background.ts'); check('T1 thanh địa chỉ: định đoạt kho cũ trước khi đọc; hết phiên mà kho chưa cất thì không gợi ý', /await settleOldStore\(\)[^\n]*\n\s*const r = await chrome\.storage\.local\.get\(OMNIBOX_KEYS\)/.test(bg) && /const signedOut = typeof owner === 'string' && owner !== '' && \(await authService\.storedUserId\(\)\) !== owner/.test(bg) && /signedOut \? \[\]/.test(bg))
  const i18n = ['vi', 'en'].map((l) => (read(`src/i18n/${l}.ts`).match(/'oldRows\.[a-zA-Z]+'/g) ?? []).sort().join()); check('T2 chữ mới có đủ vi và en', i18n[0] === i18n[1] && i18n[0].split(',').length === 6, i18n)
  check('T3 sao lưu xong mà còn phần cũ: nói rõ file không có phần đó; Cài đặt dặn đừng gỡ tiện ích', /oldRows\.notice \? `\. \$\{t\('oldRows\.notInBackup'\)\}`/.test(read('src/components/backup/BackupSettingsSection.vue')) && /oldRows\.keepApp/.test(read('src/components/layout/SettingsModal.vue')))
})

console.log(result.bad === 0 ? '\n✅ QC10 đạt' : `\n❌ QC10 hỏng ${result.bad} ca`)
process.exit(result.bad === 0 ? 0 : 1)
