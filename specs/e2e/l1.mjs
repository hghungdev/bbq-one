// Writer audit — L1: ngày âm lịch trong tab Lịch + công tắc trong Cài đặt; U37: hộp sự kiện gọn (tạo, sửa, chuỗi lặp).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/l1.mjs <dist> [thư mục lưu ảnh]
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
const ok = (name, pass, detail = '') => { results.push(!!pass); console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`) }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
// Giờ trang đứng ở 27/12/2026 (19/11 âm) để kết quả không đổi theo ngày chạy.
const NOW = new Date('2026-12-27T09:00:00+07:00')
const iso = '2026-12-01T00:00:00.000Z'
const ev = (n, d, title) => ({ id: `00000000-0000-4000-8000-0000000000${n}`, title, event_date: d, created_at: iso, updated_at: iso, __synced: false })
const EVENTS = [ev(10, '2026-12-28', 'Họp nhóm thiết kế sản phẩm'), ev(11, '2026-12-28', 'Gửi báo cáo tháng'), ev(12, '2026-12-28', 'Gọi khách hàng'), ev(13, '2026-12-31', 'Tổng kết năm')]

async function open({ lang = 'vi', theme = 'light', seed = {}, now = NOW } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-l1-'))
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, timezoneId: 'Asia/Ho_Chi_Minh', args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  await sw.evaluate((s) => chrome.storage.local.set(s), { bbqone_welcome_seen: true, ui_lang: lang, bbqone_ui_theme: theme, bbqone_local_calendar_events: EVENTS, ...seed })
  const errors = []
  const newPage = async () => {
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
    await page.clock.install({ time: now })
    await page.clock.resume()
    await page.goto(`chrome-extension://${sw.url().split('/')[2]}/index.html`)
    await page.waitForSelector('.cal-cell')
    await wait(900)
    return page
  }
  return { ctx, sw, newPage, errors, close: async () => { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }) }
const lunarOf = (page, key) => page.locator(`[data-cal-date="${key}"] .cal-cell__lunar`).first()
const settingsBtn = (page) => page.locator('button[aria-label="Cài đặt"], button[aria-label="Settings"]').first()

/** Tràn ô, chiều cao hàng, tương phản chữ của mọi ô đang vẽ. */
const measure = () => {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const a = m[1].split(/[ ,/]+/).map(Number); return [a[0], a[1], a[2], a[3] ?? 1] } const s = /color\(srgb ([^)]+)\)/.exec(c); const a = s[1].split(/[ /]+/).map(Number); return [a[0] * 255, a[1] * 255, a[2] * 255, a[3] ?? 1] }
  const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1)
  const bgOf = (el) => { const st = []; for (let e = el; e; e = e.parentElement) st.push(parse(getComputedStyle(e).backgroundColor)); return st.reverse().reduce((a, c) => over(c, a), [255, 255, 255, 1]) }
  const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const ratio = (el) => { const bg = bgOf(el), fg = over(parse(getComputedStyle(el).color), bg); const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05) }
  const cells = [...document.querySelectorAll('.cal-cell')]
  const out = { cells: cells.length, lunar: 0, bad: [], minContrast: 99, minKey: 99, heights: [...new Set(cells.map((c) => Math.round(c.getBoundingClientRect().height)))], clippedList: 0 }
  for (const c of cells) {
    const day = c.querySelector('.cal-cell__day').getBoundingClientRect(), el = c.querySelector('.cal-cell__lunar'), box = c.getBoundingClientRect()
    const list = c.querySelector('.cal-cell__events')
    if (list.scrollHeight > list.clientHeight + 1) out.clippedList++
    if (!el) continue
    out.lunar++
    const r = el.getBoundingClientRect()
    if (r.right > box.right - 4 || r.left < day.right + 4 || r.top < box.top || Math.abs((r.top + r.bottom) / 2 - (day.top + day.bottom) / 2) > 1.5) out.bad.push(c.dataset.calDate)
    const k = ratio(el)
    if (el.classList.contains('cal-cell__lunar--key')) out.minKey = Math.min(out.minKey, k)
    else out.minContrast = Math.min(out.minContrast, k)
  }
  out.minContrast = +out.minContrast.toFixed(2); out.minKey = +out.minKey.toFixed(2)
  return out
}

