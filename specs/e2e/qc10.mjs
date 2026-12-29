// Writer audit — QC10: kho do bản ≤ 2.5.1 để lại, bỏ dở bước mã, tên ghi chú của phiên trước (specs/QC10-old-store.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc10.mjs <dist build bằng .env.example> [thư mục lưu ảnh] [chỉ chạy nhóm, vd OLD,TITLE]
import fs from 'node:fs'
import { add, FOLDER, id, note, ok, open, results, seed2, shot, signIn, signOut, wait } from './u40-lib.mjs'

const ONLY = process.argv[4]?.split(',') ?? null
const go = async (p, n = 1) => { await p.locator('.shell__rail-item').nth(n).click(); await wait(400) }
const screen = (p) => p.evaluate(() => document.body.innerText)
/** Hai tab, mở lần lượt mọi thư mục. */
const looks = async (p) => { let seen = ''; await go(p, 1); for (let i = 0; i < (await p.locator('.folder-item').count()); i++) { await p.locator('.folder-item').nth(i).click(); await wait(150); seen += await screen(p) } await go(p, 0); return seen + (await screen(p)) }
const escape = async (p) => { for (let i = 0; i < 2; i++) { await p.keyboard.press('Escape'); await wait(200) } }
const addEvent = async (p, title) => { await go(p, 0); await p.locator('.cal-cell--today').first().click(); await p.waitForSelector('.cal-form__title'); await p.locator('.cal-form__title').fill(title); await p.locator('.cal-form__title').press('Enter'); await wait(400); await escape(p) }
const isOut = (p) => p.locator('.account__sign-in').count().then((n) => n > 0)
const out = async (p) => { await signOut(p); for (let i = 0; i < 120 && !(await isOut(p)); i++) { await p.getByText(/^Vẫn đăng xuất$/).click({ timeout: 150 }).catch(() => {}); await wait(100) } }
const OWNED = ['bbqone_foreign_stash_v1', 'bbqone_old_rows', 'bbqone_conflict_backups']
/** Mọi kho mà màn hình, thanh địa chỉ và file sao lưu đọc (trừ ngăn mang tên người và phần cất riêng). */
const disk = (s) => s.sw.evaluate(async (skip) => JSON.stringify(Object.entries(await chrome.storage.local.get(null)).filter(([k]) => !skip.includes(k))), OWNED)
const kept = (s, k) => s.sw.evaluate(async (key) => JSON.stringify((await chrome.storage.local.get(key))[key] ?? null), k)
const all = (rest) => JSON.stringify(rest.db)
const scenario = async (group, name, fn, opts = {}) => { if (ONLY && !ONLY.includes(group)) return; let s = null; try { s = await open({ online: seed2, ...opts }); await fn(s) } catch (e) { ok(`${group} ${name}: chạy được tới hết`, false, e.message.split('\n')[0]) } finally { await s?.close() } }

/** Đưa kho về đúng hình dạng 2.5.1 để lại khi A đã đăng xuất. `rows`: A còn một sự kiện chưa gửi, và có người đã viết ghi chú lúc chưa đăng nhập ở bản cũ. */
const as251 = async (s, rows) => {
  const T1 = '2026-12-20T03:00:00.000Z', T2 = '2026-12-24T03:00:00.000Z', FK = '00000000-0000-4000-8000-0000000000fa', n = note(71, 'CŨ-tên', '<p>CŨ-thân</p>', FK)
  const ev = { id: id(70), event_date: new Date().toISOString().slice(0, 10), title: 'CŨ-lịch', description: '', is_done: false, position: 0, color: null, start_time: null, end_time: null, created_at: T1, updated_at: T1, synced_at: null, __synced: false }
  for (const r of [n.n, n.b]) Object.assign(r, { created_at: T2, updated_at: T2 }); const f = { ...FOLDER(FK, 'CŨ-mục'), created_at: T2, updated_at: T2, synced_at: undefined, __synced: false }
  const put = rows ? { folders: [f], notes: [n.n], note_bodies: [n.b], calendar_events: [ev] } : { folders: [], notes: [], note_bodies: [], calendar_events: [] }
  await s.sw.evaluate(async ([put, gone]) => { await chrome.storage.session.clear(); await chrome.storage.local.remove(gone); await chrome.storage.local.set({ bbq_auth_logged_in: false, ...Object.fromEntries(Object.entries(put).flatMap(([k, v]) => [[`bbqone_local_${k}`, v], [`${k}_cache`, v.map((r) => ({ ...r, user_id: '' }))]])) }) }, [put, [...OWNED, 'bbqone_account_rows']])
}
const banner = (p) => p.locator('.old-rows'), KEPT = { vi: /còn giữ dữ liệu cũ chưa rõ của ai, hiện chưa lấy lại được/, en: /still keeps older data whose writer is unknown/ }, OLD_WORDS = ['CŨ-lịch', 'CŨ-mục', 'CŨ-tên', 'CŨ-thân']
const settings = async (p) => { await p.locator('.shell__header-right button').nth(2).click(); await wait(500); return p.locator('.settings-panel') }

