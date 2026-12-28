/**
 * QC3 — đổi người dùng trên cùng máy không lộ chữ; bản sửa của máy khác không bị đè im lặng (specs/QC3-owner-and-other-device.spec.md).
 * Chạy: node specs/QC3-owner-and-other-device.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs).
 */
import { NET, T, body, check, kept, local, locks, openWindow, read, reset, result, section, srv, stamp, wait } from './notes-lib.mjs'

const OWNER = 'bbqone_data_owner_user_id', CONS = 'bbqone_conflict_backups'
const rpc = (op) => /^rpc/.test(op)
const soon = () => new Date().toISOString()
const onServer = (id) => srv.note_bodies.find((b) => b.id === id)?.content
const other = (id, content) => { const b = srv.note_bodies.find((x) => x.id === id); b.content = content; b.updated_at = stamp(); srv.notes.find((n) => n.id === b.note_id).updated_at = b.updated_at }
/** Người khác vừa đăng nhập, kho trên máy CÒN mang tên người trước (signIn của bộ thử đổi luôn tên chủ kho). */
const arrive = (w, id) => { const owner = local.m.get(OWNER); w.signIn(id); local.m.set(OWNER, owner) }
const settle = (w, id) => w.load('src/composables/settleDataOwner.ts').settleDataOwner(id)
const consOf = (who) => (local.m.get(CONS) ?? []).filter((e) => e.owner === who).map((e) => e.row.content ?? e.row.title)
const SECRET = /RIÊNG-A/
const disk = () => JSON.stringify([...local.m].filter(([k]) => k !== CONS && k !== 'bbqone_foreign_stash_v1'))
const ram = (w) => JSON.stringify([w.notes.notes, w.notes.bodies, w.calendar.events, w.folders.folders])
/** A sửa lúc máy chủ lỗi: chữ chỉ nằm trên máy. */
async function dirtyA() {
  const w = await reset(); srv.fail = (op) => rpc(op) && NET
  await w.notes.updateBody('bA', { content: '<p>gốc A RIÊNG-A</p>' }); await w.notes.updateNote('nA', { title: 'Tên RIÊNG-A' }); srv.fail = null
  return w
}
const forB = () => { srv.notes = []; srv.note_bodies = []; srv.folders = []; srv.calendar_events = [] }

