/**
 * QC2 — một người một máy thì không có "xung đột"; chữ lần trước hiện ngay lần sau; máy khác viết gì cũng còn (specs/QC2-one-writer.spec.md).
 * Chạy: node specs/QC2-one-writer.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs).
 */
import { NET, T, body, check, folder, kept, local, locks, openWindow, read, reset, result, section, session, srv, stamp, wait } from './notes-lib.mjs'

const rpc = (op) => /^rpc/.test(op)
const onServer = (id) => srv.note_bodies.find((b) => b.id === id)?.content
const other = (id, content) => { const b = srv.note_bodies.find((x) => x.id === id); b.content = content; b.updated_at = stamp(); srv.notes.find((n) => n.id === b.note_id).updated_at = b.updated_at }
/** Popup đóng rồi mở lại: cửa sổ mới, đọc kho trên đĩa, chưa hỏi máy chủ. */
async function reopen(id = 'A') { locks.clear(); const w = openWindow(); w.signIn(id); await w.folders.hydrateFromCache(); await w.notes.hydrateFromCache(); await w.calendar.hydrateFromCache(); return w }
const cached = () => JSON.stringify(local.m.get('note_bodies_cache') ?? [])
const soon = (s = 0) => new Date(Date.now() + s * 1000).toISOString()
const C = openWindow().crypto
const SECURE = { is_secure: true, secure_salt: btoa('0123456789abcdef'), pbkdf2_iterations: 1000 }
async function sealServer() {
  const FK = await C.deriveKeyFromPassword('mk', new TextEncoder().encode('0123456789abcdef'), 1000)
  srv.folders[0].secure_verifier_enc = await C.encryptField(C.SECURE_VERIFIER_PLAINTEXT, FK)
  for (const n of srv.notes) n.title = await C.encryptField(n.title, FK)
  for (const b of srv.note_bodies) { b.label = await C.encryptField('', FK); b.content = await C.encryptField(b.content, FK) }
  return FK
}

