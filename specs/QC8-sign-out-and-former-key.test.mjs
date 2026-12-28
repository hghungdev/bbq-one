/**
 * QC8 — đăng xuất không để lại gì đọc được; mở khóa bằng mật khẩu mới không mất chữ cũ (specs/QC8-sign-out-and-former-key.spec.md).
 * Chạy: node specs/QC8-sign-out-and-former-key.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs).
 */
import { NET, T, body, check, local, locks, openWindow, read, reset, result, section, session, srv, stamp, wait } from './notes-lib.mjs'

const P1 = 'Khoa-thu-muc-2026', P2 = 'Khoa-moi-2027-abc'
const C = openWindow().crypto
const F = () => srv.folders.find((f) => f.id === 'F')
const keyOf = (pw) => C.deriveKeyFromPassword(pw, C.saltFromBase64(F().secure_salt), F().pbkdf2_iterations)
const there = async (id, pw) => C.openSealedText(srv.note_bodies.find((b) => b.id === id).content, await keyOf(pw)).catch(() => 'HỎNG')
const push = async (w) => { await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local').catch(() => {}); await w.sync.syncFromCache(w.load('src/utils/accountSession.ts').resolveAccountForPush) }
const known = (w) => w.load('src/utils/accountSession.ts').writeAccountStatus('A', null)
const fresh = async (secure) => { const w = await reset(); await known(w); if (secure) await w.secure.enableSecureFolder('F', P1, P1); return w }
const copies = async (w) => (await w.conflict.listConflictBackups()).length
const err = (p) => p.then(() => null, (e) => e)
/** Máy khác: kho riêng trên đĩa. Việc nó hẹn giờ làm sau (đổi khóa nháp ở 0,5 – 4 giây) bị bỏ, vì trong bộ thử hai máy chung một chrome.storage. */
const elsewhere = async (fn) => { const timer = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => (ms >= 500 ? 0 : timer(f, ms, ...a)); try { await elsewhereNow(fn) } finally { globalThis.setTimeout = timer } }
const elsewhereNow = async (fn) => { const keep = [local, session].map((s) => [s, new Map(s.m)]); for (const [s] of keep) s.m.clear(); const w = openWindow(); w.signIn('A'); await known(w); await w.folders.loadAll(); await w.notes.loadAll(); await fn(w); await wait(5); for (const [s, m] of keep) { s.m.clear(); for (const [k, v] of m) s.m.set(k, v) } }
const change = (x) => x.secure.changePassphrase('F', P1, P2, P2)
const editing = (w, typed) => w.notes.setEditorFlush(async () => {}, () => false, () => Object.entries(typed).map(([id, [content, base]]) => ({ kind: 'body', noteId: w.notes.bodies.find((b) => b.id === id).note_id, bodyId: id, content, base, at: new Date().toISOString() })))
/** Cửa sổ mới sau khi cửa sổ kia đóng. */
const reopen = async (who = 'A') => { locks.clear(); const w = openWindow(); const owner = local.m.get('bbqone_data_owner_user_id'); w.signIn(who); if (owner) local.m.set('bbqone_data_owner_user_id', owner); return w }
/** `clearSearch` = một action của cửa sổ đó → Pinia lấy đúng bộ store của nó (nhiều cửa sổ chung một tiến trình). */
const composable = (w) => { w.notes.clearSearch(); return w.load('src/composables/settleDataOwner.ts') }
/** Như App.vue: hết phiên → cất kho của người vừa thoát → nạp lại dạng chưa đăng nhập. (Bản cũ không có bước cất.) */
const signOut = async (w) => { w.signIn(null); await composable(w).leaveAccount?.(); await Promise.all([w.folders.loadAll(true), w.notes.loadAll(true), w.calendar.loadAll(true)]) }
const signIn = async (w, id = 'A') => { const owner = local.m.get('bbqone_data_owner_user_id'); w.signIn(id); local.m.set('bbqone_data_owner_user_id', owner); await composable(w).settleDataOwner(id); await push(w); await Promise.all([w.folders.loadAll(), w.notes.loadAll(), w.calendar.loadAll()]) }
const settled = async (w) => { await composable(w).settleDataOwner('A'); return w }
const day = (d, o = {}) => ({ event_date: d, title: 'RIÊNG-A', description: '', ...o })
const SECRET = /RIÊNG-A/
const ram = (w) => JSON.stringify([w.notes.notes, w.notes.bodies, w.calendar.events, w.folders.folders])
const HIDDEN = new Set(['bbqone_foreign_stash_v1', 'bbqone_conflict_backups'])
/** Mọi kho mà màn hình, thanh địa chỉ và file sao lưu đọc. */
const disk = () => JSON.stringify([...local.m].filter(([k]) => !HIDDEN.has(k)))

await section('A1 — mở khóa bằng mật khẩu mới khi ghi chú chưa tải xong', async () => {
  for (const [name, fail] of [['tải hỏng một lần', true], ['mất mạng', false]]) {
    const w = await fresh(true); editing(w, {})
    await elsewhere(async (x) => { await x.secure.unlockFolder('F', P1); await x.notes.updateBody('bB', { content: '<p>gốc B máy kia viết thêm</p>' }); await change(x) })
    srv.fail = (op) => /select note/.test(op) && NET; await w.folders.loadAll(); await wait(20)
    if (!fail) navigator.onLine = false
    await w.secure.unlockFolder('F', P2); srv.fail = null; navigator.onLine = true
    await w.notes.loadAll(); await push(w); await w.notes.loadAll()
    check(`A1.1 ${name}: không sửa gì thì hộp xung đột trống, bản mới của máy kia hiện ra và còn trên máy chủ`, (await copies(w)) === 0 && body(w, 'bB') === '<p>gốc B máy kia viết thêm</p>' && (await there('bB', P2)) === '<p>gốc B máy kia viết thêm</p>', [await copies(w), body(w, 'bB'), await there('bB', P2)])
  }
  // lượt tải bắt đầu TRƯỚC lúc máy kia đổi mật khẩu, về sau khi đã mở khóa
  let w = await fresh(true); editing(w, {}); let go; const gate = new Promise((r) => { go = r }), old = { notes: structuredClone(srv.notes), bodies: structuredClone(srv.note_bodies) }
  const svc = [w.load('src/services/notes.service.ts').notesService, w.load('src/services/noteBodies.service.ts').noteBodiesService], real = svc.map((s) => s.getAll), accept = w.load('src/utils/syncConflict.ts').acceptServerRow
  svc[0].getAll = async () => { await gate; return old.notes.map(accept) }; svc[1].getAll = async () => { await gate; return old.bodies.map(accept) }
  const late = w.notes.loadAll(); await wait(5); svc.forEach((s, i) => { s.getAll = real[i] })
  await elsewhere(change); await w.folders.loadAll(); await wait(20); await w.secure.unlockFolder('F', P2); go(); await late; await push(w); await w.notes.loadAll()
  check('A1.2 bản chụp cũ của máy chủ về muộn: cũng không coi là vừa sửa', (await copies(w)) === 0 && !/HỎNG/.test(await there('bA', P2)), [await copies(w), await there('bA', P2)])

  // máy kia chỉ đổi mật khẩu, ở đây đang gõ, lượt tải ghi chú sau khi mở khóa về chậm
  w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] }); await elsewhere(change); await w.folders.loadAll(); await wait(20); editing(w, {})
  let ready; const slow = new Promise((r) => { ready = r }), get = [w.load('src/services/notes.service.ts').notesService, w.load('src/services/noteBodies.service.ts').noteBodiesService], fast = get.map((s) => s.getAll); get.forEach((s, i) => { s.getAll = async () => { await slow; return fast[i]() } })
  const unlocking = w.secure.unlockFolder('F', P2); while (!w.secure.getKey('F')) await wait(5); await wait(30); await Promise.race([w.restore('yes'), wait(300)]); const sent = push(w); await wait(50); const early = body(w, 'bA'); ready(); await sent; await unlocking; await w.restore('yes'); await push(w); await w.notes.loadAll()
  check('A1.3 chữ vừa gõ chờ bản mới về rồi mới áp: nằm trong ghi chú, không vào hộp xung đột', early === '<p>gốc A</p>' && body(w, 'bA') === '<p>gốc A đang gõ</p>' && (await there('bA', P2)) === '<p>gốc A đang gõ</p>' && (await copies(w)) === 0, [early, body(w, 'bA'), await there('bA', P2), await copies(w)])

  // 60 dòng xung đột thật + bản cất của người khác
  w = await fresh(); await w.conflict.stashConflictBackup('note_body', { id: 'cũ', note_id: 'nA', label: '', content: 'chữ thật' }, 'mine', 'A'); await w.conflict.stashConflictBackup('note_body', { id: 'z', note_id: 'z', label: '', content: 'của B' }, 'mine', 'B')
  for (let i = 0; i < 60; i++) await w.conflict.stashConflictBackup('note_body', { id: `x${i}`, note_id: 'nA', label: '', content: `bản ${i}` }, 'mine', 'A')
  const all = JSON.stringify(local.m.get('bbqone_conflict_backups'))
  check('A1b hộp xung đột: bản thứ 51 không đẩy mất bản đầu, cũng không đẩy bản của tài khoản khác', /chữ thật/.test(all) && /của B/.test(all))
})

