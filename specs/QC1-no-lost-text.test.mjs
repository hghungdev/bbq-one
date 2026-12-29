/**
 * QC1 — chữ đã gõ không mất, bản mã hóa khôi phục đọc được, tài khoản khác không thấy (specs/QC1-no-lost-text.spec.md).
 * Chạy: node specs/QC1-no-lost-text.test.mjs — chạy CODE THẬT của các store + dịch vụ với chrome.storage và máy chủ giả trong RAM.
 */
import { NET, T, body, check, folder, kept, local, locks, openWindow, read, reset, result, section, session, srv, stamp, ts, wait } from './notes-lib.mjs'

const C = openWindow().crypto
const key = (pw) => C.deriveKeyFromPassword(pw, new Uint8Array(16), 1000)

await section('C1 — bản mã hóa sau khi khôi phục từ file', async () => {
  const K = await key('đúng'), env = await C.encryptField('<p>két sắt</p>', K)
  const { isCiphertext } = openWindow().load('src/utils/backupFile.ts')
  check('C1.1 bản mã THẬT được nhận ra → không bọc <p>; chuỗi giả có thẻ thì vẫn lọc', isCiphertext(env) && !isCiphertext('retronote:1:aXY=:<img src=x>') && !isCiphertext('retronote:1:aXY='))
  const wrapped = `<p>${env}</p>`, twice = await C.encryptField(wrapped, K)
  check('C1.2 đã lỡ khôi phục bằng bản cũ: gỡ <p>, kể cả khi bị mã hóa chồng một lần', (await C.openSealedText(wrapped, K)) === '<p>két sắt</p>' && (await C.openSealedText(twice, K)) === '<p>két sắt</p>')
  check('C1.3 không phải khóa này thì giữ nguyên, không ném', (await C.openSealedText(wrapped, await key('sai'))) === wrapped && (await C.openSealedText('<p>chữ thường</p>', K)) === '<p>chữ thường</p>')
  const w = await reset({ secure: { is_secure: true, secure_salt: btoa('0123456789abcdef'), pbkdf2_iterations: 1000 } })
  const FK = await C.deriveKeyFromPassword('mk', new TextEncoder().encode('0123456789abcdef'), 1000)
  srv.folders[0].secure_verifier_enc = await C.encryptField(C.SECURE_VERIFIER_PLAINTEXT, FK)
  for (const n of srv.notes) n.title = await C.encryptField(n.title, FK)
  for (const b of srv.note_bodies) { b.label = await C.encryptField('', FK); b.content = `<p>${await C.encryptField(b.content, FK)}</p>` }
  await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', 'mk')
  check('C1.4 mở khóa thư mục đã khôi phục bằng bản cũ → đọc được; đĩa không có bản rõ', body(w, 'bA') === '<p>gốc A</p>' && !/gốc A/.test(JSON.stringify([...local.m])), body(w, 'bA'))
})