await section('R1 — đóng popup / mất trả lời đúng lúc đang lưu', async () => {
  let w = await reset()
  srv.lose = rpc // máy chủ nhận, popup đóng nên không nghe được trả lời
  await w.notes.updateBody('bA', { content: '<p>gốc A một</p>' })
  srv.lose = null; w = await reopen()
  await w.sync.syncFromCache()
  check('R1.1 đẩy lại đúng bản máy chủ đã có: không cất gì, hết "chưa đồng bộ"', (await kept(w)).length === 0 && onServer('bA') === '<p>gốc A một</p>' && !JSON.parse(cached()).some((b) => new Date(b.updated_at) > new Date(b.synced_at)), [await kept(w), cached()])

  w = await reset(); srv.lose = rpc
  await w.notes.updateBody('bA', { content: '<p>gốc A một xen giữa</p>' })
  srv.lose = null; srv.fail = rpc
  srv.fail = (op) => rpc(op) && NET
  w = await reopen(); await w.notes.updateBody('bA', { content: '<p>gốc A hai xen giữa ba</p>' }, '<p>gốc A một xen giữa</p>')
  srv.fail = null; await w.sync.syncFromCache()
  check('R1.2 mất trả lời, mở lại lúc máy chủ lỗi, sửa tiếp: bản mới nhất lên máy chủ, không cất gì', onServer('bA') === '<p>gốc A hai xen giữa ba</p>' && (await kept(w)).length === 0, [onServer('bA'), await kept(w)])

  w = await reset({ secure: SECURE }); const FK = await sealServer()
  await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', 'mk')
  srv.lose = rpc; await w.notes.updateBody('bA', { content: '<p>két một</p>' }); srv.lose = null
  w = await reopen(); await w.sync.syncFromCache()
  check('R1.3 thư mục bảo mật (đồng bộ nền không có khóa, không so chữ được): cũng không báo nhầm', (await kept(w)).length === 0 && (await C.decryptField(onServer('bA'), FK)) === '<p>két một</p>', await kept(w))
  check('R1.4 sổ lượt ghi không chứa chữ nào', ((book) => book.length > 0 && !/két|gốc|Tên/.test(JSON.stringify(book)))([...local.m].filter(([k]) => k.startsWith('bbqone_own_writes:')).flatMap(([, v]) => v)))

  w = await reset(); srv.fail = (op) => rpc(op) && NET
  await w.notes.updateBody('bA', { content: '<p>gốc A máy này</p>' }); srv.fail = null; other('bA', '<p>gốc A máy kia</p>')
  await w.sync.syncFromCache()
  check('R1.5 máy khác sửa thật: vẫn giữ bản máy chủ và cất bản của mình', onServer('bA') === '<p>gốc A máy kia</p>' && (await kept(w)).join() === 'mine:<p>gốc A máy này</p>', [onServer('bA'), await kept(w)])

  // đồng bộ nền đọc bản cũ trên đĩa, trong lúc đó cửa sổ đã gửi bản mới hơn
  w = await reset(); srv.fail = (op) => rpc(op) && NET
  await w.notes.updateBody('bA', { content: '<p>gốc A cũ</p>' }); srv.fail = null
  const old = local.m.get('note_bodies_cache'); await wait(5)
  await w.notes.updateBody('bA', { content: '<p>gốc A mới hơn</p>' }, '<p>gốc A cũ</p>')
  local.m.set('note_bodies_cache', old); await w.sync.syncFromCache()
  check('R1.6 máy chủ đã có bản mới hơn của chính máy này: không bị bản cũ đè, không báo', onServer('bA') === '<p>gốc A mới hơn</p>' && (await kept(w)).length === 0 && cached().includes('mới hơn'), [onServer('bA'), await kept(w), cached()])

  srv.calendar_events = [{ id: 'e1', user_id: 'A', event_date: '2026-12-29', title: 'Họp', description: '', is_done: false, position: 0, color: null, series_id: null, created_at: T, updated_at: T, synced_at: T }]
  w = openWindow(); w.signIn('A'); await w.calendar.loadAll()
  srv.lose = rpc; await w.calendar.updateEvent('e1', { title: 'Họp tổ' }); srv.lose = null
  await w.sync.syncFromCache()
  check('R1.7 sự kiện lịch: cũng không báo nhầm', srv.calendar_events[0].title === 'Họp tổ' && (await w.conflict.listConflictBackups()).length === 0, (await w.conflict.listConflictBackups()).map((e) => e.row.title))

  await w.conflict.stashConflictBackup('note_body', { id: 'x', content: '<p>hai</p>' }); await w.conflict.stashConflictBackup('note_body', { id: 'x', content: '<p>bốn</p>' })
  const both = (await kept(w)).join(); await w.conflict.stashConflictBackup('note_body', { id: 'x', content: '<p>bốn</p><p>năm</p>' })
  check('R1.8 cất lần hai không xóa chữ của lần đầu; bản chứa trọn bản trước thì gộp', both === 'mine:<p>bốn</p>,mine:<p>hai</p>' && (await kept(w)).join() === 'mine:<p>bốn</p><p>năm</p>,mine:<p>hai</p>', await kept(w))
})

