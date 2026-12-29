// Writer audit — QC10: kho do bản ≤ 2.5.1 để lại, bỏ dở bước nhập mã, tên ghi chú của phiên trước (specs/QC10-old-store.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc10.mjs <dist build bằng .env.example> [thư mục lưu ảnh] [chỉ chạy nhóm, vd OLD,TITLE]
import fs from 'node:fs'
import { KEPT, OLD_WORDS, add, addEvent, all, as251, banner, disk, done, escape, go, id, isOut, kept, looks, note, ok, out, scenario, screen, settings, shot, signIn, signOut, signOutEn, wait } from './qc10-lib.mjs'

for (const rows of [false, true]) await scenario('OLD', rows ? 'kho cũ còn đồ' : 'kho cũ trống', async (s) => {
  const name = rows ? 'A đã đăng xuất từ bản cũ, kho còn đồ' : 'A đã đăng xuất từ bản cũ, kho trống', a = s.rest; let p = s.page
  await go(p, 0); await out(p); await p.close(); await as251(s, rows); p = await s.newPage()
  if (rows) { ok(`OLD ${name}: chưa ai đăng nhập thì không thấy gì cũ, chỉ có dòng báo`, !/CŨ-/.test((await looks(p)) + (await disk(s))) && KEPT.vi.test(await banner(p).innerText())); await shot(p, 'dong-bao-chua-dang-nhap') } else ok(`OLD ${name}: không báo gì`, (await banner(p).count()) === 0)
  await addEvent(p, 'KHÁCH hẹn'); await p.close(); p = await s.newPage(); ok(`OLD ${name}: khách viết, đóng mở lại vẫn thấy`, /KHÁCH hẹn/.test(await looks(p)))
  const b = s.become('b', () => {}); await signIn(p, 'b@example.com', 7000); const seen = await looks(p); ok(`OLD ${name}: khách đăng nhập B: đủ, và lên tài khoản B`, /KHÁCH hẹn/.test(seen) && /KHÁCH hẹn/.test(all(b)), all(b).slice(0, 160)); ok(`OLD ${name}: B không nhận gì cũ`, !/CŨ-/.test(seen + all(b) + (await disk(s))))
  if (rows) { ok('OLD B thấy cùng một câu báo, không nút nào ngoài ×', KEPT.vi.test(await banner(p).innerText()) && (await banner(p).locator('button').count()) === 1); await banner(p).locator('button').click(); await wait(300); ok('OLD B bấm ×: hết báo', (await banner(p).count()) === 0) }
  await out(p); s.become('a'); await signIn(p, undefined, 7000); const back = await looks(p); ok(`OLD ${name}: A về, không có chữ của khách`, !/KHÁCH/.test(back + all(a)) && /Alpha/.test(back), all(a).match(/.{30}KHÁCH/)?.[0] ?? '')
  if (!rows) return
  ok('OLD A về: ghi chú có sẵn trên mây còn nguyên, phần sửa không rõ của ai không ghi đè', a.db.note_bodies.find((b) => b.id === '00000000-0000-4000-8000-000000000501')?.content === '<p>alpha</p>', JSON.stringify(a.db.note_bodies.map((b) => b.content)))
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
  ok(`TITLE hai cửa sổ, ghi chú mới ${name}, máy chủ treo, đăng xuất: 17 giây sau cửa sổ kia không hiện tên ghi chú của A`, shown === '', shown.slice(0, 120)); ok(`TITLE ${name}: … cũng không nằm trong kho của lúc chưa đăng nhập`, !/RIÊNG-A/.test(await disk(s)) && /KHÁCH hẹn/.test(await disk(s)) && Object.values(JSON.parse(await kept(s, 'bbqone_held_drafts')) ?? {}).every((d) => d.account === '11111111-1111-4111-8111-111111111111'), (await disk(s)).match(/.{50}RIÊNG-A/)?.[0] ?? '') // nháp trên đĩa thì được, miễn mang đúng tên A
})

for (const how of ['Hủy', 'đóng app']) await scenario('MFA', how, async (s) => {
  let p = s.page; await go(p, 0); await out(p); await addEvent(p, 'KHÁCH hẹn'); const m = s.become('m', () => {}, { mfa: true }); await signIn(p, 'm@example.com', 3000); ok(`MFA ${how}: tới bước nhập mã`, (await p.locator('#mfa-code').count()) === 1)
  if (how === 'Hủy') await p.locator('.mfa-form__actions button').first().click(); else { await p.close(); p = await s.newPage(); await wait(1500); await p.locator('.mfa-form__actions button').first().click() }
  await wait(2500); await escape(p); ok(`MFA ${how}: chữ viết lúc chưa đăng nhập vẫn thấy`, /KHÁCH hẹn/.test(await looks(p))); await p.close(); p = await s.newPage(); ok(`MFA ${how}: mở lại app vẫn thấy`, /KHÁCH hẹn/.test(await looks(p))); if (how !== 'Hủy') return
  await signIn(p, 'm@example.com', 3000); await p.locator('#mfa-code').fill('123456'); await p.keyboard.press('Enter'); await wait(7000); ok('MFA lần sau nhập đúng mã: chữ theo vào tài khoản, một bản', /KHÁCH hẹn/.test(await looks(p)) && all(m).split('KHÁCH hẹn').length === 2, all(m).slice(0, 200)); await out(p); ok('MFA đăng xuất: không còn chữ của tài khoản đó', !/KHÁCH hẹn/.test(await looks(p)))
})

done()
