// Writer audit — QC8: đăng xuất không để lại gì đọc được; mở khóa bằng mật khẩu mới không mất chữ cũ (specs/QC8-sign-out-and-former-key.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc8.mjs <dist build bằng .env.example> [thư mục lưu ảnh]
import { F1, FOLDER, id, iso, note, ok, open, prose, results, seed2, shot, signIn, signOut, wait } from './u40-lib.mjs'

const P1 = 'Khoa-thu-muc-2026', P2 = 'Khoa-moi-2027-abc'
const WORD = {
  vi: { secure: /Bảo mật/, unlock: /Mở khóa/, change: /Đổi mật khẩu/, former: 'Lấy lại chữ viết trước đó', wrong: 'Mật khẩu không đúng. Hãy nhập lại.', skip: 'Bỏ phần này', later: 'Chưa hỏi được máy chủ xem mật khẩu này đã đổi chưa. Chờ vài giây rồi bấm lại.' },
  en: { secure: /Secure/, unlock: /Unlock/, change: /Change passphrase/, former: 'Get back earlier text', wrong: 'Wrong password. Please type it again.', skip: 'Discard it', later: 'Could not ask the server yet whether this password was changed. Wait a few seconds and try again.' },
}
const go = async (p, n = 1) => { await p.locator('.shell__rail-item').nth(n).click(); await wait(400) }
const row = (p, t) => p.locator('.note-item__main').filter({ hasText: t }).first()
const menu = async (p, item) => { await p.locator('.folder-item').filter({ hasText: 'Công việc' }).first().click({ button: 'right' }); await wait(200); await p.locator('[role=menuitem]').filter({ hasText: item }).first().click(); await wait(250) }
const fill = async (p, ...pairs) => { for (const [k, v] of pairs) await p.locator(`#secure-${k}`).fill(v); await p.keyboard.press('Enter') }
const closed = (p) => p.waitForSelector('.secure-modal', { state: 'detached', timeout: 20000 }).then(() => true, () => false)
const screen = (p) => p.evaluate(() => document.body.innerText)
const typeAt = async (p, t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
/** Tạo sự kiện hôm nay. `times` > 1: lặp hằng tuần. */
const addEvent = async (p, title, times = 1) => {
  await go(p, 0); await p.locator('.cal-cell--today').first().click(); await p.waitForSelector('.cal-form__title'); await p.locator('.cal-form__title').fill(title)
  if (times > 1) { await p.locator('.cal-form__segment').nth(1).click(); await p.locator('.cal-form__count').fill(String(times)) }
  await p.locator('.cal-form__title').press('Enter'); await wait(500)
}
const escape = async (p) => { for (let i = 0; i < 2; i++) { await p.keyboard.press('Escape'); await wait(300) } }
/** Mọi kho mà màn hình, thanh địa chỉ và file sao lưu đọc (trừ ngăn cất riêng theo tài khoản). */
const disk = (s) => s.sw.evaluate(async () => { const { bbqone_foreign_stash_v1: _a, bbqone_conflict_backups: _b, ...rest } = await chrome.storage.local.get(null); return JSON.stringify(rest) })
const settle = async (p) => { for (let i = 0; i < 60 && (await p.locator('.account__sign-in').count()) === 0; i++) await wait(250) }
/** Nhìn cả hai mục, rồi mở lại app và nhìn lần nữa. */
const looks = async (s, p) => { let seen = ''; for (const n of [0, 1]) { await go(p, n); seen += await screen(p) } const q = await s.newPage(); for (const n of [0, 1]) { await go(q, n); seen += await screen(q) } await q.close(); return seen }

/** A2: máy chủ không tới được / trả lời chậm, tạo và sửa đồ rồi đăng xuất. */
async function leave(slow) {
  const s = await open({ online: seed2 }), p = s.page, name = slow ? 'máy chủ chậm 9 giây' : 'mất mạng'
  try {
    if (slow) s.rest.delay = 9000; else s.rest.down = true
    if (!slow) { await row(p, 'Alpha').click(); await wait(300); await typeAt(p, ' RIÊNG-A'); await wait(3000) }
    await addEvent(p, 'RIÊNG-A họp'); await escape(p); const t = Date.now(); await signOut(p); await settle(p); const took = Date.now() - t; await wait(1500)
    const seen = await looks(s, p), kept = await disk(s); await go(p, 0); await shot(p, `da-dang-xuat-${slow ? 'cham' : 'mat-mang'}`)
    ok(`A2 ${name}: đăng xuất rồi không màn hình nào, kho nào còn chữ của người vừa thoát`, !/RIÊNG-A/.test(seen) && !/RIÊNG-A/.test(kept), `${kept.match(/.{40}RIÊNG-A/)?.[0] ?? ''} ${seen.match(/.{20}RIÊNG-A/)?.[0] ?? ''}`)
    ok(`A2 ${name}: không bắt chờ quá 6 giây`, took < 6500, `${took} ms`)
    const badge = await p.locator('.sync-pending-badge__bubble').innerText().catch(() => ''); ok(`A2 ${name}: vẫn báo còn mục chưa gửi`, Number(badge) >= 1, badge)
    s.rest.down = false; s.rest.delay = 0; await signIn(p, undefined, 9000); await go(p, 0); const back = await screen(p)
    const sent = s.rest.db.calendar_events.filter((e) => e.title === 'RIÊNG-A họp').length, body = s.rest.db.note_bodies.find((b) => /alpha/.test(b.content))?.content ?? ''
    ok(`A2 ${name}: đăng nhập lại thì hiện lại, tự gửi, đúng một bản`, /RIÊNG-A họp/.test(back) && sent === 1 && (slow || /RIÊNG-A/.test(body)), JSON.stringify([sent, body]))
    ok(`A2 ${name}: không báo xung đột`, (await s.store('bbqone_conflict_backups')).length === 0)
  } finally { await s.close() }
}

/** A4: chuỗi 20 lần, máy chủ chậm, đăng xuất / đóng cửa sổ ngay. */
async function series(how) {
  const s = await open({ online: seed2 }); let p = s.page
  try {
    s.rest.delay = 1500; await addEvent(p, 'Chuỗi RIÊNG-A', 20)
    if (how === 'đăng xuất') { await escape(p); await signOut(p); await settle(p); await wait(1000); ok('A4 đăng xuất giữa chuỗi: không còn chữ nào', !/RIÊNG-A/.test(await looks(s, p)) && !/RIÊNG-A/.test(await disk(s))); s.rest.delay = 0; await signIn(p, undefined, 12000) }
    else { await p.close(); s.rest.delay = 0; p = await s.newPage(); await wait(12000) }
    const all = s.rest.db.calendar_events.filter((e) => e.title === 'Chuỗi RIÊNG-A')
    ok(`A4 tạo 20 sự kiện lặp rồi ${how} ngay: đủ 20, không trùng, một chuỗi`, all.length === 20 && new Set(all.map((e) => e.event_date)).size === 20 && new Set(all.map((e) => e.series_id)).size === 1, String(all.length))
  } finally { await s.close() }
}

/** Hai máy thật (hai hồ sơ Chrome): máy 2 đổi mật khẩu thư mục trong lúc máy 1 đang gõ trong đó. */
async function twoDevices(lang, theme, end) {
  const w = WORD[lang], s = await open({ online: seed2, lang, theme }), name = `${lang} ${theme}`; let other = null
  try {
    let p = s.page; await menu(p, w.secure); await fill(p, ['pw', P1], ['confirm', P1]); await closed(p); await wait(800); await row(p, 'Alpha').click(); await wait(300)
    other = await open({ share: s, lang }); await menu(other.page, w.change); await fill(other.page, ['old', P1], ['pw', P2], ['confirm', P2]); const changed = await closed(other.page); await other.close(); other = null
    await typeAt(p, ' CHỮ CUỐI'); await wait(5000); const locked = !/CHỮ CUỐI/.test(await screen(p)); await p.close(); await wait(300)
    ok(`A3 ${name}: máy kia đổi mật khẩu, cửa sổ đang gõ tự khóa; trên đĩa không có chữ đọc được`, changed && locked && !/CHỮ CUỐI/.test(await disk(s)), JSON.stringify([changed, locked]))
    p = await s.newPage(); await go(p); await menu(p, w.unlock); await fill(p, ['pw', P2]); await p.waitForSelector('#secure-pw', { state: 'detached', timeout: 15000 }).catch(() => {})
    await p.locator('.secure-modal__title', { hasText: w.former }).waitFor({ timeout: 15000 }); await wait(400); await shot(p, `mat-khau-cu-${lang}-${theme}`)
    ok(`A3 ${name}: mở khóa bằng mật khẩu mới → hỏi mật khẩu cũ, con trỏ ở sẵn trong ô`, (await p.evaluate(() => document.activeElement?.id)) === 'secure-pw', await p.evaluate(() => document.activeElement?.id))
    await fill(p, ['pw', 'sai-bet-2026']); await p.locator('.secure-modal__err').waitFor(); await wait(200)
    ok(`A3 ${name}: sai mật khẩu cũ → báo sai, xóa ô, con trỏ ở lại`, (await p.locator('.secure-modal__err').innerText()) === w.wrong && (await p.locator('#secure-pw').inputValue()) === '' && (await p.evaluate(() => document.activeElement?.id)) === 'secure-pw'); await shot(p, `mat-khau-cu-sai-${lang}-${theme}`)
    if (end === 'bỏ') {
      await p.locator('.secure-modal__skip').click(); await wait(500); await shot(p, `bo-chu-cu-${lang}-${theme}`); await p.getByRole('button', { name: w.skip }).last().click(); await wait(800)
      await p.close(); p = await s.newPage(); await go(p); await menu(p, w.unlock); await fill(p, ['pw', P2]); await closed(p); await wait(2500)
      ok(`A3 ${name}: chọn bỏ → không hỏi lại lần mở khóa sau`, (await p.locator('.secure-modal').count()) === 0)
    } else {
      await fill(p, ['pw', P1]); const done = await closed(p); await wait(2500); await row(p, 'Alpha').click(); await wait(500); const text = await prose(p).innerText(); await wait(3500)
      const all = [...s.rest.db.notes.map((n) => n.title), ...s.rest.db.note_bodies.map((b) => b.content)]
      ok(`A3 ${name}: đúng mật khẩu cũ → chữ có lại đủ`, done && text === 'alpha CHỮ CUỐI', text)
      ok(`A3 ${name}: máy chủ toàn bản mã, không báo xung đột`, all.every((t) => /^retronote:1:/.test(t)) && (await s.store('bbqone_conflict_backups')).length === 0, JSON.stringify([(await s.store('bbqone_conflict_backups')).length]))
      other = await open({ share: s, lang }); await menu(other.page, w.unlock); await fill(other.page, ['pw', P2]); await closed(other.page); await wait(1500); await row(other.page, 'Alpha').click(); await wait(500)
      ok(`A3 ${name}: máy thứ hai đọc được chữ đó bằng mật khẩu mới`, (await prose(other.page).innerText()) === 'alpha CHỮ CUỐI', await prose(other.page).innerText().catch(() => '(không mở được)'))
    }
    ok(`A3 ${name}: không lỗi console`, s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await other?.close(); await s.close() }
}

/** A1 + A5: 30 ghi chú; mở khóa bằng mật khẩu mới lúc máy chủ trục trặc. */
async function flood() {
  const w = WORD.vi, many = (r) => { r.db.folders.push({ ...FOLDER(F1, 'Công việc'), user_id: 'x' }); for (let i = 1; i <= 30; i++) { const x = note(i, `Ghi chú ${i}`, `<p>gốc ${i}</p>`); for (const [t, v] of [['notes', x.n], ['note_bodies', x.b]]) { const { __synced, ...q } = v; r.db[t].push({ ...q, synced_at: iso, user_id: 'x' }) } } }
  const s = await open({ online: many }), p = s.page; let other = null
  try {
    await menu(p, w.secure); await fill(p, ['pw', P1], ['confirm', P1]); await closed(p); await wait(1000)
    const real = { id: 'that', kind: 'note_body', row: { id: id(999), note_id: id(1), label: '', content: 'BẢN-CẤT-THẬT' }, at: iso, lost: 'mine', owner: '11111111-1111-4111-8111-111111111111' }
    await s.sw.evaluate((e) => chrome.storage.local.set({ bbqone_conflict_backups: [e] }), real)
    other = await open({ share: s }); await menu(other.page, w.change); await fill(other.page, ['old', P1], ['pw', P2], ['confirm', P2]); await closed(other.page); await other.close(); other = null
    s.rest.refuse = (m, t) => m === 'GET' && /^note/.test(t) && { status: 503 }
    await p.evaluate(() => window.dispatchEvent(new Event('offline'))); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(9000); await escape(p) // hộp xung đột tự mở vì có bản cất thật
    await menu(p, w.unlock); await fill(p, ['pw', P2]); const opened = await closed(p); await wait(500); s.rest.refuse = null; await wait(9000); await escape(p) // hộp xung đột tự mở vì có bản cất thật
    const kept = await s.store('bbqone_conflict_backups')
    ok('A1 mở khóa bằng mật khẩu mới lúc chưa tải được ghi chú: không có dòng xung đột giả, bản cất thật còn nguyên', opened && kept.length === 1 && kept[0].id === 'that', JSON.stringify([opened, kept.length]))
    ok('A1 … máy chủ không bị ghi đè lần nào', s.rest.log.filter((l) => /^update/.test(l)).length === 0, s.rest.log.slice(-3).join())
  } finally { await other?.close(); await s.close() }
}

/** A5: máy này chưa biết mật khẩu đã đổi, hỏi máy chủ mất 6 giây. */
async function slowAsk(lang) {
  const w = WORD[lang], s = await open({ online: seed2, lang }), p = s.page; let other = null
  try {
    await menu(p, w.secure); await fill(p, ['pw', P1], ['confirm', P1]); await closed(p); await wait(800); await p.reload(); await wait(1500); await go(p)
    other = await open({ share: s, lang }); await menu(other.page, w.change); await fill(other.page, ['old', P1], ['pw', P2], ['confirm', P2]); await closed(other.page); await other.close(); other = null
    s.rest.getDelay = 6000; await menu(p, w.unlock); await fill(p, ['pw', P2]); await p.locator('.secure-modal__err').waitFor({ timeout: 8000 }); await shot(p, `chua-hoi-duoc-${lang}`)
    ok(`A5 ${lang}: mạng chậm → nói chưa hỏi được, giữ nguyên chữ trong ô`, (await p.locator('.secure-modal__err').innerText()) === w.later && (await p.locator('#secure-pw').inputValue()) === P2, await p.locator('.secure-modal__err').innerText())
    s.rest.getDelay = 0; await wait(5000); await p.locator('#secure-pw').press('Enter'); ok(`A5 ${lang}: bấm lại thì mở được`, await closed(p))
  } finally { await other?.close(); await s.close() }
}

const all = { offline: () => leave(false), slow: () => leave(true), seriesOut: () => series('đăng xuất'), seriesClose: () => series('đóng cửa sổ'), former: () => twoDevices('vi', 'light', 'lấy lại'), formerEn: () => twoDevices('en', 'dark', 'lấy lại'), formerSkip: () => twoDevices('vi', 'dark', 'bỏ'), flood, askVi: () => slowAsk('vi'), askEn: () => slowAsk('en') }
const only = process.env.ONLY?.split(',')
for (const [k, f] of Object.entries(all)) if (!only || only.includes(k)) await f().catch((e) => ok(`${k} chạy được`, false, e.message.split('\n').slice(0, 3).join(' ')))
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
