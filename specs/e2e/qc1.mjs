// Writer audit — QC1: đóng cửa sổ sớm, máy chủ lỗi, hai nơi cùng sửa → không mất chữ (specs/QC1-no-lost-text.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc1.mjs <dist build bằng .env.example> [thư mục lưu ảnh]
import { open, seed2, signOut, shot, add, prose, list, note, seedNotes, id, F1, FOLDER, ok, wait, results } from './u40-lib.mjs'

const row = (p, t) => p.locator('.note-item__main').filter({ hasText: t }).first()
const typeAt = async (p, t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
const notesTab = async (s) => { const p = await s.newPage(); await p.locator('.shell__rail-item').nth(1).click(); await wait(400); return p }
const bodyOf = (rest, t) => { const n = rest.db.notes.filter((x) => x.title === t); return n.length === 1 ? rest.db.note_bodies.filter((b) => b.note_id === n[0].id).map((b) => b.content).join('|') : `${n.length} ghi chú` }
const sessionText = (s) => s.sw.evaluate(async () => JSON.stringify(await chrome.storage.session.get(null)))

async function closeEarly() {
  for (const [delay, stay] of [[300, 0], [300, 300], [600, 500], [1500, 200]]) {
    const s = await open({ online: seed2 })
    try {
      const { rest, page: p } = s
      rest.delay = rest.updateDelay = rest.getDelay = delay
      await add(p); await wait(200)
      await p.keyboard.type('Mua sữa cho bé', { delay: 40 }); await p.keyboard.press('Enter'); await p.keyboard.type('hai hộp ít đường', { delay: 40 })
      await wait(stay); await p.close(); await wait(delay * 2 + 400); rest.delay = rest.updateDelay = rest.getDelay = 0
      const q = await notesTab(s); await wait(2500)
      const shown = await list(q)
      ok(`Đã đăng nhập, mạng ${delay} ms: gõ ghi chú mới rồi đóng sau ${stay} ms → đủ tên + nội dung, đúng một bản`, bodyOf(rest, 'Mua sữa cho bé') === '<p>hai hộp ít đường</p>' && rest.db.notes.length === 3 && shown.includes('Mua sữa cho bé'), JSON.stringify([rest.db.notes.map((n) => n.title), bodyOf(rest, 'Mua sữa cho bé')]))
      ok(`… lưu xong thì nháp đã dọn (${delay} ms)`, !/note_editor_draft/.test(await sessionText(s)))
    } finally { await s.close() }
  }
}

async function refused() {
  const s = await open({ online: seed2 })
  try {
    const { rest } = s; let p = s.page
    rest.refuse = (m) => m !== 'GET' && { status: 500 }
    await row(p, 'Alpha').click(); await wait(200); await typeAt(p, ' CHỮ-A'); await row(p, 'Bravo').click(); await wait(200); await typeAt(p, ' CHỮ-B')
    await add(p); await wait(200); await p.keyboard.type('Tạo khi lỗi'); await p.keyboard.press('Enter'); await p.keyboard.type('vẫn còn'); await wait(300)
    await p.close(); rest.refuse = null; p = await notesTab(s); await wait(7500)
    ok('Máy chủ lỗi 500: sửa hai ghi chú, tạo một ghi chú rồi đóng → mở lại còn cả ba, đều lên máy chủ', bodyOf(rest, 'Alpha') === '<p>alpha CHỮ-A</p>' && bodyOf(rest, 'Bravo') === '<p>bravo CHỮ-B</p>' && bodyOf(rest, 'Tạo khi lỗi') === '<p>vẫn còn</p>', JSON.stringify(rest.db.note_bodies.map((b) => b.content)))
    // máy chủ từ chối hẳn (không phải lỗi mạng) rồi đăng xuất
    rest.refuse = (m, t) => t.startsWith('rpc/') && { status: 400, code: '23514' }
    await row(p, 'Alpha').click(); await wait(200); await typeAt(p, ' BỊ-TỪ-CHỐI'); await wait(2600)
    await shot(p, 'loi-luu')
    await signOut(p); await wait(800)
    const ask = await p.locator('.retro-confirm').innerText().catch(() => '')
    await shot(p, 'hoi-dang-xuat')
    await p.keyboard.press('Escape'); await wait(500)
    const still = await prose(p).innerText()
    ok('Còn chữ máy chủ không nhận mà bấm Đăng xuất: hỏi trước; Esc → ở lại, chữ còn', /Còn chữ chưa lưu/.test(ask) && /BỊ-TỪ-CHỐI/.test(still), JSON.stringify([ask, still]))
    rest.refuse = null; await signOut(p); await wait(2500)
    ok('… máy chủ nhận lại: đăng xuất thẳng, chữ đã lên máy chủ', /BỊ-TỪ-CHỐI/.test(bodyOf(rest, 'Alpha')) && (await p.locator('.retro-confirm').count()) === 0 && !/Alpha/.test(await p.locator('body').innerText()), bodyOf(rest, 'Alpha'))
  } finally { await s.close() }
}

async function secureDraft() {
  const s = await open({ local: seedNotes(note(1, 'Alpha', '<p>alpha</p>')) })
  try {
    let p = s.page
    const PW = 'Khoa-thu-muc-2026x'
    const menu = async (re) => { await p.locator('.folder-item__main').first().click({ button: 'right' }); await wait(250); await p.locator('.folder-ctx button').filter({ hasText: re }).click(); await wait(400) }
    await menu(/Bảo mật/); await p.locator('#secure-pw').fill(PW); await p.locator('#secure-confirm').fill(PW); await p.keyboard.press('Enter')
    await p.waitForSelector('.secure-modal', { state: 'detached', timeout: 20000 }); await wait(800)
    // giữ mọi lượt ghi xuống kho lại → chỉ còn nháp là nơi giữ chữ khi cửa sổ đóng
    await p.evaluate(() => { chrome.storage.local.set = () => new Promise(() => {}) })
    await add(p); await wait(200); await p.keyboard.type('Mã két'); await p.keyboard.press('Enter'); await p.keyboard.type('nội dung 7788'); await wait(500); await p.close(); await wait(400)
    const saved = await sessionText(s), disk = await s.sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)))
    ok('Thư mục bảo mật: đóng khi chưa kịp lưu → có nháp, và nháp là bản mã', /note_editor_draft:new/.test(saved) && !/Mã két|7788/.test(saved + disk), saved.slice(0, 120))
    p = await notesTab(s); await wait(800)
    const locked = await p.locator('body').innerText()
    await menu(/Mở khóa/); await p.locator('#secure-pw').fill(PW); await p.keyboard.press('Enter'); await p.waitForSelector('.secure-modal', { state: 'detached', timeout: 20000 }); await wait(1500)
    await row(p, 'Mã két').click(); await wait(400)
    const text = await prose(p).innerText(), after = (await sessionText(s)) + (await s.sw.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null))))
    ok('… mở lại, còn khóa thì không lộ; mở khóa thì ghi chú có đủ tên + nội dung, đĩa không có bản rõ, nháp đã dọn', !/Mã két/.test(locked) && text === 'nội dung 7788' && !/Mã két|7788|note_editor_draft/.test(after), text)
  } finally { await s.close() }
}

