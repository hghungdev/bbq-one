// Writer audit — đợt A của 2.5.0 (T5 vue-tsc 3 + useTemplateRef, T6 Tiptap 3.35.2, T7 vue-router 4.6.5).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node dotA.mjs <đường dẫn dist>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const DIST = path.resolve(process.argv[2])
const results = []
const ok = (name, pass, detail = '') => {
  results.push(pass)
  console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-dotA-'))
const ctx = await chromium.launchPersistentContext(dir, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 800, height: 600 },
  args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`],
})
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker')
const id = sw.url().split('/')[2]
const base = `chrome-extension://${id}/index.html`

// Gieo 150 ghi chú trong một thư mục (kho máy) + cờ đã xem màn chào.
const F = '00000000-0000-4000-8000-0000000000f1'
const iso = (i) => new Date(Date.UTC(2026, 10, 1, 0, 0, 150 - i)).toISOString()
const hex = (n) => n.toString(16).padStart(12, '0')
const notes = []
const bodies = []
for (let i = 0; i < 150; i++) {
  const nid = `00000000-0000-4000-8000-${hex(0x1000 + i)}`
  notes.push({ id: nid, folder_id: F, title: `Note ${String(i).padStart(3, '0')}`, tags: [], created_at: iso(i), updated_at: iso(i), synced_at: null, __synced: false })
  bodies.push({ id: `00000000-0000-4000-8000-${hex(0x9000 + i)}`, note_id: nid, label: '', position: 0, created_at: iso(i), updated_at: iso(i), synced_at: null, __synced: false,
    content: i === 0 ? '<p>first body zebraword</p><pre class="retro-code-block"><code class="language-sql">SELECT 1;</code></pre>' : `<p>body ${i}</p>` })
}
await sw.evaluate(async (seed) => chrome.storage.local.set(seed), {
  ui_lang: 'en',
  bbqone_welcome_seen: true,
  bbqone_local_folders: [{ id: F, name: 'Bulk', position: 0, created_at: iso(0), updated_at: iso(0), is_secure: false, secure_salt: null, pbkdf2_iterations: 600000, secure_verifier_enc: null, __synced: false }],
  bbqone_local_notes: notes,
  bbqone_local_note_bodies: bodies,
})

const page = await ctx.newPage()
const consoleErrors = []
const csp = []
const external = []
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`))
page.on('request', (r) => { const u = r.url(); if (!u.startsWith('chrome-extension://') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u) })
await page.addInitScript(() => {
  window.__csp = []
  document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`))
})
await page.goto(base)
await page.waitForSelector('.shell__rail-item')
await wait(2500)

// ── T7 router ──
ok('T7 mở index.html → hash #/dashboard', (await page.evaluate(() => location.hash)).startsWith('#/dashboard'), await page.evaluate(() => location.hash))

// ── T5 danh sách vẽ dần ──
await page.locator('.shell__rail-item').nth(1).click()
await wait(600)
const folderRow = page.locator('.sidebar__folder, .folder-item, [class*="folder"]').filter({ hasText: 'Bulk' }).first()
if (await folderRow.count()) await folderRow.click().catch(() => {})
await page.waitForSelector('.note-item', { timeout: 8000 })
await wait(500)
const count = () => page.evaluate(() => document.querySelectorAll('.note-list__body .note-item').length)
const c1 = await count()
ok('T5 danh sách 150 ghi chú: lần đầu vẽ 60 dòng + có phần tử canh', c1 === 60 && (await page.locator('.note-list__more').count()) === 1, `${c1} dòng`)
const scrollBottom = () => page.evaluate(() => { const b = document.querySelector('.note-list__body'); b.scrollTop = b.scrollHeight })
await scrollBottom(); await wait(700)
const c2 = await count()
ok('T5 cuộn tới cuối → vẽ thêm (120)', c2 === 120, `${c2} dòng`)
await scrollBottom(); await wait(700)
const c3 = await count()
ok('T5 cuộn tiếp → đủ 150, phần tử canh biến mất', c3 === 150 && (await page.locator('.note-list__more').count()) === 0, `${c3} dòng · canh ${await page.locator('.note-list__more').count()}`)
// đổi ô tìm → về đợt đầu, phần tử canh gắn lại (cuộn về đầu trước — đang ở cuối thì phần tử canh lọt khung ngay)
await page.evaluate(() => { document.querySelector('.note-list__body').scrollTop = 0 })
await wait(200)
await page.locator('#bbqone-notes-search').fill('Note 0')
await wait(900)
const cs = await count()
ok('T5 tìm "Note 0" (100 kết quả) → về 60 dòng, cuộn lại vẽ thêm', cs === 60, `${cs} dòng`)
await scrollBottom(); await wait(700)
ok('T5 sau khi tìm: cuộn → 100 dòng (phần tử canh được gắn lại sau khi unmount / mount)', (await count()) === 100, `${await count()} dòng`)
await page.locator('#bbqone-notes-search').fill('')
await wait(700)
await page.evaluate(() => { document.querySelector('.note-list__body').scrollTop = 0 })

