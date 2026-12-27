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
function makeServer({ mfa, uid = '11111111-1111-4111-8111-111111111111', email = EMAIL }) {
  const srv = { password: 'OldPass-2026x', mfa, sessions: new Map(), seq: 0, log: [], challenges: new Set(), failGetUser: 0, cutPutAfterApply: false }
  const now = () => Math.floor(Date.now() / 1000)
  const user = () => ({
    id: uid, aud: 'authenticated', role: 'authenticated', email, email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [], created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    factors: srv.mfa || srv.pending ? [{ id: 'f0000000-0000-4000-8000-000000000001', factor_type: 'totp', status: srv.mfa ? 'verified' : 'unverified', friendly_name: 'BBQOne', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }] : [],
  })
  const mint = (s) => {
    s.gen = (s.gen ?? 0) + 1
    s.access = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub: user().id, email, aud: 'authenticated', role: 'authenticated', aal: s.aal, amr: [{ method: 'password', timestamp: now() }], session_id: s.id, iat: now(), exp: now() + 3600, gen: s.gen })}.${Buffer.from('sig').toString('base64url')}`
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
        if (body.email !== email || body.password !== srv.password) return json(route, 400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' })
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
      if (p === '/auth/v1/user' && m === 'GET') {
        if (srv.failGetUser > 0) { srv.failGetUser--; srv.log[srv.log.length - 1] += ' ✂'; return route.abort('failed') }
        return json(route, 200, user())
      }
      if (p === '/auth/v1/user' && m === 'PUT') {
        if (srv.mfa && s.aal !== 'aal2') return json(route, 401, { code: 'insufficient_aal', error_code: 'insufficient_aal', msg: 'AAL2 session is required to update email or password when MFA is enabled.' })
        if (typeof body.password === 'string') {
          if (body.password === srv.password) return json(route, 422, { code: 'same_password', error_code: 'same_password', msg: 'New password should be different from the old password.' })
          srv.lastUpdate = body
          srv.password = body.password
          for (const id of [...srv.sessions.keys()]) if (id !== s.id) srv.sessions.delete(id)
          if (srv.cutPutAfterApply) { srv.cutPutAfterApply = false; srv.log[srv.log.length - 1] += ' ✂ (đã áp dụng)'; return route.abort('failed') }
        }
        return json(route, 200, user())
      }
      // SEC16a: bật 2FA (enroll) / gỡ factor
      if (p === '/auth/v1/factors' && m === 'POST') { srv.pending = true; return json(route, 200, { id: 'f0000000-0000-4000-8000-000000000001', type: 'totp', friendly_name: body.friendly_name ?? 'BBQOne', totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>', secret: 'JBSWY3DPEHPK3PXP', uri: 'otpauth://totp/BBQOne' } }) }
      if (/^\/auth\/v1\/factors\/[^/]+$/.test(p) && m === 'DELETE') { srv.pending = false; return json(route, 200, { id: p.split('/').pop() }) }
      const ch = /^\/auth\/v1\/factors\/([^/]+)\/(challenge|verify)$/.exec(p)
      if (ch && ch[2] === 'challenge') { const id = `c${srv.challenges.size + 1}`; srv.challenges.add(id); return json(route, 200, { id, type: 'totp', expires_at: now() + 300 }) }
      if (ch && ch[2] === 'verify') {
        if (body.code !== '123456') return json(route, 422, { code: 'mfa_verification_failed', error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' })
        if (srv.pending) { srv.pending = false; srv.mfa = true }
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


export { makeServer, chromium, DIST, HOST, EMAIL, ok, wait, results, b64u, fs, os, path }
