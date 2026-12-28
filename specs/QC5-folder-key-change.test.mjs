/**
 * QC5 — đổi khóa thư mục (bật bảo mật, đổi mật khẩu) khi còn ghi chú chưa gửi (specs/QC5-folder-key-change.spec.md).
 * Chạy: node specs/QC5-folder-key-change.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs).
 */
import { NET, body, check, local, locks, openWindow, read, reset, result, section, session, srv, wait } from './notes-lib.mjs'

const P1 = 'Khoa-thu-muc-2026', P2 = 'Khoa-moi-2027-abc'
const LOCAL = ['bbqone_local_folders', 'bbqone_local_notes', 'bbqone_local_note_bodies'], CACHE = ['folders_cache', 'notes_cache', 'note_bodies_cache']
const C = openWindow().crypto
const F = () => srv.folders.find((f) => f.id === 'F')
const keyOf = (pw) => C.deriveKeyFromPassword(pw, C.saltFromBase64(F().secure_salt), F().pbkdf2_iterations)
const texts = () => [...srv.notes.filter((n) => n.folder_id === 'F').map((n) => n.title), ...srv.note_bodies.map((b) => b.content)]
const plainThere = () => texts().filter((t) => /MẬT/.test(t)).length
const onDisk = () => (JSON.stringify([...LOCAL, ...CACHE, 'bbqone_folder_key_changes'].map((k) => local.m.get(k))).match(/MẬT/g) ?? []).length
const opens = async (pw) => { const k = await keyOf(pw); const out = await Promise.all(texts().map((t) => C.openSealedText(t, k).catch(() => 'HỎNG'))); return { all: out.length, bad: out.filter((t) => t === 'HỎNG').length, secret: out.filter((t) => /MẬT/.test(t)).length } }
const push = async (w) => { await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local').catch(() => {}); await w.sync.syncFromCache(w.load('src/utils/accountSession.ts').resolveAccountForPush) }
const conflicts = async (w) => (await w.conflict.listConflictBackups()).length
const known = async (w) => { await w.load('src/utils/accountSession.ts').writeAccountStatus('A', null) }
/** Cửa sổ mới: như mở lại popup — đọc kho, gửi, rồi tải. */
const reopen = async (send = true) => { const w = openWindow(); w.signIn('A'); await w.folders.hydrateFromCache(); await w.notes.hydrateFromCache(); if (send) await push(w); await w.folders.loadAll(); await w.notes.loadAll(); return w }
const offline = async (fn) => { srv.fail = () => NET; await fn(); srv.fail = null }
/** Ghi chú tạo lúc mất mạng: tên nằm ở kho chờ gửi, nội dung gõ sau chỉ có trong cache. */
const write = async (w, n, tag = '') => { for (let i = 0; i < n; i++) { await w.notes.createNote('F', `MẬT ${tag}${i}`, () => false, { note: `x${tag}${i}`, body: `y${tag}${i}` }); await w.notes.updateBody(`y${tag}${i}`, { content: `<p>MẬT thân ${tag}${i}</p>` }) } }
/** Đóng popup ngay sau khi máy chủ nhận lệnh đổi khóa: cửa sổ cũ không làm được gì nữa. */
const cutAtRekey = async (go) => {
  const { set, get, remove } = local, dead = () => new Promise(() => {}); let closed
  const gone = new Promise((r) => { closed = r })
  srv.during = async (op) => { if (op !== 'rpc rekey') return; Object.assign(local, { set: dead, get: dead, remove: dead }); closed(); return dead() }
  void go().catch(() => {}); await gone; await wait(5); srv.during = null; locks.clear(); Object.assign(local, { set, get, remove })
}
const fresh = async (secure) => { const w = await reset(); await known(w); srv.notes = []; srv.note_bodies = []; await w.notes.loadAll(); if (secure) { await w.secure.enableSecureFolder('F', P1, P1) } return w }

await section('W1 — đổi mật khẩu thư mục khi còn ghi chú chưa gửi, đóng popup trước khi có trả lời', async () => {
  let w = await fresh(true); await offline(() => write(w, 3)); const old = F().secure_salt
  await cutAtRekey(() => w.secure.changePassphrase('F', P1, P2, P2))
  check('W1.0 máy chủ đã đổi khóa', F().secure_salt !== old)
  w = await reopen(); const got = await opens(P2)
  check('W1.1 mọi ghi chú lên máy chủ bằng khóa mới', got.all === 6 && got.bad === 0 && got.secret === 6, got)
  await w.secure.unlockFolder('F', P2)
  check('W1.2 mở khóa bằng mật khẩu mới: đọc được hết, không báo xung đột', w.notes.notes.filter((n) => /^MẬT/.test(n.title)).length === 3 && w.notes.bodies.filter((b) => /MẬT thân/.test(b.content)).length === 3 && (await conflicts(w)) === 0, [w.notes.notes.map((n) => n.title.slice(0, 20)), await conflicts(w)])
  check('W1.3 không còn nợ gì trên máy', !(local.m.get('bbqone_folder_key_changes') ?? []).length && !(local.m.get('bbqone_local_notes') ?? []).length)

  // ghi chú đã có trên máy chủ, sửa lúc mất mạng rồi đổi mật khẩu
  w = await fresh(true); await write(w, 1); await offline(() => w.notes.updateBody('y0', { content: '<p>MẬT sửa sau</p>' }))
  await cutAtRekey(() => w.secure.changePassphrase('F', P1, P2, P2)); w = await reopen(); await w.secure.unlockFolder('F', P2)
  check('W1.4 bản sửa chưa gửi của ghi chú đã có trên máy chủ cũng còn, không báo xung đột', /sửa sau/.test(body(w, 'y0')) && (await opens(P2)).bad === 0 && (await conflicts(w)) === 0, [body(w, 'y0'), await opens(P2), await conflicts(w)])

  // popup đóng khi máy chủ CHƯA nhận
  w = await fresh(true); await offline(() => write(w, 2)); srv.late = true; await w.secure.changePassphrase('F', P1, P2, P2).catch(() => {}); const tail = srv.apply
  w = await reopen(); check('W1.5 chưa biết máy chủ có nhận không: khoan gửi ghi chú của thư mục', !srv.notes.some((n) => /^x/.test(n.id)), srv.notes.map((n) => n.id))
  await tail(); w = await reopen(); check('W1.6 máy chủ nhận muộn: ghi chú lên bằng khóa mới', (await opens(P2)).all === 4 && (await opens(P2)).bad === 0, await opens(P2))
  w = await fresh(true); await offline(() => write(w, 2)); srv.late = true; await w.secure.changePassphrase('F', P1, P2, P2).catch(() => {})
  const now = Date.now; Date.now = () => now() + 10 * 60_000; w = await reopen(); Date.now = now
  check('W1.7 máy chủ không hề nhận: một lúc sau gửi bằng khóa cũ, vẫn mở được', (await opens(P1)).all === 4 && (await opens(P1)).bad === 0, await opens(P1))
})

await section('W1 — hàng không mở được bằng mật khẩu đúng', async () => {
  let w = await fresh(true); await write(w, 3)
  const other = await C.deriveKeyFromPassword('khac', C.generateSalt16(), 100000); srv.note_bodies.find((b) => b.id === 'y1').content = await C.encryptField('<p>x</p>', other); srv.notes.find((n) => n.id === 'x2').title = await C.encryptField('x', other)
  w = await reopen(); const err = await w.secure.unlockFolder('F', P1).then(() => null, (e) => e)
  check('W1.8 vẫn mở được thư mục, đọc được các ghi chú còn tốt', err === null && body(w, 'y0') === '<p>MẬT thân 0</p>' && body(w, 'y2') === '<p>MẬT thân 2</p>', [String(err), w.notes.bodies.map((b) => b.content.slice(0, 20))])
  check('W1.9 biết ghi chú nào không mở được', ['x1', 'x2'].every((id) => w.secure.unreadable?.has(id)) && !w.secure.unreadable?.has('x0'), [...(w.secure.unreadable ?? [])])
  const e2 = await w.secure.changePassphrase('F', P1, P2, P2).then(() => null, (e) => e); await w.secure.lockFolder('F'); await w.secure.unlockFolder('F', P2).catch(() => {})
  check('W1.10 vẫn đổi được mật khẩu; hàng hỏng giữ nguyên, không mã hóa chồng', e2 === null && body(w, 'y0') === '<p>MẬT thân 0</p>' && (await C.decryptField(srv.note_bodies.find((b) => b.id === 'y1').content, other)) === '<p>x</p>', String(e2))
})

await section('W2, W3 — bật bảo mật khi còn ghi chú chưa gửi', async () => {
  let w = await fresh(); await offline(() => write(w, 3)); const seen = []
  await cutAtRekey(() => w.secure.enableSecureFolder('F', P1, P1)); srv.during = async () => { if (plainThere()) seen.push(1) }
  w = await reopen(); srv.during = null
  check('W2.1 đóng popup trước khi có trả lời: lên máy chủ toàn bản mã, không thoáng qua bản đọc được', F().is_secure && seen.length === 0 && plainThere() === 0 && (await opens(P1)).secret === 6, [seen.length, plainThere(), await opens(P1)])
  check('W2.2 trên đĩa cũng không còn chữ đọc được', onDisk() === 0, onDisk())
  await w.secure.unlockFolder('F', P1); check('W2.3 mở khóa đọc được đủ, không báo xung đột', w.notes.bodies.filter((b) => /MẬT thân/.test(b.content)).length === 3 && (await conflicts(w)) === 0)

  w = await fresh(); await offline(() => write(w, 3)); srv.lose = (op) => op === 'rpc rekey'; const e = await w.secure.enableSecureFolder('F', P1, P1).then(() => null, (x) => x); srv.lose = null
  check('W3.1 mất trả lời nhưng hỏi lại thấy đã xong: coi là xong, không báo lỗi', e === null && w.folders.isSecureFolder('F') && !w.secure.isFolderLocked('F'), String(e))
  await push(w); check('W3.2 ghi chú lên máy chủ đủ, toàn bản mã; đĩa sạch', (await opens(P1)).secret === 6 && plainThere() === 0 && onDisk() === 0, [await opens(P1), plainThere(), onDisk()])

  w = await fresh(); await offline(() => write(w, 3)); srv.late = true; const slow = await w.secure.enableSecureFolder('F', P1, P1).then(() => null, (x) => x); const tail = srv.apply
  check('W2.4 máy chủ trả lời quá muộn: báo lỗi, thư mục chưa đổi', slow !== null && !w.folders.isSecureFolder('F'))
  await tail(); await push(w); check('W2.5 … sau đó máy chủ mới nhận: vẫn chỉ gửi bản mã', plainThere() === 0 && (await opens(P1)).secret === 6 && onDisk() === 0, [plainThere(), await opens(P1), onDisk()])

  // máy khác bật bảo mật; ở đây còn ghi chú chưa gửi + một ghi chú đã gửi đang sửa dở
  w = await fresh(); await write(w, 1, 'c'); await offline(async () => { await write(w, 2); await w.notes.updateBody('yc0', { content: '<p>MẬT sửa dở</p>' }) })
  const [a, b] = [new Map(local.m), new Map(session.m)]; const there = await reopen(false); there.notes.notes = there.notes.notes.filter((n) => n.id === 'xc0'); await there.secure.enableSecureFolder('F', P1, P1)
  local.m.clear(); session.m.clear(); for (const [k, v] of a) local.m.set(k, v); for (const [k, v] of b) session.m.set(k, v)
  w = await reopen(); check('W2.6 máy khác đã bật bảo mật: không gửi bản đọc được', plainThere() === 0 && srv.notes.length === 1, [plainThere(), srv.notes.length])
  await w.notes.persistCache(); check('W2.7 … chữ chưa gửi không bị bỏ khỏi máy', /sửa dở/.test(JSON.stringify(local.m.get('note_bodies_cache'))) && /MẬT thân 1/.test(JSON.stringify(local.m.get('note_bodies_cache'))), local.m.get('note_bodies_cache')?.length)
  await w.secure.unlockFolder('F', P1); await push(w); const all = `${(await Promise.all(texts().map(async (t) => C.openSealedText(t, await keyOf(P1))))).join()}${JSON.stringify(await Promise.all((await w.conflict.listConflictBackups()).map(async (x) => C.openSealedText(x.row.content ?? x.row.title, await keyOf(P1)))))}`
  check('W2.8 … mở khóa là chúng được mã hóa rồi gửi, đủ chữ', plainThere() === 0 && ['thân 0', 'thân 1', 'sửa dở'].every((t) => all.includes(t)) && onDisk() === 0, [plainThere(), all, onDisk()])
})

await section('W2 — cửa sổ khác đang gửi, hoặc đang mở ghi chú của thư mục', async () => {
  let w = await fresh(); await offline(() => write(w, 6)); const w2 = openWindow(); w2.signIn('A'); await w2.folders.hydrateFromCache(); await w2.notes.hydrateFromCache()
  const { withWebLock, SYNC_LOCK } = w.load('src/utils/webLock.ts'), real = navigator.locks.request, tails = new Map()
  navigator.locks.request = (name, x, y) => { const fn = y ?? x, run = (tails.get(name) ?? Promise.resolve()).then(() => real(name, fn)); tails.set(name, run.catch(() => {})); return run }
  let n = 0, enabling, done = false; const after = []
  srv.during = async (op) => { if (done && /upsert/.test(op) && plainThere()) after.push(op); if (op === 'upsert notes' && ++n === 2) enabling = w2.secure.enableSecureFolder('F', P1, P1).then(() => { done = true }); if (/upsert/.test(op)) await wait(40) }
  const first = await withWebLock(SYNC_LOCK, () => w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local')); await enabling; srv.during = null; navigator.locks.request = real
  check('W2.9 lượt gửi ở cửa sổ khác dừng lại nhường chỗ', first.pushedNotes + first.pushedNoteBodies < 12 && first.errors.length === 0, first)
  await push(w); await push(w2); check('W2.10 xong xuôi: đủ ghi chú, toàn bản mã', after.length === 0 && plainThere() === 0 && (await opens(P1)).secret === 12, [after, plainThere(), await opens(P1)])

  // (W2.11 — cửa sổ khác trên cùng máy: specs/e2e/qc5.mjs, cần hai trang thật)
  // máy khác bật bảo mật, cửa sổ này chưa biết mà người dùng gõ tiếp
  w = await fresh(); await write(w, 1); const [m] = [new Map(local.m)]; const far = await reopen(false); await far.secure.enableSecureFolder('F', P1, P1); local.m.clear(); for (const [k, x] of m) local.m.set(k, x)
  await w.notes.updateBody('y0', { content: '<p>MẬT thân 0 gõ thêm</p>' }, '<p>MẬT thân 0</p>').catch(() => {}); await w.notes.updateNote('x0', { title: 'MẬT tên mới' }).catch(() => {}); await wait(20)
  check('W2.12 chữ đọc được không đè lên bản mã trên máy chủ', plainThere() === 0 && (await opens(P1)).bad === 0, texts().map((t) => t.slice(0, 24)))
  check('W2.13 … cửa sổ này biết ngay thư mục đã khóa', w.secure.isFolderLocked('F'))
  await w.secure.unlockFolder('F', P1); check('W2.14 … mở khóa xong chữ vừa gõ vẫn còn', /gõ thêm/.test(body(w, 'y0')), body(w, 'y0'))

  // máy khác đổi mật khẩu, cửa sổ này còn giữ khóa cũ mà người dùng gõ tiếp
  w = await fresh(true); await write(w, 1); const m2 = new Map(local.m); const far2 = await reopen(false); await far2.secure.changePassphrase('F', P1, P2, P2); local.m.clear(); for (const [k, x] of m2) local.m.set(k, x)
  await w.notes.updateBody('y0', { content: '<p>MẬT thân 0 gõ thêm</p>' }, '<p>MẬT thân 0</p>').catch(() => {}); await wait(20)
  check('W2.15 máy khác đã đổi mật khẩu: khóa cũ không ghi đè lên bản tốt', (await opens(P2)).bad === 0 && w.secure.isFolderLocked('F'), await opens(P2))
})

await section('W4 — sự kiện lịch: đóng popup trước khi máy chủ trả lời', async () => {
  const cut = async (w, op, go) => { const { set, get, remove } = local, dead = () => new Promise(() => {}); let closed; const gone = new Promise((r) => { closed = r }); srv.during = async (x) => { if (!op.test(x)) return; Object.assign(local, { set: dead, get: dead, remove: dead }); closed(); return dead() }; void go().catch(() => {}); await Promise.race([gone, wait(300)]); await wait(5); srv.during = null; Object.assign(local, { set, get, remove }); return gone }
  const day = '2026-12-30', make = async () => { const w = await reset(); await known(w); const e = await w.calendar.createEvent({ event_date: day, title: 'Họp' }); return [w, e.id] }
  const open = async () => { const w = openWindow(); w.signIn('A'); await w.calendar.hydrateFromCache(); await push(w); await w.calendar.loadAll(); return w }
  let [w, id] = await make(); await cut(w, /rpc bbq_update_calendar/, () => w.calendar.updateEvent(id, { title: 'Họp một' }))
  w = openWindow(); w.signIn('A'); await w.calendar.hydrateFromCache(); await cut(w, /select calendar_events/, () => w.calendar.updateEvent(id, { title: 'Họp hai' })); w = await open()
  check('W4.1 sửa rồi đóng ngay, hai lần: lần sửa sau vẫn còn, lên máy chủ, không báo xung đột', w.calendar.events[0]?.title === 'Họp hai' && srv.calendar_events[0].title === 'Họp hai' && (await conflicts(w)) === 0, [w.calendar.events.map((e) => e.title), srv.calendar_events.map((e) => e.title), await conflicts(w)])
  w = await reset(); await known(w); await cut(w, /calendar_events/, () => w.calendar.createEvent({ event_date: day, title: 'Mới' })); w = await open()
  check('W4.2 tạo rồi đóng ngay: vẫn còn, đúng một bản', w.calendar.events.map((e) => e.title).join() === 'Mới' && srv.calendar_events.length === 1, [w.calendar.events.map((e) => e.title), srv.calendar_events.length]);
  [w, id] = await make(); srv.fail = (op) => /rpc/.test(op) && { code: '42501', message: 'denied' }; const e = await w.calendar.updateEvent(id, { title: 'X' }).then(() => null, (x) => x); srv.fail = null; await w.calendar.persistCache()
  check('W4.3 máy chủ từ chối: báo lỗi, trả lại như cũ', e !== null && w.calendar.events[0].title === 'Họp' && local.m.get('calendar_events_cache')?.[0].title === 'Họp', [String(e), w.calendar.events[0].title])
  srv.fail = (op) => op === 'insert calendar_events' && { code: '42501', message: 'denied' }; const e2 = await w.calendar.createEvent({ event_date: day, title: 'Y' }).then(() => null, (x) => x); srv.fail = null
  check('W4.4 máy chủ từ chối tạo: báo lỗi, không để lại bản nào', e2 !== null && w.calendar.events.length === 1 && !(local.m.get('bbqone_local_calendar_events') ?? []).length, [String(e2), w.calendar.events.length])
  srv.user = null; await w.calendar.createEvent({ event_date: day, title: 'Phiên hết hạn' }).catch(() => {}); srv.user = 'A'
  check('W4.6 phiên hết hạn giữa chừng: sự kiện nằm lại trong kho chờ gửi, không mất', (local.m.get('bbqone_local_calendar_events') ?? []).some((x) => x.title === 'Phiên hết hạn'), local.m.get('bbqone_local_calendar_events'))
  let release; const hold = new Promise((r) => { release = r }); srv.during = async (op) => { if (/rpc/.test(op)) { srv.during = null; await hold } }
  const one = w.calendar.updateEvent(id, { title: 'Một' }); await wait(5); const shown = w.calendar.events[0].title; const two = w.calendar.updateEvent(id, { description: 'hai' }); await wait(5); release(); await Promise.all([one, two]); await push(w); await w.calendar.loadAll()
  check('W4.5 sửa liền hai lần khi lần đầu chưa xong: đủ cả hai, hiện ngay', shown === 'Một' && w.calendar.events[0].title === 'Một' && w.calendar.events[0].description === 'hai' && srv.calendar_events[0].title === 'Một' && srv.calendar_events[0].description === 'hai' && (await conflicts(w)) === 0, [shown, w.calendar.events[0], srv.calendar_events[0]])
})

console.log(result.bad ? `\n❌ ${result.bad} lỗi` : '\n✅ PASS — mọi case đạt. QC5 đúng spec.')
process.exit(result.bad ? 1 : 0)
