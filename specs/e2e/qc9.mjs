// Writer audit — QC9: máy dùng chung, đăng xuất dở dang, mật khẩu thư mục đổi lúc máy này vắng mặt (specs/QC9-shared-machine.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc9.mjs <dist build bằng .env.example> [thư mục lưu ảnh]
import { ok, open, prose, results, seed2, shot, signIn, signOut, wait } from './u40-lib.mjs'

const P1 = 'Khoa-thu-muc-2026', P2 = 'Khoa-moi-2027-abc', P3 = 'Khoa-ba-2028-xyz', FORMER = 'Lấy lại chữ viết trước đó'
const go = async (p, n = 1) => { await p.locator('.shell__rail-item').nth(n).click(); await wait(400) }
const row = (p, t) => p.locator('.note-item__main').filter({ hasText: t }).first()
const menu = async (p, item) => { await p.locator('.folder-item').filter({ hasText: 'Công việc' }).first().click({ button: 'right' }); await wait(200); await p.locator('[role=menuitem]').filter({ hasText: item }).first().click(); await wait(250) }
const fill = async (p, ...pairs) => { for (const [k, v] of pairs) await p.locator(`#secure-${k}`).fill(v); await p.keyboard.press('Enter') }
const closed = (p) => p.waitForSelector('.secure-modal', { state: 'detached', timeout: 20000 }).then(() => true, () => false)
const screen = (p) => p.evaluate(() => document.body.innerText)
const typeAt = async (p, t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
const escape = async (p) => { for (let i = 0; i < 2; i++) { await p.keyboard.press('Escape'); await wait(200) } }
const addEvent = async (p, title) => { await go(p, 0); await p.locator('.cal-cell--today').first().click(); await p.waitForSelector('.cal-form__title'); await p.locator('.cal-form__title').fill(title); await p.locator('.cal-form__title').press('Enter'); await wait(400); await escape(p) }
/** Mọi kho mà màn hình, thanh địa chỉ và file sao lưu đọc (trừ ngăn cất riêng theo tài khoản). */
const disk = (s) => s.sw.evaluate(async () => { const { bbqone_foreign_stash_v1: _a, bbqone_conflict_backups: _b, ...rest } = await chrome.storage.local.get(null); return JSON.stringify(rest) })
const isOut = (p) => p.locator('.account__sign-in').count().then((n) => n > 0)
const out = async (p) => { const t = Date.now(); await signOut(p); for (let i = 0; i < 120 && !(await isOut(p)); i++) { await p.getByText(/^Vẫn đăng xuất$/).click({ timeout: 150 }).catch(() => {}); await wait(100) } return Date.now() - t }
const looks = async (p) => { let seen = ''; for (const n of [1, 0]) { await go(p, n); seen += await screen(p) } return seen }
const all = (rest) => JSON.stringify(rest.db)
const scenario = async (name, fn) => { let s = null; try { s = await open({ online: seed2 }); await fn(s) } catch (e) { ok(`${name}: chạy được tới hết`, false, e.message.split('\n')[0]) } finally { await s?.close() } }

await scenario('D1', async (s) => {
  let p = s.page; const a = s.rest; a.down = true; await addEvent(p, 'RIÊNG-A họp'); await out(p); a.down = false
  await addEvent(p, 'KHÁCH hẹn'); await p.close(); p = await s.newPage(); await wait(800)
  ok('D1 chưa ai đăng nhập: khách thấy sự kiện của mình, không thấy của A', /KHÁCH hẹn/.test(await looks(p)) && !/RIÊNG-A/.test(await looks(p)))
  const b = s.become('b', () => {}); await signIn(p, 'b@example.com', 9000); const seen = await looks(p); await shot(p, 'khach-dang-nhap-b')
  ok('D1 khách đăng nhập tài khoản B: sự kiện còn trên màn hình và đã lên tài khoản B', /KHÁCH hẹn/.test(seen) && /KHÁCH hẹn/.test(all(b)), all(b).slice(0, 200))
  ok('D1 … không có chữ nào của A', !/RIÊNG-A/.test(seen + all(b) + (await disk(s))))
  await out(p); s.become('a'); await signIn(p, undefined, 9000); const back = await looks(p)
  ok('D1 A đăng nhập lại: đủ chữ của A, không có chữ của khách', /RIÊNG-A họp/.test(back) && /RIÊNG-A họp/.test(all(a)) && !/KHÁCH/.test(back + all(a)), all(a).match(/.{30}KHÁCH/)?.[0] ?? '')
})

await scenario('D3', async (s) => {
  const p = s.page, w2 = await s.newPage(); await go(w2); await row(w2, 'Bravo').click(); await wait(300); s.rest.updateDelay = 20000; await typeAt(w2, ' RIÊNG-A muộn'); await wait(2600)
  await p.bringToFront(); await go(p, 0); await out(p); await addEvent(p, 'KHÁCH hẹn'); await wait(6000)
  const kept = await disk(s); ok('D3 cửa sổ kia thoát muộn: sự kiện vừa viết vẫn nằm trong kho đang mở', /KHÁCH hẹn/.test(kept)); ok('D3 … và không có chữ nào của A rơi vào đó', !/RIÊNG-A/.test(kept), kept.match(/.{40}RIÊNG-A/)?.[0] ?? '')
  await w2.close(); await p.close(); const q = await s.newPage(); await wait(800); const seen = await looks(q); ok('D3 mở lại app: khách thấy sự kiện, không thấy chữ của A', /KHÁCH hẹn/.test(seen) && !/RIÊNG-A/.test(seen))
})

for (const [name, typed] of [['không có gì đang gõ', false], ['còn chữ đang lưu dở', true]]) await scenario('D6', async (s) => {
  let p = s.page; if (typed) { await row(p, 'Alpha').click(); await wait(300); s.rest.updateDelay = 25000; await typeAt(p, ' RIÊNG-A dở'); await wait(400) } else { await go(p, 0) }
  s.rest.hangLogout = true; await signOut(p); await wait(700); await p.close(); p = await s.newPage(); await wait(2500)
  ok(`D6 máy chủ treo, bấm Đăng xuất rồi đóng app, ${name}: mở lại thì đã đăng xuất`, await isOut(p)); const seen = await looks(p); ok(`D6 ${name}: không đọc được gì của A`, !/Alpha|RIÊNG-A/.test(seen) && !/RIÊNG-A/.test(await disk(s)))
  s.rest.hangLogout = false; s.rest.updateDelay = 0; await signIn(p, undefined, 9000); await go(p); ok(`D6 ${name}: đăng nhập lại thì đủ`, /Alpha/.test(await screen(p)) && (!typed || /RIÊNG-A dở/.test(all(s.rest))), typed ? all(s.rest).match(/alpha[^"]*/)?.[0] : '')
})

await scenario('D6', async (s) => {
  const p = s.page; await go(p, 0); s.rest.hangLogout = true; const ms = await out(p); ok('D6 máy chủ treo mà vẫn để app mở: ra ngay, không bắt chờ', ms < 3000, `${ms} ms`)
  await signIn(p, undefined, 12000); s.rest.hangLogout = false; ok('D6 đăng nhập lại liền: vào được và ở yên trong đó', !(await isOut(p)))
})

/** Hai máy thật: máy 2 đổi mật khẩu thư mục trong lúc máy 1 đã tắt Chrome (phiên và nháp trong bộ nhớ phiên mất) hoặc đã đăng xuất. */
for (const how of ['tắt Chrome', 'đăng xuất']) await scenario('D2', async (s) => {
  let p = s.page; await menu(p, /Bảo mật/); await fill(p, ['pw', P1], ['confirm', P1]); await closed(p); await wait(800); await row(p, 'Alpha').click(); await wait(300)
  s.rest.down = true; await typeAt(p, ' CHƯA GỬI'); await wait(3200); if (how === 'đăng xuất') await out(p); await p.close(); if (how !== 'đăng xuất') await s.sw.evaluate(() => chrome.storage.session.clear())
  ok(`D2 ${how}: trên đĩa không có chữ đọc được`, !/CHƯA GỬI/.test(await s.sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null))))); p = await s.newPage(); ok(`D2 ${how}: mở lại, chưa ai đăng nhập thì không thấy gì`, (await isOut(p)) && !/Công việc|Alpha/.test(await looks(p))); await p.close(); s.rest.down = false
  const change = async (from, to) => { const o = await open({ share: s }); await menu(o.page, /Đổi mật khẩu/); await fill(o.page, ['old', from], ['pw', to], ['confirm', to]); const done = await closed(o.page); await o.close(); return done }
  const changed = await change(P1, P2); let now = P2; if (how === 'đăng xuất') { await change(P2, P3); now = P3 }
  p = await s.newPage(); await signIn(p, undefined, 8000); await escape(p); await go(p); await menu(p, /Mở khóa/); await fill(p, ['pw', now]); const asks = await p.locator('.secure-modal__title', { hasText: FORMER }).waitFor({ timeout: 15000 }).then(() => true, () => false)
  ok(`D2 ${how}: mở khóa bằng mật khẩu mới → hỏi mật khẩu cũ`, changed && asks); if (!asks) return
  await fill(p, ['pw', P1]); const taken = await closed(p); await wait(5000); await shot(p, `lay-lai-sau-khi-${how === 'đăng xuất' ? 'dang-xuat' : 'tat-chrome'}`); let seen = await screen(p); await escape(p); await row(p, 'Alpha').click().catch(() => {}); await wait(500); seen += await prose(p).innerText().catch(() => '')
  ok(`D2 ${how}: gõ đúng mật khẩu lúc viết thì nhận, đọc lại được chữ`, taken && /CHƯA GỬI/.test(seen), JSON.stringify([taken, seen.slice(-200)]))
})

/** N4: phím Tab trong hộp mật khẩu thư mục. */
await scenario('N4', async (s) => {
  const p = s.page; await menu(p, /Bảo mật/); let inside = true; for (let i = 0; i < 12; i++) { await p.keyboard.press(i % 5 === 4 ? 'Shift+Tab' : 'Tab'); inside &&= await p.evaluate(() => !!document.activeElement?.closest('.secure-modal')) }
  ok('N4 Tab 12 lần trong hộp mật khẩu thư mục: con trỏ không ra trang phía sau', inside)
})

console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca không phải là đạt