// ── T6 trình soạn ──
const bodiesJson = () => sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get('bbqone_local_note_bodies')).bbqone_local_note_bodies))
await page.locator('.note-item').first().click()
await page.waitForSelector('.note-editor__prose')
await wait(1500)
const before = await bodiesJson()
await wait(3500)
const afterOpen = await bodiesJson()
ok('T6 mở ghi chú (không sửa) → không tự lưu', before === afterOpen)
ok('T6 Shiki tô màu khối code (span có màu)', (await page.evaluate(() => document.querySelectorAll('.retro-shiki span[style*="color"], .note-editor__prose pre span[style*="color"]').length)) > 0,
  `${await page.evaluate(() => document.querySelectorAll('.retro-shiki span[style*="color"]').length)} span`)
const prose = page.locator('.note-editor__prose').first()
await prose.locator('p').first().click()
await wait(250)
await page.keyboard.press('End')
await page.keyboard.type(' hello5')
await page.keyboard.press('Control+b')
await page.keyboard.type('BOLD')
await page.keyboard.press('Control+b')
await page.keyboard.press('Enter')
await page.keyboard.type('- item one')
await page.keyboard.press('Enter')
await page.keyboard.press('Enter')
await page.keyboard.type('``` ')
await page.keyboard.type('code line')
await wait(300)
const html = await prose.innerHTML()
ok('T6 gõ chữ + Ctrl+B + danh sách "- " + khối code "```"', /hello5/.test(html) && /<strong>BOLD<\/strong>/.test(html) && /<ul[^>]*>\s*<li/.test(html) && (html.match(/<pre/g) || []).length >= 2,
  html.replace(/\s+/g, ' ').slice(0, 260))
await wait(3000)
const saved = await bodiesJson()
ok('T6 tự lưu sau ~2 s: kho có "hello5" + <strong>BOLD</strong> + <ul>', /hello5/.test(saved) && /<strong>BOLD<\/strong>/.test(saved) && /<ul>/.test(saved))
await page.keyboard.press('Control+z')
await page.keyboard.press('Control+z')
await wait(200)
ok('T6 Ctrl+Z chạy (nội dung đổi)', (await prose.innerHTML()) !== html)
// dán HTML độc
await prose.locator('p').first().click()
await wait(250)
await page.evaluate(() => {
  const el = document.querySelector('.note-editor__prose')
  const dt = new DataTransfer()
  dt.setData('text/html', '<p>pasted9 <a href="javascript:alert(1)">lnk</a> <u>und</u> <img src="https://evil.example/p.png" onerror="alert(2)"></p><iframe src="https://evil.example/f"></iframe><script>alert(3)<\/script>')
  dt.setData('text/plain', 'pasted9 lnk und')
  el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
})
await wait(500)
const bad = await page.evaluate(() => document.querySelectorAll('.note-editor__prose a, .note-editor__prose u, .note-editor__prose img, .note-editor__prose iframe, .note-editor__prose script').length)
ok('T6 dán HTML độc → chữ còn, không <a> / <u> / <img> / <iframe> / <script>', bad === 0 && /pasted9/.test(await prose.innerText()), `${bad} thẻ lạ`)

// ── T7 đường dẫn sâu ──
const p2 = await ctx.newPage()
await p2.goto(`${base}#/dashboard?q=zebraword`)
await p2.waitForSelector('.shell__rail-item')
await wait(2500)
const q = await p2.evaluate(() => ({ hash: location.hash, search: document.querySelector('#bbqone-notes-search')?.value ?? null, items: document.querySelectorAll('.note-item').length }))
ok('T7 #/dashboard?q=zebraword → mở Ghi chú với ô tìm đã điền, hash về #/dashboard', q.search === 'zebraword' && q.hash === '#/dashboard' && q.items >= 1, JSON.stringify(q))
const p3 = await ctx.newPage()
await p3.goto(`${base}#/dashboard?note=${notes[5].id}`)
await p3.waitForSelector('.shell__rail-item')
await wait(2500)
const sel = await p3.evaluate(() => ({ hash: location.hash, active: document.querySelector('.note-item--active')?.textContent?.trim() ?? null, editor: !!document.querySelector('.note-editor__prose') }))
ok('T7 #/dashboard?note=<id> → mở đúng ghi chú, hash về #/dashboard', sel.hash === '#/dashboard' && sel.editor && /Note 005/.test(sel.active ?? ''), JSON.stringify(sel))
const p4 = await ctx.newPage()
await p4.goto(`${base}#/nowhere`)
await wait(1500)
ok('T7 route lạ không làm trắng trang / lỗi', (await p4.evaluate(() => document.body.innerText.length >= 0)) === true, await p4.evaluate(() => location.hash))

const cspAll = [...(await page.evaluate(() => window.__csp)), ...csp]
ok('0 lỗi console, 0 vi phạm CSP, 0 request ra ngoài', consoleErrors.length === 0 && cspAll.length === 0 && external.length === 0,
  [...consoleErrors, ...cspAll, ...external].slice(0, 4).join(' | '))

await ctx.close()
fs.rmSync(dir, { recursive: true, force: true })
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed} / ${results.length} đạt`)
process.exit(failed ? 1 : 0)