for (const rows of [false, true]) await scenario('OLD', rows ? 'kho cũ còn đồ' : 'kho cũ trống', async (s) => {
  const name = rows ? 'A đã đăng xuất từ bản cũ, kho còn đồ' : 'A đã đăng xuất từ bản cũ, kho trống', a = s.rest; let p = s.page
  await go(p, 0); await out(p); await p.close(); await as251(s, rows); p = await s.newPage()
  if (rows) { ok(`OLD ${name}: chưa ai đăng nhập thì không thấy gì cũ, chỉ có dòng báo`, !/CŨ-/.test((await looks(p)) + (await disk(s))) && KEPT.vi.test(await banner(p).innerText())); await shot(p, 'dong-bao-chua-dang-nhap') } else ok(`OLD ${name}: không báo gì`, (await banner(p).count()) === 0)
  await addEvent(p, 'KHÁCH hẹn'); await p.close(); p = await s.newPage(); ok(`OLD ${name}: khách viết, đóng mở lại vẫn thấy`, /KHÁCH hẹn/.test(await looks(p)))
  const b = s.become('b', () => {}); await signIn(p, 'b@example.com', 7000); const seen = await looks(p); ok(`OLD ${name}: khách đăng nhập B: đủ, và lên tài khoản B`, /KHÁCH hẹn/.test(seen) && /KHÁCH hẹn/.test(all(b)), all(b).slice(0, 160)); ok(`OLD ${name}: B không nhận gì cũ`, !/CŨ-/.test(seen + all(b) + (await disk(s))))
  if (rows) { ok('OLD B thấy cùng một câu báo, không nút nào ngoài ×', KEPT.vi.test(await banner(p).innerText()) && (await banner(p).locator('button').count()) === 1); await banner(p).locator('button').click(); await wait(300); ok('OLD B bấm ×: hết báo', (await banner(p).count()) === 0) }
  await out(p); s.become('a'); await signIn(p, undefined, 7000); const back = await looks(p); ok(`OLD ${name}: A về, không có chữ của khách`, !/KHÁCH/.test(back + all(a)) && /Alpha/.test(back), all(a).match(/.{30}KHÁCH/)?.[0] ?? '')
  if (!rows) return
  ok('OLD A về: cũng không thấy và không nhận phần chưa rõ, chỉ thấy câu báo', KEPT.vi.test(await banner(p).innerText()) && (await banner(p).locator('button').count()) === 1 && !/CŨ-/.test(back + all(a))); await shot(p, 'dong-bao-tai-khoan-cu')
  await banner(p).locator('button').click(); await wait(300); const box = await settings(p), text = await box.innerText(); await box.getByText(/Dữ liệu cũ trên máy/i).first().scrollIntoViewIfNeeded(); await shot(p, 'cai-dat')
  ok('OLD Cài đặt còn nói rõ: giữ riêng, không vào tài khoản, không có trong sao lưu, đừng gỡ tiện ích', (await banner(p).count()) === 0 && /không bị xóa, không vào tài khoản nào, không có trong file sao lưu/.test(text) && /Đừng gỡ BBQOne/.test(text) && !/CŨ-/.test(text)); await escape(p)
  await p.close(); p = await s.newPage(); await wait(2500); const box2 = await kept(s, 'bbqone_old_rows'); ok('OLD sau tất cả: phần cũ còn nguyên trên máy, không lên máy chủ nào', OLD_WORDS.every((w) => box2.includes(w)) && !/CŨ-/.test(all(a) + all(b) + (await disk(s))), OLD_WORDS.filter((w) => !box2.includes(w)).join())
  ok('OLD không có lỗi trong console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
})

await scenario('OLD2', 'chữ Anh, nền tối, sao lưu', async (s) => {
  let p = s.page; await go(p, 0); await signOutEn(p); await p.close(); await as251(s, true); p = await s.newPage(); ok('OLD2 chữ Anh: dòng báo', KEPT.en.test(await banner(p).innerText())); await shot(p, 'dong-bao-en-dark'); await addEvent(p, 'GUEST plan')
  let file = ''; p.on('download', async (d) => { file = fs.readFileSync(await d.path(), 'utf8') }); const box = await settings(p); await box.getByRole('button', { name: /Back up now/ }).click(); await wait(2500); const said = await box.innerText(); await shot(p, 'sao-luu-en-dark')
  ok('OLD2 sao lưu xong: nói rõ file không có phần cũ', /does not contain the older data kept separately/.test(said), said.slice(0, 300)); const files = await s.sw.evaluate(async () => (await chrome.downloads.search({})).map((d) => d.filename)); for (const f of files) if (/\.json$/.test(f) && fs.existsSync(f)) file += fs.readFileSync(f, 'utf8')
  ok('OLD2 … và đúng là không có', /GUEST plan/.test(file) && !/CŨ-/.test(file), `${file.length} ký tự`)
}, { lang: 'en', theme: 'dark' })
async function signOutEn(p) { await signOut(p); for (let i = 0; i < 80 && !(await isOut(p)); i++) await wait(100) }

await scenario('COPY', 'chỉ còn bản xung đột', async (s) => {
  let p = s.page; await go(p, 0); await out(p); await p.close(); await as251(s, false); await s.sw.evaluate(() => chrome.storage.local.set({ bbqone_conflict_backups: [{ id: 'k', kind: 'note', row: { id: 'nK', title: 'CŨ-bản cất' }, at: '2026-12-24T03:00:00.000Z', lost: 'mine', owner: '' }] })); p = await s.newPage()
  ok('COPY chỉ còn bản xung đột cũ: vẫn báo là còn giữ, không hiện nội dung', KEPT.vi.test(await banner(p).innerText().catch(() => '')) && !/CŨ-/.test(await looks(p)) && /CŨ-bản cất/.test(await kept(s, 'bbqone_old_rows'))); await signIn(p, undefined, 6000); ok('COPY A vào: không tự hiện hộp xung đột của người khác', !/CŨ-/.test((await looks(p)) + (await disk(s))))
})

for (const how of ['còn đăng nhập', 'đã đăng xuất']) await scenario('NAMELESS', how, async (s) => {
  let p = s.page; await go(p, 0); if (how === 'đã đăng xuất') await out(p); await p.close(); if (how === 'đã đăng xuất') await as251(s, false)
  await s.sw.evaluate(async (flag) => { await chrome.storage.session.clear(); await chrome.storage.local.remove(['bbqone_account_rows', 'bbqone_old_rows']); await chrome.storage.local.set({ bbq_auth_logged_in: flag, bbqone_conflict_backups: [{ id: 'k', kind: 'note', row: { id: 'nK', title: 'BÍ-MẬT của A', user_id: 'x' }, at: '2026-12-24T03:00:00.000Z' }] }) }, how === 'còn đăng nhập')
  await s.sw.evaluate(async () => { const r = (await chrome.storage.local.get('bbqone_conflict_backups')).bbqone_conflict_backups; delete r[0].row.user_id; await chrome.storage.local.set({ bbqone_conflict_backups: r }) })
  p = await s.newPage(); ok(`NAMELESS A ${how} ở 2.5.0: chưa ai vào thì không thấy bản xung đột không ghi chủ`, !/BÍ-MẬT/.test(await looks(p))); await escape(p); s.become('b', () => {}); await signIn(p, 'b@example.com', 7000); let seen = await screen(p); await p.close(); p = await s.newPage(); await wait(3500); seen += await screen(p)
  ok(`NAMELESS A ${how}: B vào rồi mở lại app, hộp xung đột không tự hiện chữ của A`, !/BÍ-MẬT/.test(seen) && !(await isOut(p)), seen.match(/.{0,60}BÍ-MẬT.{0,20}/)?.[0] ?? ''); await shot(p, `xung-dot-b-${how === 'còn đăng nhập' ? 'in' : 'out'}`); await escape(p); await out(p); s.become('a'); await signIn(p, undefined, 7000); await p.close(); p = await s.newPage(); await wait(3500); ok(`NAMELESS A ${how}: A về thì thấy lại bản của mình`, /BÍ-MẬT/.test(await screen(p)))
})

for (const how of ['tắt Chrome', 'đăng xuất rồi đóng ngay']) await scenario('MARKS', how, async (s) => {
  let p = s.page; const tree = (label) => ({ id: crypto.randomUUID(), label, tree_json: [{ id: '0', title: '', children: [{ id: '1', title: 'Thanh', children: [{ id: '2', title: `${label}-trang`, url: 'https://example.com/' }] }] }], browser_hint: 'chrome', encrypted: false, payload_iv: null, payload_ciphertext: null, created_at: '2026-12-20T03:00:00.000Z' })
  s.rest.db.bookmark_backups = [{ ...tree('RIÊNG-A'), user_id: '11111111-1111-4111-8111-111111111111' }]; await go(p, 2); await wait(1500); ok(`MARKS ${how}: A thấy bản sao lưu của mình`, /RIÊNG-A/.test(await screen(p)))
  if (how === 'tắt Chrome') { await p.close(); await s.sw.evaluate(() => chrome.storage.session.clear()) } else { await signOut(p); for (let i = 0; i < 400 && !(await isOut(p)); i++) await wait(5); await p.close() }
  p = await s.newPage(); await wait(1500); const disk1 = await disk(s); s.become('b', (r) => { r.db.bookmark_backups = [{ ...tree('RIÊNG-B'), user_id: '62000000-0000-4000-8000-000000000000' }] }); await go(p, 0); await signIn(p, 'b@example.com', 6000); await escape(p); await s.ctx.setOffline(true); await wait(600); await go(p, 2); await wait(1500); const seen = await screen(p); await shot(p, `dau-trang-b-${how === 'tắt Chrome' ? 'tat' : 'ra'}`)
  ok(`MARKS ${how}: B vào, mất mạng, mở tab Dấu trang: không thấy bản của A, trên đĩa cũng không`, !/RIÊNG-A/.test(seen + disk1 + (await disk(s))), (seen.match(/RIÊNG-A[^\n]*/) ?? ['còn trên đĩa'])[0]); await s.ctx.setOffline(false); await wait(800); await go(p, 0); await go(p, 2); await wait(1500); ok(`MARKS ${how}: có mạng lại thì B thấy bản của B`, /RIÊNG-B/.test(await screen(p)) && !/RIÊNG-A/.test(await screen(p)))
})

for (const [name, typed] of [['đang gửi', 1500], ['chưa kịp gửi', 150]]) await scenario('TITLE', name, async (s) => {
  const p = s.page, w2 = await s.newPage(); await go(w2); await w2.locator('.folder-item').first().click(); await wait(300); s.rest.delay = 60000; await add(w2); await wait(300); await w2.keyboard.type('RIÊNG-A tên'); await wait(typed)
  await p.bringToFront(); await go(p, 0); await out(p); await addEvent(p, 'KHÁCH hẹn'); let shown = ''; for (let i = 0; i < 34; i++) { shown += (await screen(w2)).match(/.{0,40}RIÊNG-A.{0,20}/)?.[0] ?? ''; await wait(500) }
  ok(`TITLE hai cửa sổ, ghi chú mới ${name}, máy chủ treo, đăng xuất: 17 giây sau cửa sổ kia không hiện tên ghi chú của A`, shown === '', shown.slice(0, 120)); ok(`TITLE ${name}: … cũng không nằm trong kho của lúc chưa đăng nhập`, !/RIÊNG-A/.test(await disk(s)) && /KHÁCH hẹn/.test(await disk(s)), (await disk(s)).match(/.{50}RIÊNG-A/)?.[0] ?? '')
})

for (const how of ['Hủy', 'đóng app']) await scenario('MFA', how, async (s) => {
  let p = s.page; await go(p, 0); await out(p); await addEvent(p, 'KHÁCH hẹn'); const m = s.become('m', () => {}, { mfa: true }); await signIn(p, 'm@example.com', 3000); ok(`MFA ${how}: tới bước nhập mã`, (await p.locator('#mfa-code').count()) === 1)
  if (how === 'Hủy') await p.locator('.mfa-form__actions button').first().click(); else { await p.close(); p = await s.newPage(); await wait(1500); await p.locator('.mfa-form__actions button').first().click() }
  await wait(2500); await escape(p); ok(`MFA ${how}: chữ viết lúc chưa đăng nhập vẫn thấy`, /KHÁCH hẹn/.test(await looks(p))); await p.close(); p = await s.newPage(); ok(`MFA ${how}: mở lại app vẫn thấy`, /KHÁCH hẹn/.test(await looks(p))); if (how !== 'Hủy') return
  await signIn(p, 'm@example.com', 3000); await p.locator('#mfa-code').fill('123456'); await p.keyboard.press('Enter'); await wait(7000); ok('MFA lần sau nhập đúng mã: chữ theo vào tài khoản, một bản', /KHÁCH hẹn/.test(await looks(p)) && all(m).split('KHÁCH hẹn').length === 2, all(m).slice(0, 200)); await out(p); ok('MFA đăng xuất: không còn chữ của tài khoản đó', !/KHÁCH hẹn/.test(await looks(p)))
})

/** Hai bước vừa bật ở máy khác: phiên ở đây chưa biết, máy chủ giấu mọi hàng tới khi nhập mã. */
for (const how of ['mở lại app', 'app đang mở']) await scenario('AAL', how, async (s) => {
  let p = s.page; const a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); await p.getByText('Alpha').first().click(); await wait(500); await s.ctx.setOffline(true); await wait(500); await p.locator('.note-editor__prose').click(); await p.keyboard.press('End'); await p.keyboard.type(' HAI-chờ'); await wait(3000)
  s.auth.mfa = true; a.hide = () => ![...s.auth.sessions.values()].some((x) => x.aal === 'aal2'); if (how === 'mở lại app') { await p.close(); await s.ctx.setOffline(false); await wait(500); p = await s.newPage() } else await s.ctx.setOffline(false)
  const asked = await p.locator('#mfa-code').waitFor({ timeout: 25000 }).then(() => true, () => false); ok(`AAL hai bước vừa bật ở máy khác, ${how}: app hỏi mã`, asked, (await screen(p)).replace(/\s+/g, ' ').slice(0, 160)); if (!asked) return
  await wait(3000); ok(`AAL ${how}: chờ mã thì chưa hiện chữ của tài khoản, và hộp mã còn đó`, (await p.locator('#mfa-code').count()) === 1 && !/HAI-chờ|Alpha/.test(await screen(p))); await p.locator('#mfa-code').fill('123456'); await p.keyboard.press('Enter'); let got = ''; for (let i = 0; i < 40; i++) { await wait(500); got = all(a); if (/HAI-chờ/.test(got)) break }
  await wait(1500); const seen = await looks(p); ok(`AAL ${how}: nhập mã xong thì ghi chú trên mây có đủ, chữ chờ gửi đi, một bản`, /Alpha/.test(seen) && /Bravo/.test(seen) && got.split('HAI-chờ').length === 2, JSON.stringify([/Alpha/.test(seen), /Bravo/.test(seen), got.split('HAI-chờ').length - 1]))
})

