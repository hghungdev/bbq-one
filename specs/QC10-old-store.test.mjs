/**
 * QC10 — kho do bản ≤ 2.5.1 để lại, bỏ dở bước mã, tên ghi chú của phiên trước (specs/QC10-old-store.spec.md).
 * Chạy: node specs/QC10-old-store.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs).
 * Kho cũ dưới đây chép đúng hình dạng mà mã 2.5.1 (13dd268) để lại, đo bằng cách chạy chính mã đó.
 */
import { NET, check, local, locks, openWindow, read, reset, result, section, session, srv, wait } from './notes-lib.mjs'

const OWNER = 'bbqone_data_owner_user_id', MARK = 'bbqone_account_rows', STASH = 'bbqone_foreign_stash_v1', OLD = 'bbqone_old_rows', FLAG = 'bbq_auth_logged_in', BACKUPS = 'bbqone_conflict_backups'
const TABLES = ['folders', 'notes', 'note_bodies', 'calendar_events'], server = () => JSON.stringify(TABLES.map((t) => srv[t]))
const T1 = '2026-12-20T03:00:00.000Z', T2 = '2026-12-24T03:00:00.000Z', TS = '2026-12-01T00:00:00.000Z'
const unsent = { synced_at: null, __synced: false }, both = (r) => [r, { ...r, user_id: '' }]
const note = (id, title, folder_id, at = T1) => ({ id, title, folder_id, tags: [], created_at: at, updated_at: at, ...unsent }), text = (id, note_id, content, at = T1) => ({ id, note_id, label: '', content, position: 0, created_at: at, updated_at: at, ...unsent })
const event = (id, title, at = T1) => ({ id, event_date: '2026-12-30', title, description: '', is_done: false, position: 0, color: null, start_time: null, end_time: null, created_at: at, updated_at: at, ...unsent })
/** A dùng 2.5.1. `rows`: A còn đồ chưa gửi · `older`: sau đó có người viết lúc chưa đăng nhập, vẫn ở bản cũ. */
function store251({ flag = false, rows = false, older = false, owner = 'A' } = {}) {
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
    await reset(); store251({ flag, rows })
    let w = await open(); check('chưa ai đăng nhập: không thấy gì của A', !/CŨ-A/.test(ram(w) + openStore()), (ram(w) + openStore()).match(/.{30}CŨ-A.{9}/)?.[0]); check('kho mới có dấu', local.m.get(MARK) === '', local.m.get(MARK))
    await writes(w); if (again) w = await open(); check('viết được, đóng mở lại vẫn thấy', hits(ram(w)) === 4, hits(ram(w)))
    const back = swap(); await signIn(w, 'B'); check('B đăng nhập: thấy đủ, máy chủ nhận dưới tên B', hits(ram(w)) === 4 && hits(server()) === 4 && !/"user_id":"A"/.test(server()), [hits(ram(w)), hits(server())]); check('B không nhận gì của A', !/CŨ-A/.test(ram(w) + server() + openStore())); check('không có chữ nào của B trong phần của A', hits(stashOf('A') + box()) === 0)
    await signOut(w); back(); await signIn(w, 'A'); check('A về: không có chữ nào của B', hits(ram(w) + server()) === 0); if (rows) check('A về: ghi chú viết trong thư mục trên máy chủ và lần sửa ghi chú có sẵn tự về', ['CŨ-A-tên', 'CŨ-A-thân', 'CŨ-A-sửa', 'CŨ-A-đổi'].every((x) => server().includes(x)), ['CŨ-A-tên', 'CŨ-A-thân', 'CŨ-A-sửa', 'CŨ-A-đổi'].filter((x) => !server().includes(x)))
    if (rows) check(flag ? 'A về: sự kiện cũng tự về' : 'sự kiện không rõ của ai: chưa tự vào A', /CŨ-A-lịch/.test(server()) === flag && /CŨ-A-lịch/.test(box()) === !flag)
  })
}

