// Dùng chung cho u40.mjs, qc1.mjs: PostgREST giả (trong RAM, có trigger + so giờ như máy chủ thật), mở extension, thao tác trên tab Ghi chú.
import { makeServer, chromium, DIST, HOST, EMAIL, ok, wait, results, fs, os, path } from './sec15-lib.mjs'
export { ok, wait, results }

const SHOTS = process.argv[3] ? path.resolve(process.argv[3]) : null
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const PASS = 'OldPass-2026x'
export const iso = '2026-12-01T00:00:00.000Z'
export const F1 = '00000000-0000-4000-8000-0000000000f1'
export const F2 = '00000000-0000-4000-8000-0000000000f2'
export const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** PostgREST giả: bảng trong RAM, insert chậm `delay` ms. */
export function makeRest(uid) {
  const db = { folders: [], notes: [], note_bodies: [], calendar_events: [] }
  const api = { db, strict: true, delay: 0, updateDelay: 0, getDelay: 0, fail: 0, failTable: null, log: [] }
  let seq = 0
  const stamp = () => new Date(Date.UTC(2026, 11, 27, 2, 0, 0) + ++seq * 1000).toISOString()
  const touch = (b) => { const n = db.notes.find((x) => x.id === b.note_id); if (n) n.updated_at = b.updated_at } // trigger note_bodies_touch_note
  api.handle = async (route) => {
    const req = route.request(), url = new URL(req.url()), m = req.method(), t = url.pathname.replace('/rest/v1/', '')
    const one = /vnd\.pgrst\.object/.test(req.headers().accept ?? '')
    const send = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*' }, body: JSON.stringify(body) }).catch(() => {})
    const body = req.postData() ? JSON.parse(req.postData()) : null
    if (api.hide?.()) return m === 'GET' ? (one ? send({ code: 'PGRST116', message: '0 rows' }, 406) : send([])) : send({ code: t.startsWith('rpc/') ? 'P0001' : '42501', message: t.startsWith('rpc/') ? 'BBQ_CONFLICT' : 'new row violates row-level security policy' }, t.startsWith('rpc/') ? 400 : 403) // như 019_mfa_enforce.sql
    const refuse = api.refuse?.(m, t) // { status, code } → máy chủ từ chối / trục trặc
    if (refuse) return send({ code: refuse.code ?? 'XX000', message: 'máy chủ thử từ chối' }, refuse.status)
    if (m === 'POST' && !t.startsWith('rpc/') && t in db && !/(merge|ignore)-duplicates/.test(req.headers().prefer ?? '') && [body].flat().some((b) => b.id && db[t].some((x) => x.id === b.id))) return send({ code: '23505', message: 'duplicate key' }, 409)
    if (t === 'rpc/bbq_rekey_secure_folder') { // như 020_secure_folder_rekey.sql; `rekeyDelay` = trả lời muộn, ghi xong từ trước
      const f = db.folders.find((x) => x.id === body.p_folder_id), mine = db.notes.filter((n) => n.folder_id === body.p_folder_id), theirs = db.note_bodies.filter((b) => mine.some((n) => n.id === b.note_id))
      const no = (why) => send({ code: 'P0001', message: why }, 400)
      if (!f) return no('BBQ_REKEY_NOT_FOUND')
      if ((f.secure_salt ?? null) !== body.p_expected_salt) return no('BBQ_REKEY_STALE')
      if (mine.some((n) => !body.p_notes.some((x) => x.id === n.id)) || theirs.some((b) => !body.p_bodies.some((x) => x.id === b.id))) return no('BBQ_REKEY_INCOMPLETE')
      const at = stamp(), meta = (r) => ({ id: r.id, updated_at: at, synced_at: at })
      for (const n of mine) Object.assign(n, { title: body.p_notes.find((x) => x.id === n.id).title, updated_at: at, synced_at: at })
      for (const b of theirs) { const { label, content } = body.p_bodies.find((x) => x.id === b.id); Object.assign(b, { label, content, updated_at: at, synced_at: at }) }
      Object.assign(f, { is_secure: true, secure_salt: body.p_salt, pbkdf2_iterations: body.p_iterations, secure_verifier_enc: body.p_verifier, updated_at: at })
      const reply = { folder: { ...f }, notes: mine.map(meta), bodies: theirs.map(meta) }
      if (api.rekeyDelay) await wait(api.rekeyDelay)
      return send(reply)
    }
    if (t.startsWith('rpc/bbq_update_note')) {
      if (api.updateDelay) await wait(api.updateDelay)
      const row = db[t.includes('body') ? 'note_bodies' : 'notes'].find((r) => r.id === body.p_id)
      if (!row) return send({ code: 'P0002', message: 'row missing' }, 400)
      if (api.strict && body.p_expected_updated_at && +new Date(body.p_expected_updated_at) !== +new Date(row.updated_at)) // như 014_optimistic_update_guard.sql
        return send({ code: 'P0001', message: 'conflict' }, 400)
      for (const k of ['title', 'folder_id', 'tags', 'label', 'content']) if (`p_${k}` in body) row[k] = body[`p_${k}`]
      row.updated_at = row.synced_at = stamp()
      if (t.includes('body')) touch(row)
      api.log.push(`update ${t.includes('body') ? 'body' : 'note'} ${JSON.stringify(row.title ?? row.content).slice(0, 40)}`)
      return send(row)
    }
    if (t.startsWith('rpc/bbq_update_calendar')) {
      const row = db.calendar_events.find((r) => r.id === body.p_id)
      if (!row) return send({ code: 'P0002', message: 'row missing' }, 400)
      if (body.p_expected_updated_at && +new Date(body.p_expected_updated_at) !== +new Date(row.updated_at)) return send({ code: 'P0001', message: 'conflict' }, 400)
      for (const k of ['title', 'description', 'event_date', 'is_done', 'position', 'color']) if (`p_${k}` in body) row[k] = body[`p_${k}`]
      row.updated_at = row.synced_at = stamp()
      return send(row)
    }
    if (!(t in db)) return send(m === 'GET' ? [] : null)
    if (m === 'POST') {
      if (api.delay) await wait(api.delay)
      if (api.fail > 0 && (!api.failTable || api.failTable === t)) { api.fail--; return send({ code: '23514', message: 'máy chủ từ chối' }, 400) }
      const orphan = [body].flat().some((b) => (t === 'notes' && b.folder_id && !db.folders.some((f) => f.id === b.folder_id)) || (t === 'note_bodies' && !db.notes.some((n) => n.id === b.note_id)))
      if (orphan) return send({ code: '23503', message: `insert or update on table "${t}" violates foreign key constraint`, details: 'Key is not present in table' }, 409)
      const skip = /ignore-duplicates/.test(req.headers().prefer ?? '') // ON CONFLICT DO NOTHING
      const rows = [body].flat().filter((b) => !(skip && db[t].some((x) => x.id === b.id))).map((b) => ({ id: b.id ?? crypto.randomUUID(), user_id: uid, position: 0, label: '', content: '', tags: [], created_at: stamp(), ...b, updated_at: stamp(), synced_at: stamp() }))
      for (const r of rows) { const i = db[t].findIndex((x) => x.id === r.id); if (i >= 0) db[t][i] = r; else db[t].push(r); if (t === 'note_bodies') touch(r) }
      api.log.push(`insert ${t} ${rows.map((r) => r.title ?? '').join()}`)
      return send(one ? rows[0] : rows, 201)
    }
    const eq = [...url.searchParams].filter(([, v]) => v.startsWith('eq.')).map(([k, v]) => [k, v.slice(3)])
    const hit = db[t].filter((r) => eq.every(([k, v]) => String(r[k]) === v))
    if (m === 'DELETE') { db[t] = db[t].filter((r) => !hit.includes(r)); if (t === 'notes') db.note_bodies = db.note_bodies.filter((b) => !hit.some((n) => n.id === b.note_id)); return send([]) }
    if (m === 'PATCH') { hit.forEach((r) => Object.assign(r, body, { updated_at: stamp() })); return send(one ? hit[0] : hit) }
    const snap = JSON.parse(JSON.stringify(one ? hit[0] ?? null : hit)) // bản chụp lúc hỏi, trả về muộn
    if (api.getDelay) await wait(api.getDelay)
    return send(snap)
  }
  return api
}