/** Phiên bị thu hồi hoặc hết hạn, và service worker đã nhận ra (như recoverSupabaseAuthFromStaleSession). */
const expire = async (s) => { s.auth.sessions.clear(); await s.sw.evaluate(async () => { const all = await chrome.storage.session.get(null), k = Object.keys(all).find((x) => /auth-token/.test(x)), v = JSON.parse(all[k]); v.expires_at = Math.floor(Date.now() / 1000) - 60; await chrome.storage.session.set({ [k]: JSON.stringify(v) }); await chrome.storage.local.set({ bbq_auth_logged_in: false }) }) }
await scenario('EXPIRE', 'hết phiên lúc ghi chú đang tạo, B vào trước', async (s) => {
  const p = s.page, a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); a.delay = 60000; await add(p); await wait(300); await p.keyboard.type('RIÊNG-A tên'); await p.keyboard.press('Enter'); await p.keyboard.type('RIÊNG-A thân'); await wait(1300)
  await expire(s); for (let i = 0; i < 200 && !(await isOut(p)); i++) await wait(100); await wait(4500); ok('EXPIRE hết phiên: đã ra, không còn chữ của A trên màn hình', (await isOut(p)) && !/RIÊNG-A/.test(await looks(p))); a.delay = 0
  const b = s.become('b', (r) => r.db.folders.push({ ...FOLDER('00000000-0000-4000-8000-0000000000fb', 'Của B'), user_id: 'b' })); await signIn(p, 'b@example.com', 8000); ok('EXPIRE B vào: không thấy, không gửi chữ của A', !/RIÊNG-A/.test((await looks(p)) + all(b))); await out(p)
  s.become('a'); await signIn(p, undefined, 9000); const seen = await looks(p); ok('EXPIRE A về: ghi chú còn đủ tên và nội dung, một bản', /RIÊNG-A tên/.test(seen) && all(a).split('RIÊNG-A tên').length === 2 && all(a).split('RIÊNG-A thân').length === 2, JSON.stringify([/RIÊNG-A tên/.test(seen), all(a).split('RIÊNG-A tên').length - 1, all(a).split('RIÊNG-A thân').length - 1]))
})