await section('O2 — phần không rõ của ai', async () => {
  await reset(); store251({ rows: true, older: true }); local.m.set(BACKUPS, [{ id: 'x', kind: 'note', row: { id: 'nK', title: 'CŨ-K bản cất' }, at: T2, lost: 'mine', owner: '' }])
  let w = await open(); const all = ['CŨ-K-mục', 'CŨ-K-tên', 'CŨ-K-thân', 'CŨ-K-lịch', 'CŨ-A-lịch']
  check('O2.1 cất riêng đủ, không xóa', all.every((x) => box().includes(x)), all.filter((x) => !box().includes(x))); check('O2.2 không hiện, không nằm trong kho đang mở', !/CŨ-/.test(ram(w) + openStore())); check('O2.3 cái chắc của A thì vào ngăn của A, không nằm trong phần chưa rõ', /CŨ-A-tên/.test(stashOf('A')) && /CŨ-A-thân/.test(stashOf('A')) && /CŨ-A-sửa/.test(stashOf('A')) && /CŨ-A-đổi/.test(stashOf('A')) && !/CŨ-A-(tên|thân|sửa|đổi)/.test(box()) && !/CŨ-K/.test(stashOf('A')))
  check('O2.4 bản xung đột của lúc đó cũng không hiện', (await w.conflict.listConflictBackups('')).length === 0 && /CŨ-K bản cất/.test(JSON.stringify(local.m.get(BACKUPS))))
  const file = w.load('src/services/backupFile.service.ts'), S = oldStore(w); check('O2.5 file sao lưu không có phần này', !/CŨ-/.test(JSON.stringify(await file.readBackupData('local'))))
  globalThis.URL.createObjectURL ??= () => 'blob:x'; chrome.downloads = { download: async () => 1 }; const before = box(); await file.applyRestore(await file.readBackupData('local'), { now: new Date() }); check('O2.6 khôi phục từ file không đụng tới', box() === before && local.m.get(MARK) === '')
  check('O2.7 chưa đăng nhập: chỉ biết là có, không biết số mục, ngày, tên', JSON.stringify(await S.oldRowsNotice('')) === '{"hidden":false}', await S.oldRowsNotice(''))
  const back = swap(); await signIn(w, 'B'); check('O2.8 tài khoản khác: cũng chỉ biết là có, và không nhận được', JSON.stringify(await S.oldRowsNotice('B')) === '{"hidden":false}' && !(await owners(w).takeOldRows('B')) && !(await owners(w).takeOldRows('A')) && box() === before); check('O2.9 không gửi lên máy chủ của B', !/CŨ-/.test(server() + ram(w)))
  await signOut(w); back(); await signIn(w, 'A'); const got = await S.oldRowsNotice('A')
  check('O2.10 đúng tài khoản dùng kho đó: báo số mục và ngày, không có tên', got.offer.count === 3 && got.offer.from === T1 && got.offer.to === T2 && !/CŨ-/.test(JSON.stringify(got)), got); check('O2.11 chưa bấm đồng ý thì chưa vào', !/CŨ-K|CŨ-A-lịch/.test(server() + ram(w) + openStore()))
  await signOut(w); check('O2.17 kho đang mở không phải của A (A vừa thoát): không đưa phần cũ vào đó', !(await S.claimOldRows('A')) && /CŨ-K-tên/.test(box()) && !/CŨ-/.test(openStore())); await signIn(w, 'A')
  await S.hideOldRowsNotice('A'); check('O2.12 bấm ×: ẩn với người đó, người khác vẫn thấy, dữ liệu còn', (await S.oldRowsNotice('A')).hidden && !(await S.oldRowsNotice('')).hidden && /CŨ-K-tên/.test(box()))
  check('O2.13 đồng ý: nhận được', await owners(w).takeOldRows('A')); await push(w); check('O2.14 … đủ mục, lên máy chủ, không còn phần cất riêng', all.every((x) => server().includes(x)) && all.every((x) => ram(w).includes(x)) && box() === 'null' && (await S.oldRowsNotice('A')) === null, all.filter((x) => !server().includes(x)))
  check('O2.15 … bản xung đột đi cùng', (await w.conflict.listConflictBackups('A')).some((e) => e.row.title === 'CŨ-K bản cất')); check('O2.16 bấm lần nữa không làm gì', !(await owners(w).takeOldRows('A')))
})

await section('O3 — máy chưa ai đăng nhập, kho rất cũ', async () => {
  await reset({ signedIn: null }); let w = await open(); check('O3.1 chưa ai từng đăng nhập: giữ nguyên, thấy như cũ, không báo gì', w.notes.notes.length === 2 && w.notes.bodies.length === 2 && w.folders.folders.length === 1 && box() === 'null' && local.m.get(MARK) === '')
  await writes(w); const back = swap(); await signIn(w, 'B'); check('O3.2 … đăng nhập lần đầu: mọi thứ theo về tài khoản', hits(server()) === 4 && /Tên A/.test(server()) && box() === 'null'); back()
  await reset(); store251({ owner: null, flag: true, rows: true }); w = await open(); check('O3.3 bản ≤ 1.3.1 chưa ghi tên chủ, còn đăng nhập: theo tên trên hàng tải về', !/CŨ-A/.test(ram(w) + openStore()) && /CŨ-A-lịch/.test(stashOf('A')))
  await reset(); store251({ owner: null, rows: true }); w = await open(); check('O3.4 … đã đăng xuất: cất riêng', !/CŨ-A/.test(ram(w) + openStore()) && /CŨ-A-lịch/.test(box()) && local.m.get(OLD).last === 'A')
})

