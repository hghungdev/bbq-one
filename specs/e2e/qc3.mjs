// Writer audit — QC3: đổi người dùng trên cùng máy không lộ chữ; bản sửa của máy khác không bị đè im lặng (specs/QC3-owner-and-other-device.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc3.mjs <dist build bằng .env.example> [thư mục lưu ảnh]
import { open, seed2, shot, prose, title, add, signIn, signOut, FOLDER, note, id, ok, wait, results } from './u40-lib.mjs'

const F = (n) => `00000000-0000-4000-8000-0000000000b${n}`
const seedB = (r) => { r.db.folders.push({ ...FOLDER(F(1), 'Của Bê'), user_id: 'b' }); const x = note(90, 'Riêng Bê', '<p>chữ của Bê</p>', F(1)); for (const [t, v] of [['notes', x.n], ['note_bodies', x.b]]) { const { __synced, ...q } = v; r.db[t].push({ ...q, synced_at: q.updated_at, user_id: 'b' }) } }
const row = (p, t) => p.locator('.note-item__main').filter({ hasText: t }).first()
const typeAt = async (p, t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
const SECRET = /RIÊNG-A/
const seenText = async (p) => p.evaluate(() => document.body.innerText + [...document.querySelectorAll('input,textarea')].map((e) => e.value).join())
const esc = async (p) => { for (let i = 0; i < 3 && await p.locator('[aria-modal=true]').count(); i++) { await p.keyboard.press('Escape'); await wait(300) } }
/** Ghi lại mọi thứ B từng thấy, kể cả chỉ thoáng qua. */
const watch = (p) => p.evaluate(() => { window.__seen = false; const look = () => { if (/RIÊNG-A/.test(document.body.innerText)) window.__seen = true }; new MutationObserver(look).observe(document.body, { childList: true, subtree: true, characterData: true }); look() })

/** T1: A còn chữ chưa gửi, đăng xuất, B vào cùng cửa sổ; rồi A quay lại; rồi B vào lần nữa. */
async function swap(kind) {
  const s = await open({ online: seed2 })
  try {
    const p = s.page, A = s.rest
    await row(p, 'Alpha').click(); await wait(200)
    if (kind === 'mất mạng') { A.down = true; await s.ctx.setOffline(true); await wait(200) } else A.refuse = (m) => m !== 'GET' && { status: 503 }
    await typeAt(p, ' RIÊNG-A'); await wait(2700)
    if (kind !== 'mất mạng') { await add(p); await p.keyboard.type('Mới RIÊNG-A'); await p.keyboard.press('Enter'); await p.keyboard.type('thân RIÊNG-A'); await wait(2700) }
    await signOut(p); await wait(1500); await esc(p); await wait(1200)
    ok(`${kind}: A vừa đăng xuất: màn hình không còn chữ của A`, !/RIÊNG-A|alpha|Bravo/.test(await seenText(p)), (await seenText(p)).slice(-200))
    A.refuse = null; A.down = false; await s.ctx.setOffline(false); await wait(200)
    const B = s.become('b', seedB), sent = []; const handle = B.handle; B.handle = (r) => { if (SECRET.test(r.request().postData() ?? '')) sent.push(r.request().url()); return handle(r) }
    await signIn(p, 'b@example.com', 300); await watch(p); await wait(7000)
    const list = await p.locator('.note-item__main').allInnerTexts(), kept = await s.store('bbqone_conflict_backups')
    const cache = JSON.stringify(await Promise.all(['notes_cache', 'note_bodies_cache', 'bbqone_local_notes', 'bbqone_local_note_bodies'].map((k) => s.store(k))))
    ok(`${kind}: B vào sau A: không thấy chữ nào của A, dù chỉ thoáng qua`, !(await p.evaluate(() => window.__seen)) && !SECRET.test(await seenText(p)))
    ok(`${kind}: … thấy đủ ghi chú của mình`, list.some((x) => /Riêng Bê/.test(x)) && !list.some((x) => /Alpha|Bravo/.test(x)), list.map((x) => x.split('\n')[0]).join())
    ok(`${kind}: … kho trên máy, máy chủ của B không có chữ của A; bản cất không ghi tên B`, !SECRET.test(cache) && sent.length === 0 && !kept.some((e) => /^62000000/.test(e.owner)), JSON.stringify([sent, kept.map((e) => e.owner)]))
    await shot(p, `b-${kind === 'mất mạng' ? 1 : 2}`)
    await signOut(p); await wait(2500); s.become('a'); await signIn(p, undefined, 8000)
    const back = (await seenText(p)) + JSON.stringify(A.db)
    ok(`${kind}: A quay lại: chữ chưa gửi còn đủ, B không lẫn vào`, SECRET.test(back) && !/Riêng Bê/.test(back) && (await s.store('bbqone_conflict_backups')).every((e) => /^1111/.test(e.owner)))
    if (kind !== 'mất mạng') ok(`${kind}: … ghi chú tạo lúc máy chủ lỗi lên máy chủ của A đủ nội dung`, A.db.note_bodies.some((b) => b.content === '<p>thân RIÊNG-A</p>'), JSON.stringify(A.db.note_bodies.map((b) => b.content)))
    await esc(p); await signOut(p); await wait(2500); s.become('b'); await signIn(p, 'b@example.com', 300); await watch(p); await wait(6000)
    ok(`${kind}: B vào lần hai: cũng không thấy gì của A`, !(await p.evaluate(() => window.__seen)) && (await p.locator('[aria-modal=true]').count()) === 0)
    ok(`${kind}: không lỗi console`, s.errors.filter((e) => !/Failed to fetch|HTTP 503|ERR_INTERNET/.test(e)).length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** T1: mở lại popup ngay sau khi B đăng nhập, lúc kho còn chưa kịp dọn. */
async function reopenAfterSwap() {
  const s = await open({ online: seed2 })
  try {
    let p = s.page; const A = s.rest
    A.refuse = (m) => m !== 'GET' && { status: 503 }
    await row(p, 'Alpha').click(); await wait(200); await typeAt(p, ' RIÊNG-A'); await wait(2700); await signOut(p); await wait(1500); await esc(p); await wait(1000); A.refuse = null
    s.become('b', seedB); await signIn(p, 'b@example.com', 0)
    await p.waitForFunction(async () => Object.values(await chrome.storage.session.get(null)).some((v) => typeof v === 'string' && v.includes('b@example.com')), null, { polling: 1 }); await p.close()
    p = await s.newPage(); await watch(p); await p.locator('.shell__rail-item').nth(1).click(); await wait(5000)
    ok('B vừa đăng nhập đã đóng popup, mở lại: không thấy gì của A', !(await p.evaluate(() => window.__seen)) && !/Alpha|Bravo/.test(await seenText(p)))
  } finally { await s.close() }
}

/** T2: máy khác đưa lại đúng đoạn mà máy này từng viết rồi thay đi. */
async function sameTextElsewhere() {
  const s = await open({ online: seed2 })
  try {
    const { rest, page: p } = s, set = async (t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+A'); await p.keyboard.type(t); await wait(2900) }
    await row(p, 'Alpha').click(); await wait(200); await set('kế hoạch cũ ba việc'); await set('kế hoạch mới')
    rest.down = true; await s.ctx.setOffline(true); await wait(200); await typeAt(p, ' thêm dòng'); await wait(2700)
    const b = rest.db.note_bodies.find((x) => x.note_id === id(1)); b.content = '<p>kế hoạch cũ ba việc</p>'; b.updated_at = '2026-12-27T09:00:00.000Z'; rest.db.notes.find((n) => n.id === id(1)).updated_at = b.updated_at
    rest.down = false; await s.ctx.setOffline(false); await wait(12000)
    const all = b.content + JSON.stringify(await s.store('bbqone_conflict_backups'))
    ok('Máy khác đưa đoạn cũ trở lại lúc máy này mất mạng sửa tiếp: chữ của cả hai còn, có báo', /ba việc/.test(all) && /thêm dòng/.test(all) && (await p.locator('.conflict-backups-dialog').count()) === 1, all.slice(0, 120))
  } finally { await s.close() }
}

/** T5: kho trên máy ghi chậm, bấm vào ghi chú mới ngay khi nó hiện ra. */
async function openTheInstantItAppears() {
  const s = await open({ online: seed2 })
  try {
    const { rest, page: p } = s; rest.delay = 900
    await p.evaluate(() => { const set = chrome.storage.local.set.bind(chrome.storage.local); chrome.storage.local.set = async (x) => { if ('note_bodies_cache' in x) await new Promise((r) => setTimeout(r, 700)); return set(x) } })
    await add(p); await p.keyboard.type('Vừa hiện'); await p.keyboard.press('Enter'); await p.keyboard.type('đoạn một'); await row(p, 'Alpha').click()
    await p.waitForFunction(() => { const r = [...document.querySelectorAll('.note-item__main')].find((x) => x.innerText.includes('Vừa hiện')); r?.click(); return !!r }, null, { polling: 5 })
    await wait(60); const seen = await prose(p).innerText(); await typeAt(p, ' đoạn hai'); await wait(6000)
    const n = rest.db.notes.find((x) => x.title === 'Vừa hiện'), saved = rest.db.note_bodies.find((b) => b.note_id === n?.id)?.content
    ok('Bấm vào ghi chú mới đúng lúc nó hiện ra: thấy đủ chữ đã gõ, gõ tiếp không mất', /đoạn một/.test(seen) && saved === '<p>đoạn một đoạn hai</p>', JSON.stringify([seen, saved]))
    ok('… tên vẫn đúng', (await title(p).inputValue()) === 'Vừa hiện')
  } finally { await s.close() }
}

/** T4: đăng nhập lần đầu với 25 ghi chú trên máy, xóa hai cái lúc đang gửi. */
async function deleteDuringFirstPush() {
  const notes = Array.from({ length: 25 }, (_, i) => note(200 + i, `Ghi ${i}.`, `<p>thân ${i}</p>`))
  const s = await open({ online: (r) => { r.delay = 500 }, local: { bbqone_local_folders: [{ ...FOLDER('00000000-0000-4000-8000-0000000000f1', 'Công việc'), __synced: false }], bbqone_local_notes: notes.map((x) => x.n), bbqone_local_note_bodies: notes.map((x) => x.b) } })
  try {
    const { rest } = s; let p = s.page
    for (const t of ['Ghi 24.', 'Ghi 23.']) { const r = p.locator('.note-item').filter({ hasText: t }).first(); await r.hover(); await r.locator('.list-settings__trigger').click(); await wait(150); await p.locator('.list-settings__action').last().click(); await wait(250); await p.locator('.retro-confirm button').last().click(); await wait(300) }
    const at = rest.db.notes.length; await wait(30000); await p.close(); p = await s.newPage(); await p.locator('.shell__rail-item').nth(1).click(); await wait(3000)
    const left = (await p.locator('.note-item__main-body').allInnerTexts()).join()
    ok('Xóa trong lúc lượt gửi đầu còn chạy: xóa thật, 23 ghi chú kia lên đủ', at < 23 && rest.db.notes.length === 23 && !/Ghi 2[34]\./.test(rest.db.notes.map((n) => n.title).join() + left) && rest.db.note_bodies.length === 23, JSON.stringify([at, rest.db.notes.length, rest.db.note_bodies.length]))
  } finally { await s.close() }
}

const jobs = [['swapOffline', () => swap('mất mạng')], ['swap503', () => swap('máy chủ lỗi 503')], ['reopenAfterSwap', reopenAfterSwap], ['sameTextElsewhere', sameTextElsewhere], ['openTheInstantItAppears', openTheInstantItAppears], ['deleteDuringFirstPush', deleteDuringFirstPush]]
if (process.env.ONLY) jobs.splice(0, jobs.length, ...jobs.filter(([n]) => process.env.ONLY.split(',').includes(n)))
const run = async () => { while (jobs.length) { const [n, j] = jobs.shift(); try { await j() } catch (e) { ok(`kịch bản ${n} dừng giữa chừng: ${e.message.split('\n')[0]}`, false) } } }
await Promise.all([run(), run(), run()])
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