await section('T1 — B đăng nhập khi kho còn chữ chưa gửi của A', async () => {
  let w = await dirtyA(); forB(); arrive(w, 'B')
  await w.notes.loadAll(); await w.folders.loadAll(); await w.calendar.loadAll()
  check('T1.1 chưa dọn kho mà store đã nạp: hàng của A không vào màn hình của B', !SECRET.test(ram(w)), ram(w).slice(0, 300))

  // đủ kiểu xen kẽ: mỗi lệnh kho chậm ngẫu nhiên vài nhịp
  const { get, set, remove } = local, leaks = []
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const lag = async () => { const n = Math.floor(rnd() * 6); for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)) }
  for (let i = 0; i < 120; i++) {
    w = await dirtyA(); forB()
    const sent = []; srv.during = async (op) => { if (srv.user === 'B') sent.push(op) }
    Object.assign(local, { get: async (k) => { await lag(); const r = await get(k); await lag(); return r }, set: async (o) => { await lag(); return set(o) }, remove: async (k) => { await lag(); return remove(k) } })
    const early = [() => w.notes.loadAll(), () => w.folders.loadAll(), () => w.calendar.loadAll(), () => w.notes.hydrateFromCache(), () => w.notes.persistCache(), () => w.sync.syncFromCache()]
    const run = early.filter(() => rnd() < 0.5).map((f) => f())
    await lag(); arrive(w, 'B')
    run.push(...early.filter(() => rnd() < 0.7).map((f) => f())); await lag()
    run.push(settle(w, 'B')); await lag()
    run.push(...early.filter(() => rnd() < 0.7).map((f) => f()))
    await Promise.all(run); await w.notes.loadAll(); await w.sync.syncFromCache(); await w.notes.persistCache()
    Object.assign(local, { get, set, remove }); srv.during = null
    if (SECRET.test(ram(w)) || SECRET.test(disk()) || SECRET.test(consOf('B').join())) leaks.push([i, SECRET.test(ram(w)), SECRET.test(disk()), consOf('B')])
    if (!SECRET.test(consOf('A').join())) leaks.push([i, 'chữ của A mất', local.m.get(CONS)])
  }
  check('T1.2 120 kiểu xen kẽ: màn hình, kho, bản cất của B không có chữ của A; chữ của A còn nguyên, cất dưới tên A', leaks.length === 0, leaks.slice(0, 4))

  // lượt gửi của A còn đang chạy thì B vào
  w = await dirtyA(); other('bA', '<p>gốc A máy kia</p>')
  srv.during = async (op) => { if (!rpc(op) && !/select note_bodies/.test(op)) return; srv.during = null; local.m.set('bbq_auth_logged_in', true); srv.user = 'B'; local.m.set(OWNER, 'B') }
  await w.sync.syncFromCache()
  check('T1.3 lượt gửi của A thua xung đột sau khi B đã vào: bản cất ghi tên A', consOf('B').length === 0, local.m.get(CONS))

  // cửa sổ thứ hai còn mở với hàng của A
  w = await dirtyA(); const w2 = openWindow(); w2.signIn('A'); await w2.notes.hydrateFromCache(); await w2.folders.hydrateFromCache()
  arrive(w, 'B'); await settle(w, 'B'); forB(); srv.user = 'B'
  await w2.notes.persistCache(); await w2.calendar.persistCache(); await w2.folders.hydrateFromCache()
  check('T1.4 cửa sổ khác còn giữ hàng của A không ghi được chúng vào kho của B', !SECRET.test(disk()), disk().slice(0, 300))

  // đang tạo ghi chú thì đăng xuất, người khác vào
  w = await reset(); let go; srv.during = (op) => (op === 'insert notes' ? new Promise((r) => { go = r }) : undefined); srv.lose = (op) => op === 'insert notes'
  const making = w.notes.createNote('F', 'RIÊNG-A mới').catch(() => {}); await wait(20)
  arrive(w, 'B'); await settle(w, 'B'); srv.during = null; go(); await making; srv.lose = null; await w.notes.persistCache()
  check('T1.5 ghi chú A đang tạo dở không rơi vào tài khoản B', !SECRET.test(disk()) && !SECRET.test(ram(w)), [disk().slice(0, 300)])

  // đọc kho từ trước khi dọn, tới sau khi dọn mới có kết quả
  w = await dirtyA(); const { get: read1 } = local; let late; local.get = async (k) => { const r = await read1(k); if (!late && [k].flat().includes('notes_cache')) { late = true; await wait(60) } return r }
  const slow = w.notes.hydrateFromCache(); await wait(5); arrive(w, 'B'); await settle(w, 'B'); const held = slow.then(() => ram(w)); local.get = read1
  check('T1.8 lượt đọc kho bắt đầu trước khi dọn, về sau khi dọn: bị bỏ', !SECRET.test(await held), (await held).slice(0, 200))
})

