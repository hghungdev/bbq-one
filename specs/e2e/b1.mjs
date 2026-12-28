// Writer audit — B1–B12: tab Bookmark an toàn. Mỗi nhóm tái hiện một lỗi trong specs/UX-REVIEW-2026-12-27.md (mục 1).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/b1.mjs <dist build bằng .env.example> [thư mục lưu ảnh] [--only=tên,tên]
import { makeServer, chromium, DIST, HOST, EMAIL, ok, wait, results, fs, os, path } from './sec15-lib.mjs'

const args = process.argv.slice(3)
const ONLY = args.find((a) => a.startsWith('--only='))?.slice(7).split(',')
const shotDir = args.find((a) => !a.startsWith('--'))
const SHOTS = shotDir ? path.resolve(shotDir) : null
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const USER = '11111111-1111-4111-8111-111111111111'

// ── Dựng hồ sơ tạm ──
let seq = 10
const L = (name, url) => ({ date_added: '13350000000000000', guid: crypto.randomUUID(), id: String(seq++), name, type: 'url', url })
const F = (name, children, fixed = {}) => ({ children, date_added: '13350000000000000', date_modified: '0', guid: crypto.randomUUID(), id: String(seq++), name, type: 'folder', ...fixed })
/** Ghi thẳng file Bookmarks của hồ sơ: cách duy nhất có mục trong "Mobile bookmarks" (Chrome không cho API tạo ở đó khi trống). */
function writeBookmarks(dir, { bar = [], other = [], mobile = [] }) {
  fs.mkdirSync(path.join(dir, 'Default'))
  fs.writeFileSync(path.join(dir, 'Default', 'Bookmarks'), JSON.stringify({ checksum: '', version: 1, roots: {
    bookmark_bar: F('Bookmarks bar', bar, { id: '1', guid: '0bc5d13f-2cba-5d74-951f-3f233fe6c908' }),
    other: F('Other bookmarks', other, { id: '2', guid: '82b081ec-3dd3-529c-8475-ab6c344590dd' }),
    synced: F('Mobile bookmarks', mobile, { id: '3', guid: '4cf2e351-0e85-532b-bb37-df045d8f8d0f' }),
  } }))
}
const DESK = () => ({
  bar: [
    F('Công việc', [L('Bảng kế hoạch quý 1 năm 2027 của phòng Kinh doanh khu vực miền Nam và miền Trung', 'https://work.example.com/plan'), F('Dự án Alpha', [L('Tài liệu thiết kế', 'https://alpha.example.com/design'), F('Lưu trữ 2025', [L('Biên bản cũ', 'https://alpha.example.com/old')])])]),
    F('Recipes', [L('Phở bò Hà Nội', 'https://food.example.com/pho'), L('Bánh mì', 'https://food.example.com/banhmi')]),
    L('Tin tức', 'https://news.example.com/'), L('Tin tức', 'https://news.example.com/'),
  ],
  other: [F('Đọc sau', Array.from({ length: 40 }, (_, i) => L(`Bài viết ${i + 1}`, `https://read.example.com/${i + 1}`)))],
})
const PHONE = () => ({ bar: [L('Desk 1', 'https://desk.example.com/1'), L('Desk 2', 'https://desk.example.com/2')], other: [L('Other 1', 'https://other.example.com/1')], mobile: [L('Phone 1', 'https://phone.example.com/1'), L('Phone 2', 'https://phone.example.com/2'), L('Phone 3', 'https://phone.example.com/3')] })

/** PostgREST giả, chỉ bảng bookmark_backups; giữ 20 bản như trigger thật. */
function makeRest() {
  const api = { rows: [], failInsert: false }
  api.handle = async (route) => {
    const req = route.request(), url = new URL(req.url()), m = req.method()
    const one = /vnd\.pgrst\.object/.test(req.headers().accept ?? '')
    const send = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*' }, body: JSON.stringify(body) }).catch(() => {})
    if (!url.pathname.endsWith('/bookmark_backups')) return send(m === 'GET' ? [] : null)
    if (m === 'POST') {
      if (api.failInsert) return send({ code: '57014', message: 'canceling statement due to statement timeout' }, 500)
      const rows = [JSON.parse(req.postData())].flat().map((b) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...b, user_id: USER }))
      api.rows = [...rows, ...api.rows].slice(0, 20)
      return send(one ? rows[0] : rows, 201)
    }
    if (m === 'DELETE') { const id = url.searchParams.get('id')?.slice(3); api.rows = api.rows.filter((r) => r.id !== id); return send([]) }
    return send([...api.rows].sort((a, b) => b.created_at.localeCompare(a.created_at)))
  }
  return api
}

