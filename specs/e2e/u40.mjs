// Writer audit — U40: tạo ghi chú ngay trong khung soạn, tên bắt buộc. Có máy chủ giả (GoTrue + PostgREST) với mạng chậm.
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/u40.mjs <dist build bằng .env.example> [thư mục lưu ảnh]
import { makeServer, chromium, DIST, HOST, EMAIL, ok, wait, results, fs, os, path } from './sec15-lib.mjs'

const SHOTS = process.argv[3] ? path.resolve(process.argv[3]) : null
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const PASS = 'OldPass-2026x'
const iso = '2026-12-01T00:00:00.000Z'
const F1 = '00000000-0000-4000-8000-0000000000f1'
const F2 = '00000000-0000-4000-8000-0000000000f2'
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** PostgREST giả: bảng trong RAM, insert chậm `delay` ms. */
function makeRest(uid) {
  const db = { folders: [], notes: [], note_bodies: [] }
  const api = { db, strict: true, delay: 0, updateDelay: 0, getDelay: 0, fail: 0, failTable: null, log: [] }
  let seq = 0
  const stamp = () => new Date(Date.UTC(2026, 11, 27, 2, 0, 0) + ++seq * 1000).toISOString()
  const touch = (b) => { const n = db.notes.find((x) => x.id === b.note_id); if (n) n.updated_at = b.updated_at } // trigger note_bodies_touch_note
  api.handle = async (route) => {
    const req = route.request(), url = new URL(req.url()), m = req.method(), t = url.pathname.replace('/rest/v1/', '')
    const one = /vnd\.pgrst\.object/.test(req.headers().accept ?? '')
    const send = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*' }, body: JSON.stringify(body) }).catch(() => {})
    const body = req.postData() ? JSON.parse(req.postData()) : null
    if (t.startsWith('rpc/bbq_update_note')) {
      if (api.updateDelay) await wait(api.updateDelay)
      const row = db[t.includes('body') ? 'note_bodies' : 'notes'].find((r) => r.id === body.p_id)
      if (!row) return send({ code: 'P0002', message: 'row missing' }, 400)
      if (api.strict && body.p_expected_updated_at && +new Date(body.p_expected_updated_at) !== +new Date(row.updated_at)) // như 014_optimistic_update_guard.sql
        return send({ code: 'P0001', message: 'conflict' }, 400)
      for (const k of ['title', 'folder_id', 'tags', 'label', 'content']) if (`p_${k}` in body) row[k] = body[`p_${k}`]
      row.updated_at = row.synced_at = stamp()
      if (t.includes('body')) touch(row)
      api.log.push(`update ${t.includes('body') ? 'body' : 'note'} ${JSON.stringify(row.title ?? row.content).slice(0, 40)}`)
      return send(row)
    }
    if (!(t in db)) return send(m === 'GET' ? [] : null)
    if (m === 'POST') {
      if (api.delay) await wait(api.delay)
      if (api.fail > 0 && (!api.failTable || api.failTable === t)) { api.fail--; return send({ code: '23514', message: 'máy chủ từ chối' }, 400) }
      const rows = [body].flat().map((b) => ({ id: b.id ?? crypto.randomUUID(), user_id: uid, position: 0, label: '', content: '', tags: [], created_at: stamp(), ...b, updated_at: stamp(), synced_at: stamp() }))
      for (const r of rows) { const i = db[t].findIndex((x) => x.id === r.id); if (i >= 0) db[t][i] = r; else db[t].push(r); if (t === 'note_bodies') touch(r) }
      api.log.push(`insert ${t} ${rows.map((r) => r.title ?? '').join()}`)
      return send(one ? rows[0] : rows, 201)
    }
    const eq = [...url.searchParams].filter(([, v]) => v.startsWith('eq.')).map(([k, v]) => [k, v.slice(3)])
    const hit = db[t].filter((r) => eq.every(([k, v]) => String(r[k]) === v))
    if (m === 'DELETE') { db[t] = db[t].filter((r) => !hit.includes(r)); return send([]) }
    if (m === 'PATCH') { hit.forEach((r) => Object.assign(r, body, { updated_at: stamp() })); return send(one ? hit[0] : hit) }
    const snap = JSON.parse(JSON.stringify(one ? hit[0] ?? null : hit)) // bản chụp lúc hỏi, trả về muộn
    if (api.getDelay) await wait(api.getDelay)
    return send(snap)
  }
  return api
}

