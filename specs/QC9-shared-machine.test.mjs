/**
 * QC9 — máy dùng chung, đăng xuất dở dang, mật khẩu thư mục đổi lúc máy này vắng mặt (specs/QC9-shared-machine.spec.md).
 * Chạy: node specs/QC9-shared-machine.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs).
 */
import { NET, body, check, local, locks, openWindow, read, reset, result, section, session, srv, wait } from './notes-lib.mjs'

const P1 = 'Khoa-thu-muc-2026', P2 = 'Khoa-moi-2027-abc', P3 = 'Khoa-ba-2028-xyz'
const C = openWindow().crypto, OWNER = 'bbqone_data_owner_user_id', MARK = 'bbqone_account_rows', STASH = 'bbqone_foreign_stash_v1'
const F = () => srv.folders.find((f) => f.id === 'F')
const keyOf = (pw) => C.deriveKeyFromPassword(pw, C.saltFromBase64(F().secure_salt), F().pbkdf2_iterations)
const push = async (w) => { w.notes.clearSearch(); await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local').catch(() => {}); await w.sync.syncFromCache(w.load('src/utils/accountSession.ts').resolveAccountForPush) }
const known = (w, id = 'A') => w.load('src/utils/accountSession.ts').writeAccountStatus(id, null)
const fresh = async (secure) => { const w = await reset(); await known(w); if (secure) await w.secure.enableSecureFolder('F', P1, P1); return w }
const err = (p) => p.then(() => null, (e) => e)
const quiet = async (fn) => { const timer = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => (ms >= 500 ? 0 : timer(f, ms, ...a)); try { return await fn() } finally { globalThis.setTimeout = timer } }
/** Máy khác: kho riêng trên đĩa. */
const elsewhere = (from, to) => quiet(async () => { const keep = [local, session].map((s) => [s, new Map(s.m)]), who = srv.user; for (const [s] of keep) s.m.clear(); const w = openWindow(); w.signIn('A'); await known(w); await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.changePassphrase('F', from, to, to); await wait(5); srv.user = who; for (const [s, m] of keep) { s.m.clear(); for (const [k, v] of m) s.m.set(k, v) } })
const editing = (w, typed) => w.notes.setEditorFlush(async () => {}, () => false, () => Object.entries(typed).map(([id, [content, base]]) => ({ kind: 'body', noteId: w.notes.bodies.find((b) => b.id === id).note_id, bodyId: id, content, base, at: new Date().toISOString() })))
/** `clearSearch` = một action của cửa sổ đó → Pinia lấy đúng bộ store của nó (nhiều cửa sổ chung một tiến trình). */
const composable = (w) => { w.notes.clearSearch(); return w.load('src/composables/settleDataOwner.ts') }
const as = (w, id) => { const owner = local.m.get(OWNER); w.signIn(id); if (owner) local.m.set(OWNER, owner); else local.m.delete(OWNER) }
const settled = async (w, id = 'A') => { await composable(w).settleDataOwner(id); return w }
/** Như App.vue: mở app. */
const reopen = async (who = 'A') => { locks.clear(); const w = openWindow(); as(w, who); if (who) await settled(w, who); else await composable(w).leaveAccount(); await Promise.all([w.folders.hydrateFromCache(), w.notes.hydrateFromCache(), w.calendar.hydrateFromCache()]); await Promise.all([w.folders.loadAll(!who), w.notes.loadAll(!who), w.calendar.loadAll(!who)]); return w }
const leave = async (w) => { composable(w); w.auth.session = null; w.auth.user = null; await composable(w).leaveAccount(); await Promise.all([w.folders.loadAll(true), w.notes.loadAll(true), w.calendar.loadAll(true)]) }
const signOut = async (w) => { as(w, null); await leave(w) }
const signIn = async (w, id = 'A') => { as(w, id); await known(w, id); await settled(w, id); await push(w); await Promise.all([w.folders.loadAll(), w.notes.loadAll(), w.calendar.loadAll()]) }
const day = (title) => ({ event_date: '2026-12-30', title, description: '' })
const ram = (w) => JSON.stringify([w.notes.notes, w.notes.bodies, w.calendar.events, w.folders.folders])
const disk = () => JSON.stringify([...local.m].filter(([k]) => k !== STASH && k !== 'bbqone_conflict_backups'))
const stash = (id) => JSON.stringify(local.m.get(STASH)?.[id] ?? null)
const guest = async (w) => { composable(w); const f = await w.folders.createFolder('KHÁCH mục'); await w.notes.createNote(f.id, 'KHÁCH tên', () => false, { note: 'g1', body: 'gb1' }); await w.notes.updateBody('gb1', { content: '<p>KHÁCH thân</p>' }); await w.calendar.createEvent(day('KHÁCH lịch')) }
const WORDS = ['KHÁCH mục', 'KHÁCH tên', 'KHÁCH thân', 'KHÁCH lịch'], seen = (text) => WORDS.filter((x) => text.includes(x)).length
/** Mỗi tài khoản có kho riêng trên máy chủ. */
const TABLES = ['folders', 'notes', 'note_bodies', 'calendar_events'], swap = () => { const mine = TABLES.map((t) => srv[t]); for (const t of TABLES) srv[t] = []; return () => { const theirs = TABLES.map((t) => srv[t]); TABLES.forEach((t, i) => { srv[t] = mine[i] }); return theirs } }
const offline = (op) => !/select/.test(op) && NET

await section('D1 — viết lúc chưa đăng nhập trên máy mà A vừa thoát', async () => {
  let w = await settled(await fresh()); srv.fail = offline; await w.calendar.createEvent(day('RIÊNG-A')); await signOut(w); srv.fail = null
  await guest(w); check('D1.1 khách dùng app như thường, không thấy gì của A', seen(ram(w)) === 4 && !/RIÊNG-A/.test(ram(w)))
  w = await reopen(null); check('D1.2 đóng mở lại vẫn đủ', seen(ram(w)) === 4, seen(ram(w)))
  let back = swap(); await signIn(w, 'B')
  check('D1.3 khách đăng nhập tài khoản B: vẫn thấy đủ chữ mình vừa viết, và đã lên máy chủ', seen(ram(w)) === 4 && seen(JSON.stringify(TABLES.map((t) => srv[t]))) === 4, [seen(ram(w)), seen(JSON.stringify(TABLES.map((t) => srv[t])))])
  check('D1.4 B không thấy, không gửi giúp chữ của A; phần của A còn nguyên trong ngăn', !/RIÊNG-A/.test(ram(w) + disk() + JSON.stringify(srv.calendar_events)) && /RIÊNG-A/.test(stash('A')))
  await signOut(w); back(); await signIn(w, 'A')
  check('D1.5 A quay lại: đủ chữ của A, không có chữ của khách', /RIÊNG-A/.test(JSON.stringify(srv.calendar_events)) && seen(ram(w) + JSON.stringify(TABLES.map((t) => srv[t]))) === 0, seen(ram(w)))
  w = await settled(await fresh()); await signOut(w); await guest(w); await signIn(w, 'A'); check('D1.6 người viết chính là A: vào lại thì có đủ', seen(ram(w)) === 4 && seen(JSON.stringify(TABLES.map((t) => srv[t]))) === 4)

  w = await settled(await fresh()); await signOut(w); await guest(w); local.m.set('bbqone_pending_delete_commits', [{ id: 'note:nA', expiresAt: 0 }]); local.m.set('bbqone_own_writes:1', [{ id: 'nA' }]); as(w, 'B'); composable(w); srv.fail = () => NET; await w.notes.updateBody('gb1', { content: '<p>KHÁCH thân sửa lúc đang đăng nhập</p>' }).catch(() => {}); srv.fail = null
  check('D1.10 sửa đúng lúc đang đăng nhập, kho chưa kịp nhận: vẫn xuống đĩa', /sửa lúc đang đăng nhập/.test(JSON.stringify(local.m.get('note_bodies_cache')))); await settled(w, 'B'); check('D1.11 B không thừa hưởng việc xóa dở và sổ gửi của A', !local.m.has('bbqone_pending_delete_commits') && !local.m.has('bbqone_own_writes:1'))
  w = await settled(await fresh()); await signOut(w); await guest(w); const allowed = w.load('src/services/localFirst/dataOwner.service.ts').isPushAllowedFor
  check('D1.7 chưa nhận kho thì chưa được gửi, kể cả A', !(await allowed('A')) && !(await allowed('B'))); await settled(w, 'B'); check('D1.8 nhận xong mới gửi, và chỉ người đã nhận', (await allowed('B')) && !(await allowed('A')))
  w = await reset({ signedIn: null }); check('D1.9 máy chưa ai đăng nhập: như cũ', await w.load('src/services/localFirst/dataOwner.service.ts').isPushAllowedFor('B'))
})

await section('D2 — mật khẩu thư mục đổi ở máy khác trong lúc máy này đã đăng xuất hoặc tắt hẳn', async () => {
  const texts = async (w, pw) => { const k = await keyOf(pw); return [...w.notes.bodies.map((b) => b.content), ...(await Promise.all((await w.conflict.listConflictBackups()).map((e) => C.openSealedText(String(e.row.content ?? e.row.title), k).catch(() => 'KHÔNG MỞ ĐƯỢC'))))] }
  for (const [name, how] of [['đăng xuất, đóng app', async (w) => { await signOut(w); await reopen(null) }], ['chỉ tắt Chrome', async () => { session.m.clear(); await reopen(null) }], ['đăng xuất, B dùng', async (w) => { await signOut(w); const back = swap(); const b = await reopen('B'); await signOut(b); back() }]]) {
    let w = await fresh(true); await settled(w); editing(w, {}); srv.fail = offline; await w.notes.updateBody('bA', { content: '<p>gốc A CHƯA GỬI</p>' }, '<p>gốc A</p>'); srv.fail = null
    await how(w); await elsewhere(P1, P2); w = await reopen('A'); await push(w); await w.notes.loadAll(); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await wait(20)
    const asks = w.secure.formerWaiting.has('F'), wrong = await err(w.secure.openWithFormer('F', P1)); await w.restore('yes'); await push(w); await w.notes.loadAll(); const all = await texts(w, P2)
    check(`D2 ${name}: hỏi mật khẩu cũ, gõ đúng thì đọc lại được, không còn gì mang khóa cũ`, asks && wrong === null && all.some((t) => /CHƯA GỬI/.test(t)) && !all.includes('KHÔNG MỞ ĐƯỢC'), [asks, String(wrong), all])
  }
  let w = await fresh(true); await settled(w); editing(w, {}); srv.fail = offline; await w.notes.updateBody('bA', { content: '<p>gốc A CHƯA GỬI</p>' }, '<p>gốc A</p>'); srv.fail = null
  await signOut(w); await elsewhere(P1, P2); w = await reopen('A'); await push(w); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await elsewhere(P2, P3); w = await reopen('A'); await push(w); await w.notes.loadAll(); await w.secure.unlockFolder('F', P3); await w.restore('yes'); await wait(20)
  const mid = await err(w.secure.openWithFormer('F', P2)), first = await err(w.secure.openWithFormer('F', P1)), all = await texts(w, P3)
  check('D2 đổi thêm lần nữa: mật khẩu lúc viết vẫn được nhận, mật khẩu giữa thì báo sai', /wrong/i.test(String(mid)) && first === null && all.some((t) => /CHƯA GỬI/.test(t)), [String(mid), String(first), all])

  w = await fresh(true); await settled(w); await w.secure.lockFolder('F'); w = await reopen('A'); await w.secure.unlockFolder('F', P1); await wait(20); check('D2 mật khẩu không đổi: không bao giờ hỏi mật khẩu cũ', w.secure.formerWaiting.size === 0)
  w = await fresh(true); await settled(w); editing(w, {}); srv.fail = offline; await w.notes.updateBody('bA', { content: '<p>gốc A CHƯA GỬI</p>' }, '<p>gốc A</p>'); srv.fail = null; const noted = JSON.stringify(local.m.get('bbqone_former_salts') ?? {}).includes(F().secure_salt); local.m.delete('bbqone_former_salts'); session.m.clear(); await reopen(null)
  check('D2 nhớ salt ngay khi khóa được dùng; kho do bản cũ để lại (chưa có sổ) thì nhớ lúc cất', noted && JSON.stringify(local.m.get('bbqone_former_salts') ?? {}).includes(F().secure_salt), noted)
  await elsewhere(P1, P2); local.m.delete('bbqone_former_salts'); w = await reopen('A'); await push(w); await w.notes.loadAll(); await w.secure.unlockFolder('F', P2); await wait(20); check('D2 không biết salt cũ nào thì không hỏi (hỏi cũng không mật khẩu nào mở được)', w.secure.formerWaiting.size === 0)
  await w.secure.dismissFormer('F'); check('D2 chọn bỏ: salt đang dùng vẫn được nhớ', JSON.stringify(local.m.get('bbqone_former_salts') ?? {}).includes(F().secure_salt))
  const salts = local.m.get('bbqone_former_salts') ?? {}; check('D2 sổ chỉ có salt và số vòng', Object.values(salts).flat().length > 0 && Object.values(salts).flat().every((s) => Object.keys(s).sort().join() === 'iterations,salt'), salts)
})

await section('D3 — hai cửa sổ, cửa sổ kia thoát muộn', async () => {
  let w = await settled(await fresh()); await w.calendar.createEvent(day('RIÊNG-A cũ')); let late = await reopen('A'); srv.fail = offline; await w.calendar.createEvent(day('RIÊNG-A sớm'))
  as(w, null); await leave(w); await guest(w); composable(late)
  await late.calendar.updateEvent(late.calendar.events.find((e) => e.title === 'RIÊNG-A cũ').id, { title: 'RIÊNG-A đổi tên muộn' }).catch(() => {})
  await late.notes.updateBody('bA', { content: '<p>gốc A RIÊNG-A muộn</p>' }).catch(() => {}); await late.calendar.createEvent(day('RIÊNG-A lịch muộn')).catch(() => {}); await late.notes.createNote('F', 'RIÊNG-A ghi chú muộn', () => false, { note: 'l1', body: 'lb1' }).catch(() => {})
  check('D3.1 cửa sổ kia lưu nốt: chữ của A không rơi vào kho đang mở', !/RIÊNG-A/.test(disk()), disk().match(/.{60}RIÊNG-A/)?.[0]); check('D3.2 … mà vào ngăn của A, cùng phần đã cất trước đó', ['RIÊNG-A đổi tên muộn', 'RIÊNG-A muộn', 'RIÊNG-A lịch muộn', 'RIÊNG-A ghi chú muộn', 'RIÊNG-A sớm'].every((t) => stash('A').includes(t)), stash('A').slice(0, 900))
  await leave(late); srv.fail = null
  check('D3.3 cửa sổ kia dọn xong: chữ của khách vẫn nằm trong kho đang mở, không vào ngăn của A', seen(disk()) === 4 && seen(stash('A')) === 0, [seen(disk()), seen(stash('A'))]); w = await reopen(null); check('D3.4 mở lại app: khách thấy đủ, không thấy chữ A', seen(ram(w)) === 4 && !/RIÊNG-A/.test(ram(w)), seen(ram(w)))
  let back = swap(); await signIn(w, 'B'); await signOut(w); back(); await signIn(w, 'A'); const mine = JSON.stringify(TABLES.map((t) => srv[t]))
  check('D3.5 A đăng nhập lại: đủ cả phần lưu muộn, đúng một bản', ['RIÊNG-A đổi tên muộn', 'RIÊNG-A muộn', 'RIÊNG-A lịch muộn', 'RIÊNG-A ghi chú muộn', 'RIÊNG-A sớm'].every((t) => mine.split(t).length === 2) && seen(mine) === 0, srv.calendar_events.map((e) => e.title))

  w = await settled(await fresh()); late = await reopen('A'); as(w, null); await leave(w); back = swap(); await signIn(w, 'B'); srv.fail = offline; await w.calendar.createEvent(day('của B')); composable(late); await late.notes.updateBody('bA', { content: '<p>gốc A RIÊNG-A muộn</p>' }).catch(() => {}); await leave(late); srv.fail = null
  check('D3.6 B đã vào trước khi cửa sổ kia dọn: kho của B nguyên vẹn, vẫn mang tên B', /của B/.test(disk()) && !/RIÊNG-A/.test(disk()) && local.m.get(MARK) === 'B', [local.m.get(MARK), /của B/.test(disk())]); back()

  w = await fresh(true); await settled(w); late = await reopen('A'); await late.secure.unlockFolder('F', P1); editing(late, {}); srv.fail = offline; as(w, null); await leave(w); composable(late); await late.notes.updateBody('bA', { content: '<p>gốc A BÍ MẬT</p>' }, '<p>gốc A</p>').catch(() => {}); srv.fail = null
  check('D3.7 thư mục bảo mật: phần lưu muộn nằm trong ngăn ở dạng bản mã', !/BÍ MẬT/.test(JSON.stringify([...local.m])) && local.m.get(STASH)?.A?.cached?.note_bodies_cache?.some((b) => b.id === 'bA'), stash('A').slice(0, 400))
  late.folders.folders.splice(0); await late.notes.persistCache(); check('D3.8 … kể cả khi danh sách thư mục đã bị quên', !/BÍ MẬT/.test(JSON.stringify([...local.m])))
  w = await settled(await fresh()); late = await reopen('A'); as(w, null); await leave(w); await late.conflict.stashConflictBackup('note_body', { id: 'z', note_id: 'nA', label: '', content: 'bản cất muộn' }, 'mine'); check('D3.9 bản xung đột cất muộn vẫn ghi tên A', (local.m.get('bbqone_conflict_backups') ?? []).every((e) => e.owner === 'A'), local.m.get('bbqone_conflict_backups'))
  w = await settled(await fresh()); late = await reopen('A'); await signOut(w); await signIn(w, 'A'); srv.fail = offline; await w.calendar.createEvent(day('RIÊNG-A phiên mới')); await composable(late).leaveAccount(); check('D3.10 A đã vào lại rồi lượt dọn cũ mới tới: không cất kho của phiên mới', local.m.get(MARK) === 'A' && /phiên mới/.test(disk()), local.m.get(MARK))
  composable(late); late.auth.session = null; late.auth.user = null; await composable(late).leaveAccount(); await settled(w); await Promise.all([w.notes.loadAll(), w.calendar.loadAll()]); srv.fail = null; check('D3.11 cửa sổ kia chưa hay A đã vào lại nên vẫn dọn: cửa sổ đang dùng tự nhận lại kho, không mất gì', local.m.get(MARK) === 'A' && /phiên mới/.test(disk() + ram(w)) && !/phiên mới/.test(stash('A')), local.m.get(MARK))
})

await section('D4 — kho do bản cũ để lại, không ghi là của ai', async () => {
  const old = async (flag) => { const w = await settled(await fresh()); srv.fail = offline; await w.calendar.createEvent(day('RIÊNG-A')); await w.folders.createFolder('RIÊNG-A mục'); srv.fail = null; local.m.delete(MARK); local.m.delete('bbqone_former_salts'); srv.user = null; locks.clear(); const q = openWindow(); q.auth.session = null; local.m.set('bbq_auth_logged_in', flag); await q.auth.init(); await composable(q).leaveAccount(); await Promise.all([q.folders.loadAll(true), q.notes.loadAll(true), q.calendar.loadAll(true)]); return q }
  let w = await old(true); check('D4.1 đang đăng nhập ở bản cũ, tắt Chrome, nâng cấp: chưa ai đăng nhập thì không thấy gì', !/RIÊNG-A/.test(ram(w) + disk()), disk().match(/.{60}RIÊNG-A/)?.[0])
  await signIn(w, 'A'); check('D4.2 … A đăng nhập lại: đủ', /RIÊNG-A/.test(JSON.stringify(srv.calendar_events)) && srv.folders.some((f) => f.name === 'RIÊNG-A mục'))
  w = await old(false); check('D4.3 đã đăng xuất từ bản cũ (không biết của ai): không hiện, cất riêng, không mất (QC10)', !/RIÊNG-A/.test(ram(w)) && /RIÊNG-A/.test(JSON.stringify(local.m.get('bbqone_old_rows'))))
  w = await reset({ signedIn: null }); await w.auth.init(); check('D4.4 chưa ai từng đăng nhập: kho là của lúc chưa đăng nhập, giữ nguyên', local.m.get(MARK) === '' && local.m.get('bbqone_local_notes').length === 2)
})

await section('D5 — khôi phục từ file lúc không đăng nhập', async () => {
  const w = await fresh(true); await settled(w); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] }); await elsewhere(P1, P2); await w.folders.loadAll(); await wait(20); editing(w, {}); session.m.clear()
  let q = await reopen(null); await q.drafts.saveNoteDraft({ kind: 'title', noteId: 'k', title: 'nháp của khách', base: 'x', at: new Date().toISOString() }); globalThis.URL.createObjectURL ??= () => 'blob:x'; chrome.downloads = { download: async () => 1, search: async () => [], onChanged: { addListener() {}, removeListener() {} } }
  const file = q.load('src/services/backupFile.service.ts'); await file.applyRestore(await file.readBackupData('local'), { now: new Date() })
  check('D5.1 chữ của A đang chờ mở khóa còn nguyên; nháp của lúc chưa đăng nhập thì bỏ', Object.keys(local.m.get('bbqone_held_drafts') ?? {}).length === 1 && !/nháp của khách/.test(JSON.stringify([...session.m])), Object.keys(local.m.get('bbqone_held_drafts') ?? {}))
  q = await reopen('A'); await q.secure.unlockFolder('F', P2); await q.restore('yes'); await wait(20); const asks = q.secure.formerWaiting.has('F'); await err(q.secure.openWithFormer('F', P1)); await q.restore('yes'); check('D5.2 A đăng nhập: hỏi mật khẩu cũ, lấy lại được', asks && body(q, 'bA') === '<p>gốc A đang gõ</p>', [asks, body(q, 'bA')])
})

