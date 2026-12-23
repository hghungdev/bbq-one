// Writer audit — Y1 (B-1 màn chào, B-5 lỗi độ dài, dấu "đã chép" ở AesTool).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node y1.mjs <dist> [--legacy]
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const DIST = path.resolve(process.argv[2])
const LEGACY = process.argv.includes('--legacy')
const results = []
const ok = (name, pass, detail = '') => {
  const p = LEGACY ? true : pass
  results.push(p)
  console.log(`${pass ? '✅' : LEGACY ? '➖ (bản cũ)' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function open(seed) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-y1-'))
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
  let [sw] = ctx.serviceWorkers()
  if (!sw) sw = await ctx.waitForEvent('serviceworker')
  const id = sw.url().split('/')[2]
  await sw.evaluate((s) => chrome.storage.local.set(s), seed)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`chrome-extension://${id}/index.html`)
  await page.waitForSelector('.shell__rail-item')
  return { ctx, sw, page, errors, close: async () => { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}
const iso = '2026-11-01T00:00:00.000Z'
const NOTE = { id: '00000000-0000-4000-8000-000000000011', folder_id: null, title: 'Có sẵn', tags: [], created_at: iso, updated_at: iso, synced_at: null, __synced: false }
const seen = (sw) => sw.evaluate(async () => (await chrome.storage.local.get('bbqone_welcome_seen')).bbqone_welcome_seen === true)

// ── B-1 ──
{
  const a = await open({ ui_lang: 'en' })
  await wait(2000)
  ok('B-1 hồ sơ trắng → thấy màn chào, cờ đã ghi', (await a.page.locator('.welcome').count()) === 1 && (await seen(a.sw)))
  await a.close()
  for (const [label, seed] of [
    ['bbqone_local_notes', { bbqone_local_notes: [NOTE] }],
    ['bbqone_local_folders', { bbqone_local_folders: [{ id: '00000000-0000-4000-8000-0000000000f1', name: 'F', position: 0, created_at: iso, updated_at: iso, is_secure: false, secure_salt: null, pbkdf2_iterations: 600000, secure_verifier_enc: null, __synced: false }] }],
    ['bbqone_local_calendar_events', { bbqone_local_calendar_events: [{ id: '00000000-0000-4000-8000-0000000000e1', title: 'E', event_date: '2026-12-25', created_at: iso, updated_at: iso, __synced: false }] }],
  ]) {
    const b = await open({ ui_lang: 'en', ...seed })
    await wait(2000)
    ok(`B-1 hồ sơ chỉ có ${label} (cache rỗng) → KHÔNG thấy màn chào, cờ vẫn được ghi`, (await b.page.locator('.welcome').count()) === 0 && (await seen(b.sw)), `màn chào: ${await b.page.locator('.welcome').count()}`)
    await b.close()
  }
}

// ── B-5 + dấu đã chép ──
{
  const c = await open({ ui_lang: 'en', bbqone_welcome_seen: true })
  const { page } = c
  await wait(1200)
  await page.locator('.shell__rail-item').nth(3).click()
  await page.waitForSelector('#randpw-length')
  await wait(400)
  // quan sát trong trang: lỗi có từng hiện không, ô kết quả có từng trống không
  await page.evaluate(() => {
    window.__seen = { alert: 0, empty: 0 }
    const out = document.querySelector('#randpw-output')
    const tick = () => {
      if (document.querySelector('.randpw__error')) window.__seen.alert++
      if (out && out.value === '') window.__seen.empty++
    }
    new MutationObserver(tick).observe(document.querySelector('.randpw, #randpw-status')?.closest('section, div') ?? document.body, { subtree: true, childList: true, characterData: true, attributes: true })
    window.__timer = setInterval(tick, 10)
  })
  const len = page.locator('#randpw-length')
  await len.click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('3')
  await wait(100)
  await page.keyboard.type('2')
  await wait(700)
  const quick = await page.evaluate(() => ({ ...window.__seen, out: document.querySelector('#randpw-output').value.length }))
  ok('B-5 gõ "3" rồi "2" cách 100 ms → không lúc nào hiện lỗi, ô kết quả không lúc nào trống, ra mật khẩu 32 ký tự', quick.alert === 0 && quick.empty === 0 && quick.out === 32, JSON.stringify(quick))
  await page.evaluate(() => { window.__seen = { alert: 0, empty: 0 } })
  await len.click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('3')
  await wait(150)
  const early = await page.evaluate(() => ({ alert: !!document.querySelector('.randpw__error'), out: document.querySelector('#randpw-output').value.length }))
  await wait(600)
  const late = await page.evaluate(() => ({ alert: document.querySelector('.randpw__error')?.textContent ?? null, out: document.querySelector('#randpw-output').value.length, copyDisabled: document.querySelector('#randpw-copy').disabled }))
  ok('B-5 gõ "3" rồi dừng → 150 ms chưa báo (mật khẩu cũ còn), sau ~300 ms báo lỗi độ dài + ô trống + nút Sao chép khóa', !early.alert && early.out === 32 && !!late.alert && late.out === 0 && late.copyDisabled === true, `${JSON.stringify(early)} → ${JSON.stringify(late)}`)
  await len.click()
  await page.keyboard.press('Control+a')
  await page.keyboard.type('20')
  await wait(500)
  const back = await page.evaluate(() => ({ alert: !!document.querySelector('.randpw__error'), out: document.querySelector('#randpw-output').value.length }))
  ok('B-5 gõ lại 20 → hết lỗi, mật khẩu 20 ký tự', !back.alert && back.out === 20, JSON.stringify(back))
  // lỗi khác vẫn báo ngay: bỏ hết 4 bộ ký tự
  const boxes = page.locator('.randpw input[type="checkbox"], section input[type="checkbox"]')
  const n = await boxes.count()
  for (let i = 0; i < n; i++) if (await boxes.nth(i).isChecked()) await boxes.nth(i).uncheck().catch(() => {})
  await wait(120)
  ok('Lỗi khác (bỏ hết bộ ký tự) vẫn báo NGAY, không chờ 300 ms', (await page.locator('.randpw__error').count()) === 1, `${n} ô tick`)

  // AesTool: chép mật khẩu → dấu đã chép → Xóa → dấu biến mất
  await page.locator('#aes-tab-encrypt').click()
  await page.waitForSelector('#aes-password')
  await page.getByRole('button', { name: 'Generate a strong password' }).click()
  await wait(200)
  await page.getByRole('button', { name: 'Copy password' }).click()
  await wait(400)
  const marked = await page.evaluate(() => ({ copied: !!document.querySelector('[aria-label="Copied"]'), note: document.body.innerText.includes('Clipboard clears itself in 60 seconds.') }))
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await wait(300)
  const cleared = await page.evaluate(() => ({ copied: !!document.querySelector('[aria-label="Copied"]'), note: document.body.innerText.includes('Clipboard clears itself in 60 seconds.'), pw: document.querySelector('#aes-password').value }))
  ok('AesTool: chép mật khẩu → có dấu "Copied" + dòng tự xóa; bấm Clear → cả hai biến mất ngay, ô mật khẩu trống', marked.copied && marked.note && !cleared.copied && !cleared.note && cleared.pw === '', `${JSON.stringify(marked)} → ${JSON.stringify(cleared)}`)
  ok('không lỗi JS', c.errors.length === 0, c.errors.slice(0, 3).join(' | '))
  await c.close()
}

const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed} / ${results.length} đạt${LEGACY ? ' (chế độ bản cũ: chỉ in, không tính trượt)' : ''}`)
process.exit(failed ? 1 : 0)
