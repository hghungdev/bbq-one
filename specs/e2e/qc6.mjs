// Writer audit — QC6: thư mục bị đổi khóa trong lúc nơi khác đang viết (specs/QC6-change-elsewhere.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc6.mjs <dist build bằng .env.example> [thư mục lưu ảnh]
import { open, seed2, shot, prose, ok, wait, results } from './u40-lib.mjs'

const P1 = 'Khoa-thu-muc-2026', P2 = 'Khoa-moi-2027-abc'
const row = (p, t) => p.locator('.note-item__main').filter({ hasText: t }).first()
const typeAt = async (p, t) => { await prose(p).click(); await wait(150); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
const menu = async (p, item) => { await p.locator('.folder-item').filter({ hasText: 'Công việc' }).first().click({ button: 'right' }); await wait(200); await p.locator('[role=menuitem]').filter({ hasText: item }).first().click(); await wait(250) }
const fill = async (p, ...pairs) => { for (const [k, v] of pairs) await p.locator(`#secure-${k}`).fill(v); await p.keyboard.press('Enter') }
const closed = (p) => p.waitForSelector('.secure-modal', { state: 'detached', timeout: 20000 }).then(() => true, () => false)
const go = async (p) => { await p.locator('.shell__rail-item').nth(1).click(); await wait(400) }
const screen = (p) => p.evaluate(() => document.body.innerText)
const WORD = { vi: { secure: /Bảo mật/, unlock: /Mở khóa/, change: /Đổi mật khẩu/, line: /Mở khóa ngay tại đây/ }, en: { secure: /Secure/, unlock: /Unlock/, change: /Change passphrase/, line: /Unlock it here/ } }

/** Y1: cửa sổ mở đã lâu; máy khác vừa viết thêm lên máy chủ. */
async function stale() {
  const s = await open({ online: seed2 })
  try {
    const p = s.page, b = s.rest.db.note_bodies.find((x) => /alpha/.test(x.content)), n = s.rest.db.notes.find((x) => x.id === b.note_id)
    b.content = '<p>alpha MÁY-KHÁC</p>'; b.updated_at = n.updated_at = new Date().toISOString()
    await menu(p, WORD.vi.secure); await fill(p, ['pw', P1], ['confirm', P1]); const done = await closed(p); await wait(800)
    await row(p, 'Alpha').click(); await wait(400); const text = await prose(p).innerText()
    ok('cửa sổ mở đã lâu, bật bảo mật: chữ máy khác vừa viết còn nguyên', done && text === 'alpha MÁY-KHÁC' && /^retronote:1:/.test(b.content), text)
    ok('… không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** Y2, Y6: cửa sổ 1 đang gõ, cửa sổ 2 đổi khóa. `how`: mở khóa ngay ở cửa sổ 1, hay đóng nó rồi mở lại. */
async function typing(secured, how, lang = 'vi') {
  const w = WORD[lang], s = await open({ online: seed2, lang }), name = `${lang}, ${secured ? 'đổi mật khẩu' : 'bật bảo mật'}, ${how}`
  try {
    let p = s.page
    if (secured) { await menu(p, w.secure); await fill(p, ['pw', P1], ['confirm', P1]); await closed(p); await wait(800) }
    const q = await s.newPage(); await go(q)
    await row(p, 'Alpha').click(); await wait(300)
    await menu(q, secured ? w.change : w.secure); for (const [k, v] of secured ? [['old', P1], ['pw', P2], ['confirm', P2]] : [['pw', P1], ['confirm', P1]]) await q.locator(`#secure-${k}`).fill(v)
    await typeAt(p, ' MỘT HAI'); const typing = p.keyboard.type(' BA BỐN CUỐI', { delay: 60 }); await q.keyboard.press('Enter'); await typing; const done = await closed(q); await wait(1500)
    const seen = (await screen(p)), typed = 'alpha MỘT HAI BA BỐN CUỐI'
    ok(`${name}: cửa sổ đang gõ tự khóa, nói rõ còn chữ chờ`, done && !/MỘT|alpha/.test(seen) && w.line.test(seen), seen.slice(0, 300)); await shot(p, `cho-mo-khoa-${lang}`)
    if (how === 'đóng rồi mở lại') { await wait(3000); await p.close(); p = await s.newPage(); await go(p); await wait(1500) }
    await menu(p, w.unlock); await fill(p, ['pw', secured ? P2 : P1]); await closed(p); await wait(2500); await row(p, 'Alpha').click(); await wait(500); const text = await prose(p).innerText()
    // Chữ gõ đúng lúc khung soạn đóng thì chưa vào khung → chỉ so phần đã vào.
    ok(`… mở khóa: đủ chữ đã gõ`, text.startsWith('alpha MỘT HAI') && typed.startsWith(text), text); await wait(3500)
    const kept = await s.store('bbqone_conflict_backups'), all = [...s.rest.db.notes.map((n) => n.title), ...s.rest.db.note_bodies.map((b) => b.content)]
    ok('… máy chủ toàn bản mã, không báo xung đột, hết dòng nhắc', all.every((t) => /^retronote:1:/.test(t)) && kept.length === 0 && !w.line.test(await screen(p)), JSON.stringify([kept.length, all.map((t) => t.slice(0, 14))]))
    ok('… không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** Như hộp đăng nhập (U41): sai mật khẩu thư mục thì báo đúng ngôn ngữ, xóa ô, đặt sẵn con trỏ. */
async function wrong(lang) {
  const w = WORD[lang], s = await open({ online: seed2, lang }), say = lang === 'vi' ? ['Mật khẩu không đúng. Hãy nhập lại.', 'Mật khẩu hiện tại không đúng. Hãy nhập lại.', 'Hai ô mật khẩu mới không khớp. Hãy nhập lại ô xác nhận.'] : ['Wrong password. Please type it again.', 'Your current password is wrong. Please type it again.', 'The two passwords do not match. Please confirm it again.']
  try {
    const p = s.page, err = p.locator('.secure-modal__err'), at = () => p.evaluate(() => document.activeElement?.id), val = (k) => p.locator(`#secure-${k}`).inputValue()
    await menu(p, w.secure); await fill(p, ['pw', P1], ['confirm', `${P1}x`]); await err.waitFor(); await wait(150)
    ok(`${lang}: bật bảo mật, hai ô không khớp → chỉ xóa ô xác nhận`, (await err.innerText()) === say[2] && (await val('confirm')) === '' && (await val('pw')) === P1 && (await at()) === 'secure-confirm', JSON.stringify([await err.innerText(), await at()]))
    await fill(p, ['confirm', P1]); await closed(p); await wait(600); await menu(p, w.change); await fill(p, ['old', 'sai-bet-2026'], ['pw', P2], ['confirm', P2]); await err.waitFor(); await wait(150)
    ok(`${lang}: đổi mật khẩu, sai mật khẩu hiện tại → chỉ xóa ô đó, con trỏ ở đó`, (await err.innerText()) === say[1] && (await val('old')) === '' && (await val('pw')) === P2 && (await at()) === 'secure-old', JSON.stringify([await err.innerText(), await at()]))
    await p.reload(); await wait(1500); await go(p); await menu(p, w.unlock); await fill(p, ['pw', 'sai-bet-2026']); await err.waitFor(); await wait(150); await shot(p, `sai-mat-khau-thu-muc-${lang}`)
    ok(`${lang}: mở khóa sai → ô trống thật, con trỏ sẵn ở đó`, (await err.innerText()) === say[0] && (await val('pw')) === '' && (await at()) === 'secure-pw' && !(await p.locator('#secure-pw').getAttribute('placeholder')), JSON.stringify([await err.innerText(), await at()]))
    await fill(p, ['pw', P1]); ok(`${lang}: gõ lại đúng → mở được`, await closed(p))
  } finally { await s.close() }
}

const all = { wrongVi: () => wrong('vi'), wrongEn: () => wrong('en'), stale, passHere: () => typing(true, 'mở khóa ngay đó'), passHereEn: () => typing(true, 'mở khóa ngay đó', 'en'), passClosed: () => typing(true, 'đóng rồi mở lại'), secureHere: () => typing(false, 'mở khóa ngay đó'), secureClosed: () => typing(false, 'đóng rồi mở lại') }
const only = process.env.ONLY?.split(',')
for (const [k, f] of Object.entries(all)) if (!only || only.includes(k)) await f().catch((e) => ok(`${k} chạy được`, false, e.message.split('\n')[0]))
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