await section('D6 — bấm Đăng xuất lúc máy chủ treo', async () => {
  const w = await settled(await fresh()), { authService } = w.load('src/services/auth.service.ts'), { supabase } = w.load('src/services/supabase.ts'), KEY = 'sb-giả-auth-token', at = (s) => Math.floor(Date.now() / 1000) + s, before = { ...supabase.auth }
  let answer; const hold = new Promise((r) => { answer = r }), log = []; supabase.auth.storageKey = KEY; supabase.auth.signOut = async (o) => { log.push(`signOut ${o?.scope} còn phiên=${session.m.has(KEY)}`); return { error: null } }; supabase.auth.admin = { signOut: async (token, scope) => { log.push(`thu hồi ${token} ${scope}`); await hold; log.push('máy chủ trả lời'); return { error: null } } }; supabase.auth.signInWithPassword = async () => { log.push('đăng nhập'); return { data: { session: {} }, error: null } }
  session.m.set(KEY, JSON.stringify({ access_token: 'vé', refresh_token: 'vé-làm-mới', expires_at: at(3000), user: { id: 'A' } })); session.m.set('bbqone_signing_out', true); const t = Date.now(); await authService.logout()
  check('D6.1 phiên trên máy đi ngay, không chờ máy chủ; dấu "đang đăng xuất" cũng hết', !session.m.has(KEY) && !session.m.has('bbqone_signing_out') && Date.now() - t < 1000, Date.now() - t); check('D6.2 vẫn báo máy chủ thu hồi mọi phiên', log.includes('thu hồi vé global') && log.includes('signOut local còn phiên=false'), log)
  const again = authService.login('a', 'b'); await wait(20); const early = log.includes('đăng nhập'); answer(); await again; check('D6.3 đăng nhập lại chờ lệnh thu hồi xong, không để nó thu hồi luôn phiên mới', !early && log.indexOf('máy chủ trả lời') < log.indexOf('đăng nhập'), log)
  log.length = 0; w.load('./supabase').createDetachedAuthClient = () => ({ auth: { refreshSession: async ({ refresh_token }) => { log.push(`xin vé bằng ${refresh_token}`); return { data: { session: { access_token: 'vé-mới' } } } } } }); supabase.auth.admin = { signOut: async (token, scope) => { log.push(`thu hồi ${token} ${scope}`) } }
  session.m.set(KEY, JSON.stringify({ access_token: 'vé', refresh_token: 'vé-làm-mới', expires_at: at(-60), user: { id: 'A' } })); await authService.logout(); await wait(20); check('D6.5 vé vào đã hết hạn: xin vé mới rồi mới thu hồi được', log.includes('xin vé bằng vé-làm-mới') && log.includes('thu hồi vé-mới global'), log)
  session.m.set(KEY, JSON.stringify({ access_token: 'vé', expires_at: at(3000) })); supabase.auth.signOut = () => new Promise(() => {}); supabase.auth.admin = { signOut: () => Promise.reject(new Error('mất mạng')) }; const t2 = Date.now(); await authService.logout(); check('D6.6 mất mạng, thư viện treo: vẫn ra trong 2 giây', !session.m.has(KEY) && Date.now() - t2 < 2500, Date.now() - t2)
  Object.assign(supabase.auth, before)
  const app = read('src/pages/App.vue'); check('D6.4 đóng app giữa chừng: lần mở sau làm nốt, trước khi hiện màn hình; đổi ý thì thôi', /await wasSigningOut\(\)\)\) await onLogout\(\)[^\n]*\n\s*dataReady\.value = true/.test(app) && /async function onLogout\(\): Promise<void> \{\s*await markSigningOut\(true\)/.test(app) && /await markSigningOut\(false\)\s*signOutLosesText\.value = true/.test(app))
})