await section('A2 — đăng xuất rồi không đọc được gì của người vừa thoát', async () => {
  let w = await settled(await fresh()); srv.fail = (op) => !/select/.test(op) && NET
  const f = await w.folders.createFolder('Thư mục RIÊNG-A'); await w.notes.createNote(f.id, 'Tên RIÊNG-A', () => false, { note: 'n1', body: 'b1' }); await w.notes.updateBody('b1', { content: '<p>thân RIÊNG-A</p>' })
  await w.notes.updateBody('bA', { content: '<p>gốc A RIÊNG-A</p>' }); const ev = await w.calendar.createEvent(day('2026-12-30')); await w.calendar.updateEvent(ev.id, { title: 'RIÊNG-A sửa' })
  const w2 = await settled(await reopen()); await w2.folders.hydrateFromCache(); await w2.notes.hydrateFromCache(); await w2.calendar.hydrateFromCache()
  await signOut(w); srv.fail = null
  check('A2.1 màn hình không còn chữ nào của A', !SECRET.test(ram(w)), ram(w).slice(0, 300))
  check('A2.2 kho trên đĩa (thanh địa chỉ, file sao lưu đọc ở đây) cũng không', !SECRET.test(disk()), disk().match(/.{60}RIÊNG-A/)?.[0])
  const kept = await w.load('src/services/backupFile.service.ts').readBackupData('local'); check('A2.3 file tự sao lưu lúc không đăng nhập không có chữ của A', !SECRET.test(JSON.stringify(kept)))
  await w2.notes.persistCache(); await w2.calendar.persistCache(); await signOut(w2)
  check('A2.4 cửa sổ thứ hai thoát theo: cũng sạch, không ghi trả lại vào kho', !SECRET.test(ram(w2)) && !SECRET.test(disk()), disk().match(/.{60}RIÊNG-A/)?.[0])
  let w3 = await reopen(null); await composable(w3).leaveAccount?.(); await w3.calendar.hydrateFromCache(); await w3.calendar.loadAll(); await w3.notes.loadAll(); check('A2.5 mở lại app khi không ai đăng nhập: trống', !SECRET.test(ram(w3)), ram(w3).slice(0, 300))
  await w3.calendar.createEvent(day('2026-12-30', { title: 'lúc không đăng nhập' })); check('A2.6 vẫn dùng được khi chưa đăng nhập', w3.calendar.events.map((e) => e.title).join() === 'lúc không đăng nhập')
  await signIn(w3); const titles = srv.calendar_events.map((e) => e.title).sort().join(), inOrder = srv.note_bodies.filter((b) => SECRET.test(b.content)).map((b) => b.id).sort().join()
  check('A2.7 A đăng nhập lại: mọi thứ chưa gửi tự lên máy chủ, đúng bản sửa cuối, không báo xung đột', titles === 'RIÊNG-A sửa,lúc không đăng nhập' && inOrder === 'b1,bA' && srv.folders.some((x) => x.id === f.id) && srv.notes.some((n) => n.id === 'n1') && (await copies(w3)) === 0, [titles, inOrder, await copies(w3)])
  check('A2.8 … và hiện lại trên màn hình', w3.calendar.events.length === 2 && body(w3, 'bA') === '<p>gốc A RIÊNG-A</p>' && body(w3, 'b1') === '<p>thân RIÊNG-A</p>', [w3.calendar.events.map((e) => e.title), body(w3, 'bA')])

  // B vào giữa
  w = await settled(await fresh()); srv.fail = (op) => !/select/.test(op) && NET; await w.calendar.createEvent(day('2026-12-30')); await w.notes.updateBody('bA', { content: '<p>gốc A RIÊNG-A</p>' }); await signOut(w); srv.fail = null
  const mine = structuredClone([srv.folders, srv.notes, srv.note_bodies]); srv.folders = []; srv.notes = []; srv.note_bodies = []; await signIn(w, 'B')
  check('A2.9 B đăng nhập: không thấy, không gửi giúp chữ của A', !SECRET.test(ram(w)) && !SECRET.test(disk()) && srv.calendar_events.length === 0, [srv.calendar_events, disk().match(/.{60}RIÊNG-A/)?.[0]])
  await signOut(w); [srv.folders, srv.notes, srv.note_bodies] = mine; await signIn(w, 'A')
  check('A2.10 A quay lại sau B: đủ, tự gửi', srv.calendar_events.map((e) => e.title).join() === 'RIÊNG-A' && srv.note_bodies.find((b) => b.id === 'bA').content === '<p>gốc A RIÊNG-A</p>', [srv.calendar_events, srv.note_bodies.find((b) => b.id === 'bA').content])

  // máy chủ đã nhận trước khi đăng xuất, máy khác sửa tiếp
  w = await settled(await fresh()); srv.lose = (op) => /insert calendar/.test(op); const e2 = await w.calendar.createEvent(day('2026-12-30')); srv.lose = null; await signOut(w)
  Object.assign(srv.calendar_events.find((e) => e.id === e2.id), { title: 'máy kia đổi tên', updated_at: stamp() }); await signIn(w)
  check('A2.11 sự kiện thật ra đã lên, máy khác đổi tên trong lúc A vắng: tên của máy kia không bị đè', srv.calendar_events.map((e) => e.title).join() === 'máy kia đổi tên', srv.calendar_events.map((e) => e.title))

  // cửa sổ thứ hai thoát sau, còn giữ bản sửa cũ hơn
  w = await settled(await fresh()); srv.fail = (op) => !/select/.test(op) && NET; const e3 = await w.calendar.createEvent(day('2026-12-30', { title: 'RIÊNG-A một' })); const late = await settled(await reopen()); await late.calendar.hydrateFromCache()
  await w.calendar.updateEvent(e3.id, { title: 'RIÊNG-A hai' }); await signOut(w); await late.calendar.persistCache(); await signOut(late); srv.fail = null; await signIn(late)
  check('A2.15 hai cửa sổ, cửa sổ giữ bản cũ thoát sau: bản sửa mới hơn vẫn thắng', srv.calendar_events.map((e) => e.title).join() === 'RIÊNG-A hai', srv.calendar_events.map((e) => e.title))

  // phiên vừa bị xóa khỏi kho chung (cửa sổ khác đăng xuất) mà cửa sổ này chưa kịp biết
  w = await settled(await fresh()); srv.user = null; await w.calendar.createEvent(day('2026-12-30')).catch(() => {}); await signOut(w); const quiet = !SECRET.test(ram(w)) && !SECRET.test(disk()); await signIn(w)
  check('A2.16 tạo sự kiện đúng lúc cửa sổ khác vừa đăng xuất: không rơi vào kho của lúc chưa đăng nhập, đăng nhập lại thì có', quiet && srv.calendar_events.map((e) => e.title).join() === 'RIÊNG-A', [quiet, srv.calendar_events.length])

  // phiên bị thu hồi lúc app đóng
  w = await settled(await fresh()); srv.fail = (op) => !/select/.test(op) && NET; await w.calendar.createEvent(day('2026-12-30')); srv.fail = null
  w3 = await reopen(null); await composable(w3).leaveAccount?.(); await w3.calendar.hydrateFromCache(); await w3.calendar.loadAll()
  check('A2.12 phiên mất lúc app đang đóng: mở lên cũng không thấy', !SECRET.test(ram(w3)) && !SECRET.test(disk()))

  // lượt gửi còn dở lúc đăng xuất
  for (const [name, code] of [['máy chủ nhận muộn', null], ['máy chủ trả 401', { code: 'PGRST301', message: 'JWT expired' }], ['máy chủ trả 503', { code: '', message: 'Service Unavailable' }]]) {
    w = await settled(await fresh()); srv.calendar_events = [{ id: 'e1', user_id: 'A', event_date: '2026-12-30', title: 'tên cũ', description: '', is_done: false, position: 0, color: null, created_at: T, updated_at: T, synced_at: T }]; await w.calendar.loadAll()
    let open; const hold = new Promise((r) => { open = r }); srv.during = async (op) => { if (/rpc bbq_update_calendar|insert calendar/.test(op)) await hold }
    if (code) srv.fail = null; const svcC = w.load('src/services/calendarEvents.service.ts').calendarEventsService, upd = svcC.update, crt = svcC.create
    if (code) { svcC.update = async () => { await hold; throw code }; svcC.create = async () => { await hold; throw code } }
    const runs = [w.calendar.updateEvent('e1', { title: 'RIÊNG-A đổi tên' }).catch(() => {}), w.calendar.createEvent(day('2026-12-31', { title: 'RIÊNG-A mới' })).catch(() => {})]; await wait(10)
    await signOut(w); open(); await Promise.all(runs); await wait(10); srv.during = null; svcC.update = upd; svcC.create = crt
    const clean = !SECRET.test(ram(w)) && !SECRET.test(disk()); await signIn(w); const now = srv.calendar_events.map((e) => e.title).sort().join()
    check(`A2.13 đăng xuất lúc đang gửi, ${name}: không lộ, đăng nhập lại thì đủ`, clean && now === 'RIÊNG-A mới,RIÊNG-A đổi tên', [clean, now, disk().match(/.{60}RIÊNG-A/)?.[0]])
  }
  w = await settled(await fresh()); srv.calendar_events = [{ id: 'e1', user_id: 'A', event_date: '2026-12-30', title: 'tên cũ', description: '', is_done: false, position: 0, color: null, created_at: T, updated_at: T, synced_at: T }]; await w.calendar.loadAll()
  srv.fail = (op) => !/select/.test(op) && { code: 'PGRST301', message: 'JWT expired' }; await w.calendar.updateEvent('e1', { title: 'đổi lúc phiên hết hạn' }).catch(() => {}); await w.calendar.createEvent(day('2026-12-31', { title: 'tạo lúc phiên hết hạn' })).catch(() => {}); srv.fail = null; await push(w)
  check('A2.14 phiên hết hạn giữa chừng: lần sửa và sự kiện mới được giữ, gửi sau', srv.calendar_events.map((e) => e.title).sort().join() === 'tạo lúc phiên hết hạn,đổi lúc phiên hết hạn', srv.calendar_events.map((e) => e.title))
})