await section('Q4 — máy chủ lỗi / treo = mất mạng', async () => {
  const src = read('src/services/supabase.ts'), a = src.indexOf('const LOGOUT_MS'), m = {}
  let reply
  new Function('exports', 'fetch', ts.transpileModule(src.slice(a, src.indexOf('export const supabase')), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText.replace('12_000', '30').replace('WRITE_MS = 12000', 'WRITE_MS = 30'))(m, (u, i) => reply(u, i))
  const { isNetworkError } = openWindow().load('src/utils/networkErrors.ts')
  const fails = async (method, r) => { reply = r; try { return (await m.fetchWithLimits('https://x/rest/v1/notes', { method })).status } catch (e) { return `${e.name}/${isNetworkError(e)}` } }
  const hang = (_, i) => new Promise((_ok, no) => i.signal.addEventListener('abort', () => no(i.signal.reason)))
  check('Q4.1 500 → lỗi mạng; 400 → giữ nguyên; đọc bị 503 → để thư viện tự thử lại', (await fails('POST', async () => ({ status: 500 }))) === 'AbortError/true' && (await fails('POST', async () => ({ status: 400 }))) === 400 && (await fails('GET', async () => ({ status: 503 }))) === 503)
  check('Q4.2 không trả lời → tự dừng, tính là lỗi mạng', (await fails('POST', hang)) === 'AbortError/true')
  check('Q4.3 lỗi mạng của postgrest-js là object thường → vẫn nhận ra', isNetworkError(NET) && !isNetworkError({ message: 'violates check', code: '23514' }))
  const w = await reset()
  srv.fail = (op) => /rpc|insert/.test(op) && NET
  await w.notes.updateBody('bA', { content: '<p>gốc A chữ-A</p>' }); await w.notes.updateBody('bB', { content: '<p>gốc B chữ-B</p>' })
  const again = openWindow(); again.signIn('A'); srv.fail = null; await again.folders.loadAll(); await again.notes.loadAll()
  check('Q4.4 sửa hai ghi chú rồi đóng: mở lại còn cả hai', body(again, 'bA') === '<p>gốc A chữ-A</p>' && body(again, 'bB') === '<p>gốc B chữ-B</p>', [body(again, 'bA'), body(again, 'bB')])
  srv.fail = (op) => /rpc/.test(op) && { code: 'PGRST301', message: 'JWT expired' }
  await again.notes.updateBody('bA', { content: '<p>hết phiên</p>' })
  check('Q4.5 phiên hết hạn lúc lưu: giữ trên máy, không báo mất', JSON.stringify(local.m.get('note_bodies_cache')).includes('hết phiên'))
})

await section('Q1, N8 — ghi chú mới', async () => {
  let w = await reset()
  const ids = { note: 'nM', body: 'bM' }
  srv.fail = (op) => op === 'insert note_bodies' && NET
  await w.notes.createNote('F', 'Mua sữa', () => true, ids)
  srv.fail = null
  check('Q1.1 máy chủ nhận ghi chú mà nội dung hỏng: kho máy giữ đúng hai id đó để ghi tiếp (không gỡ, không đẻ bản trùng)', srv.notes.filter((n) => n.title === 'Mua sữa').length === 1 && local.m.get('bbqone_local_notes')?.[0].id === 'nM' && local.m.get('bbqone_local_note_bodies')?.[0].id === 'bM')
  srv.log = []
  await w.notes.updateBody('bM', { content: '<p>hai hộp</p>' })
  check('Q1.2 gõ tiếp vào ghi chú chưa lên máy chủ: giữ trên máy, không gọi cập nhật thẳng', body(w, 'bM') === '<p>hai hộp</p>' && !srv.log.some((x) => /note_bodies/.test(x)), srv.log)
  w = await reset()
  srv.notes.push({ id: 'nG', user_id: 'A', folder_id: 'F', title: 'Gamma', tags: [], created_at: T, updated_at: T })
  await w.notes.createNote('F', 'Gamma', () => true, { note: 'nG', body: 'bG' })
  const f1 = w.load('src/services/folders.service.ts').foldersService, before = srv.folders.length
  await f1.create('Mới', 1, 'fM'); await f1.create('Mới', 1, 'fM')
  check('N8b thư mục, sự kiện: gửi lại cũng chỉ một bản', srv.folders.length === before + 1 && /createRow<CalendarEvent>/.test(read('src/services/calendarEvents.service.ts')) && ['return { ...input, id: crypto.randomUUID()', 'await localCalendarEventsService.createMany(list)', 'await calendarEventsService.create(fields, true)'].every((x) => read('src/stores/calendarEvents.ts').includes(x)))
  check('N8 mất phản hồi, Chrome gửi lại → máy chủ báo trùng id của mình: nhận lại hàng đó', srv.notes.filter((n) => n.title === 'Gamma').length === 1 && srv.note_bodies.some((b) => b.id === 'bG') && w.notes.notes.some((n) => n.id === 'nG'))
  srv.folders = []
  const refused = await w.notes.createNote('F', 'Thư mục đã xóa', () => true).then(() => '', (e) => e.code)
  check('Q1.3b thư mục đã bị xóa ở máy khác → báo lỗi, không âm thầm giữ một ghi chú không bao giờ gửi được', refused === '23503' && !local.m.get('bbqone_local_notes')?.some((n) => n.title === 'Thư mục đã xóa'), refused)
  local.m.set('bbqone_local_folders', [folder({ __synced: false })])
  await w.notes.createNote('F', 'Thư mục chưa lên', () => true, { note: 'nP', body: 'bP' })
  check('Q1.3 thư mục còn chờ đẩy → ghi chú cũng tạo trên máy, không báo lỗi', local.m.get('bbqone_local_notes')?.some((n) => n.id === 'nP'))
})

await section('Q1 — nháp khi popup đóng sớm', async () => {
  const w = await reset()
  const D = w.drafts, at = (s) => new Date(Date.UTC(2027, 0, 1, 0, 0, s)).toISOString()
  await D.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', content: '<p>gốc A thêm</p>', at: at(1), baselineUpdatedAt: T })
  await D.saveNoteDraft({ kind: 'title', noteId: 'nB', title: 'Tên B mới', base: 'Tên B', at: at(2) })
  await D.saveNoteDraft({ kind: 'new', noteId: 'nM', bodyId: 'bM', folderId: 'F', title: 'Mua sữa cho bé', content: '<p>hai hộp</p>', at: at(3) })
  check('Q1.4 mỗi thứ một nháp, "ghi chú mới" xử lý trước', (await D.readNoteDrafts()).map((d) => d.kind).join() === 'new,body,title')
  check('Q1.5 chữ khung soạn này còn đang giữ thì không áp', (await D.readNoteDrafts((d) => d.kind === 'body')).map((d) => d.kind).join() === 'new,title')
  let v = openWindow(); v.signIn('A'); await v.folders.loadAll(); await v.notes.loadAll()
  check('Q1.6 cửa sổ gõ còn mở → cửa sổ khác không đụng vào nháp', (await v.drafts.readNoteDrafts()).length === 0)
  locks.clear() // popup đóng
  await v.restore('no')
  check('Q1.7 mở lại, chưa tải xong: nội dung và tên áp ngay, ghi chú mới còn chờ', body(v, 'bA') === '<p>gốc A thêm</p>' && v.notes.notes.find((n) => n.id === 'nB').title === 'Tên B mới' && !v.notes.notes.some((n) => n.id === 'nM'))
  await v.restore('yes'); await v.restore('yes'); await v.sync.syncFromCache()
  check('Q1.8 tải xong: tạo ghi chú mới đủ tên + nội dung, đúng một bản; hết nháp', srv.notes.filter((n) => n.title === 'Mua sữa cho bé').length === 1 && srv.note_bodies.find((b) => b.id === 'bM')?.content === '<p>hai hộp</p>' && [...session.m.keys()].length === 0, [srv.notes.map((n) => n.title), [...session.m.keys()]])
  // máy chủ kịp nhận tên gõ dở trước khi popup chết
  v = await reset()
  srv.notes.push({ id: 'nM', user_id: 'A', folder_id: 'F', title: 'Mua s', tags: [], created_at: T, updated_at: stamp() })
  await v.drafts.saveNoteDraft({ kind: 'new', noteId: 'nM', bodyId: 'bM', folderId: 'F', title: 'Mua sữa', content: '<p>hai hộp</p>', at: at(4) })
  locks.clear(); await v.notes.loadAll(); await v.restore('yes'); await v.sync.syncFromCache()
  check('Q1.9 máy chủ có tên cụt: điền nốt tên + nội dung, không thêm ghi chú', srv.notes.filter((n) => /^Mua/.test(n.title)).map((n) => n.title).join() === 'Mua sữa' && srv.note_bodies.find((b) => b.id === 'bM')?.content === '<p>hai hộp</p>')
  // thứ tự ghi / xóa
  v = await reset()
  const slow = v.drafts.saveNoteDraft(async () => { await wait(30); return { kind: 'body', noteId: 'nA', bodyId: 'bA', content: 'x', at: at(5) } })
  await Promise.all([slow, v.drafts.clearNoteDraft({ kind: 'body', noteId: '', bodyId: 'bA' })])
  check('Q1.10 lưu xong rồi thì nháp còn mã hóa dở không được ghi lại', session.m.size === 0)
  // máy chủ có bản mới hơn
  v = await reset()
  await v.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', content: '<p>bản nháp cũ</p>', at: '2026-11-01T00:00:00.000Z', baselineUpdatedAt: 'khác' })
  locks.clear(); await v.restore('yes')
  check('Q1.11 nháp cũ hơn bản đang có: không đè, cất vào "Xung đột đồng bộ"', body(v, 'bA') === '<p>gốc A</p>' && (await kept(v)).join() === 'mine:<p>bản nháp cũ</p>', await kept(v))
  // của ai người nấy
  v = await reset()
  await v.drafts.saveNoteDraft({ kind: 'new', noteId: 'nM', bodyId: 'bM', folderId: 'F', title: 'Của A', content: '', at: at(6) })
  locks.clear(); v.signIn('B'); await v.restore('yes')
  check('Q1.12 người B đăng nhập: nháp của A không được áp, vẫn nằm chờ A', !srv.notes.some((n) => n.title === 'Của A') && session.m.size === 1)
})

await section('Q1 — thư mục bảo mật: nháp là bản mã', async () => {
  const w = await reset({ secure: { is_secure: true, secure_salt: btoa('0123456789abcdef'), pbkdf2_iterations: 1000 } })
  check('Q1.13 đang khóa → không có cách ghi nháp', w.notes.sealerFor('F') === null)
  const FK = await C.deriveKeyFromPassword('mk', new TextEncoder().encode('0123456789abcdef'), 1000)
  srv.folders[0].secure_verifier_enc = await C.encryptField(C.SECURE_VERIFIER_PLAINTEXT, FK)
  for (const n of srv.notes) n.title = await C.encryptField(n.title, FK)
  for (const b of srv.note_bodies) { b.label = await C.encryptField('', FK); b.content = await C.encryptField(b.content, FK) }
  await w.folders.loadAll(); await w.notes.loadAll(); await w.secure.unlockFolder('F', 'mk')
  const seal = w.notes.sealerFor('F')
  await w.drafts.saveNoteDraft({ kind: 'body', noteId: 'nA', bodyId: 'bA', folderId: 'F', content: await seal('<p>bí mật mới</p>'), at: new Date(Date.UTC(2027, 0, 1)).toISOString(), baselineUpdatedAt: w.notes.bodies.find((b) => b.id === 'bA').updated_at })
  check('Q1.14 nháp không có chữ đọc được', !/bí mật mới/.test(JSON.stringify([...session.m])))
  locks.clear()
  const v = openWindow(); v.signIn('A'); await v.folders.loadAll(); await v.notes.loadAll(); await v.restore('yes')
  const before = session.m.size
  await v.secure.unlockFolder('F', 'mk'); await v.restore('yes')
  check('Q1.15 còn khóa thì chờ; mở khóa xong thì áp, máy chủ chỉ nhận bản mã', before === 1 && session.m.size === 0 && body(v, 'bA') === '<p>bí mật mới</p>' && !/bí mật mới/.test(JSON.stringify([srv.note_bodies, ...local.m])), body(v, 'bA'))
})

await section('Q3 — hai nơi sửa cùng ghi chú', async () => {
  let w = await reset()
  const other = (c) => { const b = srv.note_bodies.find((x) => x.id === 'bA'); b.content = c; b.updated_at = stamp() }
  other('<p>gốc A máy-1</p>')
  await w.notes.updateBody('bA', { content: '<p>gốc A máy-2</p>' }, '<p>gốc A</p>')
  check('Q3.1 máy khác đã lưu bản khác: bản đó được cất trước khi ghi đè', srv.note_bodies.find((b) => b.id === 'bA').content === '<p>gốc A máy-2</p>' && (await kept(w)).join() === 'theirs:<p>gốc A máy-1</p>', await kept(w))
  w = await reset(); other('<p>gốc A m</p>')
  await w.notes.updateBody('bA', { content: '<p>gốc A một hai</p>' }, '<p>gốc A</p>')
  check('Q3.2 bản mới chứa trọn bản cũ (chính mình lưu dở) → không cất, không làm phiền', (await kept(w)).length === 0, await kept(w))
  w = await reset({ signedIn: null })
  const v = openWindow(); v.signIn(null); await v.folders.loadAll(); await v.notes.loadAll()
  await w.notes.updateBody('bA', { content: '<p>gốc A cửa sổ 1</p>' }, '<p>gốc A</p>')
  await v.notes.updateBody('bA', { content: '<p>gốc A cửa sổ 2</p>' }, '<p>gốc A</p>')
  check('Q3.3 chưa đăng nhập, hai cửa sổ: bản bị đè cũng được cất', (await kept(v)).join() === 'theirs:<p>gốc A cửa sổ 1</p>', await kept(v))
  await wait(5); await w.notes.updateBody('bB', { content: '<p>gốc B mới</p>' })
  v.notes.setEditorFlush(async () => {}, () => false)
  await v.notes.adoptFromDisk({ notes: local.m.get('notes_cache'), bodies: local.m.get('note_bodies_cache') })
  check('Q3.4 cửa sổ khác vừa lưu → cửa sổ này nhận ngay', body(v, 'bB') === '<p>gốc B mới</p>', body(v, 'bB'))
  await wait(5); await w.notes.updateBody('bB', { content: '<p>gốc B mới nữa</p>' })
  v.notes.setEditorFlush(async () => {}, (d) => d?.bodyId === 'bB')
  await v.notes.adoptFromDisk({ notes: local.m.get('notes_cache'), bodies: local.m.get('note_bodies_cache') })
  check('Q3.5 đang gõ dở ghi chú đó → không đụng', body(v, 'bB') === '<p>gốc B mới</p>')
})

await section('N4, N11 — tài khoản khác, từ khóa tìm', async () => {
  const w = await reset()
  srv.fail = (op) => /rpc/.test(op) && NET
  await w.notes.updateBody('bA', { content: '<p>của A chưa gửi</p>' })
  srv.fail = null
  await w.load('src/services/localFirst/dataOwner.service.ts').ensureLocalDataOwnership('B')
  const seen = async (id) => (await w.conflict.listConflictBackups(id)).map((e) => e.row.content).join()
  check('N4.1 đổi tài khoản: bản chưa gửi của A được cất cho A, B và người chưa đăng nhập không thấy', (await seen('A')) === '<p>của A chưa gửi</p>' && (await seen('B')) === '' && (await seen('')) === '', [await seen('A'), await seen('B')])
  check('N4.2 cache của A đã dọn', !local.m.has('note_bodies_cache'))
  const v = await reset()
  await v.notes.runSearch('gốc'); const plain = srv.log.some((x) => /search/.test(x))
  srv.log = []; v.account.isEnabled = () => true; await v.notes.runSearch('gốc').catch(() => {})
  check('N11 tìm: tài khoản thường hỏi thêm máy chủ', plain)
  check('N11b mã nguồn: tài khoản bật mã hóa dừng trước khi gọi máy chủ', /useAccountCryptoStore\(\)\.isEnabled\(\)\) \{\s*searchLoading\.value = false\s*return/.test(read('src/stores/notes.ts')))
})

console.log('\nGiao diện')
const ed = read('src/components/notes/NoteEditor.vue'), app = read('src/pages/App.vue')
check('Q2 mở ghi chú không làm sạch, không tự lưu; khi dán thì xét thuộc tính thật', !/noteHtmlNeedsPlainSanitize|sanitizeHtmlToNoteContent/.test(ed) && /querySelector\('\[style\], font, style/.test(read('src/utils/pastePlainText.ts')))
check('Q1.16 cửa sổ ẩn → ghi nháp TRƯỚC rồi mới gửi', /async function flushSave\(\): Promise<void> \{\s*writeDrafts\(\)/.test(ed))
check('Q4.6 đăng xuất còn chữ chưa lưu được → hỏi trước', /!notes\.editorHoldsDraft\(\) && \(await readNoteDrafts\(undefined, true\)\)\.length === 0\) return signOutNow\(\)[\s\S]{0,260}signOutLosesText\.value = true/.test(app))
check('N3, N9 không có yêu cầu nào không giới hạn', /global: \{ fetch: fetchWithLimits \}/.test(read('src/services/supabase.ts')))
check('SQL mẫu không còn mật khẩu viết sẵn', !/v_password|INSERT INTO auth\.users/.test(read('supabase/bbqone_setup.sql')))
console.log(result.bad ? `\n❌ ${result.bad} lỗi` : '\n✅ PASS — mọi case đạt. QC1 đúng spec.')
process.exit(result.bad ? 1 : 0)
