/**
 * QC6 — đổi khóa thư mục trong lúc nơi khác đang viết (specs/QC6-change-elsewhere.spec.md).
 * Chạy: node specs/QC6-change-elsewhere.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs).
 */
import { NET, body, check, local, locks, openWindow, reset, result, section, session, srv, wait } from './notes-lib.mjs'

const P1 = 'Khoa-thu-muc-2026', P2 = 'Khoa-moi-2027-abc'
const C = openWindow().crypto
const F = () => srv.folders.find((f) => f.id === 'F')
const keyOf = (pw) => C.deriveKeyFromPassword(pw, C.saltFromBase64(F().secure_salt), F().pbkdf2_iterations)
const there = async (id, pw) => { const v = srv.note_bodies.find((b) => b.id === id).content; return pw ? C.openSealedText(v, await keyOf(pw)).catch(() => `HỎNG ${v.slice(0, 20)}`) : v }
const push = async (w) => { await w.load('src/services/localFirst/syncEngine.service.ts').pushLocalToCloud('use-local').catch(() => {}); await w.sync.syncFromCache(w.load('src/utils/accountSession.ts').resolveAccountForPush) }
const known = (w) => w.load('src/utils/accountSession.ts').writeAccountStatus('A', null)
const open = async () => { const w = openWindow(); w.signIn('A'); await w.folders.hydrateFromCache(); await w.notes.hydrateFromCache(); await push(w); await w.folders.loadAll(); await w.notes.loadAll(); return w }
const box = async (w, pw) => { const k = pw && (await keyOf(pw)); return Promise.all((await w.conflict.listConflictBackups()).map(async (e) => { const v = String(e.row.content ?? e.row.title); return k ? C.openSealedText(v, k).catch(() => 'KHÔNG MỞ ĐƯỢC') : v })) }
const fresh = async (secure) => { const w = await reset(); await known(w); if (secure) await w.secure.enableSecureFolder('F', P1, P1); return w }
const conflictsOf = async (w) => (await w.conflict.listConflictBackups()).length
const err = (p) => p.then(() => null, (e) => e)
/** Máy khác: kho riêng trên đĩa; làm `fn` rồi trả đĩa của máy này về như cũ. */
const elsewhere = async (fn) => { const keep = [local, session].map((s) => [s, new Map(s.m)]); for (const [s] of keep) s.m.clear(); const w = openWindow(); w.signIn('A'); await known(w); await w.folders.loadAll(); await w.notes.loadAll(); await fn(w); await wait(5); for (const [s, m] of keep) { s.m.clear(); for (const [k, v] of m) s.m.set(k, v) } }
/** Khung soạn giả: đang giữ `typed` (id phần → [chữ, bản bắt đầu sửa]). */
const editing = (w, typed) => w.notes.setEditorFlush(async () => {}, () => false, (folderId) => Object.entries(typed).filter(([id]) => w.notes.notes.find((n) => n.id === w.notes.bodies.find((b) => b.id === id)?.note_id)?.folder_id === folderId).map(([id, [content, base]]) => ({ kind: 'body', noteId: w.notes.bodies.find((b) => b.id === id).note_id, bodyId: id, content, base, at: new Date().toISOString() })))