await section('A3, A7 — cửa sổ đóng trước khi mở khóa bằng mật khẩu mới', async () => {
  let w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] }); await elsewhere(change); await w.folders.loadAll(); await wait(20)
  await w.drafts.clearNoteDraft({ kind: 'body', noteId: '', bodyId: 'bA' }) // khung soạn báo "lưu xong" ngay sau khi chữ được cất: không được xóa nháp đang chờ
  session.m.clear() // tắt hẳn Chrome
  check('A3.1 trên đĩa không có chữ đang gõ ở dạng đọc được', !/đang gõ/.test(JSON.stringify([...local.m, ...session.m])))
  w = await reopen(); await w.folders.hydrateFromCache(); await w.notes.hydrateFromCache(); await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await wait(20)
  check('A3.2 mở khóa bằng mật khẩu mới: app biết còn chữ mang khóa cũ', [...(w.secure.formerWaiting ?? [])].join() === 'F', [...(w.secure.formerWaiting ?? [])])
  const wrong = await err(w.secure.openWithFormer?.('F', 'sai-be-bet-2026') ?? Promise.resolve()); check('A3.3 gõ sai mật khẩu cũ: báo sai, chữ vẫn chờ', /wrong/i.test(String(wrong)) && w.secure.formerWaiting.has('F'), String(wrong))
  await w.secure.openWithFormer?.('F', P1); await w.restore('yes'); await push(w)
  check('A3.4 gõ đúng mật khẩu cũ: chữ có lại, lên máy chủ bằng khóa mới, thôi hỏi', body(w, 'bA') === '<p>gốc A đang gõ</p>' && (await there('bA', P2)) === '<p>gốc A đang gõ</p>' && w.secure.formerWaiting?.size === 0 && (await copies(w)) === 0, [body(w, 'bA'), await there('bA', P2), w.secure.formerWaiting?.size])
  w = await reopen(); await w.folders.hydrateFromCache(); await w.notes.hydrateFromCache(); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await wait(20)
  check('A3.5 lần mở khóa sau: không hỏi nữa', !w.secure.formerWaiting?.size)

  // sửa lúc mất mạng, đóng cửa sổ, máy kia đổi mật khẩu
  w = await fresh(true); editing(w, {}); srv.fail = () => NET; await w.notes.updateBody('bA', { content: '<p>gốc A sửa lúc mất mạng</p>' }, '<p>gốc A</p>'); await w.notes.createNote('F', 'Ghi chú mới', () => false, { note: 'x', body: 'y' }); await w.notes.updateBody('y', { content: '<p>thân mới</p>' }); srv.fail = null; await elsewhere(change)
  w = await reopen(); await w.folders.hydrateFromCache(); await w.notes.hydrateFromCache(); await push(w); await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await wait(20)
  const asks = w.secure.formerWaiting?.has('F'); await w.secure.openWithFormer?.('F', P1); await w.restore('yes'); await push(w); await w.notes.loadAll()
  const box = await Promise.all((await w.conflict.listConflictBackups()).map(async (e) => C.openSealedText(String(e.row.content ?? e.row.title), await keyOf(P2)).catch(() => 'KHÔNG MỞ ĐƯỢC'))), seen = [body(w, 'bA'), body(w, 'y'), w.notes.notes.find((n) => n.id === 'x')?.title, ...box]
  check('A3.6 chữ viết lúc mất mạng và ghi chú mới tạo: hỏi, rồi lấy lại đủ', asks && seen.some((t) => /sửa lúc mất mạng/.test(t)) && seen.includes('<p>thân mới</p>') && seen.includes('Ghi chú mới') && !seen.includes('KHÔNG MỞ ĐƯỢC') && !/HỎNG/.test(await there('y', P2)), [asks, seen, await there('y', P2)])

  w = await fresh(true); await w.secure.lockFolder('F'); await elsewhere(change); w = await reopen(); await w.folders.hydrateFromCache(); await w.notes.hydrateFromCache(); await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await wait(20)
  check('A3.7 không còn chữ nào mang khóa cũ: không hỏi', !w.secure.formerWaiting?.size)
  const salts = JSON.stringify(local.m.get('bbqone_former_salts') ?? {}); check('A3.8 chỉ nhớ salt và số vòng, không nhớ khóa hay bản kiểm mật khẩu', !/verifier|key/i.test(salts), salts)

  // không nhớ mật khẩu cũ
  w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] }); await elsewhere(change); await w.folders.loadAll(); await wait(20); w = await reopen(); await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await wait(20)
  await w.secure.dismissFormer?.('F'); const now = w.secure.formerWaiting?.size; await w.secure.lockFolder('F'); await w.secure.unlockFolder('F', P2); await wait(20)
  check('A3.9 chọn "không hỏi lại": thôi hỏi ở mọi lần sau', now === 0 && w.secure.formerWaiting.size === 0)
  w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] }); await elsewhere(change); await w.folders.loadAll(); await wait(20); editing(w, {}); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await wait(20)
  check('A3.10 mở khóa ngay trong cửa sổ đó: như trước, không hỏi gì thêm', body(w, 'bA') === '<p>gốc A đang gõ</p>' && !w.secure.formerWaiting?.size)
})

