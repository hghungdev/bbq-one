// Writer audit — A6: Giải mã nhận chuỗi của công cụ tham khảo khi Base64 không có dấu '=' đệm.
// Chạy: NODE_PATH=<scratch>/pw/node_modules node a6.mjs <dist> [chuỗi thật] [mật khẩu của chuỗi thật]
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import nodeCrypto from 'node:crypto'
const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const DIST = path.resolve(process.argv[2])
const REAL = process.argv[3]
const REAL_PW = process.argv[4]
const results = []
const ok = (name, pass, detail = '') => { results.push(pass); console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`) }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
/** Mã hóa theo định dạng công cụ tham khảo bằng API gốc của Node; trả Base64 BỎ đệm. */
function reference(text, password) {
  const salt = nodeCrypto.randomBytes(16), iv = nodeCrypto.randomBytes(12)
  const key = nodeCrypto.pbkdf2Sync(Buffer.from(password, 'utf8'), salt, 150000, 32, 'sha256')
  const c = nodeCrypto.createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([c.update(Buffer.from(text, 'utf8')), c.final(), c.getAuthTag()])
  return Buffer.concat([salt, iv, ct]).toString('base64').replace(/=+$/, '')
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-a6-'))
const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, '--lang=en-US'] })
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker')
await sw.evaluate(() => chrome.storage.local.set({ ui_lang: 'en', bbqone_welcome_seen: true }))
const page = await ctx.newPage()
await page.goto(`chrome-extension://${sw.url().split('/')[2]}/index.html`)
await page.waitForSelector('.shell__rail-item')
await wait(1200)
await page.locator('.shell__rail-item').nth(3).click()
await page.locator('#aes-tab-decrypt').click()
await page.waitForSelector('#aes-input')
const decrypt = async (payload, password) => {
  await page.locator('#aes-input').fill(payload)
  await page.locator('#aes-password').fill(password)
  await page.locator('#aes-password').press('Control+Enter')
  await page.waitForFunction(() => (document.querySelector('#aes-output')?.value ?? '') !== '' || !!document.querySelector('.aes [role="alert"], .aes__error'), null, { timeout: 15000 }).catch(() => {})
  await wait(300)
  return page.evaluate(() => ({ out: document.querySelector('#aes-output')?.value ?? '', panel: document.querySelector('#aes-panel').innerText.replace(/\s+/g, ' ') }))
}
const PW = 'reference-pw-2026'
const cases = [['hi', 46], ['abc', 47], ['abcd', 48], ['Xin chào BBQOne 🔐', null]]
for (const [text] of cases) {
  const payload = reference(text, PW)
  const r = await decrypt(payload, PW)
  ok(`Chuỗi tham khảo bỏ đệm (${payload.length} ký tự, dư ${payload.length % 4}) → giải ra đúng chữ gốc, ghi định dạng tương thích`, r.out === text && /compatible/i.test(r.panel), r.out === text ? '' : r.panel.slice(0, 160))
}
const wrong = await decrypt(reference('abc', PW), 'sai-mat-khau')
ok('Sai mật khẩu với chuỗi bỏ đệm → báo sai mật khẩu / bị sửa (không còn "not text encrypted by this tool")', wrong.out === '' && !/not text encrypted/i.test(wrong.panel) && /wrong password|modified|incorrect/i.test(wrong.panel), wrong.panel.slice(0, 200))
const junk = await decrypt('hello world this is plain text', PW)
ok('Chữ thường vẫn báo "not text encrypted by this tool"', junk.out === '' && /not text encrypted/i.test(junk.panel), junk.panel.slice(0, 120))
if (REAL && REAL_PW) {
  const r = await decrypt(REAL, REAL_PW)
  ok('Chuỗi thật từ trang tham khảo (Sir gửi) → giải được trong BBQOne, ghi định dạng tương thích', r.out.length > 0 && /compatible/i.test(r.panel), `${r.out.length} ký tự bản rõ`)
}
await ctx.close()
fs.rmSync(dir, { recursive: true, force: true })
const failed = results.filter((x) => !x).length
console.log(`\n${results.length - failed} / ${results.length} đạt`)
process.exit(failed ? 1 : 0)