await section('Y1 — đổi khóa ở cửa sổ mở đã lâu, máy khác vừa viết thêm', async () => {
  let w = await fresh(); await elsewhere((x) => x.notes.updateBody('bA', { content: '<p>gốc A máy khác viết</p>' }))
  await w.secure.enableSecureFolder('F', P1, P1)
  check('Y1.1 bật bảo mật: chữ của máy khác còn trên máy chủ', (await there('bA', P1)) === '<p>gốc A máy khác viết</p>' && body(w, 'bA') === '<p>gốc A máy khác viết</p>', [await there('bA', P1), body(w, 'bA')])

  for (const locked of [false, true]) {
    w = await fresh(true); await elsewhere(async (x) => { await x.secure.unlockFolder('F', P1); await x.notes.updateBody('bA', { content: '<p>gốc A máy khác viết</p>' }) })
    if (locked) await w.secure.lockFolder('F')
    await w.secure.changePassphrase('F', P1, P2, P2)
    check(`Y1.2 đổi mật khẩu (thư mục ${locked ? 'đang khóa' : 'đang mở'}): cũng còn`, (await there('bA', P2)) === '<p>gốc A máy khác viết</p>', await there('bA', P2))
  }

  w = await fresh(); await elsewhere((x) => x.notes.updateBody('bA', { content: '<p>gốc A máy khác viết</p>' }))
  srv.fail = () => NET; await w.notes.updateBody('bA', { content: '<p>gốc A ở đây sửa</p>' }); srv.fail = null
  await w.secure.enableSecureFolder('F', P1, P1); let b = await box(w, P1)
  check('Y1.3 hai nơi cùng sửa: bản ở đây thắng, bản kia vào hộp xung đột (đã mã hóa)', (await there('bA', P1)) === '<p>gốc A ở đây sửa</p>' && b.join() === '<p>gốc A máy khác viết</p>', [await there('bA', P1), b])

  w = await fresh(); srv.fail = () => NET; await w.notes.updateBody('bA', { content: '<p>gốc A ở đây sửa</p>' }); srv.fail = null
  await w.secure.enableSecureFolder('F', P1, P1)
  check('Y1.4 chỉ ở đây sửa, máy khác không đụng: không báo xung đột nhầm', (await box(w, P1)).length === 0 && (await there('bA', P1)) === '<p>gốc A ở đây sửa</p>', await box(w, P1))

  w = await fresh(); srv.fail = (op) => op === 'select notes' && NET; const e = await err(w.secure.enableSecureFolder('F', P1, P1)); srv.fail = null
  check('Y1.5 không tải lại được: báo lỗi, không đổi gì', e !== null && !F().is_secure && !w.folders.isSecureFolder('F') && !(local.m.get('bbqone_folder_key_changes') ?? []).length, String(e))

  w = await fresh(true); await elsewhere((x) => x.secure.changePassphrase('F', P1, P2, P2)); const e2 = await err(w.secure.changePassphrase('F', P1, 'Khoa-ba-2028-xyz', 'Khoa-ba-2028-xyz')); await wait(20)
  check('Y1.6 máy khác đã đổi mật khẩu trước: báo lỗi, không đẻ bản cất, ghi chú khóa lại', e2 !== null && w.secure.isFolderLocked('F') && (await w.conflict.listConflictBackups()).length === 0 && !/gốc/.test(body(w, 'bA')), [String(e2), w.secure.isFolderLocked('F'), body(w, 'bA').slice(0, 20)])

  w = await reset({ signedIn: null }); await w.secure.enableSecureFolder('F', P1, P1)
  check('Y1.7 chưa đăng nhập: vẫn bật được', w.folders.isSecureFolder('F') && body(w, 'bA') === '<p>gốc A</p>')
})