await section('R2 — gõ, đóng, mở lại gõ tiếp rồi đóng ngay', async () => {
  let w = await reset()
  const draft = (v, c, s) => v.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', folderId: 'F', content: c, at: soon(s), baselineUpdatedAt: v.notes.bodies.find((b) => b.id === 'bA').updated_at })
  await draft(w, '<p>gốc A ý-một</p>', 0)
  srv.log = []; srv.during = () => new Promise(() => {}) // máy chủ treo hẳn
  w = await reopen(); await Promise.race([w.restore('no'), wait(1500)])
  check('R2.1 mở lại là thấy ngay chữ lần trước, không chờ máy chủ', body(w, 'bA') === '<p>gốc A ý-một</p>' && srv.log.length === 0 && session.m.size === 0, [body(w, 'bA'), srv.log])
  check('R2.2 chữ đó đã nằm trong kho trên máy, chờ gửi', cached().includes('ý-một'))
  await draft(w, '<p>gốc A ý-một ý-hai</p>', 1)
  srv.during = null; w = await reopen(); await w.restore('no'); await w.sync.syncFromCache()
  check('R2.3 đóng mở hai lần liền: máy chủ có đủ hai ý, không cất gì', onServer('bA') === '<p>gốc A ý-một ý-hai</p>' && (await kept(w)).length === 0, [onServer('bA'), await kept(w)])

  // hai cửa sổ cùng chết với hai nháp của cùng một phần
  w = await reset(); const v = openWindow(); v.signIn('A'); await v.notes.hydrateFromCache()
  await draft(w, '<p>gốc A cửa-sổ-1</p>', 0); await draft(v, '<p>gốc A cửa-sổ-2</p>', 1)
  const z = await reopen(); await z.restore('no')
  check('R2.4 nháp của hai cửa sổ không đè nhau: bản sau được áp, bản trước được cất', body(z, 'bA') === '<p>gốc A cửa-sổ-2</p>' && (await kept(z)).join() === 'theirs:<p>gốc A cửa-sổ-1</p>', [body(z, 'bA'), await kept(z)])

  // chưa biết tài khoản có mã hóa không
  w = await reset(); await draft(w, '<p>gốc A chưa rõ</p>', 0)
  await w.drafts.saveNoteDraft({ kind: 'new', noteId: 'nM', bodyId: 'bM', folderId: 'F', title: 'Mới', content: '<p>m</p>', at: soon() })
  w = await reopen(); w.account.fetched = false; srv.log = []
  await w.restore('failed'); await w.sync.syncFromCache(async () => ({ key: null, kid: 'k1' }))
  check('R2.5 chưa biết tài khoản có mã hóa không: hiện chữ trong ghi chú đang có, ghi chú mới thì đợi; máy chủ không nhận chữ nào', body(w, 'bA') === '<p>gốc A chưa rõ</p>' && !w.notes.notes.some((n) => n.id === 'nM') && onServer('bA') === '<p>gốc A</p>' && session.m.size === 1, [body(w, 'bA'), onServer('bA'), [...session.m.keys()]])
})

await section('R3 — nháp gặp bản của máy khác', async () => {
  const draft = (w, c) => w.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', folderId: 'F', content: c, at: soon(), baselineUpdatedAt: T })
  let w = await reset(); await draft(w, '<p>gốc A máy này</p>'); other('bA', '<p>gốc A MÁY-KIA</p>'); await w.notes.loadAll()
  w = await reopen(); await w.restore('no'); await w.sync.syncFromCache()
  check('R3.1 kho đã có bản máy khác, nháp gõ sau: áp nháp, bản máy khác được cất', onServer('bA') === '<p>gốc A máy này</p>' && (await kept(w)).join() === 'theirs:<p>gốc A MÁY-KIA</p>', [onServer('bA'), await kept(w)])

  w = await reset(); await draft(w, '<p>gốc A máy này</p>')
  w = await reopen(); await w.restore('no'); other('bA', '<p>gốc A MÁY-KIA</p>'); await w.sync.syncFromCache()
  const all = [onServer('bA'), ...(await kept(w))].join()
  check('R3.2 máy khác viết ngay sau khi nháp được nhận: cả hai bản đều còn', /máy này/.test(all) && /MÁY-KIA/.test(all), all)

  // cửa sổ vừa gửi "một chữ thừa" thì đóng, nháp đã bỏ "thừa" → không phải máy khác
  w = await reset(); srv.lose = rpc
  await draft(w, '<p>gốc A một chữ cuối</p>'); await w.notes.updateBody('bA', { content: '<p>gốc A một chữ thừa cuối</p>' }); srv.lose = null
  local.m.delete('note_bodies_cache'); w = await reopen(); await w.notes.loadAll(); await w.restore('yes'); await w.sync.syncFromCache()
  check('R3.3 bản trên máy chủ do chính cửa sổ đó gửi: áp nháp, không cất gì', onServer('bA') === '<p>gốc A một chữ cuối</p>' && (await kept(w)).length === 0, [onServer('bA'), await kept(w)])

  w = await reset(); await w.drafts.saveNoteDraft({ kind: 'title', noteId: 'nA', folderId: 'F', title: 'Tên máy này', base: 'Tên A', at: soon() })
  const n = srv.notes.find((x) => x.id === 'nA'); n.title = 'Tên máy kia'; n.updated_at = stamp(); await w.notes.loadAll()
  w = await reopen(); await w.restore('yes')
  check('R3.4 tên cũng vậy: giữ tên máy khác, cất tên đang gõ', w.notes.notes.find((x) => x.id === 'nA').title === 'Tên máy kia' && (await kept(w)).join() === 'mine:Tên máy này', await kept(w))
})