await section('N1–N4', async () => {
  let w = await fresh(true); await settled(w); await w.secure.lockFolder('F'); await elsewhere(P1, P2); srv.fail = (op) => /select note/.test(op) && NET; await w.folders.loadAll(); await w.secure.unlockFolder('F', P2); await wait(20); const asked = w.secure.formerWaiting.size; srv.fail = null; await w.notes.loadAll()
  check('N1 tải ghi chú hỏng lúc mở khóa, không có chữ nào chờ: không hỏi mật khẩu cũ', asked === 0 && body(w, 'bA') === '<p>gốc A</p>', [asked, body(w, 'bA')])

  w = await fresh(true); await settled(w); editing(w, { bA: ['<p>gốc A MỘT</p>', '<p>gốc A</p>'] }); await elsewhere(P1, P2); await w.folders.loadAll(); await wait(20)
  let q = await reopen('A'); await q.secure.unlockFolder('F', P2); editing(q, { bB: ['<p>gốc B HAI</p>', '<p>gốc B</p>'] }); await elsewhere(P2, P3); await q.folders.loadAll(); await wait(20); q = await reopen('A'); await q.secure.unlockFolder('F', P3); await q.restore('yes'); await wait(20)
  await q.secure.openWithFormer('F', P1); const more = q.secure.formerWaiting.has('F'); await q.secure.openWithFormer('F', P2); await q.restore('yes'); check('N2 chữ mang hai mật khẩu cũ: xong cái đầu thì biết là còn, xong cả hai thì đủ', more && q.secure.formerWaiting.size === 0 && body(q, 'bA') === '<p>gốc A MỘT</p>' && body(q, 'bB') === '<p>gốc B HAI</p>', [more, body(q, 'bA'), body(q, 'bB')])

  w = await fresh(true); await settled(w); editing(w, { bA: ['<p>gốc A MỘT</p>', '<p>gốc A</p>'] }); await elsewhere(P1, P2); await w.folders.loadAll(); await wait(20); const held = (await w.drafts.readNoteDrafts()).length, risk = (await w.drafts.readNoteDrafts(undefined, true)).length; await w.drafts.saveNoteDraft({ kind: 'title', noteId: 'nB', title: 'chưa lưu', base: 'x', at: new Date().toISOString() })
  check('N3 chữ chờ mở khóa đã có trên đĩa: đăng xuất không dọa mất; nháp khác thì vẫn hỏi', held === 1 && risk === 0 && (await w.drafts.readNoteDrafts(undefined, true)).length === 1, [held, risk])
  const modal = read('src/components/folders/SecureFolderModal.vue'); check('N4 hộp mật khẩu thư mục giữ phím Tab bên trong, Esc ở hộp "bỏ phần này" trả con trỏ về ô', /keepTabInside\(e, panelRef\.value\)/.test(modal) && /watch\(skipAsked,[\s\S]{0,120}firstInputRef\.value\?\.focus\(\)/.test(modal))
  const vi = read('src/i18n/vi.ts'), en = read('src/i18n/en.ts'); check('Chữ mới có đủ hai ngôn ngữ', [vi, en].every((s) => s.includes("'secureFolder.formerMore'")))
})

console.log(result.bad ? `\n❌ FAIL (${result.bad})` : '\n✅ PASS — QC9 đúng spec.')
process.exit(result.bad ? 1 : 0)