await section('A4 — chuỗi sự kiện lặp bị cắt ngang', async () => {
  const rule = { freq: 'weekly', count: 52 }
  let w = await settled(await fresh()); let n = 0, open; const hold = new Promise((r) => { open = r }); srv.during = async (op) => { if (/insert calendar/.test(op) && ++n > 10) await hold }
  const run = w.calendar.createRecurringEvents(day('2027-01-04'), rule).catch(() => {}); await wait(60)
  check('A4.1 mới gửi được vài cái mà cả 52 đã nằm trên máy', w.calendar.events.length === 52, w.calendar.events.length)
  await signOut(w); open(); await run; srv.during = null; const clean = !SECRET.test(ram(w)) && !SECRET.test(disk()); await signIn(w)
  check('A4.2 đăng xuất ngay: không lộ, đăng nhập lại thì đủ 52 trên máy chủ, không trùng', clean && srv.calendar_events.length === 52 && new Set(srv.calendar_events.map((e) => e.event_date)).size === 52 && new Set(srv.calendar_events.map((e) => e.series_id)).size === 1, [clean, srv.calendar_events.length])
  await w.calendar.loadAll(); const ids = w.calendar.events[0].id; n = 0; srv.during = async (op) => { if (/rpc bbq_update_calendar/.test(op) && ++n > 5) await new Promise(() => {}) }
  void w.calendar.updateSeries(ids, 'all', { title: 'tên mới' }); await wait(80); srv.during = null; const w2 = await reopen(); await w2.calendar.hydrateFromCache(); await push(w2)
  check('A4.3 sửa cả chuỗi rồi đóng popup: cả 52 đều đổi', srv.calendar_events.filter((e) => e.title === 'tên mới').length === 52, srv.calendar_events.filter((e) => e.title === 'tên mới').length)

  w = await settled(await fresh()); const { created, skipped } = await w.calendar.createRecurringEvents(day('2027-01-04'), { freq: 'weekly', count: 7 })
  check('A4.4 mạng tốt: đủ, kho chờ gửi trống, trả về đúng danh sách', created.length === 7 && skipped.length === 0 && srv.calendar_events.length === 7 && (local.m.get('bbqone_local_calendar_events') ?? []).length === 0 && w.calendar.events.every((e) => e.synced_at), [created.length, srv.calendar_events.length, local.m.get('bbqone_local_calendar_events')?.length])
  w = await settled(await fresh()); srv.fail = (op) => /insert calendar/.test(op) && { code: '42501', message: 'từ chối' }; const e = await err(w.calendar.createRecurringEvents(day('2027-01-04'), { freq: 'weekly', count: 7 })); srv.fail = null
  check('A4.5 máy chủ từ chối: báo lỗi, không để lại sự kiện treo', e !== null && w.calendar.events.length === 0 && (local.m.get('bbqone_local_calendar_events') ?? []).length === 0, [String(e?.message), w.calendar.events.length])
  w = await settled(await fresh()); srv.fail = () => NET; const r = await w.calendar.createRecurringEvents(day('2027-01-04'), { freq: 'weekly', count: 7 }); srv.fail = null; await push(w)
  check('A4.6 mất mạng: giữ đủ, gửi sau', r.created.length === 7 && srv.calendar_events.length === 7, [r.created.length, srv.calendar_events.length])
  w = await reset({ signedIn: null }); const anon = await w.calendar.createRecurringEvents(day('2027-01-04'), { freq: 'weekly', count: 7 }); check('A4.7 chưa đăng nhập: vẫn đủ', anon.created.length === 7 && local.m.get('bbqone_local_calendar_events').length === 7)
})