await section('R1, R3 — hai cửa sổ trên cùng máy lúc máy chủ lỗi', async () => {
  const w = await reset(), v = openWindow(); v.signIn('A'); await v.folders.hydrateFromCache(); await v.notes.hydrateFromCache()
  srv.fail = (op) => rpc(op) && NET
  await w.notes.updateBody('bA', { content: '<p>gốc A cửa-sổ-1</p>' }, '<p>gốc A</p>'); await wait(5)
  await v.notes.updateBody('bA', { content: '<p>gốc A cửa-sổ-2</p>' }, '<p>gốc A</p>')
  srv.fail = null; await v.sync.syncFromCache()
  check('R1.9 cửa sổ 2 ghi đè bản chưa gửi của cửa sổ 1 trên đĩa: bản đó được cất', onServer('bA') === '<p>gốc A cửa-sổ-2</p>' && (await kept(v)).join() === 'theirs:<p>gốc A cửa-sổ-1</p>', [onServer('bA'), await kept(v)])
})

await section('R1 — cửa sổ đang mở theo kịp kết quả đồng bộ nền', async () => {
  const w = await reset(), disk = () => ({ notes: local.m.get('notes_cache'), bodies: local.m.get('note_bodies_cache') })
  srv.fail = (op) => rpc(op) && NET; await w.notes.updateBody('bA', { content: '<p>gốc A của tôi</p>' }); srv.fail = null; other('bA', '<p>gốc A MÁY-KIA</p>')
  await w.sync.syncFromCache(); await w.notes.adoptFromDisk(disk()); await w.notes.persistCache()
  check('R1.10 thua xung đột: màn hình đổi theo máy chủ ngay, chỉ một bản cất, đĩa không bị ghi ngược', body(w, 'bA') === '<p>gốc A MÁY-KIA</p>' && (await kept(w)).join() === 'mine:<p>gốc A của tôi</p>' && cached().includes('MÁY-KIA'), [body(w, 'bA'), await kept(w)])
  const v = await reset({ secure: SECURE }); await sealServer(); await v.folders.loadAll(); await v.notes.loadAll(); await v.secure.unlockFolder('F', 'mk')
  srv.fail = (op) => rpc(op) && NET; await v.notes.updateBody('bA', { content: '<p>két</p>' }); srv.fail = null
  await v.sync.syncFromCache(); await v.notes.persistCache()
  check('R1.11 thư mục bảo mật vừa đồng bộ xong: ghi lại kho không cất nhầm', (await kept(v)).length === 0, await kept(v))
})

await section('R4 — đổi tài khoản khi còn ghi chú chưa gửi', async () => {
  let w = await reset(); srv.fail = () => NET
  await w.notes.createNote('F', 'Mới', () => true, { note: 'nM', body: 'bM' })
  await wait(5); await w.notes.updateBody('bM', { content: '<p>THÂN-MỚI</p>' })
  srv.fail = null
  const own = () => w.load('src/services/localFirst/dataOwner.service.ts')
  await own().ensureLocalDataOwnership('B')
  check('R4.1 B vào: chữ của A không còn trong kho của B', !cached().includes('THÂN-MỚI') && !JSON.stringify(local.m.get('bbqone_local_note_bodies') ?? []).includes('THÂN-MỚI'))
  await own().ensureLocalDataOwnership('A'); w = await reopen()
  await w.load('src/utils/accountSession.ts').writeAccountStatus('A', null) // tài khoản không bật mã hóa
  await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local')
  check('R4.2 A vào lại: ghi chú lên máy chủ đủ nội dung', onServer('bM') === '<p>THÂN-MỚI</p>', onServer('bM'))
  // đã lên máy chủ một nửa: kho chờ gửi đã dọn, chữ chỉ còn trong cache, chưa có dấu máy chủ
  w = await reset(); srv.fail = () => NET
  await w.notes.createNote('F', 'Nửa', () => true, { note: 'nN', body: 'bN' }); await wait(5); await w.notes.updateBody('bN', { content: '<p>NỬA-KIA</p>' }); srv.fail = null
  local.m.set('bbqone_local_notes', []); local.m.set('bbqone_local_note_bodies', [])
  await own().ensureLocalDataOwnership('B')
  check('R4.3 chữ chỉ còn trong cache: cất cho A', (await w.conflict.listConflictBackups('A')).some((e) => /NỬA-KIA/.test(e.row.content)) && (await w.conflict.listConflictBackups('B')).length === 0)
})

