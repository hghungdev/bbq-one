// Writer audit — QC5: đổi khóa thư mục khi còn ghi chú chưa gửi / cửa sổ khác đang mở (specs/QC5-folder-key-change.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc5.mjs <dist build bằng .env.example> [thư mục lưu ảnh]
import { open, seed2, shot, prose, title, add, ok, wait, results } from './u40-lib.mjs'

const P1 = 'Khoa-thu-muc-2026', P2 = 'Khoa-moi-2027-abc'
const row = (p, t) => p.locator('.note-item__main').filter({ hasText: t }).first()
const names = async (p) => (await p.locator('.note-item__main').allInnerTexts()).map((x) => x.split('\n')[0])
const typeAt = async (p, t) => { await prose(p).click(); await wait(150); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
const menu = async (p, name, item) => { await p.locator('.folder-item').filter({ hasText: name }).first().click({ button: 'right' }); await wait(200); await p.locator('[role=menuitem]').filter({ hasText: item }).first().click(); await wait(250) }
const fill = async (p, ...pairs) => { for (const [k, v] of pairs) await p.locator(`#secure-${k}`).fill(v); await p.keyboard.press('Enter') }
const closed = (p) => p.waitForSelector('.secure-modal', { state: 'detached', timeout: 15000 }).then(() => true, () => false)
const unlock = async (p, pw) => { await menu(p, 'Công việc', /Mở khóa/); await fill(p, ['pw', pw]); return closed(p) }
const sealed = (r) => [...r.db.notes.map((n) => n.title), ...r.db.note_bodies.map((b) => b.content)].every((t) => /^retronote:1:/.test(t))
const goNotes = async (p) => { await p.locator('.shell__rail-item').nth(1).click(); await wait(400) }

/** Hai cửa sổ: cửa sổ 1 đang gõ dở ghi chú của thư mục, cửa sổ 2 bật bảo mật cho thư mục đó. */
async function twoWindows() {
  const s = await open({ online: seed2 })
  try {
    const p = s.page, q = await s.newPage(); await goNotes(q)
    await row(p, 'Alpha').click(); await wait(300); await typeAt(p, ' GÕ-DỞ')
    const leaks = []; const handle = s.rest.handle; let on = false
    s.rest.handle = (r) => { const b = r.request().postData() ?? ''; if (on && /GÕ-DỞ|alpha|bravo/.test(b)) leaks.push(r.request().url().split('/v1/')[1]); return handle(r) }
    await menu(q, 'Công việc', /Bảo mật/); await fill(q, ['pw', P1], ['confirm', P1]); const done = await closed(q); on = true; await wait(3500)
    ok('hai cửa sổ: bật bảo mật ở cửa sổ 2 xong', done && s.rest.db.folders.find((f) => f.name === 'Công việc').is_secure)
    ok('… cửa sổ 1 tự khóa: không còn ghi chú nào của thư mục trên màn hình', (await names(p)).length === 0 && !/GÕ-DỞ|alpha/.test(await p.evaluate(() => document.body.innerText)), (await names(p)).join())
    await shot(p, 'cua-so-1-tu-khoa')
    ok('… không gì lên máy chủ ở dạng đọc được sau đó, máy chủ toàn bản mã', leaks.length === 0 && sealed(s.rest), JSON.stringify(leaks))
    const open1 = await unlock(p, P1); await wait(2500); if (!(await prose(p).count()) || !/alpha/.test(await prose(p).innerText())) await row(p, 'Alpha').click(); await wait(600)
    const kept = `${await p.evaluate(() => document.body.innerText)}`
    ok('… cửa sổ 1 mở khóa: chữ gõ dở vẫn còn', open1 && /GÕ-DỞ/.test(kept), kept.slice(-200)); await shot(p, 'cua-so-1-mo-lai'); await wait(3000)
    ok('… và lên máy chủ dạng bản mã', leaks.length === 0 && sealed(s.rest), JSON.stringify(leaks))
    ok('… không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** Đổi mật khẩu khi còn ghi chú tạo lúc mất mạng, đóng popup trước khi máy chủ trả lời. */
async function closeAtChange() {
  const s = await open({ online: seed2 })
  try {
    let p = s.page
    await menu(p, 'Công việc', /Bảo mật/); await fill(p, ['pw', P1], ['confirm', P1]); await closed(p); await wait(600)
    s.rest.down = true; await s.ctx.setOffline(true); await wait(300)
    for (const x of ['Một', 'Hai']) { await add(p); await title(p).fill(`Mới ${x}`); await p.keyboard.press('Enter'); await wait(300); await typeAt(p, `thân ${x}`); await wait(2400) }
    s.rest.refuse = (m, t) => m === 'POST' && /^note/.test(t) && { status: 503 } // ghi chú mới chưa kịp gửi trước khi đổi khóa
    s.rest.down = false; s.rest.rekeyDelay = 1500; const before = s.rest.db.folders[0].secure_salt
    await s.ctx.setOffline(false); await wait(100)
    await menu(p, 'Công việc', /Đổi mật khẩu/); await fill(p, ['old', P1], ['pw', P2], ['confirm', P2])
    for (let i = 0; i < 100 && s.rest.db.folders[0].secure_salt === before; i++) await wait(50)
    await p.close(); s.rest.rekeyDelay = 0; await wait(500)
    ok('đóng popup trước khi nghe trả lời: máy chủ đã đổi khóa, chưa có ghi chú mới', s.rest.db.folders[0].secure_salt !== before && s.rest.db.notes.length === 2, s.rest.db.notes.length); s.rest.refuse = null
    p = await s.newPage(); await goNotes(p); await wait(5000); const opened = await unlock(p, P2); await wait(1500)
    const list = await names(p); const read = []
    for (const t of ['Mới Một', 'Mới Hai', 'Alpha']) { await row(p, t).click({ timeout: 2000 }).catch(() => {}); await wait(400); read.push(await prose(p).innerText({ timeout: 2000 }).catch(() => '—')) }
    ok('… mở lại bằng mật khẩu mới: đọc được đủ ghi chú, kể cả ghi chú chưa gửi', opened && read.join() === 'thân Một,thân Hai,alpha', JSON.stringify([list, read])); await shot(p, 'doi-mat-khau')
    ok('… lên máy chủ đủ 4 ghi chú, toàn bản mã, không báo xung đột', s.rest.db.notes.length === 4 && sealed(s.rest) && (await s.store('bbqone_conflict_backups')).length === 0, s.rest.db.notes.length)
  } finally { await s.close() }
}

/** Ghi chú đã hỏng từ bản trước (bản mã của mật khẩu đã bỏ): thư mục vẫn mở được, ghi chú đó nói rõ. */
async function brokenNote(lang) {
  const s = await open({ online: seed2, lang })
  try {
    let p = s.page; const F = lang === 'vi' ? [/Bảo mật/, /Mở khóa/] : [/Secure/, /Unlock/]
    await menu(p, 'Công việc', F[0]); await fill(p, ['pw', P1], ['confirm', P1]); await closed(p); await wait(800); await p.close()
    const bad = s.rest.db.notes.find((n) => /0001$/.test(n.id)); bad.title = bad.title.slice(0, -6) + 'AAAA=='; bad.updated_at = new Date().toISOString()
    p = await s.newPage(); await goNotes(p); await wait(2500); await menu(p, 'Công việc', F[1]); await fill(p, ['pw', P1]); const opened = await closed(p); await wait(1500)
    const list = await names(p), text = lang === 'vi' ? /Không mở được/ : /Can't open/
    ok(`${lang}: một ghi chú hỏng không chặn cả thư mục; danh sách nói rõ ghi chú nào`, opened && list.length === 2 && list.some((x) => text.test(x)) && list.includes('Bravo'), JSON.stringify([opened, list])); await shot(p, `hong-${lang}`)
    await row(p, text).click(); await wait(400)
    ok(`${lang}: … bấm vào nó không đưa ký tự mã hóa lên màn hình`, !/retronote/.test(await p.evaluate(() => document.body.innerText)) && /bravo/.test(await prose(p).innerText()))
  } finally { await s.close() }
}

const all = { twoWindows, closeAtChange, 'broken-vi': () => brokenNote('vi'), 'broken-en': () => brokenNote('en') }
for (const [k, f] of Object.entries(all)) await f().catch((e) => ok(`${k} chạy được`, false, e.message.split('\n')[0]))
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