await section('T1 — A quay lại, còn nháp', async () => {
  let w = await reset(); w.drafts.setDraftAccount('A')
  await w.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', folderId: 'F', content: '<p>gốc A nháp RIÊNG-A</p>', at: soon(), baselineUpdatedAt: T })
  local.m.set(OWNER, 'B'); locks.clear() // phiên của A hết hạn, B dùng máy; giờ A mở lại
  w = openWindow(); arrive(w, 'A')
  const app = read('src/pages/App.vue')
  check('T1.6 trang chính chờ dọn kho xong rồi mới đọc kho và áp nháp', /await ownerSettled\(\)[\s\S]{0,600}folders\.hydrateFromCache\(\)/.test(app) && /async function loadStores\(\)[^\n]*\n\s*await ownerSettled\(\)/.test(app) && /draftRestoring\.then\(async \(\) => \{\s*await ownerSettled\(\)/.test(app))
  await settle(w, 'A'); await w.folders.loadAll(); const ok = await w.notes.loadAll(); await w.restore(ok ? 'yes' : 'failed')
  check('T1.7 nháp của A vào đúng ghi chú của A, không có gì ghi tên B', body(w, 'bA') === '<p>gốc A nháp RIÊNG-A</p>' && consOf('B').length === 0 && local.m.get(OWNER) === 'A', [body(w, 'bA'), local.m.get(CONS)])
})

const EV = { id: 'e1', user_id: 'A', event_date: '2026-12-29', title: 'Nộp', description: '', is_done: false, position: 0, color: null, series_id: null, created_at: T, updated_at: T, synced_at: T }
await section('T2 — máy khác đặt lại đúng thứ máy này từng gửi', async () => {
  let w = await reset()
  await w.notes.updateBody('bA', { content: '<p>kế hoạch cũ ba việc</p>' }); await w.notes.updateBody('bA', { content: '<p>kế hoạch mới</p>' }, '<p>kế hoạch cũ ba việc</p>')
  srv.fail = (op) => rpc(op) && NET; await w.notes.updateBody('bA', { content: '<p>kế hoạch mới thêm dòng</p>' }, '<p>kế hoạch mới</p>'); srv.fail = null
  other('bA', '<p>kế hoạch cũ ba việc</p>'); await w.sync.syncFromCache()
  const all = [onServer('bA'), ...(await kept(w))].join()
  check('T2.1 ghi chú: chữ máy khác đưa trở lại còn, chữ máy này cũng còn', /ba việc/.test(all) && /thêm dòng/.test(all), all)

  w = await reset(); srv.calendar_events = [{ ...EV }]; await w.calendar.loadAll()
  await w.calendar.updateEvent('e1', { is_done: true }); await w.calendar.updateEvent('e1', { is_done: false })
  srv.fail = (op) => rpc(op) && NET; await w.calendar.updateEvent('e1', { title: 'Nộp báo cáo' }); srv.fail = null
  Object.assign(srv.calendar_events[0], { is_done: true, updated_at: stamp() }); await w.sync.syncFromCache()
  check('T2.2 lịch: dấu "xong" của máy khác còn, tên đổi ở máy này được cất', srv.calendar_events[0].is_done === true && (await w.conflict.listConflictBackups()).some((e) => e.row.title === 'Nộp báo cáo'), [srv.calendar_events[0], await w.conflict.listConflictBackups()])

  w = await reset(); srv.folders.push({ ...srv.folders[0], id: 'G', name: 'G' }, { ...srv.folders[0], id: 'H', name: 'H' }); await w.folders.loadAll()
  await w.notes.updateNote('nA', { folder_id: 'G' }); await w.notes.updateNote('nA', { folder_id: 'F' })
  srv.fail = (op) => rpc(op) && NET; await w.notes.updateNote('nA', { title: 'Tên máy này' }); srv.fail = null
  const n = srv.notes.find((x) => x.id === 'nA'); n.folder_id = 'G'; n.updated_at = stamp(); await w.sync.syncFromCache()
  check('T2.3 chuyển thư mục: chỗ máy khác vừa chuyển tới được giữ, tên của máy này được cất', srv.notes.find((x) => x.id === 'nA').folder_id === 'G' && (await kept(w)).join() === 'mine:Tên máy này', [srv.notes.find((x) => x.id === 'nA'), await kept(w)])

  // máy chủ từ chối hẳn (không phải mất trả lời) → thứ đó chưa từng tới nơi
  w = await reset(); srv.fail = (op) => rpc(op) && { code: '42501', message: 'denied' }
  await w.notes.updateBody('bA', { content: '<p>bị từ chối</p>' }).catch(() => {}); srv.fail = (op) => rpc(op) && NET
  await w.notes.updateBody('bA', { content: '<p>gốc A sửa sau</p>' }); srv.fail = null; other('bA', '<p>bị từ chối</p>'); await w.sync.syncFromCache()
  check('T2.4 lượt gửi bị máy chủ từ chối không được tính là "đã gửi"', onServer('bA') === '<p>bị từ chối</p>' && (await kept(w)).join() === 'mine:<p>gốc A sửa sau</p>', [onServer('bA'), await kept(w)])

  // vẫn phải nhận ra lượt của mình: có trả lời nhưng popup đóng trước khi kịp ghi kho
  w = await reset(); const before = local.m.get('note_bodies_cache'), notesBefore = local.m.get('notes_cache')
  await w.notes.updateBody('bA', { content: '<p>gốc A một chữ thừa</p>' }); local.m.set('note_bodies_cache', before.map((b) => (b.id === 'bA' ? { ...b, content: '<p>gốc A một chữ</p>', updated_at: new Date(Date.now() + 50).toISOString() } : b))); local.m.set('notes_cache', notesBefore)
  locks.clear(); w = openWindow(); w.signIn('A'); await w.notes.hydrateFromCache(); await w.sync.syncFromCache()
  check('T2.5 đã nhận trả lời mà chưa kịp ghi kho: vẫn nhận ra là của mình, không báo nhầm', onServer('bA') === '<p>gốc A một chữ</p>' && (await kept(w)).length === 0, [onServer('bA'), await kept(w)])
})

await section('T8 — máy khác vừa đổi tên vừa viết nội dung', async () => {
  const w = await reset()
  srv.fail = (op) => rpc(op) && NET; await w.notes.updateNote('nA', { title: 'Tên máy này' }); srv.fail = null
  srv.notes.find((x) => x.id === 'nA').title = 'Tên máy kia'; other('bA', '<p>gốc A máy kia viết</p>'); await w.sync.syncFromCache()
  const all = [srv.notes.find((x) => x.id === 'nA').title, ...(await kept(w))].join()
  check('T8.1 hai cái tên đều còn', /máy này/.test(all) && /máy kia/.test(all), all)
  const v = await reset(); srv.fail = (op) => rpc(op) && NET; await v.notes.updateNote('nA', { title: 'Tên máy này' }); srv.fail = null
  other('bA', '<p>gốc A máy kia viết</p>'); await v.sync.syncFromCache()
  check('T8.2 máy khác chỉ viết nội dung: đổi tên vẫn lên máy chủ, không báo nhầm', srv.notes.find((x) => x.id === 'nA').title === 'Tên máy này' && (await kept(v)).length === 0, [srv.notes.find((x) => x.id === 'nA').title, await kept(v)])
})

await section('T8 — như trên, thư mục bảo mật', async () => {
  const C = openWindow().crypto, salt = '0123456789abcdef', open = async () => {
    const w = await reset({ secure: { is_secure: true, secure_salt: btoa(salt), pbkdf2_iterations: 1000 } }), K = await C.deriveKeyFromPassword('mk', new TextEncoder().encode(salt), 1000)
    srv.folders[0].secure_verifier_enc = await C.encryptField(C.SECURE_VERIFIER_PLAINTEXT, K)
    for (const n of srv.notes) n.title = await C.encryptField(n.title, K)
    for (const b of srv.note_bodies) { b.label = await C.encryptField('', K); b.content = await C.encryptField(b.content, K) }
    await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', 'mk'); await w.notes.persistCache()
    return { w, K, title: async () => C.decryptField(srv.notes.find((x) => x.id === 'nA').title, K) }
  }
  const offline = async (w, title) => { srv.fail = (op) => rpc(op) && NET; await w.notes.updateNote('nA', { title }); srv.fail = null }
  let { w, K, title } = await open(); await offline(w, 'Tên máy này')
  srv.notes.find((x) => x.id === 'nA').title = await C.encryptField('Tên máy kia', K); other('bA', await C.encryptField('<p>máy kia viết</p>', K)); await w.sync.syncFromCache()
  const held = (await w.conflict.listConflictBackups()).map((e) => e.row.title)
  check('T8.3 hai cái tên đều còn, bản cất là bản mã', (await title()) === 'Tên máy kia' && held.length === 1 && (await C.decryptField(held[0], K)) === 'Tên máy này', [await title(), held])
  ;({ w, K, title } = await open()); await w.notes.updateNote('nA', { title: 'Đổi lúc có mạng' }); await offline(w, 'Đổi lúc mất mạng')
  other('bA', await C.encryptField('<p>máy kia viết</p>', K)); await w.sync.syncFromCache()
  check('T8.4 đổi tên lúc có mạng rồi lúc mất mạng, máy khác chỉ viết nội dung: tên sau cùng lên máy chủ, không báo nhầm', (await title()) === 'Đổi lúc mất mạng' && (await w.conflict.listConflictBackups()).length === 0, [await title(), (await w.conflict.listConflictBackups()).length])
  ;({ w, K, title } = await open()); srv.fail = (op) => rpc(op) && NET; await w.notes.updateBody('bA', { content: '<p>chỉ viết nội dung</p>' }); srv.fail = null
  const n = srv.notes.find((x) => x.id === 'nA'); n.title = await C.encryptField('Tên máy kia', K); n.updated_at = stamp(); await w.sync.syncFromCache()
  check('T8.5 máy này chỉ viết nội dung, máy khác đổi tên: cả hai đều lên, không báo', (await title()) === 'Tên máy kia' && (await C.decryptField(onServer('bA'), K)) === '<p>chỉ viết nội dung</p>' && (await w.conflict.listConflictBackups()).length === 0, [await title(), (await w.conflict.listConflictBackups()).map((e) => e.kind)])
})

await section('T3 — đồng hồ máy bị chỉnh lùi', async () => {
  const Real = Date, skew = (ms) => { globalThis.Date = ms ? class extends Real { constructor(...a) { a.length ? super(...a) : super(Real.now() + ms) } static now() { return Real.now() + ms } } : Real }
  let w = await reset(); srv.clock = Real.now()
  skew(600_000); await w.notes.updateNote('nA', { title: 'Tên A một' }); await w.notes.updateBody('bA', { content: '<p>gốc A chữ</p>' }); skew(0)
  srv.fail = (op) => rpc(op) && NET; await w.notes.updateNote('nA', { title: 'Tên A một hai' }); srv.fail = null; await w.sync.syncFromCache()
  check('T3.1 đổi tên sau khi chỉnh lùi: tên mới lên máy chủ, không báo nhầm', srv.notes.find((n) => n.id === 'nA').title === 'Tên A một hai' && (await kept(w)).length === 0, [srv.notes.map((n) => n.title), await kept(w)])
  // thêm: lượt trước mất trả lời đúng lúc đồng hồ còn sai
  w = await reset(); srv.clock = Real.now(); const old = local.m.get('note_bodies_cache')
  skew(600_000); srv.lose = rpc; await w.notes.updateBody('bA', { content: '<p>gốc A một</p>' }); srv.lose = null; skew(0)
  local.m.set('note_bodies_cache', old); locks.clear(); w = openWindow(); w.signIn('A'); await w.notes.hydrateFromCache()
  srv.fail = (op) => rpc(op) && NET; await w.notes.updateBody('bA', { content: '<p>gốc A viết lại hẳn</p>' }); srv.fail = null; await w.sync.syncFromCache()
  const all = [onServer('bA'), ...(await kept(w))].join()
  check('T3.2 … mà lượt trước mất trả lời: chữ mới không biến mất im lặng', /viết lại hẳn/.test(all), all)
})

await section('T4 — xóa trong lúc lượt gửi đầu tiên còn chạy', async () => {
  const w = await reset({ signedIn: null }); srv.notes = []; srv.note_bodies = []
  for (let i = 0; i < 12; i++) await w.notes.createNote('F', `t${i}`, () => false, { note: `x${i}`, body: `y${i}` })
  w.signIn('A'); await w.load('src/utils/accountSession.ts').writeAccountStatus('A', null)
  const { notesService } = w.load('src/services/notes.service.ts'); let n = 0
  srv.during = async (op) => { if (op !== 'upsert notes') return; if (++n === 3) { srv.during = null; await notesService.delete('x9'); await notesService.delete('x2'); await wait(450) } }
  await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local')
  check('T4.1 ghi chú chưa tới lượt gửi: không được gửi nữa', !srv.notes.some((x) => x.id === 'x9') && !srv.note_bodies.some((x) => x.id === 'y9'), srv.notes.map((x) => x.id))
  check('T4.2 ghi chú đang gửi đúng lúc bị xóa: cũng không còn trên máy chủ', !srv.notes.some((x) => x.id === 'x2'), srv.notes.map((x) => x.id))
  check('T4.3 các ghi chú khác lên đủ', srv.notes.filter((x) => /^x/.test(x.id)).length === 10 && (local.m.get('bbqone_local_notes') ?? []).length === 0, [srv.notes.length, local.m.get('bbqone_local_notes')?.map((x) => x.id)])
})

await section('T9 — đăng nhập lần đầu: thư mục và ghi chú không biến mất trong lúc gửi', async () => {
  const w = await reset({ signedIn: null }); srv.notes = []; srv.note_bodies = []; srv.folders = []
  await w.notes.persistCache(); await w.folders.persistCache?.()
  w.signIn('A'); await w.folders.loadAll(); await w.notes.loadAll()
  check('T9.1 máy chủ chưa có gì: thư mục và ghi chú trên máy vẫn hiện', w.folders.folders.map((f) => f.id).join() === 'F' && w.notes.notes.length === 2, [w.folders.folders, w.notes.notes.length])
  // đăng xuất: danh sách ghi chú về trước danh sách thư mục, ghi chú đầu tự mở — thư mục mất thì ghi chú cũng phải rời màn hình
  const v = await reset(); v.folders.selectFolder('F'); v.notes.selectNote('nA'); v.folders.folders = []; await wait(5)
  check('T9.3 thư mục đang mở biến mất: ghi chú của nó không nằm lại trên màn hình', v.notes.activeNoteId === null, v.notes.activeNoteId)
  arrive(w, 'B'); await w.folders.loadAll()
  check('T9.2 người khác đăng nhập: thư mục chờ gửi của người trước không hiện', w.folders.folders.length === 0, w.folders.folders)
})

await section('T6 — sổ lượt gửi không chậm dần', async () => {
  await reset(); const w = openWindow(); w.signIn('A')
  const { rememberRow } = w.load('src/services/guardedUpdate.ts'), { set } = local; let bytes = 0
  local.set = async (o) => { bytes += JSON.stringify(o).length; return set(o) }
  for (let i = 0; i < 1500; i++) await rememberRow('notes', { id: crypto.randomUUID(), title: `t${i}`, folder_id: null, tags: [], updated_at: soon() })
  local.set = set
  check('T6.1 1.500 lượt gửi liền: mỗi lượt ghi chưa tới 6 KB xuống đĩa', bytes / 1500 < 6000, Math.round(bytes / 1500))
})

console.log('\nNối dây')
const app = read('src/pages/App.vue'), root = read('src/App.vue'), ed = read('src/components/notes/NoteEditor.vue')
check('T1 đăng nhập đi qua cùng một cửa', /settleDataOwner\(/.test(root) && !/ensureLocalDataOwnership\(/.test(root) && !/forgetRows\(\)/.test(root))
check('T5 chữ gõ trước khi chuyển đi được xếp vào hàng lưu ngay lúc ghi chú hiện trong danh sách', /if \(d\.left\) \{[\s\S]{0,500}saveBody\([\s\S]{0,300}return false/.test(ed))
check('T7 hết mục thì đóng hộp xung đột', /if \(conflictBackups\.value\.length === 0\) showConflictBackups\.value = false\s*\n\s*else if \(show\)/.test(app))

console.log(result.bad ? `\n❌ ${result.bad} lỗi` : '\n✅ PASS — mọi case đạt. QC3 đúng spec.')
process.exit(result.bad ? 1 : 0)