await section('R5 — gõ trong lúc đang đồng bộ', async () => {
  let w = await reset(); srv.clock = Date.now() + 3600_000 // giờ máy chủ muộn hơn
  srv.fail = (op) => rpc(op) && NET; await w.notes.updateBody('bA', { content: '<p>gốc A một</p>' }); srv.fail = null
  let typed = false
  srv.during = async (op) => { if (typed || !rpc(op)) return; typed = true; srv.fail = (o) => rpc(o) && NET; await w.notes.updateBody('bA', { content: '<p>gốc A một hai</p>' }, '<p>gốc A một</p>'); srv.fail = null }
  await w.sync.syncFromCache(); srv.during = null
  check('R5.1 chữ gõ trong lúc đang đẩy không bị bản cũ thay, dù giờ máy chủ muộn hơn', cached().includes('một hai'), cached())
  w = await reopen(); await w.sync.syncFromCache()
  check('R5.2 … lượt sau lên máy chủ đủ, không cất gì', onServer('bA') === '<p>gốc A một hai</p>' && (await kept(w)).length === 0, [onServer('bA'), await kept(w)])

  w = await reset(); srv.fail = (op) => rpc(op) && NET
  const get = local.get; let once = false
  local.get = async (k) => { const r = await get(k); if (!once && [k].flat().includes('note_bodies_cache')) { once = true; void w.notes.updateBody('bA', { content: '<p>gốc A vừa gõ</p>' }); await wait(20) } return r }
  await w.notes.hydrateFromCache(); await wait(50); local.get = get
  check('R5.3 đang đọc lại kho mà người dùng vừa sửa: chữ vừa gõ không bị bản trên đĩa thay', body(w, 'bA') === '<p>gốc A vừa gõ</p>' && cached().includes('vừa gõ'), [body(w, 'bA'), cached()])

  w = await reset(); srv.fail = (op) => rpc(op) && NET; await w.notes.updateBody('bA', { content: '<p>của A</p>' }); srv.fail = null
  srv.during = async (op) => { if (rpc(op)) { local.m.set('bbqone_data_owner_user_id', 'B'); for (const k of ['notes_cache', 'note_bodies_cache', 'calendar_events_cache']) local.m.delete(k) } }
  await w.sync.syncFromCache()
  check('R5.4 đổi tài khoản giữa lúc đang đồng bộ: ghi chú của A không bị ghi vào kho của B', !local.m.has('note_bodies_cache') && !local.m.has('notes_cache'))
})

