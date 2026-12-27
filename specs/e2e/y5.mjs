// Writer audit — Y5: nút ngôn ngữ trên thanh trên.
// Chạy: NODE_PATH=<scratch>/pw/node_modules node y5.mjs <dist> [thư mục lưu ảnh]
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const DIST = path.resolve(process.argv[2])
const SHOTS = process.argv[3] ? path.resolve(process.argv[3]) : null
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const results = []
const ok = (name, pass, detail = '') => { results.push(pass); console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`) }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-y5-'))
const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, locale: 'en-US', args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--lang=en-US'] })
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker')
const id = sw.url().split('/')[2]
const iso = '2026-11-01T00:00:00.000Z'
const today = new Date(); const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
await sw.evaluate((s) => chrome.storage.local.set(s), { bbqone_welcome_seen: true,
  bbqone_local_calendar_events: [{ id: '00000000-0000-4000-8000-0000000000e1', title: 'Họp nhóm thiết kế sản phẩm quý tới', event_date: ymd(today), created_at: iso, updated_at: iso, __synced: false }] })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`) })
await page.goto(`chrome-extension://${id}/index.html`)
await page.waitForSelector('.shell__rail-item')
await wait(1800)
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }) }

const trigger = page.locator('.lang-menu__trigger')
const order = await page.evaluate(() => [...document.querySelector('.shell__header-right').children].map((el) => el.className.split(' ')[0] || el.tagName.toLowerCase()))
const geo = await page.evaluate(() => {
  const r = (el) => { const b = el?.getBoundingClientRect(); return b ? { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width) } : null }
  const header = document.querySelector('.shell__header, header')
  return { header: r(header), right: r(document.querySelector('.shell__header-right')), mid: r(document.querySelector('.shell__header-mid')), trig: r(document.querySelector('.lang-menu__trigger')),
    docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, chip: !!document.querySelector('.shell__header-mid *') }
})
ok('Nút ngôn ngữ đứng giữa ☀ và ⚙ trên thanh trên; chỉ hiện chữ "EN" (không cờ — Y5b); không tràn ngang ở 800 × 600',
  (await trigger.count()) === 1 && order.join(' ').includes('lang-menu') && order.indexOf('lang-menu') > 0 && order.indexOf('lang-menu') < order.indexOf('account') &&
    (await trigger.innerText()).trim() === 'EN' && (await trigger.locator('svg').count()) === 0 && geo.docOverflow <= 0 && geo.right.r <= 800 && geo.trig.b - geo.trig.t <= 34,
  `${order.join(' › ')} · ${JSON.stringify(geo)}`)
await shot('1-en-header')
ok('Chip lịch giữa thanh trên vẫn còn chỗ (không bị nút mới đè)', geo.mid && geo.right && geo.mid.r <= geo.right.l + 1 && geo.mid.w >= 120, JSON.stringify({ mid: geo.mid, right: geo.right }))

// mở menu
await trigger.click()
await page.waitForSelector('.lang-menu__menu')
const items = page.locator('.lang-menu__item')
const menuInfo = await page.evaluate(() => {
  const m = document.querySelector('.lang-menu__menu').getBoundingClientRect()
  return { n: document.querySelectorAll('.lang-menu__item').length, texts: [...document.querySelectorAll('.lang-menu__item')].map((e) => e.innerText.trim()),
    checked: [...document.querySelectorAll('.lang-menu__item')].map((e) => e.getAttribute('aria-checked')), inView: m.right <= 800 && m.left >= 0 && m.bottom <= 600,
    expanded: document.querySelector('.lang-menu__trigger').getAttribute('aria-expanded'), focus: document.activeElement?.innerText?.trim(), onTop: document.elementFromPoint(m.left + 20, m.top + 20)?.closest('.lang-menu__menu') !== null }
})
ok('Bấm nút → menu 2 dòng "Tiếng Việt (VI)" / "English (EN)", dấu tích ở English, focus vào dòng đang chọn, menu nằm trọn trong khung và ở lớp trên cùng',
  menuInfo.n === 2 && /Tiếng Việt/.test(menuInfo.texts[0]) && /English/.test(menuInfo.texts[1]) && menuInfo.checked.join(',') === 'false,true' && menuInfo.inView && menuInfo.expanded === 'true' &&
    /English/.test(menuInfo.focus ?? '') && menuInfo.onTop, JSON.stringify(menuInfo))