await section('O4 — một lần ghi, nhiều cửa sổ', async () => {
  await reset(); store251({ rows: true, older: true }); const was = JSON.stringify([...local.m]), real = local.set, touched = []
  local.set = async (o) => { if (MARK in o || OLD in o || 'notes_cache' in o) { touched.push(Object.keys(o)); throw new Error('hết chỗ') } return real(o) }
  let w = openWindow(); const failed = await oldStore(w).settleOldStore().then(() => false, () => true); local.set = real; const kept = JSON.stringify([...local.m].filter(([k]) => k !== 'bbqone_former_salts'))
  check('O4.1 ghi hỏng (đóng app giữa chừng): chưa đổi gì, chỉ một lần ghi chứa mọi thứ', failed && kept === was && touched.length === 1 && [MARK, OLD, STASH, 'notes_cache', 'bbqone_local_notes', 'folders_cache'].every((k) => touched[0].includes(k)), touched)
  w = await open(); check('O4.2 lần mở sau làm lại từ đầu, đủ', /CŨ-K-tên/.test(box()) && /CŨ-A-tên/.test(stashOf('A')) && !/CŨ-/.test(openStore()))
  await reset(); store251({ rows: true, older: true }); let sets = 0; local.set = async (o) => { if (MARK in o) sets++; return real(o) }; const [a, b] = [openWindow(), openWindow()]; await Promise.all([oldStore(a).settleOldStore(), oldStore(b).settleOldStore(), oldStore(a).settleOldStore()]); local.set = real
  check('O4.3 hai cửa sổ mở cùng lúc: chỉ cất, không trộn, không mất', /CŨ-K-tên/.test(box()) && !/CŨ-/.test(openStore()), sets); w = await open(); await writes(w); await oldStore(openWindow()).settleOldStore(); check('O4.4 chạy lại sau khi đã có chữ mới: không đụng tới chữ mới', hits(openStore()) === 4 && hits(box() + stashOf('A')) === 0)
  await reset(); store251({ rows: true, older: true }); const slow = openWindow(), fast = openWindow(), get = local.get; local.get = async (k) => { if (Array.isArray(k) && k.includes(MARK) && k.includes('notes_cache')) { local.get = get; await oldStore(fast).settleOldStore(); await owners(fast).leaveAccount(); await writes(fast) } return get(k) }
  await oldStore(slow).settleOldStore(); local.get = get; check('O4.7 cửa sổ chậm vào khóa sau khi cửa sổ kia đã làm xong và có chữ mới: thôi', hits(openStore()) === 4 && hits(box() + stashOf('A')) === 0, hits(openStore()))
  await reset(); store251({ older: true }); w = await open(); await signIn(w, 'A'); local.set = async (o) => { if (OLD in o) throw new Error('hết chỗ'); return real(o) }; await owners(w).takeOldRows('A').catch(() => {}); local.set = real; check('O4.5 nhận về mà ghi hỏng: phần cất còn nguyên, chưa có gì vào kho', /CŨ-K-tên/.test(box()) && !/CŨ-K/.test(openStore())); check('O4.6 … bấm lại thì được', await owners(w).takeOldRows('A') && /CŨ-K-tên/.test(openStore()))
})

await section('O5 — bản xung đột của lúc chưa đăng nhập', async () => {
  await reset(); store251(); const w = await open(); await writes(w); await w.conflict.stashConflictBackup('note', { id: 'new-n', title: 'BẢN CẤT' }, 'mine'); check('O5.1 người viết thấy bản cất của mình', (await w.conflict.listConflictBackups('')).length === 1)
  const back = swap(); await signIn(w, 'B'); check('O5.2 đăng nhập B: đi theo hàng của nó', (await w.conflict.listConflictBackups('B')).length === 1); await signOut(w); back(); check('O5.3 B thoát: người ngồi sau không thấy', (await w.conflict.listConflictBackups('')).length === 0)
})