/** Tương phản của một phần tử. */
const measureOne = (sel) => {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const a = m[1].split(/[ ,/]+/).map(Number); return [a[0], a[1], a[2], a[3] ?? 1] } const s = /color\(srgb ([^)]+)\)/.exec(c); const a = s[1].split(/[ /]+/).map(Number); return [a[0] * 255, a[1] * 255, a[2] * 255, a[3] ?? 1] }
  const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1)
  const bgOf = (el) => { const st = []; for (let e = el; e; e = e.parentElement) st.push(parse(getComputedStyle(e).backgroundColor)); return st.reverse().reduce((a, c) => over(c, a), [255, 255, 255, 1]) }
  const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const ratio = (el) => { const bg = bgOf(el), fg = over(parse(getComputedStyle(el).color), bg); const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05) }
  return +ratio(document.querySelector(sel)).toFixed(2)
}

async function look(lang, theme) {
  const s = await open({ lang, theme })
  try {
    const page = await s.newPage()
    const m = await page.evaluate(measure)
    await shot(page, `luoi-${lang}-${theme}`)
    ok(`[${lang} ${theme}] mọi ô có ngày âm, thẳng hàng, không tràn; hàng cao như 2.5.0; tương phản ≥ 4,5`,
      m.lunar === m.cells && m.bad.length === 0 && m.clippedList === 0 && m.heights.every((h) => h >= 112 && h <= 123) && m.minContrast >= 4.5 && m.minKey >= 4.5, JSON.stringify(m))
    const title = await lunarOf(page, '2026-12-27').getAttribute('title')
    if (lang === 'en') ok(`[en ${theme}] tiếng Anh ghi rõ ngày / tháng (không đọc nhầm kiểu Mỹ)`, /day 19 of month 11/.test(title), title)
    ok(`[${lang} ${theme}] hôm nay = 19/11 Bính Ngọ`, (await lunarOf(page, '2026-12-27').innerText()) === '19' && /19/.test(title) && /11/.test(title) && /Bính Ngọ/.test(title), title)

    // U37: hộp của ngày → form; tiêu đề hộp giữ nguyên là ngày, không có dòng âm lịch
    await page.locator('[data-cal-date="2026-12-31"]').first().click()
    await page.waitForSelector('.cal-modal')
    await wait(250)
    await shot(page, `hop-${lang}-${theme}`)
    const head = await page.locator('.cal-modal__title').innerText()
    const badge = await page.evaluate(measureOne, '.cal-modal__lunar')
    const headH = (await page.locator('.cal-modal__title').boundingBox()).height
    await page.locator('.cal-modal .ds-icon-action--accent').click()
    await wait(200)
    const focused = await page.evaluate(() => document.activeElement?.classList.contains('cal-form__title'))
    await shot(page, `form-1-${lang}-${theme}`)
    await page.keyboard.type(lang === 'vi' ? 'Trả tiền nhà' : 'Pay the rent')
    await page.locator('.cal-form__segment').nth(2).click()
    await page.locator('.cal-form__count').fill('24')
    await page.locator('.cal-form__count').blur()
    await wait(250)
    await shot(page, `form-2-${lang}-${theme}`)
    const g = await page.evaluate(() => {
      const d = document.querySelector('.cal-modal').getBoundingClientRect(), f = document.querySelector('.cal-form'), seg = [...document.querySelectorAll('.cal-form__segment')]
      return { h: Math.round(d.height), over: f.scrollWidth - f.clientWidth, vscroll: f.scrollHeight - f.clientHeight, cut: seg.filter((e) => e.scrollWidth > e.clientWidth).length, until: document.querySelector('.cal-form__until').innerText,
        untilCut: (() => { const e = document.querySelector('.cal-form__until'); return e.scrollWidth > e.clientWidth })(), labels: document.querySelectorAll('.cal-form .ds-label, .cal-form__chip').length, save: document.querySelector('.cal-form button[type=submit]').innerText.trim() }
    })
    ok(`[${lang} ${theme}] đầu hộp = ngày dương + ngày âm (can chi) trên một dòng, như nhau ở danh sách và form; con trỏ sẵn ở ô tên`, head === (await page.locator('.cal-modal__title').innerText()) && new RegExp(`^${lang === 'vi' ? 'Thứ Năm, 31 tháng 12' : 'Thursday, December 31'}\\s*23/11 Bính Ngọ$`).test(head.trim()) && headH <= 24 && focused && badge >= 4.5, `${head.replace(/\s+/g, ' ')} · focus ${focused} · tương phản nhãn ${badge}`)
    ok(`[${lang} ${theme}] U37: form lặp 24 lần cao ≤ 280 px, không cuộn / không cắt chữ, không nhãn thừa`, g.h <= 280 && g.over <= 0 && g.vscroll <= 1 && g.cut === 0 && !g.untilCut && g.labels === 0, JSON.stringify(g))
    ok(`[${lang} ${theme}] không lỗi console`, s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** Hôm nay = mùng 1 (08/01/2027), thêm lúc rê chuột + ô đang được tìm: số tô nổi vẫn đủ tương phản. */
async function keyDay(theme) {
  const s = await open({ theme, now: new Date('2027-01-08T09:00:00+07:00') })
  try {
    const page = await s.newPage()
    const today = (await page.evaluate(measure)).minKey
    await page.locator('[data-cal-date="2027-01-22"]').first().hover()
    await wait(300)
    const hover = (await page.evaluate(measure)).minKey
    await page.evaluate(() => document.querySelector('[data-cal-date="2027-01-22"]').classList.add('cal-cell--search-focus'))
    await page.mouse.move(5, 5)
    await wait(300)
    const focus = (await page.evaluate(measure)).minKey
    await shot(page, `mung-1-hom-nay-${theme}`)
    ok(`[${theme}] mùng 1 / rằm trúng hôm nay, đang rê chuột, đang được tìm: tương phản ≥ 4,5`, today >= 4.5 && hover >= 4.5 && focus >= 4.5, JSON.stringify({ today, hover, focus }))
  } finally { await s.close() }
}

async function toggle() {
  const s = await open()
  try {
    const a = await s.newPage()
    const b = await s.newPage()
    await settingsBtn(a).click()
    const sw = a.locator('.toggle-switch')
    await sw.waitFor()
    await wait(250)
    const on = await sw.getAttribute('aria-checked')
    await shot(a, 'cai-dat')
    await sw.focus()
    await a.keyboard.press('Space')
    await wait(250)
    const n = (p) => p.locator('.cal-cell__lunar').count()
    const off = { a: await n(a), b: await n(b), checked: await sw.getAttribute('aria-checked'), stored: await s.sw.evaluate(() => chrome.storage.local.get('bbqone_lunar_calendar')) }
    ok('Cài đặt: mặc định bật; tắt → hết ngày âm ngay ở CẢ hai trang đang mở; đã lưu', on === 'true' && off.a === 0 && off.b === 0 && off.checked === 'false' && off.stored.bbqone_lunar_calendar === false, JSON.stringify({ on, ...off }))
    const c = await s.newPage()
    await shot(c, 'da-tat')
        await c.locator('[data-cal-date="2026-12-31"]').first().click()
    await c.waitForSelector('.cal-modal')
    const plain = (await c.locator('.cal-modal__title').innerText()).trim()
    await shot(c, 'hop-da-tat')
    await c.keyboard.press('Escape')
    ok('Mở lại: vẫn tắt; đầu hộp chỉ còn ngày dương', (await n(c)) === 0 && plain === 'Thứ Năm, 31 tháng 12', plain)
    await sw.click()
    await wait(250)
    ok('Bật lại → ngày âm hiện lại ở cả hai trang', (await n(a)) > 0 && (await n(b)) > 0)
    ok('[công tắc] không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

async function noFlash() {
  const s = await open({ seed: { bbqone_lunar_calendar: false } })
  try {
    const page = await s.ctx.newPage()
    await page.addInitScript(() => { window.__seen = 0; new MutationObserver(() => { window.__seen += document.querySelectorAll('.cal-cell__lunar').length }).observe(document, { childList: true, subtree: true }) })
    await page.goto(`chrome-extension://${s.sw.url().split('/')[2]}/index.html`)
    await page.waitForSelector('.cal-cell')
    await wait(700)
    ok('Người đã tắt: ngày âm không nháy lên lúc mở', (await page.evaluate(() => window.__seen)) === 0)
  } finally { await s.close() }
}

async function form() {
  const full = Array.from({ length: 6 }, (_, i) => ev(20 + i, '2027-02-28', `Kín ${i}`))
  const s = await open({ seed: { bbqone_local_calendar_events: [...EVENTS, ...full] } })
  try {
    const page = await s.newPage()
    const stored = async (title) => Object.values((await s.sw.evaluate(() => chrome.storage.local.get('bbqone_local_calendar_events'))).bbqone_local_calendar_events).filter((e) => e.title === title)
    const press = async (k) => { await page.keyboard.press(k); await wait(250) }
    // tháng 1/2027 → ngày 31
    await page.locator('.cal-month-nav__icon-btn').nth(1).click()
    await wait(500)
    await page.locator('[data-cal-date="2027-01-31"]').first().click()
    await page.waitForSelector('.cal-form') // U39: ngày trống mở thẳng form
    await wait(200)
    await press('Enter')
    const err = await page.locator('.cal-form__error').innerText()
    await shot(page, 'loi-trong')
    ok('U37: Enter khi chưa có tên → báo lỗi ngay dưới dòng tên, chưa lưu', /tiêu đề/i.test(err) && (await page.locator('.cal-form').count()) === 1, err)
    await page.keyboard.type('Nộp báo cáo')
    const c1 = await page.locator('.cal-form__counter').count()
    ok('U37: gõ tên thì lời báo lỗi biến mất', (await page.locator('.cal-form__error').count()) === 0)
    await page.locator('.cal-form__segment').nth(2).click()
    await page.locator('.cal-form__count').fill('4')
    await page.locator('.cal-form__count').blur()
    await wait(200)
    await shot(page, 'ngay-da-du')
    const warn = await page.locator('.cal-form__warn').innerText()
    await page.locator('.cal-form button[type="submit"]').click()
    await page.waitForSelector('.cal-modal__list')
    await wait(300)
    await shot(page, 'sau-khi-luu')
    const hint = await page.locator('.cal-modal__hint').innerText()
    const made = await stored('Nộp báo cáo')
    ok('U37: lặp hằng tháng theo ngày DƯƠNG như cũ (31/01 → 31/03 → 30/04), bỏ qua 28/02 đã đủ và nói rõ ngày, chung một chuỗi',
      JSON.stringify(made.map((e) => e.event_date).sort()) === JSON.stringify(['2027-01-31', '2027-03-31', '2027-04-30']) && new Set(made.map((e) => e.series_id)).size === 1 && /1 ngày/.test(warn) && /28\/02/.test(hint), JSON.stringify({ d: made.map((e) => e.event_date), warn, hint }))
    // sửa cả chuỗi, tên dài sát trần
    await page.locator('.cal-modal__row').first().hover()
    await page.locator('.cal-modal__row-act').first().click()
    await wait(250)
    await shot(page, 'sua-chuoi')
    const hint0 = await page.locator('.cal-form__scope-hint').count()
    await page.locator('.cal-form__segment').nth(2).click()
    const long = 'Nộp báo cáo tổng hợp số liệu bán hàng toàn khu vực phía Nam q4'
    await page.locator('input.cal-form__title').fill(long)
    await wait(200)
    await shot(page, 'sua-chuoi-ten-dai')
    const e2 = await page.evaluate(() => { const c = document.querySelector('.cal-form__counter')?.getBoundingClientRect(), t = document.querySelector('.cal-form__title').getBoundingClientRect(); return { counter: document.querySelector('.cal-form__counter')?.innerText.trim(), overlap: c ? c.left < t.right : null, hint: document.querySelector('.cal-form__scope-hint')?.innerText } })
    await page.locator('input.cal-form__title').focus()
    await press('Enter')
    ok('U37: bộ đếm chỉ hiện khi sắp chạm trần, không đè chữ; "Sẽ sửa n sự kiện" chỉ khi chọn nhiều; Enter lưu cả chuỗi',
      c1 === 0 && hint0 === 0 && e2.counter === `${long.length}/64` && e2.overlap === false && /3/.test(e2.hint) && (await stored(long)).length === 3, JSON.stringify({ c1, hint0, ...e2, n: (await stored(long)).length }))
    await press('Escape')
    ok('U37: Esc đóng hộp', (await page.locator('.cal-modal').count()) === 0)
    for (let i = 0; i < 17; i++) { await page.locator('.cal-month-nav__icon-btn').nth(1).click(); await wait(110) }
    await wait(500)
    ok('L1: tháng nhuận — mùng 1 ghi "1/5N"', (await lunarOf(page, '2028-06-23').innerText()) === '1/5N', await lunarOf(page, '2028-06-23').getAttribute('title'))
    ok('[form] không lỗi console', s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** L2: ngày lễ dương lịch — hiện đúng ngày, không lẫn vào dữ liệu; lễ âm lịch không hiện. */
async function holidays(lang) {
  // 24/12/2026 (đã qua) có 3 việc chưa xong, 01/05/2027 có 2
  const extra = [ev(30, '2026-12-24', 'Mua quà'), ev(31, '2026-12-24', 'Đặt bàn'), ev(32, '2026-12-24', 'Gọi mẹ'), ev(33, '2027-05-01', 'Đi biển'), ev(34, '2027-05-01', 'Đặt vé'), ev(35, '2027-09-29', 'Khám răng')]
  const s = await open({ lang, seed: { bbqone_local_calendar_events: extra } })
  try {
    const page = await s.newPage()
    await page.locator('[data-cal-date="2026-12-24"]').first().scrollIntoViewIfNeeded()
    await shot(page, `le-12-${lang}`)
    const cell = (k) => page.locator(`[data-cal-date="${k}"]`).first()
    const xmas = await cell('2026-12-24').evaluate((e) => ({ h: Math.round(e.getBoundingClientRect().height), text: e.innerText.replace(/\n/g, ' · '), pills: e.querySelectorAll('.cal-cell__event').length, inEvent: !!e.querySelector('.cal-cell__event .cal-cell__holiday') }))
    ok(`[${lang}] L2: 24/12 "Merry Christmas" + 1 việc + "+2"; hàng không cao thêm`, /Merry Christmas/.test(xmas.text) && xmas.pills === 1 && /\+2/.test(xmas.text) && xmas.h <= 121 && !xmas.inEvent, JSON.stringify(xmas))
    // chip quá hạn chỉ đếm 3 việc của người dùng; bảng không có ngày lễ
    const chip = page.locator('.agenda-chip, [class*="agenda-chip"]').first()
    const chipText = await chip.innerText()
    ok(`[${lang}] L2: ngày lễ không bị tính quá hạn (chỉ 3 việc)`, /3/.test(chipText) && !/Christmas|Giáng sinh/.test(chipText), chipText.replace(/\n/g, ' '))
    const seen = {}
    const collect = () => page.evaluate(() => [...document.querySelectorAll('.cal-cell')].map((c) => { const h = c.querySelector('.cal-cell__holiday'); return [c.dataset.calDate, h?.innerText ?? '', h ? (() => { const r = document.createRange(); r.selectNodeContents(h); return r.getBoundingClientRect().width > h.getBoundingClientRect().width })() : false, Math.round(c.getBoundingClientRect().height), c.querySelector('.cal-cell__lunar')?.innerText ?? ''] }))
    for (let i = 0; i < 13; i++) {
      for (const [d, n, cutOff, h, l] of await collect()) seen[d] = { n, cutOff, h, l }
      if (i === 4) { await cell('2027-05-01').scrollIntoViewIfNeeded(); await wait(200); await shot(page, `le-4-${lang}`) }
      if (i === 4) {
        await cell('2027-05-01').click()
        await page.waitForSelector('.cal-modal')
        await wait(200)
        await shot(page, `le-hop-${lang}`)
        const box = await page.locator('.cal-modal').innerText()
        const rows = await page.locator('.cal-modal__row').count()
        ok(`[${lang}] L2: hộp ngày 01/05: ngày âm 25/3 Đinh Mùi cạnh ngày, không nhắc lại tên lễ; danh sách chỉ có 2 việc (2/6)`, rows === 2 && /2\/6/.test(box) && !/Lao động|Workers/.test(box) && /25\/3 Đinh Mùi/.test(box), (await page.locator('.cal-modal__title').innerText()).trim())
        await page.keyboard.press('Escape')
      }
      await page.locator('.cal-month-nav__icon-btn').nth(1).click()
      await wait(160)
    }
    // đầu hộp ở form — chỗ hẹp nhất vì có nút ‹; cộng tên ngày dài nhất + nhãn âm dài nhất của mọi ngày 2026–2036
    for (let i = 0; i < 4; i++) { await page.locator('.cal-month-nav__icon-btn').first().click(); await wait(160) }
    await cell('2027-09-29').click()
    await page.locator('.cal-modal .ds-icon-action--accent').click()
    await wait(200)
    const long = await page.evaluate((lang) => {
      const h = document.querySelector('.cal-modal__title'), badge = h.querySelector('.cal-modal__lunar'), cv = document.createElement('canvas').getContext('2d')
      const w = (el, s) => { const c = getComputedStyle(el); cv.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`; return cv.measureText(s).width }
      let name = '', max = 0
      for (let d = new Date(2026, 0, 1); d.getFullYear() < 2037; d.setDate(d.getDate() + 1)) {
        const s = d.toLocaleDateString(lang === 'vi' ? 'vi-VN' : 'en-US', { weekday: 'long', day: 'numeric', month: 'long' }), x = w(h, s)
        if (x > max) { max = x; name = s }
      }
      const extra = Math.max(...['30/12 Nhâm Thìn', '30/11N Nhâm Thìn', '29/10N Canh Thân'].map((s) => w(badge, s))) - w(badge, badge.innerText.trim())
      const worst = max + 6 + 4 + badge.getBoundingClientRect().width + Math.max(0, extra)
      return { text: h.innerText.trim().replace(/\s+/g, ' '), h: h.clientHeight, fits: h.scrollWidth <= h.clientWidth, name, worst: Math.round(worst), room: h.clientWidth }
    }, lang)
    await shot(page, `dau-hop-dai-${lang}`)
    ok(`[${lang}] đầu hộp luôn một dòng, không mất nhãn âm lịch: tính cả tên ngày dài nhất 2026–2036 + nhãn dài nhất`, long.h <= 24 && long.fits && long.worst <= long.room, JSON.stringify(long))
    await page.keyboard.press('Escape')
    const y = Object.entries(seen).filter(([d, v]) => d.startsWith('2027') && v.n).map(([d, v]) => `${d.slice(5)} ${v.n}${v.cutOff ? ' ✂' : ''}`).sort()
    ok(`[${lang}] L2: đủ 8 ngày lễ thế giới 2027, không ngày lễ riêng của Việt Nam, không tên nào bị cắt`, y.length === 8 && ['04-30', '09-02', '10-20', '11-20'].every((d) => seen[`2027-${d}`]?.n === '') && !y.some((x) => x.includes('✂')), y.join(' · '))
    // Tết 06/02, Giỗ Tổ 16/04, Đoan Ngọ 09/06, Trung Thu 15/09
    ok(`[${lang}] L2: lễ ÂM lịch không hiện (Tết, Giỗ Tổ, Trung Thu)`, ['2027-02-06', '2027-04-16', '2027-06-09', '2027-09-15'].every((d) => seen[d] && seen[d].n === '') && seen['2027-04-16'].l === '10', JSON.stringify(['2027-02-06', '2027-04-16', '2027-09-15'].map((d) => seen[d])))
    const kept = Object.values((await s.sw.evaluate(() => chrome.storage.local.get('bbqone_local_calendar_events'))).bbqone_local_calendar_events)
    ok(`[${lang}] L2: không ngày lễ nào bị ghi vào dữ liệu`, kept.length === 6, `${kept.length} sự kiện`)
    ok(`[lễ ${lang}] không lỗi console`, s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

/** U39: bấm ngày trống → form luôn; ngày có sự kiện → danh sách. */
async function emptyDay(lang) {
  const s = await open({ lang })
  try {
    const page = await s.newPage()
    const cell = (k) => page.locator(`[data-cal-date="${k}"]`).first()
    const state = async () => { await wait(250); return page.evaluate(() => ({ form: !!document.querySelector('.cal-form'), list: !!document.querySelector('.cal-modal__body'), rows: document.querySelectorAll('.cal-modal__row').length, back: !!document.querySelector('.cal-modal__back'), focus: !!document.activeElement?.classList.contains('cal-form__title') })) }
    // ghi lại mọi thứ từng vẽ: danh sách rỗng không được nháy lên trước form
    await page.evaluate(() => { window.__emptySeen = 0; new MutationObserver(() => { if (document.querySelector('.cal-modal__empty')) window.__emptySeen++ }).observe(document.body, { childList: true, subtree: true }) })
    await cell('2026-12-30').click()
    const a = await state()
    await shot(page, `ngay-trong-${lang}`)
    ok(`[${lang}] U39: ngày trống → form ngay, con trỏ ở ô tên, không ‹, không nháy danh sách rỗng`, a.form && !a.list && !a.back && a.focus && (await page.evaluate(() => window.__emptySeen)) === 0, JSON.stringify(a))
    await page.keyboard.type('Cà phê với Lan')
    await page.keyboard.press('Enter')
    const b = await state()
    await page.keyboard.press('Escape')
    await wait(200)
    await cell('2026-12-30').click()
    const c = await state()
    ok(`[${lang}] U39: gõ tên + Enter là lưu; bấm lại ngày đó → danh sách như cũ`, b.list && b.rows === 1 && c.list && !c.form && c.rows === 1, JSON.stringify({ b, c }))
    await page.locator('.cal-modal .ds-icon-action--accent').click()
    const d = await state()
    await page.locator('.cal-modal__back').click()
    const e = await state()
    ok(`[${lang}] U39: ngày có sự kiện, bấm ＋ → form có ‹, ‹ về danh sách`, d.form && d.back && e.list && e.rows === 1, JSON.stringify({ d, e }))
    // xóa sự kiện duy nhất → ở lại danh sách rỗng; đóng rồi bấm lại → form
    await page.locator('.cal-modal__row').hover()
    await page.locator('.cal-modal__row .ds-icon-action--danger').click()
    await wait(350)
    await page.keyboard.press('Enter')
    await wait(400)
    if (await page.locator('.cal-modal__row').count()) await page.locator('.bbqone-overlay button').filter({ hasText: /^(Xóa|Delete)/ }).last().click()
    const f = await state()
    await page.keyboard.press('Escape')
    await wait(300)
    await cell('2026-12-30').click()
    const g = await state()
    await page.keyboard.press('Escape')
    await wait(200)
    ok(`[${lang}] U39: xóa sự kiện cuối → ở lại danh sách rỗng (form không tự bật); đóng, bấm lại → form`, f.list && !f.form && f.rows === 0 && g.form && !g.back, JSON.stringify({ f, g }))
    // ngày chỉ có tên lễ (01/01) → form; ngày đã qua và trống → không mở
    await cell('2027-01-01').click()
    const h = await state()
    await page.keyboard.press('Escape')
    await wait(200)
    await cell('2026-12-22').click()
    await wait(250)
    ok(`[${lang}] U39: ngày chỉ có tên lễ → form; ngày đã qua và trống → không mở gì`, h.form && h.focus && (await page.locator('.cal-modal').count()) === 0, JSON.stringify(h))
    ok(`[trống ${lang}] không lỗi console`, s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
  } finally { await s.close() }
}

// Chạy song song từng nhóm để cả kịch bản dưới một phút.
const jobs = [() => look('vi', 'light'), () => look('vi', 'dark'), () => look('en', 'light'), () => look('en', 'dark'), () => keyDay('light'), () => keyDay('dark'), toggle, noFlash, form, () => holidays('vi'), () => holidays('en'), () => emptyDay('vi'), () => emptyDay('en')]
const run = async () => { while (jobs.length) { const j = jobs.shift(); try { await j() } catch (e) { ok(`kịch bản dừng giữa chừng: ${e.message.split('\n')[0]}`, false) } } }
await Promise.all([run(), run(), run()])
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