await shot('2-en-menu-open')
// Esc đóng, focus về nút
await page.keyboard.press('Escape')
await wait(200)
ok('Esc đóng menu, focus về nút, Cài đặt không mở', (await page.locator('.lang-menu__menu').count()) === 0 && (await page.evaluate(() => document.activeElement?.classList.contains('lang-menu__trigger'))) && (await page.locator('.settings-scroll').count()) === 0)
// bấm ra ngoài đóng
await trigger.click(); await page.waitForSelector('.lang-menu__menu')
await page.mouse.click(28, 420); await wait(200) // chỗ trống của thanh dọc — giữa lịch thì có hôm trúng ngày sắp tới, mở hộp sự kiện
ok('Bấm ra ngoài → menu đóng', (await page.locator('.lang-menu__menu').count()) === 0)
// bàn phím: mở, ↑ lên Tiếng Việt, Enter
await trigger.focus(); await page.keyboard.press('Enter'); await page.waitForSelector('.lang-menu__menu')
await page.keyboard.press('ArrowUp'); await page.keyboard.press('Enter'); await wait(500)
const vi = await page.evaluate(async () => ({ code: document.querySelector('.lang-menu__trigger').innerText.trim(), htmlLang: document.documentElement.lang, signIn: document.querySelector('.account__sign-in')?.innerText.trim(),
  stored: (await chrome.storage.local.get('ui_lang')).ui_lang, menuOpen: !!document.querySelector('.lang-menu__menu'), aria: document.querySelector('.lang-menu__trigger').getAttribute('aria-label') }))
ok('Bàn phím (Enter mở, ↑, Enter chọn) → cả giao diện sang tiếng Việt ngay, nút thành "VI", <html lang="vi">, kho ui_lang = vi, menu đóng',
  vi.code === 'VI' && vi.htmlLang === 'vi' && /Đăng nhập/.test(vi.signIn ?? '') && vi.stored === 'vi' && !vi.menuOpen && /Tiếng Việt/.test(vi.aria ?? ''), JSON.stringify(vi))
await shot('3-vi-header')
// Cài đặt không còn mục Language
await page.getByRole('button', { name: /^(settings|cài đặt)$/i }).first().click()
await wait(500)
const set = await page.evaluate(() => ({ lang: document.querySelectorAll('.settings-lang-option, .settings-lang-row').length, heads: [...document.querySelectorAll('.set-acc__title')].map((e) => e.innerText.trim()) }))
ok('Cài đặt không còn mục Language; mục đầu là tìm từ thanh địa chỉ', set.lang === 0 && set.heads.length >= 3 && !set.heads.some((h) => /^(language|ngôn ngữ)/i.test(h)), JSON.stringify(set.heads))
await shot('4-vi-settings')
await page.keyboard.press('Escape'); await wait(300)
// tải lại: giữ tiếng Việt
await page.reload(); await page.waitForSelector('.shell__rail-item'); await wait(1500)
ok('Tải lại trang → vẫn tiếng Việt, <html lang="vi">', (await trigger.innerText()).trim() === 'VI' && (await page.evaluate(() => document.documentElement.lang)) === 'vi')
// giao diện tối: nút và menu đọc được
await page.locator('.shell__header-right button').first().click(); await wait(300)
await trigger.click(); await page.waitForSelector('.lang-menu__menu'); await wait(150)
const dark = await page.evaluate(() => { const cs = (el) => getComputedStyle(el); const m = document.querySelector('.lang-menu__menu'); const it = document.querySelector('.lang-menu__item'); return { theme: document.documentElement.getAttribute('data-theme') ?? document.documentElement.className, bg: cs(m).backgroundColor, color: cs(it).color } })
await shot('5-vi-dark-menu')
ok('Giao diện tối: menu có nền và chữ khác màu nhau (đọc được)', dark.bg !== dark.color && dark.bg !== 'rgba(0, 0, 0, 0)', JSON.stringify(dark))
await page.keyboard.press('Escape')
ok('Không lỗi JS / console', errors.length === 0, errors.slice(0, 3).join(' | '))
await ctx.close()
fs.rmSync(dir, { recursive: true, force: true })
const failed = results.filter((x) => !x).length
console.log(`\n${results.length - failed} / ${results.length} đạt`)
process.exit(failed ? 1 : 0)
