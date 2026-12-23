// Writer audit — SEC15 E2E trên Chromium với GoTrue giả (Playwright route trên host của .env.example).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node sec15-e2e.mjs <dist> [--legacy]   (--legacy: kỳ vọng hành vi 2.4.0 để so)
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const DIST = path.resolve(process.argv[2])
const LEGACY = process.argv.includes('--legacy')
const HOST = 'https://your_project_ref.supabase.co'
const EMAIL = 'sir@example.com'
const results = []
const ok = (name, pass, detail = '') => {
  results.push(pass)
  console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')

// ── GoTrue giả ──
function makeServer({ mfa }) {
  const srv = { password: 'OldPass-2026x', mfa, sessions: new Map(), seq: 0, log: [], challenges: new Set() }
  const now = () => Math.floor(Date.now() / 1000)
  const user = () => ({
    id: '11111111-1111-4111-8111-111111111111', aud: 'authenticated', role: 'authenticated', email: EMAIL, email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    factors: srv.mfa ? [{ id: 'f0000000-0000-4000-8000-000000000001', factor_type: 'totp', status: 'verified', friendly_name: 'BBQOne', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }] : [],
  })
  const mint = (s) => {
    s.gen = (s.gen ?? 0) + 1
    s.access = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub: user().id, email: EMAIL, aud: 'authenticated', role: 'authenticated', aal: s.aal, amr: [{ method: 'password', timestamp: now() }], session_id: s.id, iat: now(), exp: now() + 3600, gen: s.gen })}.${Buffer.from('sig').toString('base64url')}`
    s.refresh = `rt-${s.id}-${s.gen}`
    return { access_token: s.access, token_type: 'bearer', expires_in: 3600, expires_at: now() + 3600, refresh_token: s.refresh, user: user() }
  }
  const byToken = (req) => {
    const t = (req.headers().authorization ?? '').replace(/^Bearer /, '')
    return [...srv.sessions.values()].find((s) => s.access === t) ?? null
  }
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
  srv.handle = async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const p = url.pathname
    const m = req.method()
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
    let body = {}
    try { body = JSON.parse(req.postData() ?? '{}') } catch { /* không phải JSON */ }
    if (p.startsWith('/auth/v1/')) {
      const tag = `${m} ${p.replace('/auth/v1', '')}${url.searchParams.get('grant_type') ? `?${url.searchParams.get('grant_type')}` : ''}`
      const s = byToken(req)
      srv.log.push(`${tag}${s ? ` [${s.id}/${s.aal}]` : ''}`)
      if (p === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
        if (body.email !== EMAIL || body.password !== srv.password) return json(route, 400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
        const ns = { id: `s${++srv.seq}`, aal: 'aal1' }
        srv.sessions.set(ns.id, ns)
        return json(route, 200, mint(ns))
      }
      if (p === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
        const rs = [...srv.sessions.values()].find((x) => x.refresh === body.refresh_token)
        if (!rs) return json(route, 400, { code: 'refresh_token_not_found', error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' })
        return json(route, 200, mint(rs))
      }
      if (!s) return json(route, 403, { code: 'session_not_found', error_code: 'session_not_found', msg: 'Session from session_id claim in JWT does not exist' })
      if (p === '/auth/v1/user' && m === 'GET') return json(route, 200, user())
      if (p === '/auth/v1/user' && m === 'PUT') {
        if (srv.mfa && s.aal !== 'aal2') return json(route, 401, { code: 'insufficient_aal', error_code: 'insufficient_aal', msg: 'AAL2 session is required to update email or password when MFA is enabled.' })
        if (typeof body.password === 'string') {
          if (body.password === srv.password) return json(route, 422, { code: 'same_password', error_code: 'same_password', msg: 'New password should be different from the old password.' })
          srv.lastUpdate = body
          srv.password = body.password
          for (const id of [...srv.sessions.keys()]) if (id !== s.id) srv.sessions.delete(id)
        }
        return json(route, 200, user())
      }
      const ch = /^\/auth\/v1\/factors\/([^/]+)\/(challenge|verify)$/.exec(p)
      if (ch && ch[2] === 'challenge') { const id = `c${srv.challenges.size + 1}`; srv.challenges.add(id); return json(route, 200, { id, type: 'totp', expires_at: now() + 300 }) }
      if (ch && ch[2] === 'verify') {
        if (body.code !== '123456') return json(route, 422, { code: 'mfa_verification_failed', error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' })
        s.aal = 'aal2'
        return json(route, 200, mint(s))
      }
      if (p === '/auth/v1/logout') {
        const scope = url.searchParams.get('scope') ?? 'global'
        srv.log[srv.log.length - 1] += ` scope=${scope}`
        if (scope === 'global') srv.sessions.clear(); else srv.sessions.delete(s.id)
        return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } })
      }
      return json(route, 404, { msg: 'not found' })
    }
    if (p.startsWith('/rest/v1/')) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'content-range': '*/0' }, body: m === 'GET' ? '[]' : p.includes('/rpc/') ? 'null' : '[]' })
    return json(route, 404, { msg: 'not found' })
  }
  return srv
}

async function scenario(label, { mfa }) {
  console.log(`\n── ${label} ──`)
  const srv = makeServer({ mfa })
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-sec15-'))
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
  await ctx.route(`${HOST}/**`, srv.handle)
  let [sw] = ctx.serviceWorkers()
  if (!sw) sw = await ctx.waitForEvent('serviceworker')
  const id = sw.url().split('/')[2]
  await sw.evaluate(() => chrome.storage.local.set({ ui_lang: 'en', bbqone_welcome_seen: true }))
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`chrome-extension://${id}/index.html`)
  await page.waitForSelector('.shell__rail-item')
  await wait(1500)
  const token = () => page.evaluate(async () => {
    const all = await chrome.storage.session.get(null)
    for (const v of Object.values(all)) {
      const s = typeof v === 'string' ? v : JSON.stringify(v)
      const m = /"access_token"\s*:\s*\\?"([^"\\]+)/.exec(s)
      if (m) return m[1]
    }
    return null
  })
  const claims = (t) => (t ? JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()) : null)
  const state = async () => ({
    signedInUi: (await page.locator('.account__avatar').count()) > 0,
    mfaStep: (await page.locator('#mfa-code').count()) > 0,
    flag: await page.evaluate(async () => (await chrome.storage.local.get('bbq_auth_logged_in')).bbq_auth_logged_in === true),
  })

  // đăng nhập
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
  const t0 = await token()
  const s0 = await state()
  ok(`${label}: đăng nhập xong (${mfa ? 'aal2' : 'aal1'})`, s0.signedInUi && s0.flag && claims(t0)?.aal === (mfa ? 'aal2' : 'aal1'), JSON.stringify({ ...s0, aal: claims(t0)?.aal, sid: claims(t0)?.session_id }))

  // mở Cài đặt › Mật khẩu tài khoản
  await page.getByRole('button', { name: /^settings$/i }).first().click()
  await wait(400)
  const header = page.locator('.set-acc__trigger').filter({ hasText: /Account — password/i }).first()
  if (!(await page.locator('#set-acct-pw-current').isVisible().catch(() => false))) await header.click()
  await page.waitForSelector('#set-acct-pw-current', { state: 'visible' })
  const submit = async ({ cur, next, code }) => {
    await page.locator('#set-acct-pw-current').fill(cur)
    await page.locator('#set-acct-pw-new').fill(next)
    await page.locator('#set-acct-pw-confirm').fill(next)
    if (mfa) await page.locator('#set-acct-pw-mfa').fill(code ?? '')
    srv.log.length = 0
    const btn = page.getByRole('button', { name: 'Change password', exact: true })
    await btn.click()
    await page.waitForSelector('.settings-pin-err, .settings-pin-ok', { timeout: 10000 }).catch(async () => { console.log('  (không thấy thông báo) nút disabled=', await btn.isDisabled().catch(() => '?'), '· form còn=', await page.locator('#set-acct-pw-current').count(), '· log=', srv.log.join(' | ')); await page.screenshot({ path: 'sec15-stuck.png' }) })
    await wait(1200)
    return { err: (await page.locator('.settings-pin-err').count()) ? (await page.locator('.settings-pin-err').innerText()).trim() : null, okMsg: (await page.locator('.settings-pin-ok').count()) > 0, log: srv.log.slice() }
  }

  // 1. sai mật khẩu hiện tại
  const r1 = await submit({ cur: 'WRONG-password-1', next: 'NewPass-2027y!', code: '123456' })
  const t1 = await token()
  const s1 = await state()
  ok(`${label}: SAI mật khẩu hiện tại → báo lỗi, vẫn đăng nhập, phiên không đổi, không PUT /user`,
    !!r1.err && !r1.okMsg && s1.signedInUi && !s1.mfaStep && s1.flag && !r1.log.some((l) => l.startsWith('PUT /user')) && (LEGACY || t1 === t0) && srv.sessions.has(claims(t0).session_id) === true,
    `lỗi="${r1.err}" · token ${t1 === t0 ? 'giữ nguyên' : 'ĐỔI'} · ${JSON.stringify(s1)} · ${r1.log.join(' | ')}`)

  if (mfa) {
    // 2. đúng mật khẩu, SAI mã
    const tBefore = await token()
    const r2 = await submit({ cur: 'OldPass-2026x', next: 'NewPass-2027y!', code: '000000' })
    const t2 = await token()
    const s2 = await state()
    const pass = !!r2.err && !r2.okMsg && s2.signedInUi && !s2.mfaStep && s2.flag && t2 === tBefore && claims(t2)?.aal === 'aal2' && srv.password === 'OldPass-2026x' &&
      !r2.log.some((l) => l.startsWith('PUT /user')) && r2.log.some((l) => /POST \/logout.*scope=local/.test(l)) && srv.sessions.size === 1
    ok(`${label}: đúng mật khẩu, SAI mã 2FA → báo lỗi, VẪN đăng nhập aal2, không hiện bước nhập mã, phiên tạm bị bỏ`, LEGACY ? !pass : pass,
      `lỗi="${r2.err}" · token ${t2 === tBefore ? 'giữ nguyên' : 'ĐỔI'} aal=${claims(t2)?.aal} · ${JSON.stringify(s2)} · phiên máy chủ=${srv.sessions.size} · ${r2.log.join(' | ')}`)
    if (LEGACY) { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }); return }
  }

  // 3. đúng hết
  const tBefore3 = await token()
  const r3 = await submit({ cur: 'OldPass-2026x', next: 'NewPass-2027y!', code: '123456' })
  const t3 = await token()
  const s3 = await state()
  const c3 = claims(t3)
  ok(`${label}: đúng → báo thành công, phiên chính = phiên MỚI (${mfa ? 'aal2' : 'aal1'}), phiên cũ bị thu hồi, máy chủ còn đúng 1 phiên`,
    r3.okMsg && !r3.err && s3.signedInUi && !s3.mfaStep && s3.flag && srv.password === 'NewPass-2027y!' && (LEGACY || (t3 !== tBefore3 && c3?.session_id !== claims(tBefore3)?.session_id)) &&
      c3?.aal === (mfa ? 'aal2' : 'aal1') && srv.sessions.size === 1 && srv.sessions.has(c3.session_id) &&
      (LEGACY || (srv.lastUpdate?.current_password === 'OldPass-2026x' && !r3.log.some((l) => l.startsWith('POST /logout')))),
    `ok=${r3.okMsg} lỗi="${r3.err}" · sid ${claims(tBefore3)?.session_id} → ${c3?.session_id} aal=${c3?.aal} · phiên máy chủ=${[...srv.sessions.keys()].join(',')} · ${r3.log.join(' | ')}`)

  // 4. tải lại trang: vẫn đăng nhập bằng phiên mới
  await page.reload()
  await page.waitForSelector('.shell__rail-item')
  await wait(2500)
  const s4 = await state()
  ok(`${label}: tải lại trang → vẫn đăng nhập, không bị hỏi mã`, s4.signedInUi && !s4.mfaStep && s4.flag, JSON.stringify(s4))
  ok(`${label}: không lỗi JS`, errors.length === 0, errors.slice(0, 3).join(' | '))
  await ctx.close()
  fs.rmSync(dir, { recursive: true, force: true })
}

await scenario('Không 2FA', { mfa: false })
await scenario('Có 2FA', { mfa: true })
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed} / ${results.length} đạt`)
process.exit(failed ? 1 : 0)