await scenario('EXPIRE', 'hết phiên lúc ghi chú đang tạo, chính A vào lại ngay', async (s) => {
  const p = s.page, a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); a.delay = 60000; await add(p); await wait(300); await p.keyboard.type('RIÊNG-A tên'); await p.keyboard.press('Enter'); await p.keyboard.type('RIÊNG-A thân'); await wait(700)
  await expire(s); for (let i = 0; i < 200 && !(await isOut(p)); i++) await wait(100); a.delay = 0; await signIn(p, undefined, 3000); let ok1 = false; for (let i = 0; i < 40 && !ok1; i++) { await wait(500); ok1 = all(a).split('RIÊNG-A tên').length === 2 && all(a).split('RIÊNG-A thân').length === 2 }
  ok('EXPIRE vào lại ngay khi lượt tạo còn treo: ghi chú tự có lại, không đợi mở lại app', ok1 && /RIÊNG-A tên/.test(await looks(p)), JSON.stringify([all(a).split('RIÊNG-A tên').length - 1, all(a).split('RIÊNG-A thân').length - 1]))
})

/** Tắt hẳn Chrome: popup đóng, rồi chrome.storage.session mất sạch (gồm cả phiên đăng nhập); mở lại. */
const quit = async (s, p, ms) => { await wait(ms); await p.close(); await wait(400); await s.sw.evaluate(() => chrome.storage.session.clear()); s.rest.delay = s.rest.updateDelay = 0; const q = await s.newPage(); await wait(1200); return q }
for (const [how, ms, hang] of [['máy chủ treo, 5 giây', 5000, true], ['mạng tốt, 0,3 giây', 300, false]]) await scenario('QUIT', how, async (s) => {
  let p = s.page; const a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); await p.getByText('Alpha').first().click(); await wait(500); if (hang) a.delay = a.updateDelay = 60000
  await p.locator('.note-editor__prose').click(); await p.keyboard.press('End'); await p.keyboard.type(' QUIT-cũ'); if (hang) { await add(p); await wait(300); await p.keyboard.type('QUIT-tên'); await p.keyboard.press('Enter'); await p.keyboard.type('QUIT-thân') }
  p = await quit(s, p, ms); const words = hang ? ['QUIT-cũ', 'QUIT-tên', 'QUIT-thân'] : ['QUIT-cũ']; ok(`QUIT ${how}, tắt hẳn Chrome: mở lại chưa đăng nhập thì không thấy chữ của A`, (await isOut(p)) && !/QUIT/.test(await looks(p)))
  const b = s.become('b', () => {}); await signIn(p, 'b@example.com', 6000); ok(`QUIT ${how}: B vào không thấy, không nhận`, !/QUIT/.test((await looks(p)) + all(b))); await out(p)
  s.become('a'); await signIn(p, undefined, 9000); const seen = await looks(p); let got = all(a); for (let i = 0; i < 20 && !words.every((w) => got.includes(w)); i++) { await wait(500); got = all(a) }
  ok(`QUIT ${how}: A vào lại thì đủ chữ, mỗi thứ một bản`, words.every((w) => got.split(w).length === 2), JSON.stringify(words.map((w) => [w, got.split(w).length - 1]))); await wait(500); ok(`QUIT ${how}: xong thì trên đĩa không còn nháp`, !/QUIT/.test(await kept(s, 'bbqone_held_drafts')), await kept(s, 'bbqone_held_drafts')); void seen
})
await scenario('QUIT', 'hết phiên', async (s) => {
  let p = s.page; const a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); a.delay = 60000; await add(p); await wait(300); await p.keyboard.type('QUIT-tên'); await p.keyboard.press('Enter'); await p.keyboard.type('QUIT-thân'); await wait(700); await expire(s); for (let i = 0; i < 200 && !(await isOut(p)); i++) await wait(100)
  p = await quit(s, p, 8000); await signIn(p, undefined, 9000); let got = ''; for (let i = 0; i < 24; i++) { got = all(a); if (/QUIT-thân/.test(got)) break; await wait(500) } ok('QUIT hết phiên lúc ghi chú đang tạo, 8 giây sau tắt hẳn Chrome: A vào lại thì đủ, một bản', got.split('QUIT-tên').length === 2 && got.split('QUIT-thân').length === 2, JSON.stringify([got.split('QUIT-tên').length - 1, got.split('QUIT-thân').length - 1]))
})
await scenario('QUIT', 'chọn đăng xuất', async (s) => {
  const w2 = s.page, p = await s.newPage(); await go(w2); await w2.locator('.folder-item').first().click(); await wait(300); s.rest.delay = 60000; await add(w2); await wait(300); await w2.keyboard.type('QUIT-bỏ'); await wait(1200); await p.bringToFront(); await signOut(p); const asked = await p.getByText(/^Vẫn đăng xuất$/).waitFor({ timeout: 25000 }).then(() => true, () => false)
  await w2.close(); await wait(500); const before = /QUIT-bỏ/.test(await kept(s, 'bbqone_held_drafts')); await p.getByText(/^Vẫn đăng xuất$/).click(); for (let i = 0; i < 200 && !(await isOut(p)); i++) await wait(100); await wait(800)
  ok('QUIT được hỏi rồi chọn vẫn đăng xuất: chữ đó rời đĩa', asked && before && !/QUIT/.test((await kept(s, 'bbqone_held_drafts')) + (await disk(s))), JSON.stringify([asked, before, (await kept(s, 'bbqone_held_drafts')).slice(0, 200)]))
})