await section('Y2, Y6 — thư mục bị đổi ở nơi khác trong lúc đang gõ ở đây', async () => {
  let w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] })
  await elsewhere((x) => x.secure.changePassphrase('F', P1, P2, P2)); await w.folders.loadAll(); await wait(20)
  check('Y2.1 đổi mật khẩu ở nơi khác: cửa sổ này khóa, không còn chữ đọc được trên màn hình hay trên đĩa', w.secure.isFolderLocked('F') && !/đang gõ/.test(JSON.stringify([...local.m, ...session.m])) && !/gốc/.test(body(w, 'bA')), body(w, 'bA').slice(0, 20))
  check('Y2.2 … có nói là còn chữ chờ mở khóa; đăng xuất thì hỏi trước', w.notes.typedWaiting.has('F') && w.notes.editorHoldsDraft(), [...w.notes.typedWaiting])
  w.notes.setEditorFlush(async () => {}, () => false, () => []); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await push(w)
  check('Y2.3 … mở khóa: chữ có lại và lên máy chủ bằng khóa mới, không báo xung đột', body(w, 'bA') === '<p>gốc A đang gõ</p>' && (await there('bA', P2)) === '<p>gốc A đang gõ</p>' && (await box(w)).length === 0 && !w.notes.editorHoldsDraft(), [body(w, 'bA'), await there('bA', P2), await box(w, P2)])

  // lượt lưu đang gửi thì máy chủ mới báo là đã đổi mật khẩu
  w = await fresh(true); editing(w, {}); await elsewhere((x) => x.secure.changePassphrase('F', P1, P2, P2))
  await Promise.all([w.notes.updateBody('bA', { content: '<p>gốc A vừa lưu</p>' }, '<p>gốc A</p>'), w.notes.updateNote('nA', { title: 'Tên A mới' }, 'Tên A')]); await wait(30)
  await w.secure.unlockFolder('F', P2); await w.restore('yes'); await push(w)
  check('Y2.4 lưu đúng lúc máy khác đã đổi mật khẩu: mở khóa xong vẫn còn, cả tên lẫn nội dung', body(w, 'bA') === '<p>gốc A vừa lưu</p>' && w.notes.notes.find((n) => n.id === 'nA').title === 'Tên A mới' && (await there('bA', P2)) === '<p>gốc A vừa lưu</p>', [body(w, 'bA'), w.notes.notes.find((n) => n.id === 'nA').title.slice(0, 20)])

  w = await fresh(); editing(w, { bA: ['<p>gốc A gõ tới chữ cuối</p>', '<p>gốc A</p>'] }); await elsewhere((x) => x.secure.enableSecureFolder('F', P1, P1)); await w.folders.loadAll(); await wait(20)
  w.notes.setEditorFlush(async () => {}, () => false, () => []); await w.secure.unlockFolder('F', P1); await w.restore('yes'); await push(w)
  check('Y6.1 bật bảo mật ở nơi khác: đủ tới chữ cuối, máy chủ toàn bản mã', body(w, 'bA') === '<p>gốc A gõ tới chữ cuối</p>' && (await there('bA', P1)) === '<p>gốc A gõ tới chữ cuối</p>', [body(w, 'bA'), await there('bA', P1)])

  // nơi kia vừa viết vào chính phần này vừa đổi mật khẩu
  w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] })
  await elsewhere(async (x) => { await x.secure.unlockFolder('F', P1); await x.notes.updateBody('bA', { content: '<p>bản kia</p>' }); await x.secure.changePassphrase('F', P1, P2, P2) }); await w.folders.loadAll(); await wait(20)
  w.notes.setEditorFlush(async () => {}, () => false, () => []); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await push(w); const both = [body(w, 'bA'), ...(await box(w, P2))].join()
  check('Y2.5 nơi kia cũng viết vào đúng phần đó: đủ cả hai bản', /đang gõ/.test(both) && /bản kia/.test(both), both)

  w = await fresh(true); editing(w, {}); const other = await C.deriveKeyFromPassword('khac', C.generateSalt16(), 100000); Object.assign(srv.note_bodies.find((b) => b.id === 'bA'), { content: await C.encryptField('<p>x</p>', other), updated_at: new Date().toISOString() })
  await w.notes.updateBody('bA', { content: '<p>gốc A sửa tiếp</p>' }, '<p>gốc A</p>'); await wait(20)
  check('Y2.8 mật khẩu không đổi, chỉ bản trên máy chủ hỏng: chữ nằm lại trong ghi chú, thư mục không khóa, không nhắc nhầm', body(w, 'bA') === '<p>gốc A sửa tiếp</p>' && !w.secure.isFolderLocked('F') && w.notes.typedWaiting.size === 0, [body(w, 'bA'), w.secure.isFolderLocked('F')])

  w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] }); await w.secure.lockFolder('F'); w.notes.setAsideTyped('F')
  check('Y2.6 người dùng tự khóa: không giữ bản rõ', !w.notes.editorHoldsDraft() && !/đang gõ/.test(JSON.stringify([...session.m])))
  w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] }); await elsewhere((x) => x.secure.changePassphrase('F', P1, P2, P2)); await w.folders.loadAll(); await wait(20); w.notes.setEditorFlush(null); w.notes.forgetRows()
  check('Y2.7 đăng xuất / đổi tài khoản: quên', !w.notes.editorHoldsDraft())
})

