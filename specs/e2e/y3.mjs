// Writer audit — Y3: khôi phục từ file xong công tắc tự sao lưu còn bật.
// Chạy: NODE_PATH=<scratch>/pw/node_modules node y3.mjs <dist>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const DIST = path.resolve(process.argv[2])
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-y3-'))
const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-y3-dl-'))
const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, acceptDownloads: true, downloadsPath: dl, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker')
const id = sw.url().split('/')[2]
const iso = '2026-11-01T00:00:00.000Z'
const note = { id: '00000000-0000-4000-8000-00000000a001', folder_id: null, title: 'Y3 note', tags: [], created_at: iso, updated_at: iso, synced_at: null }
const file = path.join(dl, 'in.json')
fs.writeFileSync(file, JSON.stringify({ app: 'bbqone', format: 1, exported_at: iso, app_version: '2.4.0', counts: { folders: 0, notes: 1, note_bodies: 0, calendar_events: 0, bookmark_backups: 0 }, data: { folders: [], notes: [note], note_bodies: [], calendar_events: [], bookmark_backups: [] } }))
// ngày kiểm = hôm nay để lần mở này không tự sao lưu trước khi khôi phục
const today = new Date(); const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
await sw.evaluate((s) => chrome.storage.local.set(s), { ui_lang: 'en', bbqone_welcome_seen: true, bbqone_backup_state: { autoOptIn: true, lastCheckDay: day, lastBackupAt: iso } })
const page = await ctx.newPage()
await page.goto(`chrome-extension://${id}/index.html`)
await page.waitForSelector('.shell__rail-item')
await wait(1800)
await page.getByRole('button', { name: /^settings$/i }).first().click()
await page.getByRole('button', { name: 'Back up now' }).waitFor()
const onBefore = await page.locator('.backup__switch').getAttribute('aria-checked')
await page.locator('input.backup__file').setInputFiles(file)
await page.waitForSelector('.restore-dialog')
await page.locator('.restore-dialog button').filter({ hasText: /replace/i }).first().click()
await page.locator('.retro-confirm__confirm-btn').last().click()
await page.waitForSelector('.shell__rail-item')
await wait(3500)
const st = await sw.evaluate(async () => (await chrome.storage.local.get('bbqone_backup_state')).bbqone_backup_state)
await page.getByRole('button', { name: /^settings$/i }).first().click().catch(() => {})
await page.getByRole('button', { name: 'Back up now' }).waitFor()
const onAfter = await page.locator('.backup__switch').getAttribute('aria-checked')
const pass = onBefore === 'true' && onAfter === 'true' && st?.autoOptIn === true && !('autoEnabled' in st) && !!st.lastRestore
console.log(`${pass ? '✅' : '❌'} Khôi phục từ file xong: công tắc "Automatic backup" vẫn BẬT (kho có autoOptIn, không có autoEnabled) — trước=${onBefore} sau=${onAfter} · kho=${JSON.stringify(st).slice(0, 200)}`)
await ctx.close()
for (const d of [dir, dl]) fs.rmSync(d, { recursive: true, force: true })
process.exit(pass ? 0 : 1)