const FOLDER = (fid, name) => ({ id: fid, name, position: 0, created_at: iso, updated_at: iso, synced_at: iso, is_secure: false, secure_salt: null, pbkdf2_iterations: 600000, secure_verifier_enc: null })
async function open({ lang = 'vi', theme = 'light', local = {}, session = null, online = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-u40-'))
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
  const errors = []
  let rest = null
  if (online) {
    const auth = makeServer({ mfa: false })
    rest = makeRest('11111111-1111-4111-8111-111111111111')
    online(rest)
    await ctx.route(`${HOST}/**`, async (r) => rest.down ? r.abort('internetdisconnected').catch(() => {}) : (rest.hangLogout && r.request().url().includes('/logout') && r.request().method() !== 'OPTIONS') ? wait(60000).then(() => r.abort().catch(() => {})) : (r.request().method() !== 'OPTIONS' && new URL(r.request().url()).pathname.startsWith('/rest/v1/') ? rest.handle(r) : auth.handle(r)))
  }
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  await sw.evaluate((s) => chrome.storage.local.set(s), { bbqone_welcome_seen: true, ui_lang: lang, bbqone_ui_theme: theme, ...local })
  if (session) await sw.evaluate((s) => chrome.storage.session.set(s), session)
  const newPage = async () => {
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
    await page.goto(`chrome-extension://${sw.url().split('/')[2]}/index.html`)
    await page.waitForSelector('.shell__rail-item')
    await wait(900)
    return page
  }
  const page = await newPage()
  if (online) {
    await page.locator('.account-menu__signin, .shell__header-right button').last().click()
    await page.locator('input[type="email"]').fill(EMAIL)
    await page.locator('input[type="password"]').first().fill(PASS)
    await page.keyboard.press('Enter')
    await wait(2500)
  }
  await page.locator('.shell__rail-item').nth(1).click()
  await wait(400)
  const store = async (k) => Object.values((await sw.evaluate((x) => chrome.storage.local.get(x), k))[k] ?? {})
  return { ctx, page, sw, rest, errors, store, newPage, close: async () => { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}
const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${n}.png`) }) }
const add = (p) => p.locator('.note-list__head .ds-icon-action--accent').click()
const title = (p) => p.locator('.note-editor__title')
const prose = (p) => p.locator('.note-editor__prose')
const where = (p) => p.evaluate(() => { const e = document.activeElement; return e?.classList.contains('note-editor__title') ? 'tên' : e?.classList.contains('note-editor__prose') ? 'nội dung' : e?.tagName })
const list = (p) => p.locator('.note-item__main-body').allInnerTexts()
const localSeed = { bbqone_local_folders: [{ ...FOLDER(F1, 'Công việc'), __synced: false }, { ...FOLDER(F2, 'Gia đình'), position: 1, __synced: false }] }
const note = (n, t, c, f = F1) => ({ n: { id: id(n), folder_id: f, title: t, tags: [], created_at: iso, updated_at: iso, synced_at: null, __synced: false }, b: { id: id(n + 500), note_id: id(n), label: '', content: c, position: 0, created_at: iso, updated_at: iso, synced_at: null, __synced: false } })
const seedNotes = (...ns) => ({ ...localSeed, bbqone_local_notes: ns.map((x) => x.n), bbqone_local_note_bodies: ns.map((x) => x.b) })

async function basic(lang, theme) {
  const s = await open({ lang, theme, local: localSeed })
  try {
    const { page: p } = s
    await add(p); await wait(300)
    await shot(p, `1-vua-bam-${lang}-${theme}`)
    ok(`[${lang} ${theme}] ＋ → con trỏ ở dòng tên, không hộp thoại, CHƯA tạo ghi chú`, (await where(p)) === 'tên' && (await p.locator('[aria-modal="true"]').count()) === 0 && (await s.store('bbqone_local_notes')).length === 0)
    await p.keyboard.press('Enter'); await wait(150)
    const e1 = await p.locator('.note-editor__title-error').innerText()
    await shot(p, `2-thieu-ten-${lang}-${theme}`)
    await title(p).fill('')
    await prose(p).click(); await wait(150)
    const w2 = await where(p)
    await p.keyboard.type('   '); await p.keyboard.press('Enter'); await wait(500)
    ok(`[${lang} ${theme}] tên bắt buộc: Enter / bấm xuống nội dung / toàn dấu cách → báo đỏ, ở lại dòng tên, không tạo gì`,
      e1 === (lang === 'vi' ? 'Cần nhập tiêu đề' : 'Title is required') && w2 === 'tên' && (await where(p)) === 'tên' && (await p.locator('.note-editor__title-error').count()) === 1 && (await s.store('bbqone_local_notes')).length === 0, e1)
    await title(p).fill('')
    // gõ liền một mạch, không nghỉ
    await p.keyboard.type('Họp khách hàng'); await p.keyboard.press('Enter'); await p.keyboard.type('Chốt giá trước thứ Sáu')
    await wait(3200)
    const ns = await s.store('bbqone_local_notes'), bs = await s.store('bbqone_local_note_bodies')
    await shot(p, `3-da-go-${lang}-${theme}`)
    ok(`[${lang} ${theme}] gõ liền tên → Enter → nội dung: lưu đủ, đúng một ghi chú, một phần nội dung`, ns.length === 1 && bs.length === 1 && ns[0].title === 'Họp khách hàng' && bs[0].content === '<p>Chốt giá trước thứ Sáu</p>' && (await list(p)).join() === 'Họp khách hàng', JSON.stringify([ns.map((x) => x.title), bs.map((x) => x.content)]))
    await p.locator('.note-editor__title-row .ds-icon-action--accent').click(); await wait(400)
    await p.keyboard.type('Việc cần làm'); await wait(2600)
    await p.locator('.note-editor__title-row .ds-icon-action--accent').click(); await wait(400)
    await p.locator('.note-editor__title-row .ds-icon-action--accent').click(); await wait(400)
    await shot(p, `4-hai-phan-${lang}-${theme}`)
    ok(`[${lang} ${theme}] ＋ cạnh tên → thêm phần, gõ được ngay; phần đang trống thì không đẻ thêm`, (await s.store('bbqone_local_note_bodies')).length === 3 && (await p.locator('.note-editor__tab').count()) === 3, `${(await s.store('bbqone_local_note_bodies')).length} phần`)
    const g = await p.evaluate(() => { const c = document.querySelector('.shell__col--editor').getBoundingClientRect(), b = document.querySelector('.note-editor__prose').getBoundingClientRect(), t = document.querySelector('.note-editor__title-row').getBoundingClientRect(); return { over: b.right > c.right || t.right > c.right, bottom: Math.round(c.bottom - b.bottom), scroll: document.documentElement.scrollWidth > 800 } })
    ok(`[${lang} ${theme}] ô nội dung cao hết khung, không tràn`, !g.over && g.bottom <= 20 && g.bottom >= 0 && !g.scroll, JSON.stringify(g))
    ok(`[${lang} ${theme}] không lỗi console`, s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

async function switching() {
  const s = await open({ local: seedNotes(note(1, 'Ghi chú cũ', '<p>nội dung cũ</p>'), note(2, '', '<p>chưa đặt tên bao giờ</p>'), note(3, 'Nhà', '<p>x</p>', F2)) })
  try {
    const { page: p } = s
    const row = (t) => p.locator('.note-item__main').filter({ hasText: t }).first()
    await row('Ghi chú cũ').click(); await wait(300)
    await prose(p).click(); await wait(250); await p.keyboard.press('Control+End'); await p.keyboard.type(' + thêm')
    await add(p); await wait(100) // ngay khi còn chữ chưa lưu
    const emptied = (await prose(p).innerText()).trim() === ''
    await p.keyboard.type('Mới A'); await p.keyboard.press('Enter'); await p.keyboard.type('thân A'); await wait(3000)
    const body = async (n) => (await s.store('bbqone_local_note_bodies')).find((b) => b.note_id === n)?.content
    ok('Đang gõ dở ghi chú cũ mà bấm ＋: chữ cũ được lưu nguyên, khung soạn trống sạch cho ghi chú mới', emptied && (await body(id(1))) === '<p>nội dung cũ + thêm</p>', await body(id(1)))
    // gõ tên rồi bấm ngay sang ghi chú khác
    await add(p); await wait(150); await p.keyboard.type('Bỏ dở'); await row('Ghi chú cũ').click(); await wait(1200)
    const names = (await s.store('bbqone_local_notes')).map((n) => n.title)
    ok('Gõ tên rồi bấm ngay sang ghi chú khác: ghi chú mới vẫn được tạo, người dùng ở lại chỗ vừa bấm', names.includes('Bỏ dở') && (await title(p).inputValue()) === 'Ghi chú cũ' && /\+ thêm/.test(await prose(p).innerText()), names.join(' | '))
    const n0 = names.length
    await add(p); await wait(200); await row('Ghi chú cũ').click(); await wait(600)
    for (let i = 0; i < 3; i++) { await add(p); await wait(120) }
    await p.locator('.folder-item').filter({ hasText: 'Gia đình' }).first().click(); await wait(600)
    ok('Bấm ＋ rồi bỏ đi (chưa nhập tên), bấm ＋ ba lần, đổi thư mục: không ghi chú rỗng nào', (await s.store('bbqone_local_notes')).length === n0 && (await list(p)).join() === 'Nhà')
    await p.locator('.folder-item').filter({ hasText: 'Công việc' }).first().click(); await wait(400)
    // sửa tên
    await row('Mới A').click(); await wait(300)
    await title(p).fill('Mới A đã sửa '); await wait(900)
    const typing = await title(p).inputValue()
    await title(p).fill(''); await p.keyboard.press('Enter'); await wait(150)
    const err = await p.locator('.note-editor__title-error').count()
    await prose(p).click(); await wait(400)
    ok('Sửa tên ngay trong khung soạn: lưu, không nuốt dấu cách đang gõ; xóa trắng → báo đỏ, bỏ đi thì hiện lại tên cũ', typing === 'Mới A đã sửa ' && err === 1 && (await title(p).inputValue()) === 'Mới A đã sửa' && (await s.store('bbqone_local_notes')).some((n) => n.title === 'Mới A đã sửa'), JSON.stringify({ typing, err, now: await title(p).inputValue() }))
    await row('Mới A đã sửa').dblclick(); await wait(300); await p.locator('.note-item input').fill(''); await p.keyboard.press('Enter'); await wait(400)
    ok('Đổi tên trong danh sách thành rỗng → giữ tên cũ', (await s.store('bbqone_local_notes')).some((n) => n.title === 'Mới A đã sửa'))
    // ghi chú cũ chưa có tên
    await row('chưa đặt tên bao giờ').click(); await wait(300)
    await prose(p).click(); await wait(250); await p.keyboard.press('Control+End'); await p.keyboard.type('!'); await wait(2600)
    ok('Ghi chú cũ chưa có tên: vẫn sửa nội dung bình thường, không bị ép nhập tên', (await body(id(2))) === '<p>chưa đặt tên bao giờ!</p>' && (await p.locator('.note-editor__title-error').count()) === 0, await body(id(2)))
    // Ctrl+N
    const n1 = (await s.store('bbqone_local_notes')).length
    await p.locator('.shell__rail-item').first().click(); await wait(300); await p.keyboard.press('Control+n'); await wait(300)
    await p.locator('.shell__rail-item').nth(1).click(); await wait(300); await p.keyboard.press('Control+n'); await wait(300)
    ok('Ctrl+N: ở tab Lịch không làm gì; ở tab Ghi chú → dòng tên', (await s.store('bbqone_local_notes')).length === n1 && (await where(p)) === 'tên')
    // đóng trang ngay sau khi gõ tên
    await p.keyboard.type('Đóng ngay'); await p.keyboard.press('Enter'); await wait(120); await p.close(); await wait(700)
    ok('Gõ tên, Enter rồi đóng popup ngay: ghi chú vẫn còn', (await s.store('bbqone_local_notes')).some((n) => n.title === 'Đóng ngay'))
    ok('[chuyển qua lại] không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

async function secure() {
  const s = await open({ local: localSeed })
  try {
    const { page: p } = s
    await p.locator('.folder-item').first().click({ button: 'right' }); await wait(250)
    await p.getByRole('menuitem').filter({ hasText: /Bảo mật/ }).first().click(); await wait(300)
    await p.locator('#secure-pw').fill('Cong-viec-rieng-72!'); await p.locator('#secure-confirm').fill('Cong-viec-rieng-72!'); await p.locator('#secure-confirm').press('Enter')
    await p.locator('.secure-modal').waitFor({ state: 'detached', timeout: 15000 }); await wait(500)
    await add(p); await wait(250); await p.keyboard.type('Tên bí mật'); await p.keyboard.press('Enter'); await p.keyboard.type('nội dung kín'); await wait(3200)
    const disk = () => s.sw.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null)]))
    ok('Thư mục bảo mật: tên được lưu (lỗi cũ: mất tên); kho máy + phiên không có chữ thường', (await list(p)).join() === 'Tên bí mật' && !/Tên bí mật|nội dung kín/.test(await disk()), (await list(p)).join())
    // khóa khi đang mở ghi chú có chữ, vừa gõ thêm chưa kịp lưu
    await p.locator('.note-item__main').first().click(); await wait(300); await prose(p).click(); await wait(250); await p.keyboard.press('Control+End'); await p.keyboard.type(' chưa kịp lưu')
    await p.locator('.folder-item').first().click({ button: 'right' }); await wait(200)
    await p.getByRole('menuitem').filter({ hasText: /Khóa/ }).first().click(); await wait(1500)
    const seen = await p.evaluate(() => [...document.querySelectorAll('.shell__grid input, .note-editor')].map((e) => e.value ?? e.innerText).join(' '))
    ok('Khóa thư mục: khung soạn không còn tên / nội dung của thư mục đó', !/bí mật|kín|chưa kịp/.test(seen) && !/chưa kịp/.test(await disk()), seen.replace(/\s+/g, ' ').slice(0, 120))
    await shot(p, '6-da-khoa')
    await p.keyboard.press('Escape'); await wait(200)
    await p.locator('.folder-item').first().click({ button: 'right' }); await wait(200)
    await p.getByRole('menuitem').filter({ hasText: /Mở khóa/ }).first().click(); await wait(300)
    await p.locator('#secure-pw').fill('Cong-viec-rieng-72!'); await p.locator('#secure-pw').press('Enter'); await p.locator('.secure-modal').waitFor({ state: 'detached', timeout: 15000 }); await wait(900)
    ok('Khóa ngay sau khi gõ: chữ chưa kịp lưu vẫn còn khi mở khóa lại', /nội dung kín chưa kịp lưu/.test(await prose(p).innerText()), await prose(p).innerText())
    ok('[bảo mật] không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

async function slow() {
  const s = await open({ online: (r) => { r.db.folders.push({ ...FOLDER(F1, 'Công việc'), user_id: 'x' }); const x = note(1, 'Có sẵn', '<p>cũ</p>'); for (const [t, v] of [['notes', x.n], ['note_bodies', x.b]]) { const { __synced, ...row } = v; r.db[t].push({ ...row, synced_at: iso, user_id: 'x' }) } } })
  try {
    const { page: p, rest } = s
    const row = (t) => p.locator('.note-item__main').filter({ hasText: t }).first()
    await row('Có sẵn').waitFor({ timeout: 8000 })
    rest.delay = 1500 // hai lần insert → ~3 s
    await add(p); await wait(200); await p.keyboard.type('Mạng chậm'); await p.keyboard.press('Enter'); await p.keyboard.type('gõ khi máy chủ chưa xong')
    await wait(300)
    const during = { where: await where(p), text: await prose(p).innerText(), made: rest.db.notes.length }
    await wait(3400); await p.keyboard.type(' — gõ tiếp'); await wait(3500)
    const bodyOf = (t) => { const n = rest.db.notes.filter((x) => x.title === t); return n.length === 1 ? rest.db.note_bodies.filter((b) => b.note_id === n[0].id).map((b) => b.content).join('|') : `${n.length} ghi chú` }
    ok('Mạng chậm 3 s: gõ được ngay, không mất chữ, con trỏ không nhảy, chỉ một ghi chú', during.where === 'nội dung' && during.made === 1 && (await where(p)) === 'nội dung' && bodyOf('Mạng chậm') === '<p>gõ khi máy chủ chưa xong — gõ tiếp</p>', JSON.stringify({ ...during, saved: bodyOf('Mạng chậm') }))
    // đang tạo mà bấm sang ghi chú khác
    await add(p); await wait(200); await p.keyboard.type('Bỏ đi giữa chừng'); await p.keyboard.press('Enter'); await p.keyboard.type('chữ phải còn'); await wait(200)
    await row('Có sẵn').click(); await wait(300)
    await prose(p).click(); await wait(250); await p.keyboard.press('Control+End'); await p.keyboard.type(' sửa'); await wait(7000)
    ok('Mạng chậm + bấm sang ghi chú khác: chữ vừa gõ vào đúng ghi chú mới; ghi chú đang mở giữ nguyên và lưu đủ', bodyOf('Bỏ đi giữa chừng') === '<p>chữ phải còn</p>' && bodyOf('Có sẵn') === '<p>cũ sửa</p>' && (await title(p).inputValue()) === 'Có sẵn', JSON.stringify([bodyOf('Bỏ đi giữa chừng'), bodyOf('Có sẵn'), await title(p).inputValue()]))
    // máy chủ từ chối
    rest.delay = 100; rest.fail = 1
    await add(p); await wait(200); await p.keyboard.type('Bị từ chối'); await p.keyboard.press('Enter'); await p.keyboard.type('không được mất'); await wait(900)
    const kept = { err: await p.locator('.note-editor__title-error').innerText().catch(() => ''), title: await title(p).inputValue(), text: await prose(p).innerText() }
    await shot(p, '5-may-chu-tu-choi')
    await title(p).click(); await p.keyboard.press('Enter'); await wait(3500)
    ok('Máy chủ báo lỗi: giữ nguyên tên + nội dung, báo lỗi; Enter ở dòng tên thử lại → lưu đủ', kept.err !== '' && kept.title === 'Bị từ chối' && /không được mất/.test(kept.text) && bodyOf('Bị từ chối') === '<p>không được mất</p>', JSON.stringify({ ...kept, saved: bodyOf('Bị từ chối') }))
    s.errors = s.errors.filter((x) => !/máy chủ từ chối|\[object Object\]|23514/.test(x))
    ok('[mạng chậm] không lỗi console ngoài lỗi cố ý', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** U42: tạo thư mục tại chỗ, mở sẵn ghi chú đầu, tô màu trong khối code, kết quả tìm gọn. */
async function tidy(lang, theme) {
  const code = '<p>Câu lệnh kiểm</p><pre class="retro-code-block"><code class="language-sql">SELECT id, name FROM orders\nWHERE status = 1;</code></pre>'
  const a = note(1, 'Có code', '<p>phần một</p><p>dòng hai</p>'), two = { ...a.b, id: id(777), content: code, position: 1 }
  const seed = seedNotes(a, note(2, 'Nhà', '<p>x</p>', F2))
  seed.bbqone_local_note_bodies.push(two)
  seed.bbqone_local_folders = seed.bbqone_local_folders.map((f) => (lang === 'en' ? { ...f, name: f.id === F1 ? 'Work' : 'Home' } : f))
  const s = await open({ lang, theme, local: seed })
  try {
    const { page: p } = s, tag = `[${lang} ${theme}]`
    ok(`${tag} mở tab Ghi chú → thấy ngay ghi chú đầu danh sách, con trỏ không bị giành`, (await title(p).inputValue()) === 'Có code' && (await where(p)) !== 'tên' && (await where(p)) !== 'nội dung')
    const tabs = await p.locator('.note-editor__tab-main').allInnerTexts()
    ok(`${tag} nhãn từng phần = dòng đầu, không ghép cả bài`, tabs.join('|') === 'phần một|Câu lệnh kiểm', tabs.join('|'))
    const before = JSON.stringify(await s.store('bbqone_local_note_bodies'))
    await p.locator('.note-editor__tab-main').nth(1).click()
    await p.waitForSelector('.note-editor__prose pre span[style*="color"]', { timeout: 9000 })
    const paint = () => p.evaluate(() => {
      const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
      const pre = document.querySelector('.note-editor__prose pre'), cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const rgb = (c) => { cv.fillStyle = '#fff'; cv.fillRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return `rgb(${[...cv.getImageData(0, 0, 1, 1).data].slice(0, 3).join(',')})` }
      const bg = lum(rgb(getComputedStyle(pre).backgroundColor)), spans = [...pre.querySelectorAll('span[style*="color"]')]
      const ks = spans.map((e) => { const l = lum(rgb(getComputedStyle(e).color)); return (Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05) })
      return { n: spans.length, colors: new Set(spans.map((e) => getComputedStyle(e).color)).size, min: +Math.min(...ks).toFixed(2), text: pre.innerText, panels: document.querySelectorAll('.note-editor__code, .code-block').length }
    })
    const c1 = await paint()
    await shot(p, `7-code-${lang}-${theme}`)
    ok(`${tag} màu cú pháp nằm ngay trong khối code, chữ nào cũng đọc được, không còn khối lặp "CODE BLOCKS"`, c1.n >= 4 && c1.colors >= 2 && c1.min >= 4 && c1.panels === 0 && /SELECT id, name FROM orders/.test(c1.text), JSON.stringify(c1))
    await wait(2600)
    ok(`${tag} tô màu không đụng dữ liệu (không tự lưu)`, JSON.stringify(await s.store('bbqone_local_note_bodies')) === before)
    await prose(p).locator('pre').click(); await wait(250); await p.keyboard.press('Control+End'); await p.keyboard.type(' -- xong'); await wait(700)
    await p.keyboard.press('Control+z'); await wait(400)
    ok(`${tag} gõ thêm trong code rồi Ctrl+Z: hoàn tác đúng chữ vừa gõ`, !/xong/.test(await prose(p).innerText()) && /status = 1;/.test(await prose(p).innerText()))
    await p.locator('.theme-mode-toggle').click(); await wait(900)
    const c2 = await paint()
    ok(`${tag} đổi sáng / tối → màu code đổi theo, vẫn đọc được`, c2.min >= 4 && c2.n >= 4, JSON.stringify({ n: c2.n, min: c2.min }))
    await p.locator('.theme-mode-toggle').click(); await wait(500)
    // thư mục mới tại chỗ
    const addF = p.locator('.shell__col--folders .ds-icon-action--accent').first()
    await addF.click(); await wait(200)
    await shot(p, `8-thu-muc-moi-${lang}-${theme}`)
    const inl = { modal: await p.locator('[aria-modal="true"]').count(), focus: await p.evaluate(() => document.activeElement?.id) }
    await p.keyboard.press('Enter'); await wait(150)
    const fe = await p.locator('.sidebar__new-folder-error').count()
    await p.keyboard.press('Escape'); await wait(200)
    const closed = (await p.locator('#new-folder-name').count()) === 0 && (await p.locator('.folder-item').count()) === 2
    ok(`${tag} ＋ thư mục → nhập tên ngay trong danh sách; bỏ trống → báo; Esc → thôi`, inl.modal === 0 && inl.focus === 'new-folder-name' && fe === 1 && closed, JSON.stringify({ ...inl, fe, closed }))
    await addF.click(); await wait(150); await p.keyboard.type('Dự án X'); await p.keyboard.press('Enter'); await wait(500)
    const w = await where(p)
    await p.keyboard.type('Ghi chú đầu'); await p.keyboard.press('Enter'); await p.keyboard.type('gõ liền'); await wait(3000)
    const nx = (await s.store('bbqone_local_notes')).find((x) => x.title === 'Ghi chú đầu')
    ok(`${tag} tạo thư mục xong → dòng tên ghi chú mở sẵn; từ số không tới có nội dung chỉ 1 lần bấm chuột`, w === 'tên' && !!nx && (await s.store('bbqone_local_note_bodies')).some((x) => x.note_id === nx.id && x.content === '<p>gõ liền</p>'))
    await addF.click(); await wait(150); await p.keyboard.type('Trống'); await p.keyboard.press('Enter'); await wait(400)
    await p.locator('.folder-item').filter({ hasText: /Gia đình|Home/ }).first().click(); await wait(400)
    const opened = await title(p).inputValue()
    await p.locator('.folder-item').filter({ hasText: 'Trống' }).first().click(); await wait(400)
    await shot(p, `9-thu-muc-trong-${lang}-${theme}`)
    ok(`${tag} đổi thư mục → mở ghi chú đầu; thư mục trống → dòng tên mở sẵn, không ghi chú rỗng`, opened === 'Nhà' && (await where(p)) === 'tên' && (await s.store('bbqone_local_notes')).length === 3, `${opened} · ${await where(p)}`)
    await p.locator('.folder-item').filter({ hasText: 'Trống' }).first().locator('.folder-item__main').dblclick(); await wait(300)
    await p.keyboard.press('Control+a'); await p.keyboard.type('Đổi tên'); await p.keyboard.press('Enter'); await wait(500)
    ok(`${tag} bấm đúp thư mục trống vẫn đổi tên được`, (await p.locator('.folder-item__label').allInnerTexts()).includes('Đổi tên'), (await p.locator('.folder-item__label').allInnerTexts()).join(' | '))
    const box = p.locator('#bbqone-notes-search')
    const ph = await box.evaluate((e) => { const cv = document.createElement('canvas').getContext('2d'), c = getComputedStyle(e); cv.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; return { need: Math.ceil(cv.measureText(e.placeholder).width), room: Math.floor(e.getBoundingClientRect().width - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) - 2), text: e.placeholder } })
    await box.fill('dòng hai'); await wait(900)
    const hit = (await p.locator('.note-item').first().innerText()).split('\n').map((x) => x.trim()).filter(Boolean)
    await shot(p, `10-tim-${lang}-${theme}`)
    ok(`${tag} ô tìm không cụt chữ; kết quả: tên, thư mục, đoạn khớp — không lặp tên`, ph.need <= ph.room && hit[0] === 'Có code' && hit[1] === (lang === 'vi' ? 'Công việc' : 'Work') && hit.filter((x) => x.includes('Có code')).length === 1, JSON.stringify({ ph, hit }))
    ok(`${tag} [gọn] không lỗi console`, s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** Các lỗi mất chữ do lượt soi độc lập tìm ra (2026-12-27) — mỗi ca tái hiện đúng một lỗi. */
async function lostLocal() {
  const s = await open({ local: seedNotes(note(1, 'A', '<p>a</p>'), note(2, 'B', '<p>b</p>')) })
  try {
    const { page: p } = s
    const row = (t) => p.locator('.note-item__main').filter({ hasText: t }).first()
    const body = async (n) => (await s.store('bbqone_local_note_bodies')).find((b) => b.note_id === id(n))?.content
    const typeAt = async (t) => { await prose(p).click(); await wait(250); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
    await row('A').click(); await wait(300); await typeAt(' gõ dở')
    await p.locator('.folder-item').filter({ hasText: 'Gia đình' }).first().click(); await wait(900)
    ok('Mất chữ 1: đang gõ mà bấm sang thư mục trống → chữ được lưu', (await body(1)) === '<p>a gõ dở</p>', await body(1))
    await p.locator('.folder-item').filter({ hasText: 'Công việc' }).first().click(); await wait(400)
    await row('A').click(); await wait(300); await row('B').click(); await wait(300)
    await prose(p).click(); await wait(250); for (let i = 0; i < 4; i++) await p.keyboard.press('Control+z')
    await wait(2600)
    ok('Ctrl+Z sau khi đổi ghi chú: không kéo chữ của ghi chú trước vào', (await prose(p).innerText()).trim() === 'b' && (await body(2)) === '<p>b</p>', await prose(p).innerText())
    // xóa ghi chú đang mở → không tự mở ghi chú khác (cùng cơ chế với tự khóa tài khoản)
    await row('B').hover(); await p.locator('.note-item--active').locator('button').last().click(); await wait(250)
    await p.locator('.list-settings__menu .ds-icon-action--danger').click()
    await wait(300); await p.locator('.bbqone-overlay button').filter({ hasText: /^Xóa/ }).last().click().catch(() => {}); await wait(700)
    ok('Đóng ghi chú đang mở (xóa) → không tự bật ghi chú khác lên', (await p.locator('.note-editor__title').count()) === 0, `${await p.locator('.note-editor__title').count()} khung soạn`)
    // F2
    await p.locator('.folder-item').filter({ hasText: 'Gia đình' }).first().click(); await wait(300); await p.keyboard.press('F2'); await wait(250)
    const f2a = await p.locator('.folder-item input').count(); await p.keyboard.press('Escape'); await wait(200)
    await p.locator('.folder-item').filter({ hasText: 'Công việc' }).first().click(); await wait(300); await p.keyboard.press('F2'); await wait(250)
    const f2b = [await p.locator('.folder-item input').count(), await p.locator('.note-item input').count()]
    ok('F2 ngay sau khi bấm thư mục → đổi tên thư mục (kể cả thư mục trống)', f2a === 1 && f2b.join() === '1,0', JSON.stringify([f2a, f2b]))
    ok('[mất chữ máy] không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** Mở app khi còn nháp chưa lưu của ghi chú đầu danh sách (popup bị tắt giữa chừng). */
async function restoreDraft() {
  const seed = seedNotes(note(1, 'A', '<p>cũ</p>'))
  // app đọc bộ nhớ đệm trước (luôn có khi đã từng mở) — thiếu nó thì nháp bị bỏ ở mọi phiên bản
  const cache = { folders_cache: seed.bbqone_local_folders, notes_cache: seed.bbqone_local_notes, note_bodies_cache: seed.bbqone_local_note_bodies }
  const s = await open({ local: { ...seed, ...cache }, session: { bbqone_note_editor_draft: { bodyId: id(501), noteId: id(1), content: '<p>cũ + nháp</p>', at: '2026-12-27T00:00:00.000Z', baselineUpdatedAt: iso } } })
  try {
    const { page: p } = s
    await wait(800)
    const shown = (await prose(p).innerText()).trim()
    await prose(p).click(); await wait(250); await p.keyboard.press('Control+End'); await p.keyboard.type('!'); await wait(2600)
    const saved = (await s.store('bbqone_local_note_bodies'))[0].content
    ok('Nháp được khôi phục lúc mở app hiện ngay trong khung soạn đã tự mở; gõ tiếp không ghi đè bằng bản cũ', shown === 'cũ + nháp' && saved === '<p>cũ + nháp!</p>', JSON.stringify({ shown, saved }))
  } finally { await s.close() }
}

async function lostOnline() {
  const seed = (r) => { r.db.folders.push({ ...FOLDER(F1, 'Công việc'), user_id: 'x' }); for (const x of [note(1, 'A', '<p>a</p>'), note(2, 'B', '<p>b</p>'), note(3, 'C', '<p>c</p>')]) for (const [t, v] of [['notes', x.n], ['note_bodies', x.b]]) { const { __synced, ...q } = v; r.db[t].push({ ...q, synced_at: iso, user_id: 'x' }) } }
  const s = await open({ online: seed })
  try {
    const { page: p, rest } = s
    const row = (t) => p.locator('.note-item__main').filter({ hasText: t }).first()
    const bodyOf = (t) => { const n = rest.db.notes.filter((x) => x.title === t); return n.length === 1 ? rest.db.note_bodies.filter((b) => b.note_id === n[0].id).map((b) => b.content).join('|') : `${n.length} ghi chú "${t}"` }
    const typeAt = async (t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
    await row('A').waitFor({ timeout: 8000 })
    // 2: lưu tên xóa dấu "chưa lưu" của nội dung
    rest.updateDelay = 800
    await row('A').click(); await wait(300)
    await title(p).fill('A2'); await p.keyboard.press('Enter'); await p.keyboard.type('XX'); await wait(1000)
    await row('B').click(); await wait(2500)
    ok('Mất chữ 2a: sửa tên rồi gõ nội dung khi tên đang lưu, bấm sang ghi chú khác → chữ được lưu', /XX/.test(bodyOf('A2')), bodyOf('A2'))
    await title(p).fill('B2'); await p.keyboard.press('Enter'); await p.keyboard.type('YY'); await wait(1000)
    await p.keyboard.press('Control+s'); await wait(3500)
    ok('Mất chữ 2b: cùng cảnh đó rồi Ctrl+S → chữ được lưu', /YY/.test(bodyOf('B2')), bodyOf('B2'))
    // 3: chữ vào nhầm ghi chú khi lượt lưu trước chưa xong
    rest.updateDelay = 1200
    await row('A2').click(); await wait(400); await typeAt(' AAA'); await row('B2').click(); await wait(60)
    await add(p); await wait(150); await p.keyboard.type('Mới'); await p.keyboard.press('Enter'); await p.keyboard.type('thân mới'); await wait(5500)
    ok('Chữ nhầm chỗ 3a: sửa A → bấm B → ＋ ngay: A, B và ghi chú mới đều đúng chữ của mình', /AAA/.test(bodyOf('A2')) && !/AAA|thân/.test(bodyOf('B2')) && bodyOf('Mới') === '<p>thân mới</p>', JSON.stringify([bodyOf('A2'), bodyOf('B2'), bodyOf('Mới')]))
    await row('A2').click(); await wait(400); await typeAt(' 111'); await row('B2').click(); await typeAt(' 222'); await row('C').click(); await typeAt(' 333'); await row('A2').click(); await wait(250)
    const back = await prose(p).innerText()
    await typeAt(' 444'); await wait(6500)
    ok('Chữ nhầm chỗ 3b: sửa liền A → B → C → quay lại A khi chưa lượt nào lưu xong: không lẫn, quay lại thấy chữ mới', /111/.test(back) && /111 444/.test(bodyOf('A2')) && /222/.test(bodyOf('B2')) && !/111|333/.test(bodyOf('B2')) && /333/.test(bodyOf('C')) && !/222/.test(bodyOf('C')), JSON.stringify([back, bodyOf('A2'), bodyOf('B2'), bodyOf('C')]))
    // tạo bị từ chối sau khi đã rời đi
    rest.updateDelay = 0; rest.delay = 500; rest.fail = 1
    await add(p); await wait(200); await p.keyboard.type('Giữ lại'); await p.keyboard.press('Enter'); await p.keyboard.type('đừng mất tôi'); await row('C').click(); await wait(1800)
    await add(p); await wait(400)
    const again = [await title(p).inputValue(), (await prose(p).innerText()).trim()]
    await title(p).click(); await p.keyboard.press('Enter'); await wait(4000)
    ok('Máy chủ từ chối sau khi đã rời đi: bấm ＋ lại thấy đủ tên + nội dung, thử lại thì lưu', again.join('|') === 'Giữ lại|đừng mất tôi' && bodyOf('Giữ lại') === '<p>đừng mất tôi</p>', JSON.stringify([again, bodyOf('Giữ lại')]))
    // ghi chú tạo được mà phần nội dung bị từ chối
    rest.delay = 50; rest.fail = 3; rest.failTable = 'note_bodies'
    await add(p); await wait(200); await p.keyboard.type('Trùng'); await p.keyboard.press('Enter'); await wait(700)
    for (let i = 0; i < 2; i++) { await title(p).click(); await p.keyboard.press('Enter'); await wait(700) }
    const dup = rest.db.notes.filter((n) => n.title === 'Trùng').length
    rest.fail = 0; await title(p).click(); await p.keyboard.press('Enter'); await wait(1200)
    ok('Phần nội dung bị từ chối nhiều lần: không đẻ ghi chú trùng', dup === 0 && rest.db.notes.filter((n) => n.title === 'Trùng').length === 1, `${dup} → ${rest.db.notes.filter((n) => n.title === 'Trùng').length}`)
  } finally { await s.close() }
}

async function stalePull() {
  const s = await open({ online: (r) => { r.db.folders.push({ ...FOLDER(F1, 'Công việc'), user_id: 'x' }); for (const x of [note(1, 'Alpha', '<p>alpha</p>'), note(2, 'Bravo', '<p>bravo</p>')]) for (const [t, v] of [['notes', x.n], ['note_bodies', x.b]]) { const { __synced, ...q } = v; r.db[t].push({ ...q, synced_at: iso, user_id: 'x' }) } } })
  try {
    const { rest } = s
    await wait(1500); await s.page.close()
    rest.getDelay = 4500
    const p = await s.newPage()
    await p.locator('.shell__rail-item').nth(1).click(); await wait(300)
    const row = (t) => p.locator('.note-item__main').filter({ hasText: t }).first()
    const bodyOf = (n) => rest.db.note_bodies.filter((b) => b.note_id === id(n)).map((b) => b.content).join('|')
    const typeAt = async (t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
    await row('Alpha').click(); await wait(200); await typeAt(' VỪA GÕ'); await wait(6500)
    const shown = (await prose(p).innerText()).trim()
    await typeAt(' TIẾP'); await wait(2800)
    ok('Mở app, gõ và lưu xong trong lúc lượt tải còn chạy: bản tải về cũ không đè lên', shown === 'alpha VỪA GÕ' && bodyOf(1) === '<p>alpha VỪA GÕ TIẾP</p>', JSON.stringify([shown, bodyOf(1)]))
    // ghi chú tạo trong lúc lượt tải còn chạy; và bản thua xung đột phải nhường máy chủ
    await p.close(); await wait(500)
    const p2 = await s.newPage()
    await p2.locator('.shell__rail-item').nth(1).click(); await wait(300)
    await add(p2); await wait(200); await p2.keyboard.type('Tạo khi đang tải'); await p2.keyboard.press('Enter'); await p2.keyboard.type('còn đây'); await wait(6500)
    const mine = rest.db.notes.filter((n) => n.title === 'Tạo khi đang tải')
    ok('Tạo ghi chú trong lúc lượt tải còn chạy: ghi chú và chữ không biến mất', (await list(p2)).includes('Tạo khi đang tải') && /còn đây/.test(await prose(p2).innerText()) && mine.length === 1 && rest.db.note_bodies.some((b) => b.note_id === mine[0].id && /còn đây/.test(b.content)), (await list(p2)).join(' | '))
    rest.getDelay = 0
    const srv = rest.db.note_bodies.find((b) => b.note_id === id(2)); srv.content = '<p>bản máy chủ</p>'; srv.updated_at = '2026-12-02T00:00:00.000Z'
    await s.sw.evaluate(async () => { const k = 'note_bodies_cache', x = (await chrome.storage.local.get(k))[k]; const v = Object.values(x).map((b) => (/bravo/.test(b.content) ? { ...b, content: '<p>bản thua</p>', updated_at: '2026-12-20T00:00:00.000Z', synced_at: '2026-12-20T00:00:00.000Z' } : b)); await chrome.storage.local.set({ [k]: v }) })
    await p2.close(); await wait(400)
    const p3 = await s.newPage(); await p3.locator('.shell__rail-item').nth(1).click(); await wait(1500)
    await p3.locator('.note-item__main').filter({ hasText: 'Bravo' }).first().click(); await wait(500)
    ok('Bản thua xung đột (giờ mới hơn) vẫn được thay bằng bản máy chủ', /bản máy chủ/.test(await prose(p3).innerText()), await prose(p3).innerText())
    srv.content = '<p>bravo</p>'; await p3.close()
    s.page = await s.newPage(); return await staleSection(s)
  } finally { await s.close() }
}

async function staleSection(s) {
  const { rest, page: p } = s
  await p.locator('.shell__rail-item').nth(1).click(); await wait(1200)
  const row = (t) => p.locator('.note-item__main').filter({ hasText: t }).first()
  const bodyOf = (n) => rest.db.note_bodies.filter((b) => b.note_id === id(n)).map((b) => b.content).join('|')
  const typeAt = async (t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
  {
    rest.delay = 1200
    await row('Alpha').click(); await wait(200); await p.locator('.note-editor__title-row .ds-icon-action--accent').click(); await wait(150)
    await row('Bravo').click(); await wait(200); await typeAt(' của B'); await wait(4200)
    ok('Thêm phần khi máy chủ chậm rồi mở ghi chú khác: chữ vào đúng ghi chú đang mở', bodyOf(2) === '<p>bravo của B</p>' && !/của B/.test(bodyOf(1)) && (await title(p).inputValue()) === 'Bravo', JSON.stringify([bodyOf(1), bodyOf(2)]))
  }
}

// U43: xung đột sau khi mất mạng, đăng xuất khi mất mạng / máy chủ treo, xóa trong lúc đang tải
const seed2 = (r) => { r.db.folders.push({ ...FOLDER(F1, 'Công việc'), user_id: 'x' }); for (const x of [note(1, 'Alpha', '<p>alpha</p>'), note(2, 'Bravo', '<p>bravo</p>')]) for (const [t, v] of [['notes', x.n], ['note_bodies', x.b]]) { const { __synced, ...q } = v; r.db[t].push({ ...q, synced_at: iso, user_id: 'x' }) } }
const signOut = async (p) => { await p.locator('button:has(> .account__avatar), button.account__avatar').first().click(); await wait(200); await p.locator('.account__item[role=menuitem]').last().click() }
async function conflict() {
  const s = await open({ online: seed2 })
  try {
    const { ctx, page: p, rest, store } = s; rest.strict = true
    const typeAt = async (t) => { await prose(p).click(); await wait(200); await p.keyboard.press('Control+End'); await p.keyboard.type(t) }
    await p.locator('.note-item__main').filter({ hasText: 'Alpha' }).first().click(); await wait(400)
    rest.down = true; await ctx.setOffline(true); await wait(300)
    const srv = rest.db.note_bodies.find((b) => b.note_id === id(1)); srv.content = '<p>máy kia</p>'; srv.updated_at = srv.synced_at = '2026-12-27T00:00:00.000Z'
    await typeAt(' offline'); await wait(3000)
    rest.down = false; await ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(7000)
    const mine = (await store('note_bodies_cache')).find((b) => b.note_id === id(1))
    const kept = JSON.stringify(await s.sw.evaluate(() => chrome.storage.local.get('bbqone_conflict_backups')))
    ok('U43 Xung đột: lượt đồng bộ đầu là xong (bản máy kia thắng), bản của mình được cất lại', /máy kia/.test(mine?.content ?? '') && new Date(mine.updated_at) <= new Date(mine.synced_at) && /offline/.test(kept), JSON.stringify([mine?.content, mine?.updated_at, mine?.synced_at, /offline/.test(kept)]))
    const shown = await prose(p).innerText()
    await typeAt(' tiếp'); await wait(3500)
    ok('U43 Xung đột: màn hình hiện bản máy kia, gõ tiếp không xóa chữ máy kia', /máy kia/.test(shown) && /máy kia tiếp/.test(srv.content), JSON.stringify([shown, srv.content]))
  } finally { await s.close() }
}
async function rename() {
  const s = await open({ online: seed2 })
  try {
    const { ctx, page: p, rest, store } = s
    await p.locator('.note-item__main').filter({ hasText: 'Alpha' }).first().click(); await wait(400)
    await prose(p).click(); await p.keyboard.press('Control+End'); await p.keyboard.type(' có mạng'); await wait(3000)
    rest.down = true; await ctx.setOffline(true); await wait(300)
    await title(p).fill('Alpha đổi tên'); await wait(200); await prose(p).click(); await p.keyboard.press('Control+End'); await p.keyboard.type(' mất mạng'); await wait(3000)
    rest.down = false; await ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(7000)
    const n = rest.db.notes.find((x) => x.id === id(1)), mine = (await store('notes_cache')).find((x) => x.id === id(1)), kept = JSON.stringify(await s.sw.evaluate(() => chrome.storage.local.get('bbqone_conflict_backups')))
    ok('U44 Lưu nội dung khi có mạng rồi đổi tên khi mất mạng: tên mới lên máy chủ, không báo xung đột nhầm', n.title === 'Alpha đổi tên' && mine.title === 'Alpha đổi tên' && (await title(p).inputValue()) === 'Alpha đổi tên' && !/Alpha/.test(kept) && /có mạng mất mạng/.test(rest.db.note_bodies.find((b) => b.note_id === id(1)).content), JSON.stringify([n.title, mine.title, /Alpha/.test(kept)]))
    // xung đột thật ở tên: máy kia đổi tên → máy kia thắng
    rest.down = true; await ctx.setOffline(true); await wait(300); n.title = 'Máy kia đặt'; n.updated_at = '2026-12-27T09:00:00.000Z'
    await title(p).fill('Mình đặt'); await wait(2500); rest.down = false; await ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(7000)
    ok('U44 Hai máy cùng đổi tên: bản máy kia thắng, bản của mình được cất lại', n.title === 'Máy kia đặt' && /Mình đặt/.test(JSON.stringify(await s.sw.evaluate(() => chrome.storage.local.get('bbqone_conflict_backups')))), n.title)
  } finally { await s.close() }
}
async function lateAndMany() {
  const s = await open({ online: seed2 })
  try { // đăng xuất trong lúc lượt tải 5 giây còn chạy
    const { rest, page } = s; await page.locator('.note-item__main').first().waitFor({ timeout: 8000 }); await page.close(); rest.getDelay = 5000
    const p = await s.newPage(); await p.locator('.shell__rail-item').nth(1).click(); await wait(300); await signOut(p); await wait(9000)
    const t = await p.locator('body').innerText(), disk = JSON.stringify(await s.sw.evaluate(() => chrome.storage.local.get(['folders_cache', 'notes_cache', 'calendar_events_cache'])))
    ok('U43 Đăng xuất trong lúc đang tải: thư mục, ghi chú không quay lại', !/Alpha|Bravo|Công việc/.test(t + disk), JSON.stringify([/Alpha/.test(t), /Công việc/.test(t), /Công việc/.test(disk)]))
  } finally { await s.close() }
  const m = await open({ online: (r) => { seed2(r); for (let i = 10; i < 5010; i++) { const x = note(i, `N${i}`, '<p>x</p>'); x.b.id = id(i + 100000); for (const [t, v] of [['notes', x.n], ['note_bodies', x.b]]) { const { __synced, ...q } = v; r.db[t].push({ ...q, synced_at: iso, user_id: 'x' }) } } } })
  try {
    await wait(4000); await m.page.close(); const p = await m.ctx.newPage()
    await p.addInitScript(() => { window.__long = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long = Math.max(window.__long, e.duration) }).observe({ entryTypes: ['longtask'] }) })
    await p.goto(`chrome-extension://${m.sw.url().split('/')[2]}/index.html`); await wait(9000); const long = await p.evaluate(() => window.__long)
    ok('U43 5.000 ghi chú: mở app không đứng quá 2 giây', long < 2000, `${Math.round(long)} ms`); console.log(`   (lâu nhất ${Math.round(long)} ms)`)
  } finally { await m.close() }
}
async function signOuts() {
  for (const kind of ['mất mạng', 'máy chủ treo']) {
    const s = await open({ online: seed2 })
    try {
      const { ctx, page: p, rest, store } = s
      await p.locator('.note-item__main').first().waitFor({ timeout: 8000 })
      const other = await s.newPage(); await other.locator('.shell__rail-item').nth(1).click(); await other.locator('.note-item__main').first().waitFor({ timeout: 8000 }); await p.bringToFront()
      if (kind === 'mất mạng') { rest.down = true; await ctx.setOffline(true); await wait(300) } else rest.hangLogout = true
      await signOut(p); await wait(9000)
      const second = await other.locator('body').innerText(); ok(`U43 Đăng xuất khi ${kind}: cửa sổ thứ hai cũng không còn ghi chú`, !/Alpha|Bravo/.test(second), second.slice(0, 120)); await other.close()
      const now = await p.locator('body').innerText(), disk = JSON.stringify([await store('notes_cache'), await store('note_bodies_cache')])
      const p2 = await s.newPage(); await p2.locator('.shell__rail-item').nth(1).click(); await wait(700)
      const again = await p2.locator('body').innerText()
      ok(`U43 Đăng xuất khi ${kind}: ghi chú biến mất ngay, trên đĩa cũng không còn, mở lại vẫn vậy`, !/Alpha|Bravo/.test(now + again) && !/alpha|bravo/i.test(disk), JSON.stringify([/Alpha/.test(now), /Alpha/.test(again), /alpha/i.test(disk)]))
    } finally { await s.close() }
  }
}
const jobs = [lateAndMany, rename, conflict, signOuts, stalePull, lostLocal, lostOnline, restoreDraft, () => tidy('vi', 'light'), () => tidy('en', 'dark'), () => basic('vi', 'light'), () => basic('vi', 'dark'), () => basic('en', 'light'), slow, switching, secure]
if (process.env.ONLY) jobs.splice(0, jobs.length, ...jobs.filter((j) => process.env.ONLY.split(',').includes(j.name)))
const run = async () => { while (jobs.length) { const j = jobs.shift(); try { await j() } catch (e) { ok(`kịch bản dừng giữa chừng: ${e.message.split('\n')[0]}`, false) } } }
await Promise.all([run(), run(), run()])
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.every(Boolean) ? 0 : 1)
