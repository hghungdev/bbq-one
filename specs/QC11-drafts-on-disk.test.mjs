/**
 * QC11 — tắt hẳn Chrome khi chữ mới chỉ nằm trong nháp (specs/QC11-drafts-on-disk.spec.md).
 * Chạy: node specs/QC11-drafts-on-disk.test.mjs — code thật của các store + dịch vụ, chrome.storage và máy chủ giả trong RAM (notes-lib.mjs).
 */
import { check, local, locks, openWindow, read, reset, result, section, session, srv, wait } from './notes-lib.mjs'

const DISK = 'bbqone_held_drafts', OWNER = 'bbqone_data_owner_user_id', T2 = () => new Date().toISOString()
const owners = (w) => { w.notes.clearSearch(); return w.load('src/composables/settleDataOwner.ts') }, disk = () => Object.values(local.m.get(DISK) ?? {}), text = (x) => JSON.stringify(x), server = () => text([srv.notes, srv.note_bodies])
const NEW = { kind: 'new', noteId: 'nN', bodyId: 'bN', folderId: 'F', title: 'QUIT-tên', content: '<p>QUIT-thân</p>' }, BODY = { kind: 'body', noteId: 'nA', bodyId: 'bA', folderId: 'F', content: '<p>gốc A QUIT-cũ</p>' }
const keep = (w, d, held) => w.drafts.saveNoteDraft({ ...d, at: T2(), ...(d.kind === 'body' ? { baselineUpdatedAt: w.notes.bodies.find((b) => b.id === d.bodyId)?.updated_at } : {}) }, held)
/** A đang dùng, trạng thái mã hóa đã biết. */
const aIn = async () => { const w = await reset(); await w.load('src/utils/accountSession.ts').writeAccountStatus('A', null); await owners(w).settleDataOwner('A'); w.drafts.setDraftAccount('A'); return w }
/** Tắt hẳn Chrome rồi mở lại: chrome.storage.session trống, không cửa sổ nào còn sống, không còn phiên. */
const quit = async () => { session.m.clear(); locks.clear(); srv.user = null; srv.fail = null; const w = openWindow(); w.auth.session = w.auth.user = null; await w.auth.init(); await owners(w).leaveAccount(); w.drafts.setDraftAccount(''); await Promise.all([w.folders.loadAll(true), w.notes.loadAll(true)]); return w }
const signIn = async (w, id) => { const last = local.m.get(OWNER); w.signIn(id); if (last) local.m.set(OWNER, last); else local.m.delete(OWNER); await w.load('src/utils/accountSession.ts').writeAccountStatus(id, null); await owners(w).settleDataOwner(id); await Promise.all([w.folders.loadAll(), w.notes.loadAll()]); return w.restore('yes') }
const ram = (w) => text([w.notes.notes, w.notes.bodies]), other = () => { const mine = [srv.folders, srv.notes, srv.note_bodies]; srv.folders = []; srv.notes = []; srv.note_bodies = []; return () => { [srv.folders, srv.notes, srv.note_bodies] = mine } }