await section('R6 — ghi chú tạo lúc mạng lỗi được gửi lại nhiều lần', async () => {
  const push = async (w) => { await w.load('src/utils/accountSession.ts').writeAccountStatus('A', null); await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local'); await w.sync.syncFromCache() }
  const make = async (text) => { const w = await reset(); srv.fail = () => NET; await w.notes.createNote('F', 'Mới', () => true, { note: 'nM', body: 'bM' }); await wait(5); await w.notes.updateBody('bM', { content: text }); srv.fail = null; return w }
  let w = await make('<p>k16</p>')
  srv.lose = (op) => op === 'upsert note_bodies' // máy chủ nhận, mất trả lời → mục còn nằm trong kho chờ gửi
  await push(w); srv.lose = null
  const first = onServer('bM')
  w = await reopen(); await w.notes.loadAll(); await w.notes.updateBody('bM', { content: '<p>k16 k19</p>' }, '<p>k16</p>')
  await push(w); await push(w)
  check('R6.1 gửi lại không đưa bản lúc vừa tạo đè lên chữ đã lưu', first === '<p>k16</p>' && onServer('bM') === '<p>k16 k19</p>' && (await kept(w)).length === 0, [first, onServer('bM'), await kept(w)])
  check('R6.2 kho chờ gửi đã dọn, đúng một ghi chú', (local.m.get('bbqone_local_note_bodies') ?? []).length === 0 && srv.notes.filter((n) => n.title === 'Mới').length === 1)

  w = await make('<p>k16</p>'); srv.lose = (op) => /upsert/.test(op); srv.fail = (op) => /^(select (?!folders)|rpc|update)/.test(op) && NET; await push(w); srv.lose = srv.fail = null
  other('bM', '<p>MÁY-KIA viết tiếp</p>'); await push(w)
  check('R6.3 … mà máy khác đã viết vào ghi chú đó: chữ của cả hai đều còn', onServer('bM') === '<p>MÁY-KIA viết tiếp</p>' && (await kept(w)).join() === 'mine:<p>k16</p>', [onServer('bM'), await kept(w)])

  w = await make('<p>k16</p>'); local.m.set('bbqone_local_notes', []); local.m.set('bbqone_local_note_bodies', []) // kho chờ gửi mất mục này
  await push(w); await push(w); await push(w)
  check('R6.4 ghi chú chỉ còn trong cache, chưa từng lên máy chủ: tự xếp lại để gửi, không kẹt mãi trên máy', onServer('bM') === '<p>k16</p>', onServer('bM'))
})

await section('R6 — đăng nhập lần đầu, đẩy một lúc nhiều ghi chú vào tài khoản mã hóa', async () => {
  const w = await reset(); srv.fail = () => NET
  const K = await C.deriveKeyFromPassword('mk', new Uint8Array(16), 1000), N = 230
  for (let i = 0; i < N; i++) await w.notes.createNote('F', `t${i}`, () => false, { note: `x${i}`, body: `y${i}` })
  srv.fail = null
  // đẩy dạng mã hóa: mỗi lần mã hóa ra một chuỗi khác → chỉ có sổ mới biết hàng trên máy chủ là của mình
  const { rememberRow } = w.load('src/services/guardedUpdate.ts')
  for (const [t, rows] of [['notes', local.m.get('bbqone_local_notes')], ['note_bodies', local.m.get('bbqone_local_note_bodies')]]) for (const r of rows) { const q = { ...r }; for (const f of ['title', 'label', 'content']) if (f in q) q[f] = await C.encryptFieldV2(q[f], K, 'k1'); await rememberRow(t, q); srv[t].push({ ...q, user_id: 'A', updated_at: stamp() }) }
  await w.sync.syncFromCache(async () => ({ key: K, kid: 'k1' }))
  check('R6.5 230 ghi chú (460 hàng): không hàng nào bị báo xung đột', (await w.conflict.listConflictBackups()).length === 0, (await w.conflict.listConflictBackups()).length)
})

await section('Lỗi nhỏ M1–M6', async () => {
  const K = await C.deriveKeyFromPassword('mk', new Uint8Array(16), 1000), env = await C.encryptField('<p>két sắt</p>', K)
  const open = (v) => C.openSealedText(v, K)
  check('M1 bản mã bị gõ thêm chữ vào (trước, sau, cùng đoạn, đoạn khác) vẫn đọc được, chữ gõ thêm còn', (await open(`<p>${env}</p><p>thêm</p>`)) === '<p>két sắt</p><p>thêm</p>' && (await open(`<p>${env} thêm</p>`)) === '<p>két sắt</p><p> thêm</p>' && (await open(`<p>thêm ${env}</p>`)) === '<p>thêm </p><p>két sắt</p>' && (await open(await C.encryptField(`<p>a</p><p>${env}</p>`, K))) === '<p>a</p><p>két sắt</p>', [await open(`<p>${env} thêm</p>`), await open(`<p>thêm ${env}</p>`)])
  let w = await reset(); w.drafts.setDraftAccount('A'); await w.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', content: '<p>nháp A</p>', at: soon() })
  w.signIn('B'); await w.drafts.saveNoteDraft({ kind: 'body', noteId: 'nB', bodyId: 'bB', content: '<p>nháp B</p>', at: soon() })
  const { authService } = w.load('src/services/auth.service.ts'), { supabase } = w.load('src/services/supabase.ts')
  supabase.auth.signOut = async () => { w.drafts.setDraftAccount(''); return { error: null } } // như thật: đăng xuất xong là cửa sổ quên mình là ai
  await authService.logout().catch(() => {})
  const left = JSON.stringify([...session.m.values()])
  check('M4 B đăng xuất: nháp của A (phiên hết hạn giữa chừng) còn chờ A, nháp của B đã dọn', /nháp A/.test(left) && !/nháp B/.test(left), left)
  w = await reset(); const slow = w.notes.loadAll(); w.notes.forgetRows()
  const dropped = await slow, full = await w.notes.loadAll()
  srv.fail = () => NET; const failed = await w.notes.loadAll(); srv.fail = null
  check('M4b lượt tải bị bỏ vì vừa đổi tài khoản, hoặc tải lỗi, không được coi là "đã tải đủ" (nháp sẽ bị tưởng là của ghi chú đã xóa)', dropped === false && full === true && failed === false, [dropped, full, failed])
  check('M3 cửa sổ khác còn chữ chưa lưu: đăng xuất ở cửa sổ này cũng biết', await (async () => { const a = await reset(); await a.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', content: 'x', at: soon() }); const b = openWindow(); b.signIn('A'); return (await b.drafts.readNoteDrafts()).length === 0 && (await b.drafts.readNoteDrafts(undefined, true)).length === 1 })())
  w = await reset(); await w.notes.updateBody('bA', { content: '<p>bản cất</p>', label: '' }, '<p>bản cất</p>')
  check('M2 khôi phục một bản cất: bản đang có được cất lại', body(w, 'bA') === '<p>bản cất</p>' && (await kept(w)).join() === 'theirs:<p>gốc A</p>', await kept(w))
  const app = read('src/pages/App.vue')
  check('M2b hộp xung đột truyền bản gốc và hiện luôn bản vừa bị thay', /\}, String\(entry\.row\.content \?\? ''\)\)/.test(app) && /\}, String\(entry\.row\.title \?\? ''\)\)/.test(app) && /await removeConflictBackup\(entry\.id\)[\s\S]{0,260}await maybeShowConflictBackups\(showConflictBackups\.value\)/.test(app))
  check('M6 đăng nhập quá giờ: báo lỗi mạng theo ngôn ngữ', w.load('src/utils/authErrors.ts').authErrorKind(new Error('Request timed out')) === 'network')
  const { textCovers } = w.load('src/utils/text.ts')
  check('Chèn thêm đoạn ở giữa không tính là mất chữ; bỏ hoặc đảo đoạn thì có', textCovers('<p>a1</p><p>mới</p><p>b2</p>', '<p>a1</p><p>b2</p>') && !textCovers('<p>a1</p>', '<p>a1</p><p>b2</p>') && !textCovers('<p>b2</p><p>a1</p>', '<p>a1</p><p>b2</p>'))
})

console.log('\nNối dây')
const app = read('src/pages/App.vue')
check('R2 áp nháp trước khi vẽ danh sách ghi chú', /await maybeRestoreNoteDraft\(false\)[^\n]*\n(?:[^\n]*D6[^\n]*\n[^\n]*onLogout[^\n]*\n)?\s*dataReady\.value = true/.test(app))
check('R3 nháp chỉ ghi mốc của bản mà chữ đang gõ thật sự viết tiếp từ đó', /base === undefined \|\| base === body\.content \? \{ baselineUpdatedAt: body\.updated_at \} : \{\}/.test(read('src/components/notes/NoteEditor.vue')))
check('R1 mọi lượt đẩy nền đều qua guardedUpdate { background: true }', (read('src/services/sync.service.ts').match(/background: true/g) ?? []).length === 3 && ['notes', 'noteBodies', 'calendarEvents'].every((f) => /guardedUpdate</.test(read(`src/services/${f}.service.ts`))))
console.log(result.bad ? `\n❌ ${result.bad} lỗi` : '\n✅ PASS — mọi case đạt. QC2 đúng spec.')
process.exit(result.bad ? 1 : 0)