async function open({ lang = 'vi', theme = 'light', tree = DESK(), local = {}, online = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-b1-'))
  if (tree) writeBookmarks(dir, tree)
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
  const errors = []
  let rest = null
  await ctx.route(/^https?:\/\/[^/]+\.example\.com\//, (r) => r.fulfill({ contentType: 'text/html', body: 'stub' }))
  if (online) {
    const auth = makeServer({ mfa: false })
    rest = makeRest()
    await ctx.route(`${HOST}/**`, (r) => (r.request().method() !== 'OPTIONS' && new URL(r.request().url()).pathname.startsWith('/rest/v1/') ? rest.handle(r) : auth.handle(r)))
  }
  const sw = async () => ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  const id = (await sw()).url().split('/')[2]
  const run = async (fn, arg) => (await sw()).evaluate(fn, arg)
  await run((s) => chrome.storage.local.set(s), { bbqone_welcome_seen: true, ui_lang: lang, bbqone_ui_theme: theme, ...local })
  const newPage = async () => {
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
    await page.goto(`chrome-extension://${id}/index.html`)
    await page.waitForSelector('.shell__rail-item')
    await wait(500)
    return page
  }
  const s = { ctx, rest, errors, run, newPage, close: async () => { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
  s.openTab = async () => { const p = await newPage(); await p.locator('.shell__rail-item').nth(2).click(); await p.waitForSelector('.bm-tree, .bm-tab__empty'); await wait(400); return p }
  // Đọc qua trang BBQOne, không qua service worker (B3kill tắt nó).
  s.tree = () => ctx.pages().findLast((x) => x.url().startsWith('chrome-extension://')).evaluate(async () => (await chrome.bookmarks.getTree())[0].children)
  s.labels = () => run(async () => Object.values((await chrome.storage.local.get('bbqone_local_bookmarks')).bbqone_local_bookmarks ?? []).map((b) => b.label))
  if (online) {
    const p = await newPage()
    await p.locator('.account-menu__signin, .shell__header-right button').last().click()
    await p.locator('input[type="email"]').fill(EMAIL)
    await p.locator('input[type="password"]').first().fill('OldPass-2026x')
    await p.keyboard.press('Enter')
    await wait(2500)
    await p.close()
  }
  return s
}

const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${n}.png`) }) }
const urls = (nodes) => nodes.reduce((n, x) => n + (x.url ? 1 : 0) + urls(x.children ?? []), 0)
const perRoot = (roots) => roots.map((r) => `${r.title}=${urls([r])}`).join(' · ')
/** Tên + link + thứ tự, bỏ id và ngày. */
const shape = (nodes) => JSON.stringify(nodes.map(function f(n) { return n.url ? [n.title, n.url] : [n.title, (n.children ?? []).map(f)] }))
/** Như shape, kèm id — để biết cây cũ chưa hề bị đụng. */
const exact = (nodes) => JSON.stringify(nodes.map(function f(n) { return [n.id, n.title, n.url ?? n.children.map(f)] }))
const holderLeft = (roots) => roots.some((r) => (r.children ?? []).some((c) => c.title.startsWith('BBQOne · ')))
const backUp = async (p) => { await p.locator('.bm-tab__backups .ds-icon-action--accent').click(); await wait(500) }
const row = (p, text = '') => p.locator('.bm-tab__backup-item', { hasText: text }).first()
const askRestore = async (p, text) => { await row(p, text).hover(); await row(p, text).locator('.ds-icon-action').first().click(); await p.waitForSelector('.retro-confirm'); await wait(300) }
const confirmBtn = (p) => p.locator('.retro-confirm__confirm-btn')
const restore = async (p, text) => { await askRestore(p, text); await confirmBtn(p).click(); await wait(1800) }
const status = async (p) => (await p.locator('.bm-tab__error, .bm-tab__notice').allInnerTexts()).join(' | ')
const head = async (p) => (await p.locator('.bm-tab__tree-col .section-head').innerText()).replace(/\s+/g, ' ')
const focused = (p) => p.evaluate(() => { const e = document.activeElement; return `${e.tagName}.${e.className}#${e.id}` })
const backupOf = (label, roots, day = 1) => ({ id: crypto.randomUUID(), label, tree_json: [{ id: '0', title: '', children: roots }], browser_hint: 'chrome', created_at: new Date(Date.UTC(2026, 10, day)).toISOString(), encrypted: false, __synced: false })
const local = (...list) => ({ bbqone_local_bookmarks: list })

const jobs = {
  async B1() {
    const s = await open({ tree: PHONE() })
    try {
      const p = await s.openTab()
      const before = await s.tree()
      await backUp(p)
      await restore(p, 'manual')
      const after = await s.tree()
      ok('B1 khôi phục: bookmark điện thoại còn nguyên trong thư mục Mobile', shape(after) === shape(before), `${perRoot(before)} → ${perRoot(after)}`)
      await p.locator('.bm-tab__tree-col .ds-icon-action--danger').click()
      await wait(400)
      await p.locator('#bm-delete-all-word').fill('XOA')
      await p.keyboard.press('Enter')
      await wait(1200)
      const empty = await s.tree()
      await restore(p, 'before-delete')
      const back = await s.tree()
      const other = back.find((r) => r.id === '2')
      await shot(p, 'b1-mobile-vao-other')
      ok('B1 xóa tất cả rồi khôi phục (Chrome đã ẩn Mobile) → Other bookmarks › Mobile bookmarks đủ 3', urls(empty) === 0 && urls(back) === 6 && other.children.some((c) => c.title === 'Mobile bookmarks' && c.children?.length === 3), perRoot(back))
      ok('[B1] không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
    } finally { await s.close() }
  },

  async B1kind() {
    // Bản từ máy khác: thư mục gốc đảo thứ tự (có folderType) và bản cũ chỉ có id, thiếu "Other".
    const u = (t) => ({ id: '9', title: t, url: `https://x.example.com/${encodeURIComponent(t)}` })
    const typed = backupOf('co-loai', [{ id: '77', title: 'Mobile bookmarks', folderType: 'mobile', children: [u('m')] }, { id: '88', title: 'Other', folderType: 'other', children: [u('o')] }, { id: '99', title: 'Bar', folderType: 'bookmarks-bar', children: [u('b')] }])
    const byId = backupOf('chi-co-id', [{ id: '1', title: 'Bar', children: [u('b')] }, { id: '3', title: 'Mobile bookmarks', children: [u('m')] }], 2)
    const s = await open({ tree: PHONE(), local: local(typed, byId) })
    const got = (roots) => roots.map((r) => `${r.id}:${(r.children ?? []).map((c) => c.title).join()}`).join(' ')
    try {
      const p = await s.openTab()
      await restore(p, 'co-loai')
      const a = got(await s.tree())
      await restore(p, 'chi-co-id')
      const b = got(await s.tree())
      ok('B1 ghép theo loại, không theo thứ tự', a === '1:b 2:o 3:m' && b === '1:b 2: 3:m', `${a} / ${b}`)
    } finally { await s.close() }
  },

  async B2() {
    for (const [lang, theme] of [['vi', 'light'], ['en', 'light'], ['vi', 'dark'], ['en', 'dark']]) {
      const s = await open({ lang, theme })
      try {
        const p = await s.openTab()
        await backUp(p)
        await s.run(async () => { for (let i = 0; i < 5; i++) await chrome.bookmarks.create({ parentId: '1', title: `Mới ${i}`, url: `https://new.example.com/${i}` }) })
        const before = await s.tree(), n = urls(before)
        await askRestore(p, 'manual')
        const dlg = (await p.locator('.retro-confirm').innerText()).replace(/\s+/g, ' ')
        await shot(p, `b2-hop-khoi-phuc-${lang}-${theme}`)
        ok(`[${lang} ${theme}] B2 hộp khôi phục nói rõ bản nào, bao nhiêu bookmark, bookmark hiện tại được sao lưu trước`, /manual_backup_/.test(dlg) && dlg.includes(String(n - 5)) && dlg.includes(String(n)) && (lang === 'vi' ? /sao lưu/ : /backs them up/).test(dlg), dlg)
        await confirmBtn(p).click()
        await wait(1800)
        await shot(p, `b2-xong-${lang}-${theme}`)
        const saved = await s.run(async () => Object.values((await chrome.storage.local.get('bbqone_local_bookmarks')).bbqone_local_bookmarks))
        const safe = saved.find((b) => b.label.startsWith('before-restore'))
        ok(`[${lang} ${theme}] B2 5 bookmark thêm sau bản sao lưu còn trong bản before-restore; báo kết quả`, urls(await s.tree()) === n - 5 && safe && shape(safe.tree_json[0].children) === shape(before) && /before-restore/.test(await status(p)), await status(p))
        const list = await p.locator('.bm-tab__backup-label').allInnerTexts()
        ok(`[${lang} ${theme}] B2 bản before-restore hiện ngay trong danh sách`, list.length === 2 && list[0].startsWith('before-restore'), list.join())
        ok(`[B2 ${lang} ${theme}] không lỗi console`, s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
      } finally { await s.close() }
    }
  },

  async B2fail() {
    const s = await open()
    try {
      const p = await s.openTab()
      await backUp(p)
      await s.run(() => chrome.bookmarks.create({ parentId: '1', title: 'Mới', url: 'https://new.example.com/' }))
      const before = exact(await s.tree())
      // 1. không sao lưu được
      await s.run(() => { const real = chrome.storage.local.set.bind(chrome.storage.local); globalThis.__set = real; chrome.storage.local.set = async (o) => { if ('bbqone_local_bookmarks' in o) throw new Error('QUOTA_BYTES'); return real(o) } })
      await restore(p, 'manual')
      ok('B2 không sao lưu được → dừng, chưa đổi gì, báo rõ', exact(await s.tree()) === before && /chưa thay đổi gì/.test(await status(p)), await status(p))
      await s.run(() => { chrome.storage.local.set = globalThis.__set })
      // 2. thêm mới lỗi giữa chừng
      await s.run(() => { const real = chrome.bookmarks.create.bind(chrome.bookmarks); globalThis.__create = real; let n = 0; chrome.bookmarks.create = async (o) => { if (++n === 12) throw new Error('boom'); return real(o) } })
      await restore(p, 'manual')
      await shot(p, 'b2-loi-giua-chung')
      ok('B2 thêm lỗi giữa chừng → gỡ phần đã thêm, cây cũ còn nguyên (kể cả id), báo rõ', exact(await s.tree()) === before && /vẫn như cũ/.test(await status(p)), await status(p))
      await s.run(() => { chrome.bookmarks.create = globalThis.__create })
      await restore(p, 'manual')
      ok('B2 thử lại sau lỗi → khôi phục được', !holderLeft(await s.tree()) && !shape(await s.tree()).includes('"Mới"'), perRoot(await s.tree()))
    } finally { await s.close() }
  },

  async B3close() {
    const big = { bar: Array.from({ length: 20 }, (_, f) => F(`Folder ${f}`, Array.from({ length: 150 }, (_, i) => L(`B ${f}-${i}`, `https://big.example.com/${f}/${i}`)))) }
    const s = await open({ lang: 'en', tree: big })
    try {
      let p = await s.openTab()
      const want = shape(await s.tree())
      await backUp(p)
      for (const ms of [60, 300, 700]) {
        await askRestore(p, 'manual')
        await confirmBtn(p).click()
        await wait(ms)
        if (ms === 300) await shot(p, 'b3-dang-chay')
        await p.close()
        p = await s.openTab() // mở lại ngay, có thể còn đang chạy
        await p.waitForFunction(() => /Restored|unchanged/.test(document.querySelector('.bm-tab__notice, .bm-tab__error')?.textContent ?? ''), null, { timeout: 15_000 }).catch(() => {})
        const after = await s.tree()
        await shot(p, `b3-mo-lai-${ms}`)
        ok(`B3 đóng popup ${ms} ms sau khi bấm Khôi phục 3.000 bookmark → vẫn đủ, mở lại có báo`, urls(after) === 3000 && shape(after) === want && !holderLeft(after) && /Restored 3000/.test(await status(p)), `${urls(after)} · ${await status(p)}`)
      }
    } finally { await s.close() }
  },

  async B3kill() {
    // Tắt service worker giữa chừng ở nhiều thời điểm → mở lại: hoặc như cũ, hoặc đã khôi phục đủ; luôn có báo.
    const old = { bar: Array.from({ length: 10 }, (_, f) => F(`Old ${f}`, Array.from({ length: 50 }, (_, i) => L(`O ${f}-${i}`, `https://old.example.com/${f}/${i}`)))), mobile: [L('Phone', 'https://phone.example.com/')] }
    const next = backupOf('ban-moi', [{ id: '1', title: 'Bookmarks bar', children: Array.from({ length: 300 }, (_, f) => ({ id: `n${f}`, title: `New ${f}`, children: Array.from({ length: 9 }, (_, i) => ({ id: `n${f}-${i}`, title: `N ${f}-${i}`, url: `https://new.example.com/${f}/${i}` })) })) }, { id: '3', title: 'Mobile bookmarks', children: [{ id: 'np', title: 'New phone', url: 'https://phone.example.com/new' }] }])
    const seen = new Set()
    const bad = []
    for (const ms of [40, 350, 800, 1000, 1150, 1300, 1500]) {
      const s = await open({ lang: 'en', tree: old, local: local(next) })
      try {
        const p = await s.openTab()
        const before = shape(await s.tree())
        const cdp = await s.ctx.newCDPSession(p)
        await cdp.send('ServiceWorker.enable')
        await askRestore(p, 'ban-moi')
        await confirmBtn(p).click()
        await wait(ms)
        await cdp.send('ServiceWorker.stopAllWorkers')
        await p.waitForFunction(() => /Restored|unchanged/.test(document.querySelector('.bm-tab__notice, .bm-tab__error')?.textContent ?? ''), null, { timeout: 15_000 }).catch(() => {})
        const after = await s.tree(), text = await status(p)
        const same = shape(after) === before, done = shape(after) === shape([{ ...next.tree_json[0].children[0] }, { title: 'Other bookmarks', children: [] }, next.tree_json[0].children[1]])
        seen.add(same ? 'như cũ' : done ? 'đã xong' : 'DỞ DANG')
        if (holderLeft(after) || !((same && /unchanged/.test(text)) || (done && /Restored 2701/.test(text)))) bad.push(`${ms} ms: ${perRoot(after)} · "${text}"`)
      } finally { await s.close() }
    }
    ok('B3 service worker bị tắt giữa lúc khôi phục (7 thời điểm) → như cũ hoặc đủ, không dở dang, luôn báo', bad.length === 0, bad.join(' || ') || [...seen].join(' / '))
  },

  async B3two() {
    const next = backupOf('ban-moi', [{ id: '1', title: 'Bookmarks bar', children: Array.from({ length: 800 }, (_, i) => ({ id: `n${i}`, title: `N ${i}`, url: `https://new.example.com/${i}` })) }])
    const s = await open({ lang: 'en', local: local(next) })
    try {
      const [a, b] = [await s.openTab(), await s.openTab()]
      await askRestore(a, 'ban-moi')
      await askRestore(b, 'ban-moi')
      await Promise.all([a, b].map((p) => confirmBtn(p).evaluate((e) => e.click())))
      await wait(3000)
      const n = urls(await s.tree()), texts = [await status(a), await status(b)]
      ok('B3 hai trang cùng bấm Khôi phục → chỉ một lượt chạy, lượt kia báo đang bận', n === 800 && texts.filter((t) => /still running/.test(t)).length === 1 && (await s.labels()).filter((l) => l.startsWith('before-restore')).length === 1, `${n} · ${texts.join(' / ')}`)
    } finally { await s.close() }
  },

  async B4() {
    const tree = [{ id: '1', title: 'Bookmarks bar', children: [{ id: '5', title: 'A', url: 'https://a.example.com/' }] }]
    const s = await open({ local: local(...Array.from({ length: 25 }, (_, i) => backupOf(`manual_backup_2026-11-${String(i + 1).padStart(2, '0')}_09-05`, tree, i + 1))) })
    try {
      const p = await s.openTab()
      const n = await p.locator('.bm-tab__backup-item').count(), h = await p.locator('.bm-tab__backups .section-head').innerText()
      await shot(p, 'b4-25-ban')
      ok('B4 lưu 25 bản → thấy đủ 25', n === 25 && /25/.test(h), `${n} · ${h}`)
    } finally { await s.close() }
  },

  async B5B6B8() {
    const s = await open()
    try {
      const p = await s.openTab()
      await backUp(p)
      await s.run(() => chrome.bookmarks.create({ parentId: '1', index: 0, title: 'CHỈ CÓ Ở TRÌNH DUYỆT', url: 'https://live.example.com/' }))
      const live = () => p.locator('.bm-tree__link', { hasText: 'CHỈ CÓ Ở TRÌNH DUYỆT' }).count()
      const active = () => p.locator('.bm-tab__backup-item.ds-row--selected').count()
      await row(p).click()
      await wait(250)
      await p.locator('.shell__rail-item').nth(0).click()
      await wait(300)
      await p.locator('.shell__rail-item').nth(2).click()
      await wait(600)
      const six = { row: await active(), live: await live(), head: await head(p) }
      await shot(p, 'b6-quay-lai')
      ok('B6 rời tab rồi quay lại → dòng tô sáng, tiêu đề và cây khớp nhau', (six.row === 1) === /manual_backup/.test(six.head) && (six.row === 1) === (six.live === 0), JSON.stringify(six))
      await row(p).click()
      await wait(200)
      await row(p).locator('.ds-icon-action--danger').click()
      await wait(400)
      await shot(p, 'b8-hop-xoa-ban')
      const dlg = p.locator('[aria-modal="true"]'), text = (await dlg.innerText()).replace(/\s+/g, ' ')
      ok('B8 hộp xóa bản sao lưu: không ô điền sẵn, không bảo gõ tên; nói có hoàn tác', (await dlg.locator('input').count()) === 0 && !/Nhập/.test(text) && /hoàn tác/.test(text), text)
      await dlg.getByRole('button', { name: 'Xóa', exact: true }).click()
      await wait(500)
      const five = { head: await head(p), live: await live(), buttons: await p.locator('.bm-tab__tree-col .section-head .ds-icon-action').count(), rows: await p.locator('.bm-tab__backup-item').count() }
      await shot(p, 'b5-da-xoa-ban-dang-mo')
      ok('B5 xóa bản đang mở → tiêu đề + nút của cây trình duyệt', /BOOKMARK TRÌNH DUYỆT/i.test(five.head) && five.buttons === 3 && five.rows === 0, JSON.stringify(five))
      await p.getByText('Hoàn tác', { exact: true }).click()
      await wait(400)
      ok('B8 Hoàn tác vẫn lấy lại được bản vừa xóa', (await p.locator('.bm-tab__backup-item').count()) === 1 && (await s.labels()).length === 1)
      ok('[B5 B6 B8] không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
    } finally { await s.close() }
  },

  async undoWindow() {
    // Xóa một bản rồi khôi phục bản khác trong 5 giây: danh sách nạp lại không được làm bản vừa xóa hiện lại.
    const tree = [{ id: '1', title: 'Bookmarks bar', children: [{ id: '5', title: 'A', url: 'https://a.example.com/' }] }]
    const s = await open({ local: local(backupOf('ban-mot', tree, 1), backupOf('ban-hai', tree, 2)) })
    try {
      const p = await s.openTab()
      await row(p, 'ban-hai').hover()
      await row(p, 'ban-hai').locator('.ds-icon-action--danger').click()
      await wait(300)
      await p.locator('[aria-modal="true"]').getByRole('button', { name: 'Xóa', exact: true }).click()
      await restore(p, 'ban-mot')
      const now = (await p.locator('.bm-tab__backup-label').allInnerTexts()).map((x) => x.split('_')[0])
      await wait(5200)
      const kept = (await s.labels()).map((x) => x.split('_')[0]).sort()
      ok('Bản vừa xóa không hiện lại khi khôi phục bản khác; hết 5 giây thì xóa thật', now.join() === 'before-restore,ban-mot' && kept.join() === 'ban-mot,before-restore', `${now} · kho ${kept}`)
    } finally { await s.close() }
  },

  async B7() {
    const s = await open()
    try {
      const p = await s.openTab()
      await backUp(p)
      await p.locator('.bm-tab__backups .ds-icon-action--accent').focus()
      await p.keyboard.press('Tab')
      const f1 = await focused(p)
      await shot(p, 'b7-dong-sao-luu')
      await p.keyboard.press('Enter')
      await wait(250)
      const opened = await head(p)
      ok('B7 Tab tới dòng sao lưu, Enter mở được', /bm-tab__backup-main/.test(f1) && /manual_backup/.test(opened), `${f1} · ${opened}`)
      await p.locator('#bbqone-bookmark-search').focus()
      await p.keyboard.press('Tab') // "Trình duyệt"
      await p.keyboard.press('Tab')
      await p.keyboard.press('Tab')
      const f2 = await focused(p), n1 = await p.locator('.bm-tree__item').count()
      await shot(p, 'b7-thu-muc')
      await p.keyboard.press('Enter')
      await wait(200)
      const n2 = await p.locator('.bm-tree__item').count(), exp = await p.evaluate(() => document.activeElement.getAttribute('aria-expanded'))
      ok('B7 Tab tới thư mục, Enter gập / mở, có aria-expanded', /bm-tree__row--folder/.test(f2) && n2 < n1 && exp === 'false', `${f2} · ${n1} → ${n2} · ${exp}`)
      await askRestore(p)
      const out = []
      for (const k of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) { await p.keyboard.press(k); if (!(await p.evaluate(() => !!document.activeElement.closest('[aria-modal="true"]')))) out.push(k) }
      await p.keyboard.press('Escape')
      await wait(400)
      ok('B7 Tab / Shift+Tab không ra khỏi hộp khôi phục; Esc đóng', out.length === 0 && (await p.locator('.retro-confirm').count()) === 0, out.join())
    } finally { await s.close() }
  },

  async B9() {
    for (const [lang, theme] of [['vi', 'dark'], ['en', 'light']]) {
      const s = await open({ lang, theme })
      try {
        const p = await s.openTab()
        const n = urls(await s.tree())
        await p.locator('.bm-tab__tree-col .ds-icon-action--danger').click()
        await wait(400)
        await p.keyboard.type('sai')
        const typed = await p.locator('#bm-delete-all-word').inputValue(), locked = await confirmBtn(p).isDisabled()
        await shot(p, `b9-xoa-tat-ca-${lang}-${theme}`)
        await p.keyboard.press('Enter')
        await wait(300)
        const still = urls(await s.tree()) === n
        for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace')
        await p.keyboard.type(lang === 'vi' ? 'xóa' : 'delete')
        await p.keyboard.press('Enter')
        await wait(1200)
        await shot(p, `b9-da-xoa-${lang}-${theme}`)
        ok(`[${lang} ${theme}] B9 con trỏ sẵn ở ô gõ; sai chữ thì khóa; gõ đúng + Enter → sao lưu rồi xóa`, typed === 'sai' && locked && still && urls(await s.tree()) === 0 && (await s.labels()).join().startsWith('before-delete') && /before-delete/.test(await status(p)), JSON.stringify({ typed, locked, still }))
      } finally { await s.close() }
    }
  },

  async B10() {
    const tree = { bar: [L('Trang tiện ích', 'chrome://version/'), L('Ghi chú máy', 'file:///C:/'), L('Bookmarklet', 'javascript:void(0)'), L('Trang data', 'data:text/html,x'), L('Trang web', 'https://ok.example.com/')] }
    const s = await open({ tree })
    try {
      const p = await s.openTab()
      const click = async (t, scope = '.bm-tree__link') => { const n = s.ctx.pages().length; await p.locator(scope, { hasText: t }).click(); await wait(900); const extra = s.ctx.pages().slice(n); const u = extra.map((x) => x.url()).join(); for (const x of extra) await x.close(); await p.bringToFront(); return u }
      const chromeUrl = await click('Trang tiện ích')
      const web = await click('Trang web')
      const file = await click('Ghi chú máy')
      await p.evaluate(() => { chrome.extension.isAllowedFileSchemeAccess = async () => false })
      const fileOff = await click('Ghi chú máy'), fileText = await status(p)
      await shot(p, 'b10-file-bi-chan')
      const js = await click('Bookmarklet'), jsText = await status(p)
      const data = await click('Trang data')
      await shot(p, 'b10-javascript')
      ok('B10 chrome:// mở được; link web như cũ', chromeUrl.startsWith('chrome://version') && web === 'https://ok.example.com/', JSON.stringify({ chromeUrl, web }))
      ok('B10 file:// mở được khi Chrome cho phép, không cho phép thì nói rõ', /^file:/.test(file) && fileOff === '' && /Chrome không cho/.test(fileText), JSON.stringify({ file, fileOff, fileText }))
      ok('B10 javascript: / data: vẫn chặn và nói rõ', js === '' && data === '' && /javascript:/.test(jsText), jsText)
      await p.locator('#bbqone-bookmark-search').fill('tien ich')
      await wait(600)
      ok('B10 bấm từ kết quả tìm cũng mở', (await click('Trang tiện ích', '.bm-tab__global-row a').catch(() => '')).startsWith('chrome://version'))
      await backUp(p)
      await askRestore(p)
      const dlg = (await p.locator('.retro-confirm').innerText()).replace(/\s+/g, ' ')
      await shot(p, 'b10-hop-khoi-phuc')
      ok('B10 hộp khôi phục: 3 link không khôi phục, gọi đúng tên (có chrome:)', /3 bookmark/.test(dlg) && /chrome:/.test(dlg), dlg)
    } finally { await s.close() }
  },

  async B11() {
    const s = await open()
    try {
      let p = await s.openTab()
      await backUp(p)
      await s.run(async () => { const k = 'bbqone_local_bookmarks', [b] = (await chrome.storage.local.get(k))[k]; await chrome.storage.local.set({ [k]: Array.from({ length: 20 }, (_, i) => ({ ...b, id: crypto.randomUUID(), label: `ban-${i}`, created_at: new Date(Date.UTC(2026, 10, i + 1)).toISOString() })) }); const [mi] = await chrome.bookmarks.search('banhmi'); await chrome.bookmarks.remove(mi.id) })
      await p.close()
      p = await s.openTab()
      const find = async (q) => { await p.locator('#bbqone-bookmark-search').fill(q); await wait(600); return { rows: await p.locator('.bm-tab__global-link').allInnerTexts(), secs: await p.locator('.bm-tab__global-sec-title').allInnerTexts() } }
      const pho = await find('pho bo')
      await shot(p, 'b11-pho-bo')
      const news = await find('tin tuc'), doc = await find('doc sau'), gone = await find('banh mi'), marked = await find('Phở bò')
      ok('B11 tìm không cần dấu, đ = d', pho.rows.join() === 'Phở bò Hà Nội' && doc.rows.length === 40, JSON.stringify({ pho, doc: doc.rows.length }))
      ok('B11 có 20 bản sao lưu vẫn hiện mỗi bookmark một lần; gõ đủ dấu vẫn ra', news.rows.length === 1 && marked.rows.length === 1, JSON.stringify({ news: news.rows.length, marked: marked.rows.length }))
      ok('B11 bookmark chỉ còn trong bản sao lưu → hiện một lần, ở bản mới nhất', gone.rows.join() === 'Bánh mì' && /ban-19/.test(gone.secs.join()), JSON.stringify(gone))
    } finally { await s.close() }
  },

  async B12() {
    const s = await open()
    try {
      const p = await s.openTab()
      const look = () => p.evaluate(() => ({ items: document.querySelectorAll('.bm-tree__item').length, top: document.querySelector('.bm-tab__tree-col').scrollTop }))
      await p.locator('.bm-tree__row--folder', { hasText: 'Công việc' }).click()
      await p.evaluate(() => { document.querySelector('.bm-tab__tree-col').scrollTop = 600 })
      await wait(150)
      const a = await look()
      await backUp(p)
      const b = await look()
      await p.locator('.bm-tab__tree-col .section-head .ds-icon-action').nth(1).evaluate((e) => e.click())
      await wait(400)
      const c = await look()
      ok('B12 "Sao lưu ngay" (và ⟳) giữ thư mục đã gập + chỗ đang cuộn', a.top > 300 && JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(a) === JSON.stringify(c), JSON.stringify({ a, b, c }))
    } finally { await s.close() }
  },

  async signedIn() {
    const s = await open({ online: true })
    try {
      const p = await s.openTab()
      await backUp(p)
      await s.run(() => chrome.bookmarks.create({ parentId: '1', title: 'Mới', url: 'https://new.example.com/' }))
      const before = exact(await s.tree())
      s.rest.failInsert = true
      await restore(p, 'manual')
      ok('Đã đăng nhập: máy chủ không nhận bản sao lưu an toàn → chưa đổi gì, báo rõ', exact(await s.tree()) === before && /chưa thay đổi gì/.test(await status(p)), await status(p))
      s.rest.failInsert = false
      await restore(p, 'manual')
      const labels = s.rest.rows.map((r) => r.label.split('_')[0])
      ok('Đã đăng nhập: bản before-restore nằm trên tài khoản; khôi phục đúng', labels.includes('before-restore') && !shape(await s.tree()).includes('"Mới"') && /before-restore/.test(await status(p)), `${labels} · ${await status(p)}`)
    } finally { await s.close() }
  },
}

const queue = Object.entries(jobs).filter(([n]) => !ONLY || ONLY.includes(n))
const worker = async () => { while (queue.length) { const [name, job] = queue.shift(); try { await job() } catch (e) { ok(`${name}: kịch bản dừng giữa chừng — ${e.message.split('\n')[0]}`, false) } } }
await Promise.all([worker(), worker(), worker()])
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