export const FOLDER = (fid, name) => ({ id: fid, name, position: 0, created_at: iso, updated_at: iso, synced_at: iso, is_secure: false, secure_salt: null, pbkdf2_iterations: 600000, secure_verifier_enc: null })
export async function open({ lang = 'vi', theme = 'light', local = {}, session = null, online = null, share = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-u40-'))
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
  const errors = []
  let rest = null, auth = null, become = null
  if (online || share) { // `share`: máy thứ hai của cùng người, dùng chung máy chủ với cửa sổ đã mở
    auth = share?.auth ?? makeServer({ mfa: false })
    rest = share?.rest ?? makeRest('11111111-1111-4111-8111-111111111111')
    online?.(rest)
    const users = { a: { auth, rest } }
    /** Từ giờ máy chủ là của người `k` ('a' = người đầu). Người mới: tài khoản <k>@example.com, dữ liệu do `seed` đặt. Trả về máy chủ của người đó. */
    become = (k, seed, { mfa = false } = {}) => {
      if (!users[k]) { const uid = `${k.charCodeAt(0).toString(16)}000000-0000-4000-8000-000000000000`; users[k] = { auth: makeServer({ mfa, uid, email: `${k}@example.com` }), rest: makeRest(uid) }; seed?.(users[k].rest) }
      ;({ auth, rest } = users[k])
      return rest
    }
    await ctx.route(`${HOST}/**`, async (r) => rest.down ? r.abort('internetdisconnected').catch(() => {}) : (rest.hangLogout && r.request().url().includes('/logout') && r.request().method() !== 'OPTIONS') ? wait(60000).then(() => r.abort().catch(() => {})) : (r.request().method() !== 'OPTIONS' && new URL(r.request().url()).pathname.startsWith('/rest/v1/') ? rest.handle(r) : auth.handle(r)))
  }
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  await sw.evaluate((s) => chrome.storage.local.set(s), { bbqone_welcome_seen: true, ui_lang: lang, bbqone_ui_theme: theme, ...local })
  if (session) await sw.evaluate((s) => chrome.storage.session.set(s), session)
  const newPage = async () => {
    const page = await ctx.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()) })
    await page.goto(`chrome-extension://${sw.url().split('/')[2]}/index.html`)
    await page.waitForSelector('.shell__rail-item')
    await wait(900)
    return page
  }
  const page = await newPage()
  if (online || share) await signIn(page)
  await page.locator('.shell__rail-item').nth(1).click()
  await wait(400)
  const store = async (k) => Object.values((await sw.evaluate((x) => chrome.storage.local.get(x), k))[k] ?? {})
  return { ctx, page, sw, rest, auth, become, errors, store, newPage, close: async () => { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}
export const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${n}.png`) }) }
export const add = (p) => p.locator('.note-list__head .ds-icon-action--accent').click()
export const title = (p) => p.locator('.note-editor__title')
export const prose = (p) => p.locator('.note-editor__prose')
export const where = (p) => p.evaluate(() => { const e = document.activeElement; return e?.classList.contains('note-editor__title') ? 'tên' : e?.classList.contains('note-editor__prose') ? 'nội dung' : e?.tagName })
export const list = (p) => p.locator('.note-item__main-body').allInnerTexts()
export const localSeed = { bbqone_local_folders: [{ ...FOLDER(F1, 'Công việc'), __synced: false }, { ...FOLDER(F2, 'Gia đình'), position: 1, __synced: false }] }
export const note = (n, t, c, f = F1) => ({ n: { id: id(n), folder_id: f, title: t, tags: [], created_at: iso, updated_at: iso, synced_at: null, __synced: false }, b: { id: id(n + 500), note_id: id(n), label: '', content: c, position: 0, created_at: iso, updated_at: iso, synced_at: null, __synced: false } })
export const seedNotes = (...ns) => ({ ...localSeed, bbqone_local_notes: ns.map((x) => x.n), bbqone_local_note_bodies: ns.map((x) => x.b) })

export const seed2 = (r) => { r.db.folders.push({ ...FOLDER(F1, 'Công việc'), user_id: 'x' }); for (const x of [note(1, 'Alpha', '<p>alpha</p>'), note(2, 'Bravo', '<p>bravo</p>')]) for (const [t, v] of [['notes', x.n], ['note_bodies', x.b]]) { const { __synced, ...q } = v; r.db[t].push({ ...q, synced_at: iso, user_id: 'x' }) } }
export const signIn = async (page, email = EMAIL, ms = 2500) => {
  await page.locator('.account-menu__signin, .shell__header-right button').last().click()
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').first().fill(PASS)
  await page.keyboard.press('Enter')
  await wait(ms)
}
export const signOut = async (p) => { await p.locator('button:has(> .account__avatar), button.account__avatar').first().click(); await wait(200); await p.locator('.account__item[role=menuitem]').last().click() }