await section('E4 — tài khoản bật xác thực hai bước, bỏ dở ở bước nhập mã', async () => {
  const w = await reset({ signedIn: null }); await owners(w).leaveAccount(); await signedOut(w); await writes(w); owners(w)
  const flips = []; const stop = w.auth.$subscribe(() => flips.push(w.auth.isAuthenticated), { flush: 'sync' }); srv.user = 'A'; srv.mfa = true
  const { authService } = w.load('src/services/auth.service.ts'), login = authService.login; authService.login = async () => ({ session: { user: { id: 'A' } } }); const r = await w.auth.login('a@x', 'p'); authService.login = login
  check('E4.1 mới qua mật khẩu: báo cần mã, chưa một nhịp nào tính là đã đăng nhập', r.mfaRequired && !w.auth.isAuthenticated && !flips.includes(true), flips); await w.auth.cancelMfa(); srv.user = null; srv.mfa = false; await owners(w).leaveAccount(); await signedOut(w)
  check('E4.2 bấm Hủy: chữ vẫn thấy', hits(ram(w)) === 4 && hits(openStore()) === 4 && !stashOf('A').includes('MỚI'), hits(ram(w))); stop()
  const app = read('src/App.vue'); check('E4.3 App.vue: còn chờ mã thì không nhận kho; nhập đúng mã thì chạy', /async function runSyncFlow\(userId: string\): Promise<void> \{\s*if \(await mfaService\.isPending\(\)\) return/.test(app) && /event === 'SIGNED_IN' \|\| \(event === 'MFA_CHALLENGE_VERIFIED' && !settledHere\(session\?\.user\.id\)\)/.test(app))
  owners(w); let let1; const pend = w.load('src/services/auth.service.ts'); srv.user = 'A'; const slow = new Promise((res) => { let1 = res }); srv.mfaWait = slow; pend.authService.login = async () => ({ session: { user: { id: 'A' } } }); const late = w.auth.login('a@x', 'p'); await wait(5); await w.auth.logout(); srv.mfaWait = null; let1(); await late; pend.authService.login = login
  check('E4.4 đăng xuất trong lúc lượt đăng nhập còn dở: phiên đã bỏ không sống lại', !w.auth.isAuthenticated && w.auth.session === null && local.m.get(FLAG) === false, [w.auth.session, local.m.get(FLAG)]); srv.user = null
})

await section('E2, E3, N1 và thanh địa chỉ', async () => {
  const w = await reset(); await owners(w).settleDataOwner('A'); const mark = w.notes.sessionMark(); w.notes.loadError = 'Chưa lưu được ghi chú “TÊN CỦA A”'; w.folders.loadError = w.calendar.loadError = 'x'; await signOut(w)
  check('E2.1 đăng xuất: dòng lỗi của phiên trước không ở lại, dấu phiên đổi', !w.notes.loadError && !w.folders.loadError && !w.calendar.loadError && w.notes.sessionMark() !== mark)
  const ed = read('src/components/notes/NoteEditor.vue'); check('E2.2 khung soạn: lượt tạo của phiên trước hỏng muộn thì không in tên; chưa gửi thì không tạo trong kho người sau', /d\.started = false\s*if \(abandoned\(d\)\) return/.test(ed) && /if \(abandoned\(d\)\) \{\s*titleDraft\.value = ''\s*loadIntoEditor\(null\)\s*return/.test(ed) && /if \(unsent && abandoned\(unsent\)\) unsent = null/.test(ed))
  const salts = w.load('src/services/formerSalts.service.ts'); for (let i = 0; i < 20; i++) await salts.rememberFormerSalts([{ id: 'F', is_secure: true, secure_salt: `s${i}`, pbkdf2_iterations: 600000 }]); check('E3 đổi mật khẩu 20 lần, lần nào cũng để sau: salt lúc viết vẫn còn', (await salts.formerSalts('F')).some((s) => s.salt === 's0'), (await salts.formerSalts('F')).length)
  const app = read('src/pages/App.vue'); check('N1 hộp hỏi đang mở thì chưa ghi là đang đăng xuất; chọn rồi mới ghi', /await markSigningOut\(false\)\s*signOutLosesText\.value = true/.test(app) && /async function signOutNow\(\): Promise<void> \{\s*await markSigningOut\(true\)/.test(app))
  const bg = read('src/background.ts'); check('T1 thanh địa chỉ: định đoạt kho cũ trước khi đọc; hết phiên mà kho chưa cất thì không gợi ý', /await settleOldStore\(\)[^\n]*\n\s*const r = await chrome\.storage\.local\.get\(OMNIBOX_KEYS\)/.test(bg) && /const signedOut = typeof owner === 'string' && owner !== '' && \(await authService\.storedUserId\(\)\) !== owner/.test(bg) && /signedOut \? \[\]/.test(bg))
  const i18n = ['vi', 'en'].map((l) => (read(`src/i18n/${l}.ts`).match(/'oldRows\.[a-zA-Z]+'/g) ?? []).sort().join()); check('T2 chữ mới có đủ vi và en', i18n[0] === i18n[1] && i18n[0].split(',').length === 9, i18n)
})

console.log(result.bad === 0 ? '\n✅ QC10 đạt' : `\n❌ QC10 hỏng ${result.bad} ca`)
process.exit(result.bad === 0 ? 0 : 1)