/** Chữ trên màn hình, gồm cả chữ trong ô nhập. */
const inputs = (p) => p.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('input,textarea')].map((e) => e.value)].join('\n'))
const W2 = {
  'hộp xung đột': async (q) => { await q.locator('.conflict-backups-dialog').waitFor({ timeout: 12000 }) },
  'form sửa sự kiện': async (q) => { await go(q, 0); await q.locator('.cal-cell--today').first().click(); const r = q.locator('.cal-modal__row').filter({ hasText: 'RIÊNG-A lịch' }).first(); await r.hover(); await r.locator('.cal-modal__row-act').first().click(); await wait(400) },
  'ô tìm trong Lịch': async (q) => { await go(q, 0); await q.keyboard.press('Control+f'); await wait(400); await q.keyboard.type('RIÊNG-A lịch'); await wait(900) },
  'mật khẩu gõ dở trong Cài đặt': async (q) => { const box = await settings(q); await box.getByText('Tài khoản — mật khẩu').first().click(); await wait(300); await q.locator('#set-acct-pw-current').fill('RIÊNG-A mk'); await wait(200) },
  'tab Mật khẩu': async (q) => { await go(q, 3); await wait(500); await q.locator('.shell__col--full [role=tab]').last().click(); await wait(300); await q.locator('#aes-input').fill('RIÊNG-A mk'); await wait(200) },
}
for (const [what, show] of Object.entries(W2)) await scenario('W2', what, async (s) => {
  const p = s.page; await go(p, 0); await addEvent(p, 'RIÊNG-A lịch'); await wait(1500); if (what === 'hộp xung đột') await s.sw.evaluate(() => chrome.storage.local.set({ bbqone_conflict_backups: [{ id: 'k', kind: 'note', row: { id: '00000000-0000-4000-8000-000000000001', title: 'RIÊNG-A cất' }, at: '2026-12-24T03:00:00.000Z', lost: 'mine', owner: '11111111-1111-4111-8111-111111111111' }] }))
  const q = await s.newPage(); await wait(1500); await show(q); const before = /RIÊNG-A/.test(await inputs(q)); await p.bringToFront(); await escape(p); await out(p); await wait(5000); const gone = await inputs(q), b = s.become('b', () => {}); await signIn(p, 'b@example.com', 7000); const later = await inputs(q)
  ok(`W2 ${what} đang mở ở cửa sổ kia, A đăng xuất ở cửa sổ này: chữ của A không ở lại, cả sau khi B vào`, before && !/RIÊNG-A/.test(gone + later), JSON.stringify([before, gone.match(/.{0,20}RIÊNG-A.{0,12}/)?.[0], later.match(/.{0,20}RIÊNG-A.{0,12}/)?.[0]])); await q.bringToFront(); await escape(q); await go(q, 0); await addEvent(q, 'B viết'); await wait(1500); ok(`W2 ${what}: cửa sổ đó vẫn dùng được cho B`, /B viết/.test(all(b)) && !/RIÊNG-A/.test(all(b)))
})