await section('Y2 — máy khác đổi mật khẩu, máy này còn chữ mang khóa cũ', async () => {
  const change = (x) => x.secure.changePassphrase('F', P1, P2, P2)
  let w = await fresh(true); editing(w, {}); await w.conflict.stashConflictBackup('note_body', { id: 'bB', note_id: 'nB', label: '', content: await C.encryptField('<p>bản cất cũ</p>', await keyOf(P1)) }, 'theirs')
  srv.fail = () => NET; await w.notes.updateBody('bA', { content: '<p>gốc A sửa lúc mất mạng</p>' }, '<p>gốc A</p>'); srv.fail = null; await elsewhere(change)
  await push(w); await w.folders.loadAll(); await wait(20); await w.notes.loadAll(); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await push(w); await w.notes.loadAll()
  const now = [body(w, 'bA'), body(w, 'bB'), ...(await box(w, P2))]
  check('Y2.9 mở khóa trong cửa sổ đang mở: lần sửa lúc mất mạng và bản cất cũ đều đọc được, mang khóa mới', now.some((t) => /sửa lúc mất mạng/.test(t)) && now.some((t) => /bản cất cũ/.test(t)) && !now.some((t) => /KHÔNG MỞ|retronote/.test(t)) && !/HỎNG/.test(await there('bA', P2)), now.map((t) => t.slice(0, 40)))
  await w.secure.lockFolder('F'); check('Y2.10 người dùng khóa lại: quên luôn khóa đã bỏ', w.secure.keysFor('F').length === 0 && (await w.secure.unlockFolder('F', P2), w.secure.keysFor('F').length === 1), w.secure.keysFor('F').length)

  w = await fresh(true); await w.secure.lockFolder('F'); await elsewhere(change); const e = await err(w.secure.unlockFolder('F', P2))
  check('Y2.11 cửa sổ chưa biết mật khẩu đã đổi: gõ mật khẩu mới vẫn mở được ngay', e === null && body(w, 'bA') === '<p>gốc A</p>', String(e))
  w = await fresh(true); await w.secure.lockFolder('F'); await elsewhere(change); const e2 = await err(w.secure.changePassphrase('F', P2, 'Khoa-ba-2028-xyz', 'Khoa-ba-2028-xyz'))
  check('Y2.12 … đổi tiếp cũng vậy; mật khẩu sai thì vẫn báo sai', e2 === null && (await there('bA', 'Khoa-ba-2028-xyz')) === '<p>gốc A</p>' && /wrong/i.test(String(await err(w.secure.changePassphrase('F', 'sai-bet-2026', P1, P1)))), String(e2))

  w = await fresh(true); editing(w, {}); await w.conflict.stashConflictBackup('note_body', { id: 'bB', note_id: 'nB', label: '', content: await C.encryptField('<p>bản cất cũ</p>', await keyOf(P1)) }, 'theirs'); await elsewhere(change)
  await w.secure.changePassphrase('F', P2, 'Khoa-ba-2028-xyz', 'Khoa-ba-2028-xyz')
  check('Y2.14 máy khác đổi xong, ở đây đổi tiếp luôn: bản cất mang khóa đầu tiên cũng theo kịp', (await box(w, 'Khoa-ba-2028-xyz')).join() === '<p>bản cất cũ</p>', await box(w, 'Khoa-ba-2028-xyz'))

  // Z2: ghi chú mới còn trống, đang tạo thì nơi khác đổi mật khẩu
  w = await fresh(true); editing(w, {}); let go; const gate = new Promise((r) => { go = r }); srv.during = async (op) => { if (op === 'insert notes') { srv.during = null; await gate } }
  const making = w.notes.createNote('F', 'Chỉ có tên', () => false, { note: 'x', body: 'y' }).catch(() => {}); await wait(5); await elsewhere(change); await w.folders.loadAll(); await wait(20); go(); await making
  check('Z2 ghi chú mới còn trống, đang tạo thì nơi khác đổi mật khẩu: phần nội dung không mang khóa đã bỏ', !/HỎNG/.test(await there('y', P2)), await there('y', P2))
  await w.notes.loadAll(); await w.secure.unlockFolder('F', P2); await push(w); const t = await C.openSealedText(srv.notes.find((n) => n.id === 'x').title, await keyOf(P2)).catch(() => 'HỎNG')
  check('Z2 … tên tới máy chủ bằng khóa đã bỏ: mở khóa ở cửa sổ này thì đọc được và gửi lại bằng khóa mới', t === 'Chỉ có tên' && w.notes.notes.find((n) => n.id === 'x')?.title === 'Chỉ có tên' && (await conflictsOf(w)) === 0, [t, w.notes.notes.find((n) => n.id === 'x')?.title])
  for (const [why, code] of [['không rõ máy chủ nhận chưa', ''], ['máy chủ từ chối', '42501']]) {
    w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] }); await elsewhere(change); await w.folders.loadAll(); await wait(20); editing(w, {})
    srv.fail = (op) => /rekey/.test(op) && { code, message: 'Service Unavailable' }; const e3 = await err(w.secure.changePassphrase('F', P2, 'Khoa-ba-2028-xyz', 'Khoa-ba-2028-xyz')); srv.fail = null
    const waits = w.notes.typedWaiting.has('F'); await w.secure.unlockFolder('F', P2); await w.restore('yes'); await w.notes.loadAll()
    check(`Z1 đang có chữ chờ mà đổi mật khẩu hỏng (${why}): vẫn chờ, mở khóa thì có lại`, e3 !== null && waits && body(w, 'bA') === '<p>gốc A đang gõ</p>', [String(e3), waits, body(w, 'bA'), await box(w, P2)])
  }

  w = await fresh(true); editing(w, { bA: ['<p>gốc A đang gõ</p>', '<p>gốc A</p>'] }); await elsewhere(change); await w.folders.loadAll(); await wait(20); editing(w, {})
  await w.secure.changePassphrase('F', P2, P1, P1); await w.restore('yes')
  check('Y2.13 thư mục đang khóa, đổi mật khẩu luôn thay vì mở khóa: chữ đang gõ cũng có lại', body(w, 'bA') === '<p>gốc A đang gõ</p>' && w.notes.typedWaiting.size === 0, [body(w, 'bA'), w.notes.typedWaiting.size])
})

