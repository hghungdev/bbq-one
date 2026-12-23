// Writer audit — SEC15b E2E: dòng "đã đổi" hiện, mất phản hồi PUT /user, GET /user hỏng khi nhận phiên, 2FA vừa bật ở máy khác.
// Chạy: NODE_PATH=<scratch>/pw/node_modules node sec15b-e2e.mjs <dist>
import { makeServer, chromium, DIST, HOST, EMAIL, ok, wait, results, fs, os, path } from './sec15-lib.mjs'

async function boot({ mfa }) {
  const srv = makeServer({ mfa })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-sec15b-'))
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
  await ctx.route(`${HOST}/**`, srv.handle)
  let [sw] = ctx.serviceWorkers()
  if (!sw) sw = await ctx.waitForEvent('serviceworker')
  const id = sw.url().split('/')[2]
  await sw.evaluate(() => chrome.storage.local.set({ ui_lang: 'en', bbqone_welcome_seen: true }))
  const page = await ctx.newPage()
  await page.goto(`chrome-extension://${id}/index.html`)
  await page.waitForSelector('.shell__rail-item')
  await wait(1500)
  const token = () => page.evaluate(async () => {
    for (const v of Object.values(await chrome.storage.session.get(null))) {
      const m = /"access_token"\s*:\s*\\?"([^"\\]+)/.exec(typeof v === 'string' ? v : JSON.stringify(v))
      if (m) return m[1]
    }
    return null
  })
  const claims = (t) => (t ? JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()) : null)
  const state = async () => ({ signedInUi: (await page.locator('.account__avatar').count()) > 0, mfaStep: (await page.locator('#mfa-code').count()) > 0,
    flag: await page.evaluate(async () => (await chrome.storage.local.get('bbq_auth_logged_in')).bbq_auth_logged_in === true) })
  await page.locator('.account__sign-in').click()
  await page.locator('#lm-email').fill(EMAIL)
  await page.locator('#lm-password').fill('OldPass-2026x')
  await page.locator('.lm-form button[type="submit"]').click()
  if (mfa) {
    await page.waitForSelector('#mfa-code')
    await page.locator('#mfa-code').fill('123456')
    await page.locator('#mfa-code').press('Enter')
  }
  await page.waitForSelector('.account__avatar', { timeout: 10000 })
  await wait(1500)
  await page.getByRole('button', { name: /^settings$/i }).first().click()
  await wait(400)
  if (!(await page.locator('#set-acct-pw-current').isVisible().catch(() => false))) await page.locator('.set-acc__trigger').filter({ hasText: /Account — password/i }).first().click()
  await page.waitForSelector('#set-acct-pw-current', { state: 'visible' })
  const submit = async ({ cur = 'OldPass-2026x', next = 'NewPass-2027y!', code, timeout = 12000 } = {}) => {
    await page.locator('#set-acct-pw-current').fill(cur)
    await page.locator('#set-acct-pw-new').fill(next)
    await page.locator('#set-acct-pw-confirm').fill(next)
    if (code !== undefined && (await page.locator('#set-acct-pw-mfa').count())) await page.locator('#set-acct-pw-mfa').fill(code)
    srv.log.length = 0
    await page.getByRole('button', { name: 'Change password', exact: true }).click()
    await page.waitForSelector('.settings-pin-err, .settings-pin-ok', { timeout }).catch(() => {})
    await wait(800)
    return { err: (await page.locator('.settings-pin-err').count()) ? (await page.locator('.settings-pin-err').innerText()).trim() : null,
      okMsg: (await page.locator('.settings-pin-ok').count()) ? (await page.locator('.settings-pin-ok').innerText()).trim() : null, log: srv.log.slice() }
  }
  return { srv, ctx, page, token, claims, state, submit, close: async () => { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}

// 1. dòng "đã đổi" hiện và còn đó
{
  const b = await boot({ mfa: false })
  const r = await b.submit()
  await wait(1500)
  const still = (await b.page.locator('.settings-pin-ok').count()) > 0
  ok('Đổi đúng → THẤY dòng "Password updated successfully", 3 ô đã xóa trắng, dòng còn đó sau 1,5 s', /updated successfully/i.test(r.okMsg ?? '') && !r.err && still &&
    (await b.page.locator('#set-acct-pw-current').inputValue()) === '' && (await b.page.locator('#set-acct-pw-new').inputValue()) === '', `ok="${r.okMsg}" err="${r.err}"`)
  await b.page.locator('#set-acct-pw-current').fill('x')
  await wait(200)
  ok('Gõ lại vào ô mật khẩu → dòng "đã đổi" biến mất', (await b.page.locator('.settings-pin-ok').count()) === 0)
  // sai mật khẩu hiện tại: thông báo tiếng Anh (giao diện đang en)
  const r2 = await b.submit({ cur: 'WRONG-password-1', next: 'Another-2028z!' })
  ok('Sai mật khẩu hiện tại → thông báo theo ngôn ngữ giao diện (en)', r2.err === 'Current password is incorrect.', `err="${r2.err}"`)
  await b.close()
}

// 2. mất phản hồi PUT /user sau khi máy chủ đã đổi
{
  const b = await boot({ mfa: false })
  const t0 = await b.token()
  b.srv.cutPutAfterApply = true
  const r = await b.submit()
  const t1 = await b.token()
  const s1 = await b.state()
  const c1 = b.claims(t1)
  ok('Mất phản hồi PUT /user (máy chủ ĐÃ đổi) → báo "không chắc", VẪN đăng nhập bằng phiên mới còn hiệu lực, không đăng xuất phiên tạm',
    /Could not confirm the change/.test(r.err ?? '') && !r.okMsg && s1.signedInUi && s1.flag && !s1.mfaStep && t1 !== t0 && b.srv.sessions.has(c1.session_id) && b.srv.sessions.size === 1 &&
      b.srv.password === 'NewPass-2027y!' && !r.log.some((l) => l.startsWith('POST /logout')),
    `err="${r.err}" · sid ${b.claims(t0).session_id} → ${c1.session_id} · phiên máy chủ=${[...b.srv.sessions.keys()].join(',')} · ${r.log.join(' | ')}`)
  await b.page.reload()
  await b.page.waitForSelector('.shell__rail-item')
  await wait(2500)
  const s2 = await b.state()
  ok('… tải lại trang → vẫn đăng nhập (phiên mới dùng được)', s2.signedInUi && s2.flag, JSON.stringify(s2))
  await b.close()
}

// 3. GET /user hỏng 2 lần khi nhận phiên → vẫn thành công
{
  const b = await boot({ mfa: false })
  b.srv.failGetUser = 2
  const r = await b.submit()
  const c = b.claims(await b.token())
  ok('GET /user hỏng 2 lần lúc nhận phiên → thử lại, vẫn báo thành công, phiên chính = phiên mới',
    /updated successfully/i.test(r.okMsg ?? '') && !r.err && b.srv.sessions.has(c.session_id) && b.srv.sessions.size === 1 && r.log.filter((l) => l.includes('✂')).length === 2,
    `ok="${r.okMsg}" err="${r.err}" · ${r.log.join(' | ')}`)
  await b.close()
}

// 4. GET /user hỏng mãi → "đăng nhập lại"
{
  const b = await boot({ mfa: false })
  b.srv.failGetUser = 99
  const r = await b.submit({ timeout: 15000 })
  ok('GET /user hỏng mãi → báo "Password changed. Please sign in again…" sau 3 lần thử; mật khẩu máy chủ đã đổi',
    /Password changed\. Please sign in again/.test(r.err ?? '') && !r.okMsg && b.srv.password === 'NewPass-2027y!' && r.log.filter((l) => l.startsWith('GET /user') && l.includes('✂')).length === 3,
    `err="${r.err}" · ${r.log.join(' | ')}`)
  b.srv.failGetUser = 0
  await b.close()
}

// 5. 2FA vừa bật ở "máy khác" sau khi máy này đã mở Cài đặt
{
  const b = await boot({ mfa: false })
  const t0 = await b.token()
  b.srv.mfa = true // máy chủ: tài khoản nay có factor đã xác minh; phiên chính (aal1) chưa biết
  const r = await b.submit()
  const hasCodeField = (await b.page.locator('#set-acct-pw-mfa').count()) > 0
  const s = await b.state()
  ok('2FA vừa bật ở máy khác → báo cần mã (không phải lỗi thô), không gọi verify / PUT; phiên tạm bị bỏ',
    // Hợp lệ theo thiết kế 2FA (S2): hoặc báo cần mã trong form, hoặc app chuyển thẳng sang hộp nhập mã (phiên aal1 + factor = chưa đăng nhập xong).
    ((!!r.err && !/AAL2|Invalid TOTP|Factor/i.test(r.err) && /code/i.test(r.err)) || (r.err === null && s.mfaStep)) && !r.log.some((l) => l.includes('/verify') || l.startsWith('PUT /user')) && r.log.some((l) => /POST \/logout.*scope=local/.test(l)),
    `err="${r.err}" · ô mã hiện: ${hasCodeField} · ${JSON.stringify(s)} · token ${(await b.token()) === t0 ? 'giữ nguyên' : 'đổi'} · ${r.log.join(' | ')}`)
  await b.close()
}

const failed = results.filter((x) => !x).length
console.log(`\n${results.length - failed} / ${results.length} đạt`)
process.exit(failed ? 1 : 0)
