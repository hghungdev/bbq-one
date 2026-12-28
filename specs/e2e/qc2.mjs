// Writer audit — QC2: một người một máy không bao giờ thấy "Xung đột đồng bộ"; chữ lần trước hiện ngay; chữ máy khác không mất (specs/QC2-one-writer.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc2.mjs <dist build bằng .env.example> [thư mục lưu ảnh]
import { open, seed2, shot, prose, title, id, ok, wait, results } from './u40-lib.mjs'

const row = (p, t) => p.locator('.note-item__main').filter({ hasText: t }).first()
const typeAt = async (p, t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
const reopen = async (s, ms = 0) => { const p = await s.newPage(); await p.locator('.shell__rail-item').nth(1).click(); await wait(ms); return p }
const bodyOf = (rest, n = 1) => rest.db.note_bodies.find((b) => b.note_id === id(n)).content
const dialogs = (p) => p.locator('[aria-modal=true]').count()
const slow = (rest, ms) => { rest.delay = rest.updateDelay = rest.getDelay = ms }

/** R1 ca A: đóng đúng lúc lượt tự lưu (2 giây sau chữ cuối) còn trên đường. */
async function closeWhileSaving() {
  for (const lat of [150, 500]) {
    const s = await open({ online: seed2 })
    try {
      const { rest } = s; let p = s.page, seen = 0
      slow(rest, lat)
      for (const w of [' một', ' hai', ' ba']) {
        await row(p, 'Alpha').click(); await wait(200); await typeAt(p, w); await wait(2000 + lat / 2); await p.close(); await wait(lat * 2)
        p = await reopen(s, 1500 + lat * 4); seen += await dialogs(p)
      }
      await wait(4000 + lat * 3); seen += await dialogs(p)
      ok(`Mạng ${lat} ms, đóng lúc đang lưu ba lần liền: đủ chữ, không lần nào báo xung đột`, bodyOf(rest) === '<p>alpha một hai ba</p>' && seen === 0 && (await s.store('bbqone_conflict_backups')).length === 0, JSON.stringify([bodyOf(rest), seen]))
      ok(`… không lỗi console (${lat} ms)`, s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
    } finally { await s.close() }
  }
}

/** R1 ca B: máy chủ đã nhận "một" mà popup không nghe được, mở lại lúc máy chủ lỗi, gõ tiếp. */
async function flaky() {
  const s = await open({ online: seed2 })
  try {
    const { rest } = s; let p = s.page
    for (const [a, b] of [[' một', ' hai'], [' ba', ' bốn']]) {
      slow(rest, 400); await row(p, 'Alpha').click(); await wait(200); await typeAt(p, a); await wait(2150); await p.close(); await wait(700)
      rest.refuse = (m) => m !== 'GET' && { status: 503 }
      p = await reopen(s, 300); await row(p, 'Alpha').click(); await wait(200); await typeAt(p, b); await wait(3000); await p.close(); rest.refuse = null; slow(rest, 100)
      p = await reopen(s, 6500)
    }
    ok('Mạng chập chờn hai lượt: đủ bốn từ, không báo xung đột', bodyOf(rest) === '<p>alpha một hai ba bốn</p>' && (await dialogs(p)) === 0 && (await s.store('bbqone_conflict_backups')).length === 0, bodyOf(rest))
  } finally { await s.close() }
}

/** R2: gõ, đóng ngay, mở lại gõ tiếp, đóng ngay. */
async function twiceQuick() {
  const s = await open({ online: seed2 })
  try {
    const { rest } = s; let p = s.page
    slow(rest, 700)
    await row(p, 'Alpha').click(); await wait(200); await typeAt(p, ' ý-một'); await wait(400); await p.close()
    p = await reopen(s); await row(p, 'Alpha').click(); await wait(150)
    const seen = await prose(p).innerText()
    await typeAt(p, ' ý-hai'); await wait(400); await p.close()
    p = await reopen(s, 9000)
    ok('Mở lại thấy ngay chữ vừa gõ lần trước, dù mạng chậm 700 ms', /ý-một/.test(seen), seen)
    ok('… đóng mở hai lần liền: máy chủ đủ cả hai ý, không báo xung đột', bodyOf(rest) === '<p>alpha ý-một ý-hai</p>' && (await dialogs(p)) === 0, bodyOf(rest))
  } finally { await s.close() }
}

/** R3: đang gõ (máy chủ không trả lời) thì máy khác viết vào cùng ghi chú, cửa sổ khác đã tải bản đó về. */
async function otherWroteMeanwhile() {
  const s = await open({ online: seed2 })
  try {
    const { rest } = s; let p = s.page
    await row(p, 'Alpha').click(); await wait(200)
    rest.updateDelay = 60_000
    await typeAt(p, ' M')
    const b = rest.db.note_bodies.find((x) => x.note_id === id(1)); b.content = '<p>alpha ĐOẠN-MÁY-KIA</p>'; b.updated_at = '2026-12-27T06:00:00.000Z'
    const q = await reopen(s, 2500); await p.bringToFront(); await p.keyboard.type('ÁY-NÀY'); await wait(500)
    await p.close(); await q.close(); rest.updateDelay = 0
    p = await s.newPage(); await wait(7000); await shot(p, 'may-kia') // hộp "hai nơi cùng sửa" hiện ngay khi mở
    const kept = JSON.stringify(await s.store('bbqone_conflict_backups'))
    ok('Máy khác viết vào đúng ghi chú đang gõ: chữ của cả hai máy đều còn, và có báo', (await dialogs(p)) === 1 && /MÁY-NÀY/.test(bodyOf(rest) + kept) && /ĐOẠN-MÁY-KIA/.test(bodyOf(rest) + kept), JSON.stringify([bodyOf(rest), kept.slice(0, 200)]))
  } finally { await s.close() }
}

/** Tên ghi chú: đóng lúc đang lưu tên. */
async function renameThenClose() {
  const s = await open({ online: seed2 })
  try {
    const { rest } = s; let p = s.page
    slow(rest, 400); await row(p, 'Bravo').click(); await wait(200); await title(p).click(); await p.keyboard.press('End'); await p.keyboard.type(' mới'); await wait(800); await p.keyboard.type(' hẳn'); await wait(100); await p.close()
    p = await reopen(s, 7000)
    ok('Đổi tên rồi đóng lúc đang lưu: tên đủ, không báo xung đột', rest.db.notes.find((n) => n.id === id(2)).title === 'Bravo mới hẳn' && (await dialogs(p)) === 0, rest.db.notes.map((n) => n.title).join())
  } finally { await s.close() }
}

const jobs = [closeWhileSaving, flaky, twiceQuick, otherWroteMeanwhile, renameThenClose]
if (process.env.ONLY) jobs.splice(0, jobs.length, ...jobs.filter((j) => process.env.ONLY.split(',').includes(j.name)))
const run = async () => { while (jobs.length) { const j = jobs.shift(); try { await j() } catch (e) { ok(`kịch bản ${j.name} dừng giữa chừng: ${e.message.split('\n')[0]}`, false) } } }
await Promise.all([run(), run(), run()])
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