await section('Y2, Y4 — nháp và bản cất đi theo khóa mới', async () => {
  await wait(4100) // các cửa sổ ở phần trên còn hẹn giờ đổi khóa nháp (chung chrome.storage giả)
  const draft = async (w, content, seal) => { const d = w.load('src/services/noteDraft.service.ts'); await d.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', folderId: 'F', content: seal ? await C.encryptField(content, seal) : content, at: new Date(Date.now() - 60_000).toISOString(), baselineUpdatedAt: w.notes.bodies.find((b) => b.id === 'bA').updated_at }) }
  for (const [name, secure] of [['bật bảo mật', false], ['đổi mật khẩu', true]]) {
    let w = await fresh(secure); const old = openWindow(); old.signIn('A'); await old.folders.loadAll(); await old.notes.loadAll(); await draft(old, '<p>khác hẳn, chưa kịp lưu</p>', secure && (await keyOf(P1)))
    if (secure) { await w.secure.lockFolder('F'); await w.secure.changePassphrase('F', P1, P2, P2) } else await w.secure.enableSecureFolder('F', P1, P1)
    check(`Y4.1 ${name}: nháp của cửa sổ đã đóng không còn dạng đọc được`, !/chưa kịp lưu/.test(JSON.stringify([...session.m])))
    locks.clear(); w = await open(); await w.secure.unlockFolder('F', secure ? P2 : P1); await w.restore('yes')
    check(`Y4.2 … và áp lại được sau khi mở khóa, không vào hộp xung đột`, body(w, 'bA') === '<p>khác hẳn, chưa kịp lưu</p>' && (await box(w)).length === 0, [body(w, 'bA'), await box(w, secure ? P2 : P1)])
  }

  let w = await fresh(true); const k1 = await keyOf(P1); await w.conflict.stashConflictBackup('note_body', { id: 'bA', note_id: 'nA', label: '', content: await C.encryptField('<p>bản cất</p>', k1) }); await w.conflict.stashConflictBackup('note', { id: 'nB', folder_id: 'F', title: await C.encryptField('tên cất', k1) })
  await w.secure.changePassphrase('F', P1, P2, P2)
  check('Y4.3 đổi mật khẩu: bản cất trong hộp xung đột vẫn mở được', (await box(w, P2)).sort().join() === '<p>bản cất</p>,tên cất', await box(w, P2))
  w = await fresh(); await w.conflict.stashConflictBackup('note_body', { id: 'bA', note_id: 'nA', label: '', content: '<p>bản cất</p>' }); await w.secure.enableSecureFolder('F', P1, P1)
  check('Y4.4 bật bảo mật: bản cất cũng được mã hóa', !/bản cất/.test(JSON.stringify(local.m.get('bbqone_conflict_backups'))) && (await box(w, P1)).join() === '<p>bản cất</p>', await box(w, P1))
  w = await fresh(true); await w.conflict.stashConflictBackup('note_body', { id: 'bA', note_id: 'nA', label: '', content: await C.encryptField('<p>bản cất</p>', await keyOf(P1)) }); srv.late = true; await err(w.secure.changePassphrase('F', P1, P2, P2)); const tail = srv.apply
  check('Y4.5 máy chủ chưa nhận: bản cất còn khóa cũ', (await box(w, P1)).join() === '<p>bản cất</p>'); await tail(); w = await open()
  check('Y4.6 … nhận muộn: bản cất đổi khóa theo', (await box(w, P2)).join() === '<p>bản cất</p>', await box(w, P2))
  w = await reset({ signedIn: null }); await w.conflict.stashConflictBackup('note_body', { id: 'bA', note_id: 'nA', label: '', content: '<p>bản cất</p>' }); await w.secure.enableSecureFolder('F', P1, P1)
  check('Y4.7 chưa đăng nhập: cũng vậy', !/bản cất/.test(JSON.stringify(local.m.get('bbqone_conflict_backups'))))
})

await section('Y3 — bị báo lỗi mà máy chủ đã nhận, người dùng viết tiếp', async () => {
  for (const close of [false, true]) {
    let w = await fresh(true); srv.fail = () => NET; await w.notes.createNote('F', 'Mới', () => false, { note: 'x', body: 'y' }); await w.notes.updateBody('y', { content: '<p>gõ trước</p>' }); srv.fail = null
    srv.late = true; const e = await err(w.secure.changePassphrase('F', P1, P2, P2)); const tail = srv.apply
    await w.notes.updateBody('y', { content: '<p>gõ trước, gõ sau</p>' }, '<p>gõ trước</p>'); const log = srv.log.length
    await w.notes.updateBody('bA', { content: '<p>gốc A gõ sau</p>' }, '<p>gốc A</p>'); await w.notes.updateNote('nB', { title: 'Tên B gõ sau' }, 'Tên B')
    check(`Y3.1 chưa ngã ngũ (${close ? 'rồi đóng popup' : 'vẫn mở'}): chữ gõ tiếp nằm trên máy, chưa gửi`, e !== null && !srv.log.slice(log).some((x) => /rpc bbq_update/.test(x)), srv.log.slice(log))
    await tail(); if (close) w = await open(); else { await push(w); await w.folders.loadAll(); await wait(20); await w.notes.loadAll() }
    await w.secure.unlockFolder('F', P2); await w.restore('yes'); await push(w)
    check('Y3.2 … máy chủ hóa ra đã nhận: đủ chữ gõ sau, đúng khóa mới, không báo xung đột', (await there('y', P2)) === '<p>gõ trước, gõ sau</p>' && (await there('bA', P2)) === '<p>gốc A gõ sau</p>' && body(w, 'bA') === '<p>gốc A gõ sau</p>' && w.notes.notes.find((n) => n.id === 'nB').title === 'Tên B gõ sau' && (await box(w)).length === 0, [await there('y', P2), await there('bA', P2), body(w, 'bA'), await box(w, P2)])
  }
  const w = await fresh(true); srv.late = true; await err(w.secure.changePassphrase('F', P1, P2, P2)); await w.notes.updateBody('bA', { content: '<p>gốc A gõ sau</p>' }, '<p>gốc A</p>')
  const now = Date.now; Date.now = () => now() + 10 * 60_000; await push(w); await w.notes.updateBody('bB', { content: '<p>gốc B gõ sau</p>' }, '<p>gốc B</p>'); Date.now = now
  check('Y3.3 máy chủ không hề nhận: một lúc sau gửi bằng khóa cũ như thường', (await there('bA', P1)) === '<p>gốc A gõ sau</p>' && (await there('bB', P1)) === '<p>gốc B gõ sau</p>', [await there('bA', P1), await there('bB', P1)])
})

await section('Y5 — chuyển ghi chú lúc mất mạng, máy khác bảo mật thư mục cũ của nó', async () => {
  let w = await fresh(); srv.folders.push({ ...F(), id: 'G', name: 'Khác' }); await w.folders.loadAll()
  srv.fail = () => NET; await w.notes.updateBody('bA', { content: '<p>gốc A sửa</p>' }); await w.notes.moveNoteToFolder('nA', 'G'); srv.fail = null
  await elsewhere((x) => x.secure.enableSecureFolder('F', P1, P1)); await push(w); w = await open(); const left = [...local.m.get('notes_cache'), ...local.m.get('note_bodies_cache')].filter((r) => /A$/.test(r.id) && (!r.synced_at || new Date(r.updated_at) > new Date(r.synced_at)))
  check('Y5.1 không nằm "chưa gửi" mãi; chữ vào hộp xung đột', left.length === 0 && (await box(w)).includes('<p>gốc A sửa</p>'), [left.map((r) => r.id), await box(w)])
  check('Y5.2 máy chủ vẫn toàn bản mã', [...srv.notes.map((n) => n.title), ...srv.note_bodies.map((b) => b.content)].every((t) => /^retronote/.test(t)))
})

await section('Y7 — đăng xuất lúc sự kiện lịch đang được gửi', async () => {
  const w = await reset(); await known(w); let release; const hold = new Promise((r) => { release = r }); srv.during = async (op) => { if (/insert calendar/.test(op)) await hold }
  const making = w.calendar.createEvent({ event_date: '2026-12-30', title: 'Họp' }); await wait(5); let done = false; const waited = w.calendar.flush(5000).then(() => { done = true }); await wait(20)
  check('Y7.1 còn đang gửi thì chờ', !done); release(); await Promise.all([making, waited]); srv.during = null
  check('Y7.2 gửi xong thì kho chờ gửi trống, không còn gì để hiện sau khi đăng xuất', done && !(local.m.get('bbqone_local_calendar_events') ?? []).length && srv.calendar_events.length === 1)
  srv.during = () => new Promise(() => {}); void w.calendar.createEvent({ event_date: '2026-12-30', title: 'Treo' }); await wait(5); const t = Date.now(); await w.calendar.flush(80); srv.during = null
  check('Y7.3 máy chủ treo: không chờ mãi', Date.now() - t < 1000)
})

console.log(result.bad ? `\n❌ ${result.bad} lỗi` : '\n✅ PASS — mọi case đạt. QC6 đúng spec.')
process.exit(result.bad ? 1 : 0)
