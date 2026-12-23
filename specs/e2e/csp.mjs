// PoC CSP: bản build:store ghim host → project Supabase khác bị chặn ở trang và service worker.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const DIST = path.resolve(process.argv[2])
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-csp-'))
const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker')
const id = sw.url().split('/')[2]
await sw.evaluate(() => chrome.storage.local.set({ bbqone_welcome_seen: true }))
const page = await ctx.newPage()
await page.goto(`chrome-extension://${id}/index.html`)
await page.waitForSelector('.shell__rail-item')
const probe = async (target) => {
  const viol = []
  const h = (e) => viol.push(`${e.violatedDirective} ${e.blockedURI}`)
  self.addEventListener('securitypolicyviolation', h)
  let res
  try { await fetch(target, { mode: 'no-cors' }); res = 'ĐI ĐƯỢC' } catch (e) { res = `lỗi: ${e.message}` }
  await new Promise((r) => setTimeout(r, 200))
  self.removeEventListener('securitypolicyviolation', h)
  return { res, viol }
}
const out = {}
for (const [name, url] of [['project khác', 'https://attacker-project.supabase.co/rest/v1/'], ['host lạ', 'https://evil.example/x'], ['host của mình', 'https://abcdefghijklmnopqrst.supabase.co/rest/v1/']]) {
  out[name] = { page: await page.evaluate(probe, url), sw: await sw.evaluate(probe, url) }
}
const blocked = (r) => r.viol.some((v) => v.startsWith('connect-src'))
const pass = blocked(out['project khác'].page) && blocked(out['project khác'].sw) && blocked(out['host lạ'].page) && blocked(out['host lạ'].sw) && !blocked(out['host của mình'].page) && !blocked(out['host của mình'].sw)
console.log(JSON.stringify(out))
console.log(pass ? '✅ CSP ghim: project Supabase khác + host lạ bị chặn ở trang và service worker; host của mình không bị CSP chặn' : '❌ CSP không chặn đúng')
await ctx.close()
fs.rmSync(dir, { recursive: true, force: true })
process.exit(pass ? 0 : 1)