async function twoWindows() {
  const s = await open({ local: seedNotes(note(1, 'Alpha', '<p>alpha</p>'), note(2, 'Bravo', '<p>bravo</p>')) })
  try {
    const p = s.page, q = await notesTab(s)
    await row(p, 'Alpha').click(); await row(q, 'Alpha').click(); await wait(300)
    await p.bringToFront(); await typeAt(p, ' MỘT'); await wait(2700)
    const seen = await prose(q).innerText()
    await q.bringToFront(); await typeAt(q, ' HAI'); await wait(2700)
    const disk = (await s.store('bbqone_local_note_bodies')).find((b) => b.note_id === id(1)).content
    ok('Hai cửa sổ cùng ghi chú: cửa sổ kia thấy chữ mới ngay, gõ tiếp thì đủ chữ cả hai', /alpha MỘT/.test(seen) && disk === '<p>alpha MỘT HAI</p>' && /MỘT HAI/.test(await prose(p).innerText()), JSON.stringify([seen, disk]))
    ok('… không có gì bị cất là xung đột, không lỗi console', (await s.store('bbqone_conflict_backups')).length === 0 && s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

async function otherDevice(lang, theme) {
  const s = await open({ lang, theme, online: seed2 })
  try {
    const { rest } = s; let p = s.page
    await row(p, 'Alpha').click(); await wait(300)
    const srv = rest.db.note_bodies.find((b) => b.note_id === id(1)); srv.content = '<p>alpha chữ của máy kia</p>'; srv.updated_at = '2026-12-27T06:00:00.000Z'
    await typeAt(p, ' của máy này'); await wait(3000)
    const quiet = await p.locator('[aria-modal=true]').count()
    await p.close(); p = await s.newPage(); await wait(2500) // hộp hiện ngay khi mở, trước khi vào tab nào
    await shot(p, `bi-de-${lang}-${theme}`)
    const dlg = await p.locator('[aria-modal=true]').allInnerTexts()
    ok(`[${lang} ${theme}] Hai máy: bản máy kia bị đè được cất, đang gõ thì không bị làm phiền, mở lại mới báo`, quiet === 0 && srv.content === '<p>alpha của máy này</p>' && dlg.length === 1 && /alpha chữ của máy kia/.test(dlg[0]), JSON.stringify([quiet, srv.content, dlg]))
    await p.locator('.conflict-backups-item .ds-icon-action--accent').click(); await wait(1500)
    // QC2 (M2): bản vừa bị thay hiện luôn trong hộp, đổi ý thì lấy lại được; bỏ nó đi thì hộp đóng.
    const left = (await p.locator('[aria-modal=true]').allInnerTexts()).join()
    await shot(p, `doi-ban-${lang}-${theme}`)
    ok(`[${lang} ${theme}] … bấm khôi phục lấy lại được, bản vừa bị thay vẫn còn trong hộp`, srv.content === '<p>alpha chữ của máy kia</p>' && /alpha của máy này/.test(left) && !/máy kia/.test(left), JSON.stringify([srv.content, left]))
    await p.locator('.conflict-backups-item button').last().click(); await wait(600)
    ok(`[${lang} ${theme}] … bỏ bản đó thì hộp đóng`, (await p.locator('[aria-modal=true]').count()) === 0)
  } finally { await s.close() }
}

const CODE = '<h2>Hướng dẫn</h2><p>Dùng <strong>đậm</strong>:</p><ul><li><p>một</p></li></ul><pre class="retro-code-block"><code class="language-html">&lt;div style="color:red"&gt;x&lt;/div&gt;</code></pre>'
async function openOnly() {
  const s = await open({ local: seedNotes(note(1, 'Mẫu CSS', CODE), note(2, 'Bravo', '<p>bravo</p>')) })
  try {
    const p = s.page
    await row(p, 'Mẫu CSS').click(); await wait(3000)
    const disk = (await s.store('bbqone_local_note_bodies')).find((b) => b.note_id === id(1)).content
    ok('Chỉ mở ghi chú có chữ style=: nội dung, tiêu đề, chữ đậm, danh sách còn nguyên', disk === CODE && (await prose(p).locator('h2').count()) === 1 && (await prose(p).locator('strong').count()) === 1 && (await prose(p).locator('li').count()) === 1, disk.slice(0, 120))
  } finally { await s.close() }
}

async function longFolder() {
  const s = await open({ local: { bbqone_local_folders: [{ ...FOLDER(F1, 'Ten_thu_muc_rat_dai_khong_co_dau_cach_nao_ca_2026'), __synced: false }] } })
  try {
    const g = await s.page.evaluate(() => { const a = document.querySelector('.folder-item__label').getBoundingClientRect(), b = document.querySelector('.folder-item .list-settings').getBoundingClientRect(); return [a.right, b.left] })
    await shot(s.page, 'ten-dai'); ok('Tên thư mục dài không dấu cách: xuống dòng, không chui dưới nút ⚙', g[0] <= g[1] + 1, JSON.stringify(g))
  } finally { await s.close() }
}

const otherVi = () => otherDevice('vi', 'light'), otherEn = () => otherDevice('en', 'dark')
const jobs = [closeEarly, refused, secureDraft, twoWindows, otherVi, otherEn, openOnly, longFolder]
if (process.env.ONLY) jobs.splice(0, jobs.length, ...jobs.filter((j) => process.env.ONLY.split(',').includes(j.name)))
const run = async () => { while (jobs.length) { const j = jobs.shift(); try { await j() } catch (e) { ok(`kịch bản ${j.name} dừng giữa chừng: ${e.message.split('\n')[0]}`, false) } } }
await Promise.all([run(), run(), run()])
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
