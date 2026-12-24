// Writer audit — Y4: ngôn ngữ mặc định theo trình duyệt (không dò IP).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node y4.mjs <dist>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const DIST = path.resolve(process.argv[2])
const results = []
const ok = (name, pass, detail = '') => { results.push(pass); console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`) }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function open({ lang, locale, acceptLang, seed = {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-y4-'))
  const args = [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, `--lang=${lang}`]
  if (acceptLang) args.push(`--accept-lang=${acceptLang}`)
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, locale, args })
  let [sw] = ctx.serviceWorkers()
  if (!sw) sw = await ctx.waitForEvent('serviceworker')
  const id = sw.url().split('/')[2]
  if (Object.keys(seed).length) await sw.evaluate((s) => chrome.storage.local.set(s), seed)
  const page = await ctx.newPage()
  const external = []
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith('chrome-extension://') && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u) })
  await page.goto(`chrome-extension://${id}/index.html`)
  await page.waitForSelector('.shell__rail-item')
  await wait(1800)
  const info = async () => ({
    ui: await page.evaluate(() => chrome.i18n.getUILanguage()),
    langs: await page.evaluate(() => navigator.languages),
    swUi: await sw.evaluate(() => chrome.i18n.getUILanguage()),
    swLangs: await sw.evaluate(() => navigator.languages),
    welcome: (await page.locator('.welcome').count()) ? (await page.locator('.welcome').innerText()).replace(/\s+/g, ' ').slice(0, 60) : null,
    signIn: (await page.locator('.account__sign-in').innerText().catch(() => '')).trim(),
    stored: await page.evaluate(async () => (await chrome.storage.local.get('ui_lang')).ui_lang ?? null),
  })
  // gợi ý thanh địa chỉ: bắt dòng mặc định mà service worker đặt
  const omnibox = async () => sw.evaluate(async () => {
    let seen = null
    const orig = chrome.omnibox.setDefaultSuggestion
    chrome.omnibox.setDefaultSuggestion = (d) => { seen = d.description }
    await new Promise((res) => { chrome.omnibox.onInputChanged.dispatch('zzzz-không-có', () => res()); setTimeout(res, 1500) })
    chrome.omnibox.setDefaultSuggestion = orig
    return seen
  }).catch((e) => `lỗi: ${e.message}`)
  return { ctx, sw, page, id, info, omnibox, external, close: async () => { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}
const VI = /[ăâđêôơưàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụỳýỷỹỵ]/i

// 1. Chrome tiếng Việt, hồ sơ mới
{
  const b = await open({ lang: 'vi', locale: 'vi-VN' })
  const i = await b.info()
  const o = await b.omnibox()
  ok('Chrome tiếng Việt + hồ sơ mới → màn chào và nút đăng nhập bằng TIẾNG VIỆT; kho KHÔNG có ui_lang; 0 request ra ngoài',
    i.ui.startsWith('vi') && !!i.welcome && VI.test(i.welcome) && VI.test(i.signIn) && i.stored === null && b.external.length === 0, JSON.stringify(i))
  ok('… gợi ý thanh địa chỉ (service worker) cũng tiếng Việt', typeof o === 'string' && VI.test(o), String(o))
  // chọn English trong Cài đặt → giữ sau khi mở lại
  await b.page.keyboard.press('Escape')
  await wait(300)
  await b.page.locator('.shell__header-right button').filter({ has: b.page.locator('svg') }).nth(1).click().catch(() => {})
  await wait(400)
  const opts = b.page.locator('.settings-lang-option')
  if (await opts.count()) await opts.first().click()
  await wait(400)
  await b.page.reload()
  await b.page.waitForSelector('.shell__rail-item')
  await wait(1500)
  const j = await b.info()
  ok('Chrome tiếng Việt, người dùng chọn English trong Cài đặt → kho ghi ui_lang = en, mở lại vẫn English', j.stored === 'en' && /sign in/i.test(j.signIn), JSON.stringify({ stored: j.stored, signIn: j.signIn }))
  await b.close()
}
// 2. Chrome tiếng Anh
{
  const b = await open({ lang: 'en-US', locale: 'en-US' })
  const i = await b.info()
  const o = await b.omnibox()
  ok('Chrome tiếng Anh + hồ sơ mới → tiếng Anh (màn chào "Welcome to BBQOne", "Sign in"); kho không có ui_lang',
    /Welcome to BBQOne/.test(i.welcome ?? '') && /sign in/i.test(i.signIn) && i.stored === null && typeof o === 'string' && !VI.test(o), JSON.stringify(i) + ' · omnibox: ' + o)
  await b.close()
}
// 3. Chrome giao diện Anh nhưng danh sách ngôn ngữ ưu tiên có tiếng Việt
{
  const b = await open({ lang: 'en-US', locale: 'en-US', acceptLang: 'en-US,en,vi' })
  const i = await b.info()
  const hasVi = Array.isArray(i.langs) && i.langs.some((l) => /^vi/i.test(l))
  if (hasVi) ok('Chrome giao diện Anh nhưng ngôn ngữ ưu tiên có tiếng Việt → BBQOne tiếng Việt', VI.test(i.signIn), JSON.stringify(i))
  else console.log(`➖ Không dựng được navigator.languages có "vi" bằng cờ dòng lệnh trong Chromium không màn hình (${JSON.stringify(i.langs)}) — ca này chỉ có harness Y4.2 kiểm`)
  await b.close()
}
// 4. Người đang dùng (đã có dữ liệu, chưa từng chọn) + Chrome tiếng Việt → chuyển sang tiếng Việt, không hiện màn chào
{
  const iso = '2026-11-01T00:00:00.000Z'
  const b = await open({ lang: 'vi', locale: 'vi-VN', seed: { bbqone_welcome_seen: true, bbqone_local_notes: [{ id: '00000000-0000-4000-8000-00000000a001', folder_id: null, title: 'cũ', tags: [], created_at: iso, updated_at: iso, synced_at: null, __synced: false }] } })
  const i = await b.info()
  ok('Người đang dùng (có dữ liệu, chưa chọn ngôn ngữ) + Chrome tiếng Việt → giao diện tiếng Việt, không màn chào, kho vẫn không có ui_lang', VI.test(i.signIn) && i.welcome === null && i.stored === null, JSON.stringify(i))
  await b.close()
}
// 5. Người đã chọn English từ trước + Chrome tiếng Việt → giữ English
{
  const b = await open({ lang: 'vi', locale: 'vi-VN', seed: { bbqone_welcome_seen: true, ui_lang: 'en' } })
  const i = await b.info()
  ok('Người đã chọn English từ trước + Chrome tiếng Việt → vẫn English', /sign in/i.test(i.signIn) && i.stored === 'en', JSON.stringify({ signIn: i.signIn, stored: i.stored }))
  await b.close()
}
const failed = results.filter((x) => !x).length
console.log(`\n${results.length - failed} / ${results.length} đạt`)
process.exit(failed ? 1 : 0)