await section('Q1 — tắt hẳn Chrome khi chữ chưa lưu xong (11B)', async () => {
  let w = await aIn(); await keep(w, NEW); await keep(w, BODY); w = await quit(); check('Q1.1 mở lại, chưa đăng nhập: không thấy chữ của A, nháp còn chờ', !(await w.restore('yes')) && !/QUIT/.test(ram(w)) && disk().length === 2, disk().length)
  const back = other(); await signIn(w, 'B'); check('Q1.2 B vào: không thấy, không gửi, nháp của A còn nguyên', !/QUIT/.test(ram(w) + server()) && disk().length === 2); srv.user = null; w = await quit(); back()
  await signIn(w, 'A'); check('Q1.3 A vào: ghi chú đang tạo và chữ gõ thêm đều về, mỗi thứ một bản', ['QUIT-tên', 'QUIT-thân', 'QUIT-cũ'].every((x) => ram(w).split(x).length === 2), ram(w).match(/QUIT-[^"<]*/g)); await wait(20); check('Q1.4 áp xong thì trên đĩa hết nháp', disk().length === 0, disk())
  w = await aIn(); await keep(w, BODY); await w.drafts.clearNoteDraft({ kind: 'body', noteId: '', bodyId: 'bA' }); check('Q1.5 lưu xong: bản trên đĩa cũng gỡ', disk().length === 0)
  w = await aIn(); await keep(w, BODY); w = await quit(); Object.assign(srv.note_bodies[0], { content: '<p>máy khác viết</p>', updated_at: '2027-01-05T00:00:00.000Z' }); await signIn(w, 'A'); check('Q1.6 trong lúc đó máy khác đã sửa: giữ bản máy khác, chữ của mình vào "Xung đột đồng bộ"', /máy khác viết/.test(ram(w)) && /QUIT-cũ/.test(text(await w.conflict.listConflictBackups('A'))))
  await reset({ signedIn: null }); w = openWindow(); w.auth.session = w.auth.user = null; await w.auth.init(); await owners(w).leaveAccount(); w.drafts.setDraftAccount(''); await Promise.all([w.folders.loadAll(true), w.notes.loadAll(true)]); await keep(w, BODY); w = await quit(); await w.restore('yes'); check('Q1.7 chưa đăng nhập, tắt Chrome: mở lại là có', /QUIT-cũ/.test(ram(w)))
})

await section('Q2 — đăng xuất, khôi phục từ file', async () => {
  let w = await aIn(); await keep(w, NEW); local.m.set(DISK, { ...local.m.get(DISK), 'bbqone_note_editor_draft:body:x:o': { ...BODY, at: T2(), owner: 'o', account: 'B' } }); check('Q2.1 còn nháp thì đăng xuất vẫn hỏi', (await w.drafts.readNoteDrafts(undefined, true)).length === 1)
  owners(w); await w.auth.logout(); check('Q2.2 chọn đăng xuất: nháp của mình hết cả trên đĩa, nháp của người khác còn', disk().length === 1 && disk()[0].account === 'B' && !/QUIT-tên/.test(text([...session.m])), disk().map((d) => d.account))
  w = await aIn(); const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']), sealed = await w.load('src/utils/secureCrypto.ts').encryptField('<p>chờ mở khóa</p>', key); await keep(w, { ...BODY, content: sealed }, true); await keep(w, NEW); check('Q2.5 chữ chờ mở khóa thư mục không làm app hỏi (đăng xuất không làm mất nó)', (await w.drafts.readNoteDrafts(undefined, true)).length === 1); owners(w); await w.auth.logout(); check('Q2.6 đăng xuất: chữ chờ mở khóa ở lại, dạng bản mã; nháp thường thì gỡ', disk().length === 1 && disk()[0].content === sealed, disk().map((d) => d.kind))
  await reset({ signedIn: null }); w = openWindow(); w.drafts.setDraftAccount(''); await keep(w, BODY); owners(w); await w.auth.logout(); check('Q2.3 bỏ dở ở bước nhập mã: nháp của lúc chưa đăng nhập còn', disk().length === 1)
  w = await aIn(); await keep(w, BODY); local.m.set(DISK, { ...local.m.get(DISK), k: { ...BODY, at: T2(), owner: 'o', account: 'B' } }); await w.drafts.clearAllNoteDrafts(); check('Q2.4 thay toàn bộ dữ liệu từ file: chỉ nháp của mình bị bỏ', disk().length === 1 && disk()[0].account === 'B')
})

await section('Q3 — không đưa thêm chữ đọc được xuống đĩa', async () => {
  let w = await aIn(); w.account.fetched = false; await keep(w, { ...BODY, ramOnly: !w.notes.plainMayStay() }); check('Q3.1 chưa biết tài khoản có mã hóa không: chỉ ở bộ nhớ phiên', !/QUIT/.test(text([...local.m])) && /QUIT/.test(text([...session.m])))
  w = await aIn(); w.auth.session = w.auth.user = null; w.account.clearStatus(); check('Q3.2 vừa hết phiên, đã quên trạng thái mã hóa mà kho chưa cất: chưa được ghi chữ đọc được', w.notes.plainMayStay() === false); await owners(w).leaveAccount(); check('Q3.3 … cất xong là của lúc chưa đăng nhập: được', w.notes.plainMayStay() === true)
  check('Q3.4 khung soạn và store đều hỏi trước khi ghi', /ramOnly: !notesStore\.plainMayStay\(\)/.test(read('src/components/notes/NoteEditor.vue')) && /ramOnly: !plainMayStay\(\)/.test(read('src/stores/notes.ts')))
  w = await aIn(); await keep(w, BODY); await keep(w, { ...BODY, content: '<p>gốc A QUIT-cũ thêm</p>', ramOnly: true }); check('Q3.5 bản trước đã xuống đĩa đúng luật thì không bị gỡ', /QUIT-cũ/.test(text(disk())) && !/thêm/.test(text(disk())))
})

await section('Q4 — đĩa trục trặc, đổi khóa thư mục', async () => {
  let w = await aIn(); const real = local.set; local.set = async (o) => { if (DISK in o) throw new Error('QUOTA_BYTES'); return real(o) }; await keep(w, BODY); local.set = real; check('Q4.1 đĩa đầy: nháp trong phiên vẫn ghi được', /QUIT-cũ/.test(text([...session.m])))
  w = await aIn(); await keep(w, BODY); await w.drafts.resealDrafts('F', async (d) => ({ ...d, content: 'BẢN-MÃ' })); check('Q4.2 thư mục vừa bảo mật: nháp trên đĩa cũng đổi sang bản mã', disk()[0].content === 'BẢN-MÃ' && !/QUIT/.test(text([...session.m, ...local.m])), disk()[0]?.content)
  w = await aIn(); await keep(w, BODY); const [k] = Object.keys(local.m.get(DISK)); await w.drafts.resealDrafts('F', async (d) => { const newer = { ...d, at: new Date(Date.now() + 5000).toISOString(), content: 'MỚI-HƠN' }; local.m.set(DISK, { [k]: newer }); session.m.set(k, newer); return { ...d, content: 'BẢN-MÃ-CŨ' } }); check('Q4.3 cửa sổ kia vừa ghi bản mới hơn: không bị bản cũ đè, ở cả hai nơi', disk()[0].content === 'MỚI-HƠN' && session.m.get(k).content === 'MỚI-HƠN', disk()[0].content)
})

await section('H5 — hộp thoại, form, ô tìm khi người dùng đổi (11A)', async () => {
  const { createRequire } = await import('node:module'), { nextTick } = createRequire(import.meta.url)('vue'), w = await reset({ signedIn: null }); let n = 0; w.load('src/composables/onAccountLeft.ts').onAccountLeft(() => n++); const A = { user: { id: 'A' } }, step = async (session, user, pending = false) => { const before = n; w.auth.session = session; w.auth.user = user; w.auth.mfaPending = pending; await nextTick(); return n - before }
  const log = [await step(A, { id: 'A' }, true), await step(null, null), await step(A, { id: 'A' }), await step({ user: { id: 'A' } }, { id: 'A' }), await step({ user: { id: 'B' } }, { id: 'B' }), await step(null, null), await step({ __offlineHydrated: true }, null), await step(A, { id: 'A' }), await step(null, null)]
  check('H5.1 gọi khi: đổi thẳng A → B, đăng xuất; không gọi khi: bước nhập mã, bỏ dở, đăng nhập, làm mới phiên, vừa đọc được tên', log.join('') === '000011001', log.join(''))
  const page = read('src/pages/App.vue'), root = read('src/App.vue'); check('H5.2 đổi người thì các tab, danh sách dựng lại; khung soạn thì không', ['`folders-${screens}`', '`list-${screens}`'].every((k) => page.includes(`:key="${k}"`)) && ['BookmarkTab', 'CalendarTab', 'AesTool'].every((c) => page.includes(`<${c} :key="screens"`)) && /<NoteEditor ref="noteEditorRef" \/>/.test(page))
  check('H5.3 mọi hộp ở trang chính và ở gốc đều đóng', ['showConflictBackups', 'showSettings', 'showOverdueReminder', 'signOutLosesText', 'formerFolderId', 'renamingFolderId', 'renamingNoteId'].every((v) => new RegExp(`onAccountLeft\\(\\(\\) => \\{[\\s\\S]{0,900}${v}\\.value = `).test(page)) && /conflictReport\.value = calendarOverflowReport\.value = syncResult\.value = null/.test(root) && /if \(mine !== screens\.value\) return/.test(page) && (root.match(/if \(turn !== turns\) return/g) ?? []).length === 2)
})

await section('H6 — xác thực hai bước vừa bật ở máy khác (11A)', async () => {
  const listen = (w) => { const { supabase } = w.load('src/services/supabase.ts'); let tell = null; supabase.auth.onAuthStateChange = (fn) => { tell = fn; return { data: { subscription: { unsubscribe() {} } } } }; return (event, s) => tell(event, s) }
  const elsewhere = () => { srv.totp = true; srv.hide = true }, dirty = async (w) => { srv.fail = () => ({ message: 'TypeError: Failed to fetch' }); await w.notes.updateBody('bB', { content: '<p>gốc B CHỜ-sửa</p>' }, '<p>gốc B</p>').catch(() => {}); srv.fail = null }
  let w = await aIn(); await dirty(w); await keep(w, BODY); elsewhere(); locks.clear(); w = openWindow(); const tell = listen(w), old = { access_token: 'x', user: { id: 'A' } }; w.load('src/services/supabase.ts').supabase.auth.getSession = async () => ({ data: { session: old }, error: null }); await w.auth.init()
  check('H6.1 mở lại app: hỏi mã', w.auth.mfaPending && !w.auth.isAuthenticated); tell('INITIAL_SESSION', old); check('H6.2 … Supabase báo lại phiên cũ ngay sau đó: vẫn đang chờ mã', w.auth.mfaPending && !w.auth.isAuthenticated); tell('TOKEN_REFRESHED', { ...old, access_token: 'y' }); check('H6.3 … phiên tự làm mới: vẫn chờ mã', w.auth.mfaPending)
  srv.totp = null; tell('MFA_CHALLENGE_VERIFIED', { ...old, access_token: 'z' }); check('H6.4 nhập đúng mã: vào', w.auth.isAuthenticated); srv.totp = true; tell('SIGNED_IN', { access_token: 'x', user: { id: 'B' } }); check('H6.5 người khác không bật hai bước thì không bị hỏi lây', w.auth.isAuthenticated)
  w.load('src/services/supabase.ts').supabase.auth.getSession = async () => ({ data: { session: srv.user ? { user: { id: srv.user } } : null }, error: null })
  w = await aIn(); await dirty(w); await keep(w, BODY); w.notes.clearSearch(); elsewhere(); const ok = [await w.notes.loadAll(), await w.folders.loadAll(), await w.calendar.loadAll()]
  check('H6.6 app đang mở: máy chủ trả trống thì không tin, giữ nguyên trên máy, và hỏi mã', ok[0] === false && w.auth.mfaPending && w.notes.notes.length === 2 && w.folders.folders.length === 1 && /CHỜ-sửa/.test(ram(w)), [ok, w.auth.mfaPending, w.notes.notes.length, w.folders.folders.length]); check('H6.7 … nháp không bị coi là của ghi chú đã xóa', disk().length === 1 && /QUIT-cũ/.test(text(disk())))
  w = await aIn(); await dirty(w); const f2 = await w.folders.createFolder('CHỜ-mục').catch(() => null); elsewhere(); w.notes.clearSearch(); const push = () => w.sync.syncFromCache(w.load('src/utils/accountSession.ts').resolveAccountForPush).catch(() => {}); await push(); await push(); check('H6.11 gửi nền lúc đó: máy chủ không nhận, chữ chờ không mất', /CHỜ-sửa/.test(text([...local.m]) + ram(w)), !!f2); srv.hide = srv.totp = null; await push(); check('H6.12 … nhập mã xong: gửi được', /CHỜ-sửa/.test(server()) || /CHỜ-sửa/.test(text(await w.conflict.listConflictBackups('A'))), server().slice(0, 200))
  w = await aIn(); srv.notes = []; srv.note_bodies = []; srv.folders = []; await w.folders.loadAll(); check('H6.8 máy khác xóa hết thật: theo', (await w.notes.loadAll()) === true && w.notes.notes.length === 0 && w.folders.folders.length === 0 && w.auth.isAuthenticated)
  w = await aIn(); srv.hide = true; srv.totp = 'lỗi mạng'; check('H6.9 hỏi không được (mất mạng đúng lúc đó): chưa tin, giữ nguyên', (await w.notes.loadAll()) === false && w.notes.notes.length === 2 && w.auth.isAuthenticated); w = await aIn(); const calls = srv.log.length; srv.totp = 'lỗi mạng'; check('H6.10 có hàng về thì không hỏi thêm', (await w.notes.loadAll()) === true, calls)
})

console.log(result.bad === 0 ? '\n✅ QC11 đạt' : `\n❌ QC11 hỏng ${result.bad} ca`)
process.exit(result.bad === 0 ? 0 : 1)