await section('A5, A6, A8 — báo cho đúng', async () => {
  let w = await fresh(true); await w.secure.lockFolder('F'); await elsewhere(change); let open; const hold = new Promise((r) => { open = r }), svc = w.load('src/services/folders.service.ts').foldersService, all = svc.getAll; svc.getAll = async () => { await hold; return all() }
  const e = await err(w.secure.unlockFolder('F', P2)); check('A5.1 hỏi máy chủ quá 3 giây: không nói là sai mật khẩu', e !== null && !/wrong/i.test(String(e.message)), String(e?.message))
  open(); svc.getAll = all; await wait(30); check('A5.2 … bấm lại là mở được', (await err(w.secure.unlockFolder('F', P2))) === null)
  w = await fresh(true); await w.secure.lockFolder('F'); check('A5.3 sai thật thì vẫn báo sai', /wrong/i.test(String(await err(w.secure.unlockFolder('F', 'sai-be-bet-2026')))))

  w = await fresh(); let free; const gate = new Promise((r) => { free = r }); srv.during = async (op) => { if (op === 'insert note_bodies') { srv.during = null; await gate } }
  const making = w.notes.createNote('F', 'Mới', () => false, { note: 'x', body: 'y' }); await wait(5); srv.note_bodies.push({ id: 'y', user_id: 'A', note_id: 'x', label: '', content: '', position: 0, created_at: T, updated_at: stamp(), synced_at: T }); await w.notes.loadAll(); srv.note_bodies = srv.note_bodies.filter((b) => b.id !== 'y'); free(); await making
  check('A6 cửa sổ khác vừa mang ghi chú này về: danh sách không có dòng trùng', w.notes.notes.filter((n) => n.id === 'x').length === 1 && w.notes.bodies.filter((b) => b.id === 'y').length === 1, [w.notes.notes.filter((n) => n.id === 'x').length, w.notes.bodies.filter((b) => b.id === 'y').length])

  w = await fresh(true); srv.fail = (op) => /rekey/.test(op) && NET; const e8 = await err(change(w)); srv.fail = (op) => /rekey/.test(op) && { code: '42501', message: 'từ chối' }; const no = await err(change(w)); srv.fail = null
  check('A8 không nghe trả lời: nói là chưa rõ; máy chủ từ chối: nói là chưa đổi gì', e8?.message === 'secureFolder.err.rekeyUnknown' && no?.message === 'secureFolder.err.rekeyFailed', [e8?.message, no?.message])
  const vi = read('src/i18n/vi.ts'), en = read('src/i18n/en.ts'), keys = ['secureFolder.err.rekeyUnknown', 'secureFolder.err.notAsked', 'secureFolder.titleFormer', 'secureFolder.formerDesc', 'secureFolder.formerPassphrase', 'secureFolder.formerSkip']
  check('Chữ mới có đủ hai ngôn ngữ', keys.every((k) => vi.includes(`'${k}'`) && en.includes(`'${k}'`)), keys.filter((k) => !vi.includes(`'${k}'`) || !en.includes(`'${k}'`)))
})

console.log(result.bad ? `\n❌ FAIL (${result.bad})` : '\n✅ PASS — QC8 đúng spec.')
process.exit(result.bad ? 1 : 0)