await scenario('ASK', 'đóng cửa sổ đang hỏi', async (s) => {
  const w2 = s.page, p = await s.newPage(); await go(w2); await w2.locator('.folder-item').first().click(); await wait(300); s.rest.delay = 60000; await add(w2); await wait(300); await w2.keyboard.type('Đang dở'); await wait(1200); await p.bringToFront(); await signOut(p); const asked = await p.getByText(/^Vẫn đăng xuất$/).waitFor({ timeout: 25000 }).then(() => true, () => false); ok('ASK còn chữ chưa lưu: hỏi trước khi đăng xuất', asked)
  await p.close(); s.rest.delay = 0; await w2.bringToFront(); await addEvent(w2, 'Làm tiếp'); await wait(1500); await w2.close(); const q = await s.newPage(); await wait(2500); ok('ASK đóng cửa sổ đang hỏi, làm tiếp ở cửa sổ kia, mở lại app: vẫn đăng nhập', !(await isOut(q)) && /Làm tiếp/.test(await looks(q)))
})

await scenario('BAR', 'gợi ý thanh địa chỉ', async (s) => {
  /** Gọi đúng trình nghe `bbq …` trong service worker, như Chrome gọi khi người dùng gõ. */
  const ask = (q) => s.sw.evaluate((text) => new Promise((res) => { const t = setTimeout(() => res('không gọi được'), 3000); chrome.omnibox.onInputChanged.dispatch(text, (list) => { clearTimeout(t); res(JSON.stringify(list)) }) }), q)
  let first; try { first = await ask('Alpha') } catch (e) { first = `không gọi được: ${e.message.split('\n')[0]}` }
  ok('BAR đang đăng nhập: có gợi ý', /Alpha/.test(first), first); await s.page.close(); await s.sw.evaluate(() => chrome.storage.session.clear()); ok('BAR tắt Chrome (hết phiên), chưa mở lại app: không gợi ý chữ của người đã hết phiên', !/Alpha/.test(await ask('Alpha')), await ask('Alpha'))
  await as251(s, true); ok('BAR vừa nâng cấp, chưa mở app: không gợi ý phần cũ chưa rõ của ai', !/CŨ-/.test(await ask('CŨ')) && !/CŨ-/.test(await disk(s)) && /CŨ-tên/.test(await kept(s, 'bbqone_old_rows')), await ask('CŨ'))
  const p = await s.newPage(); await signIn(p, undefined, 5000); ok('BAR đăng nhập lại: có gợi ý trở lại', /Alpha/.test(await ask('Alpha')))
})

console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca không phải là đạt
