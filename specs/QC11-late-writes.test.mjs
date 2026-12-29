/**
 * H12 (QC11) — lượt ghi kho bắt đầu cho A mà tới nơi khi A đã ra (specs/QC11-drafts-on-disk.spec.md).
 * Chạy: node specs/QC11-late-writes.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs). Khóa ở đây loại trừ nhau thật.
 */
import { check, folder, local, lockMode, NET, openWindow, read, reset, result, section, srv, T, wait } from './notes-lib.mjs'

const STASH = 'bbqone_foreign_stash_v1', OWNER = 'bbqone_data_owner_user_id', BUSY = { message: 'upstream', code: '503' }, text = (x) => JSON.stringify(x ?? null)
/** Những khóa không phải kho đang mở: ngăn của từng người, sổ dấu lượt gửi, hộp xung đột (có tên chủ, xem riêng). */
const APART = [STASH, 'bbqone_own_writes', 'bbqone_conflict_backups']
const open = (re) => [...local.m].filter(([k, v]) => !APART.some((a) => k.startsWith(a)) && re.test(text(v))).map(([k]) => k), stashOf = (id) => text(local.m.get(STASH)?.[id])
const owners = (w) => w.load('src/composables/settleDataOwner.ts'), account = (w) => w.load('src/utils/accountSession.ts'), ram = (w) => text([w.folders.folders, w.notes.notes, w.notes.bodies, w.calendar.events])
const loadAll = (w, out = false) => Promise.all([w.folders.loadAll(out), w.notes.loadAll(out), w.calendar.loadAll(out)])
const aIn = async () => { const w = await reset(); lockMode.real = true; await account(w).writeAccountStatus('A', null); await owners(w).settleDataOwner('A'); w.drafts.setDraftAccount('A'); await loadAll(w); return w }
const signIn = async (w, id) => { const last = local.m.get(OWNER); w.signIn(id); if (last) local.m.set(OWNER, last); await account(w).writeAccountStatus(id, null); await owners(w).settleDataOwner(id); await loadAll(w) }
const push = async (w) => { await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local'); await w.sync.syncFromCache(account(w).resolveAccountForPush) }
/** Phiên hết ở cửa sổ `w`, rồi cất kho của A. */
const leave = (w) => { srv.user = null; w.auth.session = w.auth.user = null; local.m.set('bbq_auth_logged_in', false); w.drafts.setDraftAccount(''); return owners(w).leaveAccount() }
/** Khóa đang bận tới khi gọi hàm trả về. */
const busy = (lock = 'bbqone-local-store') => new Promise((got) => { void navigator.locks.request(lock, () => new Promise((free) => got(free))) })
/**
 * A ra đúng lúc máy chủ đang trả lời `op` (lần thứ `nth`): lượt cất kho xếp hàng trước, lượt ghi của câu trả lời đó tới sau. `full` = cất xong hẳn rồi máy chủ mới trả lời.
 * Trả về hàm chờ A ra xong; ném nếu không trúng khe → ca không được tính là đạt oan.
 */
const outDuring = async (w, op, { nth = 1, full = false, first } = {}) => {
  let left = null, n = 0
  srv.during = async (o) => { if (left || o !== op || ++n < nth) return; await first?.(); const free = full ? () => {} : await busy(); left = leave(w); if (full) return left; await wait(15); setTimeout(free, 15) }
  return async () => { srv.during = null; if (!left) throw new Error(`không trúng khe: ${op}`); await left; await wait(5) }
}
const elsewhere = () => { const mine = [srv.folders, srv.notes, srv.note_bodies, srv.calendar_events]; srv.folders = []; srv.notes = []; srv.note_bodies = []; srv.calendar_events = []; return () => { [srv.folders, srv.notes, srv.note_bodies, srv.calendar_events] = mine } }
const server = () => [srv.folders, srv.notes, srv.note_bodies, srv.calendar_events].flat()
/** Sau khi A ra: không gì của A trong kho hay trên màn hình; B vào không nhận, không gửi; A vào lại thì đủ, một bản, của A. */
async function judge(name, w, words) {
  const re = new RegExp(words.join('|')); await loadAll(w, true); check(`${name}: không ai đăng nhập thì không còn gì của A`, open(re).length === 0 && !re.test(ram(w)), [open(re), ram(w).match(re)])
  const back = elsewhere(); await signIn(w, 'B'); await push(w); await loadAll(w); check(`${name}: B vào không thấy, không gửi`, !re.test(text(server()) + ram(w)), server().filter((r) => re.test(text(r))).map((r) => r.user_id)); await leave(w); await loadAll(w, true); back()
  await signIn(w, 'A'); await push(w); await push(w); const rows = words.map((x) => server().filter((r) => text(r).includes(x))); check(`${name}: A vào lại thì đủ, một bản, của A`, rows.every((r) => r.length === 1 && r[0].user_id === 'A'), rows.map((r) => r.map((x) => x.user_id)))
}

await section('H12 — lượt gửi nền xếp lại hàng vào kho khi A vừa ra (11A)', async () => {
  for (const [what, op, titleUp] of [['tên ghi chú', 'select notes', false], ['nội dung, tên chưa lên', 'select note_bodies', false], ['nội dung, tên đã lên', 'select note_bodies', true], ['sự kiện', 'select calendar_events', false]])
    for (const by of ['cùng cửa sổ', 'service worker']) {
      const w = await aIn(), words = what === 'sự kiện' ? ['H12-lịch'] : ['H12-tên', 'H12-thân']; srv.fail = () => NET
      if (what === 'sự kiện') await w.calendar.createEvent({ event_date: '2026-12-30', title: 'H12-lịch' })
      else { const n = await w.notes.createNote('F', 'H12-tên'); await w.notes.updateBody(w.notes.bodies.find((b) => b.note_id === n.id).id, { content: '<p>H12-thân</p>' }, '') }
      srv.fail = (o) => (o.startsWith('upsert') && !(titleUp && o === 'upsert notes') ? BUSY : null); const pusher = by === 'service worker' ? openWindow() : w; await pusher.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local'); srv.fail = null
      const left = await outDuring(w, op); await pusher.sync.syncFromCache(account(w).resolveAccountForPush); await left(); await judge(`${what} · ${by}`, w, words)
    }
})

await section('H12a — hàng không còn trong kho chờ (lượt gửi trước đã dọn): xếp lại đúng vào kho chờ của A', async () => {
  for (const [table, op] of [['notes', 'select notes'], ['note_bodies', 'select note_bodies'], ['calendar_events', 'select calendar_events']]) {
    const w = await aIn(); srv.fail = () => NET; const n = await w.notes.createNote('F', 'H12-tên', undefined, { note: 'nX', body: 'H12-phần' }); if (table === 'calendar_events') await w.calendar.createEvent({ event_date: '2026-12-30', title: 'H12-lịch' }); srv.fail = null
    for (const k of ['notes', 'note_bodies', 'calendar_events']) local.m.set(`bbqone_local_${k}`, []); if (table !== 'notes') { srv.notes.push({ ...n, user_id: 'A', synced_at: T }); local.m.set('notes_cache', local.m.get('notes_cache').map((r) => (r.id === 'nX' ? { ...r, synced_at: r.updated_at } : r))) } if (table === 'calendar_events') local.m.set('note_bodies_cache', local.m.get('note_bodies_cache').filter((b) => b.note_id !== 'nX'))
    const left = await outDuring(w, op); await openWindow().sync.syncFromCache(account(w).resolveAccountForPush); await left(); const part = { notes: 'notes', note_bodies: 'noteBodies', calendar_events: 'calendarEvents' }[table]; check(`H12a ${table}`, open(/H12-/).length === 0 && local.m.get(STASH)?.A?.[part].length === 1, [open(/H12-/), stashOf('A')])
  }
})

await section('H12b — hỏi "còn trong cache không" và ghi là một việc', async () => {
  const made = async () => { const w = await aIn(); srv.fail = () => NET; const n = await w.notes.createNote('F', 'H12-tên'); await w.notes.updateBody(w.notes.bodies.find((b) => b.note_id === n.id).id, { content: '<p>H12-thân</p>' }, ''); srv.fail = (o) => (o.startsWith('upsert') ? BUSY : null); await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local'); srv.fail = null; return [w, n.id] }
  let [w, id] = await made(), sw = openWindow(); const drop = () => w.notes.deleteNote(id, { undoable: false }); let hit = false
  srv.during = async (o) => { if (!hit && o === 'select note_bodies') { hit = true; await drop() } }; await sw.sync.syncFromCache(account(w).resolveAccountForPush); srv.during = null
  check('H12b.1 hàng vừa bị xóa trong lúc đang gửi không sống lại', hit && open(/H12-/).length === 0, [hit, open(/H12-/)])
  ;[w, id] = await made(); sw = openWindow(); const left = await outDuring(w, 'select note_bodies', { full: true, first: drop }); await sw.sync.syncFromCache(account(w).resolveAccountForPush); await left(); check('H12b.2 … xóa rồi ra luôn: cũng không, kể cả trong ngăn của A', open(/H12-/).length === 0 && !/H12-/.test(stashOf('A')), [open(/H12-/), stashOf('A').match(/H12-[^"<]*/g)])
  ;[w] = await made(); sw = openWindow(); await sw.sync.syncFromCache(account(w).resolveAccountForPush); check('H12b.3 không ai ra: hàng được xếp lại như trước, gửi được', /H12-thân/.test(text(local.m.get('bbqone_local_note_bodies')))); await push(w); check('H12b.4 … lượt sau lên đủ', ['H12-tên', 'H12-thân'].every((x) => server().filter((r) => text(r).includes(x)).length === 1))
  w = await aIn(); srv.fail = () => NET; await w.notes.createNote('F', 'H12-tên'); srv.fail = null; sw = openWindow(); const gone = await outDuring(w, 'upsert note_bodies'); await sw.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local'); await gone(); const kept = local.m.get(STASH)?.A; check('H12b.5 gửi xong thì A mới ra xong: phần đã gửi rời kho chờ của A, kho đang mở không đổi', kept?.notes.length === 0 && kept?.noteBodies.length === 0 && open(/H12-/).length === 0, [kept?.notes.length, kept?.noteBodies.length])
})

await section('H12c — cửa sổ đang tạo gì đó thì A ra', async () => {
  navigator.userAgent ??= 'Chrome'
  const lost = (op) => { srv.lose = (o) => o === op }, quiet = (p) => p.catch(() => {})
  let w = await aIn(), left = await outDuring(w, 'insert notes'); lost('insert notes'); await quiet(w.notes.createNote('F', 'H12-tên', undefined, { note: 'nX', body: 'H12-phần' })); srv.lose = null; await left(); await judge('H12c.1 ghi chú, mất trả lời rồi cất trên máy', w, ['H12-tên', 'H12-phần'])
  w = await aIn(); left = await outDuring(w, 'insert folders'); lost('insert folders'); await quiet(w.folders.createFolder('H12-thư mục')); srv.lose = null; await left(); await judge('H12c.2 thư mục', w, ['H12-thư mục'])
  w = await aIn(); left = await outDuring(w, 'insert note_bodies'); lost('insert note_bodies'); await quiet(w.notes.createBodyForNote('nA', 'H12-phần')); srv.lose = null; await left(); await judge('H12c.3 phần nội dung mới', w, ['H12-phần'])
  w = await aIn(); const go = await busy(), out = leave(w); await wait(15); const made = quiet(w.calendar.createEvent({ event_date: '2026-12-30', title: 'H12-lịch' })); await wait(5); go(); await out; await made; await wait(5); await judge('H12c.4 sự kiện, lưu đúng lúc đang ra', w, ['H12-lịch'])

  // Phiên hết giữa hai bước: máy chủ nhận bước trước, tới bước sau app hỏi "có ai đăng nhập không" thì A đã ra hẳn.
  const session = (v) => v.load('src/services/supabase.ts')
  const midway = async (v, after, act) => { const { auth } = (v.load('src/services/localFirst/authMode.ts'), session(v).supabase), real = auth.getSession; let n = 0, armed = after === null; if (after) srv.during = async (o) => { if (o === after) armed = true }; auth.getSession = async () => { if (armed && n++ === 0) await leave(v); return real() }; try { await quiet(act()) } finally { auth.getSession = real; srv.during = null } return n > 0 }
  w = await aIn(); let hit = await midway(w, 'insert notes', () => w.notes.createNote('F', 'H12-tên', undefined, { note: 'H12-id', body: 'H12-phần' })); check('H12c.5 ra giữa bước tên và bước nội dung: hàng nội dung không rơi vào kho đang mở', hit && open(/H12-/).length === 0, [hit, open(/H12-/)])
  w = await aIn(); hit = await midway(w, null, () => w.notes.createNote('F', 'H12-tên')); check('H12c.6 ra ngay trước bước tên: tên không rơi vào kho đang mở', hit && open(/H12-/).length === 0, [hit, open(/H12-/)])
  w = await aIn(); hit = await midway(w, null, () => w.folders.createFolder('H12-thư mục')); check('H12c.7 … thư mục', hit && open(/H12-/).length === 0, [hit, open(/H12-/)])
  w = await aIn(); hit = await midway(w, null, () => w.load('src/services/bookmarks.service.ts').bookmarksService.saveBackup([{ id: '0', title: 'H12-dấu trang' }], 'x')); check('H12c.8 … bản sao lưu dấu trang', hit && open(/H12-/).length === 0, [hit, open(/H12-/)])
  await aIn(); srv.user = null; const sw = openWindow(), saved = await sw.load('src/services/bookmarks.service.ts').bookmarksService.saveBackup([{ id: '0', title: 'H12-dấu trang' }], 'auto', true).then(() => true, () => false); check('H12c.9 tự sao lưu dấu trang của tài khoản ở service worker: phiên vừa hết thì thôi', !saved && open(/H12-/).length === 0 && /saveBackup\(tree, label, true\)/.test(read('src/services/bookmarkAutoBackup.service.ts')), open(/H12-/))
  w = await aIn(); srv.fail = () => NET; const f3 = await w.folders.createFolder('Mới'); srv.fail = null; const get = local.get; hit = false; local.get = async (k) => { const v = await get(k); if (!hit && k === 'bbqone_local_folders' && srv.log.includes('insert notes')) { hit = true; await leave(w) } return v }; srv.log = []; await quiet(w.notes.createNote(f3.id, 'H12-tên', undefined, { note: 'nX', body: 'H12-phần' })); local.get = get
  check('H12c.11 thư mục còn chờ gửi, ghi chú tạo trên máy đúng lúc A ra: cả tên lẫn nội dung vào ngăn của A', hit && open(/H12-/).length === 0 && ['H12-tên', 'H12-phần'].every((x) => stashOf('A').includes(x)), [hit, open(/H12-/)])
  w = await reset({ signedIn: null }); lockMode.real = true; await owners(w).leaveAccount(); await loadAll(w, true); await w.notes.createNote('F', 'H12-khách'); await w.folders.createFolder('H12-khách'); await w.calendar.createEvent({ event_date: '2026-12-30', title: 'H12-khách' }); await w.load('src/services/bookmarks.service.ts').bookmarksService.saveBackup([], 'H12-khách'); check('H12c.10 chưa đăng nhập: mọi thứ vẫn lưu trên máy như trước', ['notes', 'folders', 'calendar_events', 'bookmarks'].every((k) => /H12-khách/.test(text(local.m.get(`bbqone_local_${k}`)))), [...local.m.keys()])
})

await section('H12d — các nơi khác ghi kho sau khi chờ máy chủ', async () => {
  let w = await aIn(); srv.fail = () => NET; const ev = await w.calendar.createEvent({ event_date: '2026-12-30', title: 'H12-lịch' }); srv.fail = null
  let left = await outDuring(w, 'select calendar_events'); await w.load('src/services/localFirst/calendarOverflowResolver.service.ts').applyCalendarOverflowSelections([{ dateKey: '2026-12-30', keepIds: [ev.id] }]).catch(() => {}); await left(); await judge('H12d.1 chọn sự kiện giữ lại khi một ngày quá đầy', w, ['H12-lịch'])

  w = await aIn(); Object.assign(srv.note_bodies[0], { content: '<p>H12-máy khác</p>', updated_at: '2027-01-05T00:00:00.000Z' }); left = await outDuring(w, 'select note_bodies', { full: true }); await w.notes.updateBody('bA', { content: '<p>H12-ở đây</p>' }, '<p>gốc A</p>').catch(() => {}); await left()
  check('H12d.2 bản máy khác bị ghi đè được cất dưới tên A, người chưa đăng nhập không thấy', (await w.conflict.listConflictBackups('')).length === 0 && !/H12-/.test(text(await w.conflict.listConflictBackups('B'))), await w.conflict.listConflictBackups(''))

  w = await aIn(); await w.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bX', folderId: 'F', content: '<p>H12-nháp</p>', at: new Date().toISOString() }); left = await outDuring(w, 'select note_bodies', { full: true }); await w.restore('yes'); await left()
  check('H12d.3 nháp của phần nội dung đã bị xóa: vào hộp của A, không vào hộp của lúc chưa đăng nhập', (await w.conflict.listConflictBackups('')).length === 0 && (/H12-nháp/.test(text(await w.conflict.listConflictBackups('A'))) || /H12-nháp/.test(text(local.m.get('bbqone_held_drafts')))), await w.conflict.listConflictBackups(''))

  w = await aIn(); srv.folders[0] = folder({ name: 'H12-thư mục', is_secure: true, secure_salt: 'AAAAAAAAAAAAAAAAAAAAAA==', secure_verifier_enc: 'retronote:1:QUJDREVGR0hJSktM:bkE=' }); await w.folders.loadAll(); local.m.set('notes_cache', srv.notes.map((n) => ({ ...n, title: 'retronote:1:QUJDREVGR0hJSktM:bkE=', updated_at: '2027-01-05T00:00:00.000Z' }))); srv.folders = []; left = await outDuring(w, 'select folders', { nth: 2, full: true }); await w.folders.loadAll(); await left(); await loadAll(w, true)
  check('H12d.4 thư mục bảo mật còn chữ chưa gửi: xếp lại vào ngăn của A, không vào kho đang mở', open(/H12-/).length === 0 && !/H12-/.test(ram(w)), open(/H12-/))

  w = await aIn(); const F2 = folder({ id: 'F2', name: 'H12-thư mục', __synced: false }); local.m.set('bbqone_local_folders', [F2]); srv.user = null; const go = await busy('bbqone-conflict-backups'), done = w.load('src/services/secureRekey.service.ts').secureRekeyService.apply({ folderId: 'F2', expectedSalt: null, secure: { salt: 's', iterations: 1, verifier: 'v' }, notes: [], bodies: [] }).then(() => '', (e) => e.message); await wait(5); await leave(w); go(); const said = await done
  check('H12d.5 đổi khóa thư mục lúc phiên vừa hết: báo hết phiên, không ghi kho như lúc chưa đăng nhập', /not authenticated/i.test(said) && open(/H12-/).length === 0, [said, open(/H12-/)])
})

await section('H13 — phiên hết đúng lúc đang áp nháp', async () => {
  // Quét từng nhịp: A ra song song với lượt áp nháp. Chữ phải còn ở đâu đó mang tên A, không nhịp nào được mất, không nhịp nào vào kho đang mở.
  // Như App.vue (noteDraftAccount, showSignedOut): nháp còn mang tên A tới khi cất kho xong mới thôi.
  const leaveAsApp = async (w) => { srv.user = null; w.auth.session = w.auth.user = null; local.m.set('bbq_auth_logged_in', false); await owners(w).leaveAccount(); w.drafts.setDraftAccount('') }
  const lost = [], leaked = []; let during = 0
  for (let cut = 0; cut <= 5; cut++) for (const ticks of [0, 12, 50]) {
    const w = await aIn(), b = w.notes.bodies.find((x) => x.id === 'bA'); await w.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', folderId: 'F', content: '<p>gốc A H13-nháp</p>', baselineUpdatedAt: b.updated_at, at: new Date().toISOString() })
    const get = local.get; let n = 0, left = null; local.get = async (k) => { if (!left && n++ === cut) { left = leaveAsApp(w); for (let i = 0; i < ticks; i++) await null } return get(k) }
    await w.restore('yes'); local.get = get; if (left) during++; else left = leaveAsApp(w); await left; await loadAll(w, true); await wait(5)
    if (![...local.m].some(([, v]) => /H13-nháp/.test(text(v)))) lost.push(`${cut}/${ticks}`); if (open(/H13-/).filter((k) => k !== 'bbqone_held_drafts').length > 0) leaked.push(`${cut}/${ticks}`)
    if (/H13-/.test(ram(w))) leaked.push(`màn hình ${cut}`)
    await signIn(w, 'A'); w.drafts.setDraftAccount('A'); await w.restore('yes'); if (!/H13-nháp/.test(ram(w) + text(await w.conflict.listConflictBackups('A')))) lost.push(`A về, ${cut}/${ticks}`)
  }
  check('H13.1 có nhịp rơi đúng lúc đang áp', during >= 3, during); check('H13.2 không nhịp nào mất chữ, A về là thấy lại', lost.length === 0, lost); check('H13.3 không nhịp nào để chữ cho người đến sau', leaked.length === 0, leaked)
})

console.log(result.bad === 0 ? '\n✅ H12 đạt' : `\n❌ H12 hỏng ${result.bad} ca`)
process.exit(result.bad === 0 ? 0 : 1)
