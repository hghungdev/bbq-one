// Writer audit — QC10: kho do bản ≤ 2.5.1 để lại, bỏ dở bước mã, tên ghi chú của phiên trước (specs/QC10-old-store.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc10.mjs <dist build bằng .env.example> [thư mục lưu ảnh] [chỉ chạy nhóm, vd OLD,TITLE]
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
const banner = (p) => p.locator('.old-rows'), TEXT = { vi: { kept: /Dữ liệu cũ vẫn được giữ trên máy này/, offer: /còn 2 mục viết trước khi cập nhật/ }, en: { kept: /Older data is still kept on this device/, offer: /still has 2 item\(s\) written before the update/ } }

for (const rows of [false, true]) await scenario('OLD', rows ? 'kho cũ còn đồ' : 'kho cũ trống', async (s) => {
  const name = rows ? 'A đã đăng xuất từ bản cũ, kho còn đồ' : 'A đã đăng xuất từ bản cũ, kho trống', a = s.rest; let p = s.page
  await go(p, 0); await out(p); await p.close(); await as251(s, rows); p = await s.newPage()
  if (rows) { ok(`OLD ${name}: chưa ai đăng nhập thì không thấy gì cũ, chỉ có dòng báo`, !/CŨ-/.test((await looks(p)) + (await disk(s))) && TEXT.vi.kept.test(await banner(p).innerText())); await shot(p, 'dong-bao-chua-dang-nhap') } else ok(`OLD ${name}: không báo gì`, (await banner(p).count()) === 0)
  await addEvent(p, 'KHÁCH hẹn'); await p.close(); p = await s.newPage(); ok(`OLD ${name}: khách viết, đóng mở lại vẫn thấy`, /KHÁCH hẹn/.test(await looks(p)))
  const b = s.become('b', () => {}); await signIn(p, 'b@example.com', 7000); const seen = await looks(p); ok(`OLD ${name}: khách đăng nhập B: đủ, và lên tài khoản B`, /KHÁCH hẹn/.test(seen) && /KHÁCH hẹn/.test(all(b)), all(b).slice(0, 160)); ok(`OLD ${name}: B không nhận gì cũ`, !/CŨ-/.test(seen + all(b) + (await disk(s))))
  if (rows) { ok('OLD B được báo là còn dữ liệu cũ, không có nút lấy', TEXT.vi.kept.test(await banner(p).innerText()) && (await banner(p).locator('.ds-text-action').count()) === 0); await banner(p).locator('button').last().click(); await wait(300); ok('OLD B bấm ×: hết báo', (await banner(p).count()) === 0) }
  await out(p); s.become('a'); await signIn(p, undefined, 7000); const back = await looks(p); ok(`OLD ${name}: A về, không có chữ của khách`, !/KHÁCH/.test(back + all(a)) && /Alpha/.test(back), all(a).match(/.{30}KHÁCH/)?.[0] ?? '')
  if (!rows) return
  ok('OLD A về: được hỏi, chưa bấm thì chưa vào', TEXT.vi.offer.test(await banner(p).innerText()) && !/CŨ-/.test(back + all(a))); await shot(p, 'dong-bao-tai-khoan-cu'); await banner(p).locator('.ds-text-action').click(); await wait(400); const ask = await p.locator('.retro-confirm').innerText(); await shot(p, 'hop-hoi')
  ok('OLD hộp hỏi nói số mục, ngày viết, và có thể lẫn của người khác; không lộ tên', /2 mục cũ/.test(ask) && /20.*24/.test(ask) && /người dùng chung máy/.test(ask) && !/CŨ-/.test(ask), ask.replace(/\n/g, ' | ')); await p.keyboard.press('Escape'); await wait(400); ok('OLD Esc: chưa lấy gì, dòng báo còn', !/CŨ-/.test(all(a)) && (await banner(p).count()) === 1)
  await banner(p).locator('button').last().click(); await wait(300); await p.locator('.shell__header-right button').nth(2).click(); await wait(500); const inSettings = p.locator('.settings-panel').getByRole('button', { name: 'Lấy lại…' }); ok('OLD đóng dòng báo rồi vẫn lấy lại được trong Cài đặt', (await banner(p).count()) === 0 && (await inSettings.count()) === 1); await inSettings.scrollIntoViewIfNeeded(); await shot(p, 'cai-dat')
  await inSettings.click(); await wait(400); await p.locator('.retro-confirm .ds-primary').click(); await wait(6000); await escape(p); const got = await looks(p); ok('OLD bấm Đưa vào tài khoản: hiện ra và lên máy chủ, mỗi thứ một bản', ['CŨ-lịch', 'CŨ-mục', 'CŨ-tên'].every((w) => got.includes(w)) && ['CŨ-lịch', 'CŨ-mục', 'CŨ-tên', 'CŨ-thân'].every((w) => all(a).split(w).length === 2), JSON.stringify(['CŨ-lịch', 'CŨ-mục', 'CŨ-tên', 'CŨ-thân'].map((w) => [w, got.includes(w), all(a).split(w).length - 1]))); ok('OLD … hết báo, hết phần cất riêng', (await kept(s, 'bbqone_old_rows')) === 'null' && (await banner(p).count()) === 0)
  ok('OLD không có lỗi trong console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
})

await scenario('OLD2', 'nhận về lúc mất mạng, chữ Anh, nền tối', async (s) => {
  let p = s.page; await go(p, 0); await signOutEn(p); await p.close(); await as251(s, true); p = await s.newPage(); ok('OLD2 chữ Anh: dòng báo', TEXT.en.kept.test(await banner(p).innerText())); await shot(p, 'dong-bao-en-dark'); await banner(p).locator('.ds-text-action').click(); await wait(400); ok('OLD2 nút Sign in mở hộp đăng nhập', (await p.locator('input[type="email"]').count()) === 1); await escape(p)
  await p.locator('.login-modal button, .login-modal__close').first().click().catch(() => {}); await wait(200); if (await p.locator('input[type="email"]').count()) await p.locator('input[type="email"]').press('Escape'); await wait(200); if (await p.locator('input[type="email"]').count()) { await p.reload(); await p.waitForSelector('.shell__rail-item'); await wait(900) }
  await signIn(p, undefined, 6000); s.rest.down = true; await banner(p).locator('.ds-text-action').click(); await wait(400); await shot(p, 'hop-hoi-en-dark'); await p.locator('.retro-confirm .ds-primary').click(); await wait(2500); const seen = await looks(p); ok('OLD2 máy chủ không trả lời: vẫn hiện ngay từ máy', /CŨ-lịch/.test(seen) && /CŨ-tên/.test(seen)); await p.close(); s.rest.down = false; p = await s.newPage(); await wait(6000); ok('OLD2 có mạng lại, mở app: lên máy chủ, một bản', ['CŨ-lịch', 'CŨ-tên', 'CŨ-thân'].every((w) => all(s.rest).split(w).length === 2), JSON.stringify(['CŨ-lịch', 'CŨ-tên', 'CŨ-thân'].map((w) => all(s.rest).split(w).length - 1)))
}, { lang: 'en', theme: 'dark' })
async function signOutEn(p) { await signOut(p); for (let i = 0; i < 80 && !(await isOut(p)); i++) await wait(100) }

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
