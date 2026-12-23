// Writer audit — S3 file sao lưu mã hóa, trên Chromium với dist thật.
// Chạy: NODE_PATH=<scratch>/pw/node_modules node s3.mjs <repo đã build (có dist/, node_modules/, src/)>
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import nodeCrypto from 'node:crypto'
import { pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const REPO = path.resolve(process.argv[2])
const DIST = path.join(REPO, 'dist')
const results = []
const ok = (name, pass, detail = '') => {
  results.push(pass)
  console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const b64 = (s) => Buffer.from(s, 'base64')

// ── Giải mã ĐỘC LẬP bằng API gốc của Node (không dùng mã của extension) ──
function nodeDecrypt(text, password) {
  const f = JSON.parse(text)
  const rc = f.enc.recipient
  const kek = nodeCrypto.argon2Sync('argon2id', { message: Buffer.from(password.normalize('NFC'), 'utf8'), nonce: b64(rc.salt), parallelism: 1, tagLength: 32, memory: 65536, passes: 3 })
  const open = (key, iv, ct, aad) => {
    const d = nodeCrypto.createDecipheriv('aes-256-gcm', key, iv)
    d.setAAD(Buffer.from(aad, 'utf8'))
    d.setAuthTag(ct.subarray(ct.length - 16))
    return Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()])
  }
  const pkcs8 = open(kek, b64(rc.iv), b64(rc.ct), 'bbqone-backup-key:1')
  const shared = nodeCrypto.diffieHellman({ privateKey: nodeCrypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' }), publicKey: nodeCrypto.createPublicKey({ key: f.enc.epk, format: 'jwk' }) })
  const cek = Buffer.from(nodeCrypto.hkdfSync('sha256', shared, Buffer.alloc(0), Buffer.from('bbqone-backup:2', 'utf8'), 32))
  return zlib.gunzipSync(open(cek, b64(f.enc.iv), b64(f.ct), 'bbqone-backup:2')).toString('utf8')
}
const tryNodeDecrypt = (text, password) => { try { return nodeDecrypt(text, password) } catch (e) { return `LỖI: ${e.message}` } }

// ── Nạp module của extension trong Node để DỰNG file độc (bom nén, nội dung độc) ──
const rreq = createRequire(path.join(REPO, 'package.json'))
const ts = rreq('typescript')
const argon2 = await import(pathToFileURL(path.join(REPO, 'node_modules', '@noble', 'hashes', 'argon2.js')).href)
const modJs = ts.transpileModule(fs.readFileSync(path.join(REPO, 'src', 'utils', 'backupCrypto.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const C = { exports: {} }
new Function('require', 'module', 'exports', modJs)((s) => (s.includes('argon2') ? argon2 : { BACKUP_APP: 'bbqone', BACKUP_MAX_BYTES: 50 * 1024 * 1024 }), C, C.exports)
const X = C.exports

const PW = 'Sao-lưu Zebra 2026!'
const PW2 = 'Cà-phê Sữa đá 2027 #2'
const SECRET = 'Zebra-7391'
const iso = '2026-11-01T00:00:00.000Z'
const mkNote = (i, title) => ({ id: `00000000-0000-4000-8000-00000000a${String(i).padStart(3, '0')}`, folder_id: null, title, tags: [], created_at: iso, updated_at: iso, synced_at: null, __synced: false })
const mkBody = (i, html) => ({ id: `00000000-0000-4000-8000-00000000b${String(i).padStart(3, '0')}`, note_id: `00000000-0000-4000-8000-00000000a${String(i).padStart(3, '0')}`, label: '', position: 0, created_at: iso, updated_at: iso, synced_at: null, __synced: false, content: html })

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-s3-'))
const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-s3-dl-'))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-s3-files-'))
const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, acceptDownloads: true, downloadsPath: dl, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker')
const id = sw.url().split('/')[2]
await sw.evaluate((seed) => chrome.storage.local.set(seed), {
  ui_lang: 'en', bbqone_welcome_seen: true,
  bbqone_local_notes: [mkNote(1, `Ghi chú bí mật ${SECRET}`), mkNote(2, 'Note two')],
  bbqone_local_note_bodies: [mkBody(1, `<p>nội dung ${SECRET}</p>`), mkBody(2, '<p>two</p>')],
})
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
// Lỗi BackupCryptoBrokenError được ghi console có chủ đích ở bước cấu hình hỏng — không tính.
page.on('console', (m) => { if (m.type() === 'error' && !/BackupCryptoBrokenError/.test(m.text())) errors.push(`console: ${m.text()}`) })
// Bắt nội dung mọi file BBQOne đem tải (Blob đưa cho createObjectURL) + tên file.
await page.addInitScript(() => {
  window.__files = []
  const orig = URL.createObjectURL.bind(URL)
  URL.createObjectURL = (blob) => {
    const rec = { text: null, name: null }
    window.__files.push(rec)
    blob.text().then((t) => { rec.text = t })
    return orig(blob)
  }
  try {
    const real = chrome.downloads.download.bind(chrome.downloads)
    chrome.downloads.download = (opts, ...rest) => { const last = window.__files[window.__files.length - 1]; if (last) last.name = opts.filename; return real(opts, ...rest) }
  } catch { /* không gắn được tên — vẫn có nội dung */ }
})
const files = () => page.evaluate(() => window.__files.map((f) => ({ ...f })))
const lastFile = async () => { await wait(400); const f = await files(); return f[f.length - 1] }
const openSettings = async () => {
  await page.goto(`chrome-extension://${id}/index.html`)
  await page.waitForSelector('.shell__rail-item')
  await wait(1800)
  await page.getByRole('button', { name: /^settings$/i }).first().click()
  await page.getByRole('button', { name: 'Back up now' }).waitFor()
}
const msg = async () => ((await page.locator('.backup__message').count()) ? (await page.locator('.backup__message').innerText()).trim() : '')
const btn = (name) => page.getByRole('button', { name, exact: true })

await openSettings()

// 1. chưa bật: file chữ thường + cảnh báo có nút
await btn('Back up now').click()
const f1 = await lastFile()
const plainFileText = f1.text
ok('Chưa bật mã hóa: "Back up now" ra file format 1 chữ thường; có cảnh báo + nút "Set a password to encrypt…"',
  JSON.parse(f1.text).format === 1 && f1.text.includes(SECRET) && (await btn('Set a password to encrypt…').count()) === 1 && (await page.locator('.backup__warn').count()) >= 1, `tên=${f1.name}`)

// 2. bật mã hóa
await btn('Set a password to encrypt…').click()
await page.waitForSelector('#bbqone-backup-enc-new')
const save = btn('Save')
await page.locator('#bbqone-backup-enc-new').fill('abc')
await page.locator('#bbqone-backup-enc-confirm').fill('abc')
await page.locator('.backup-enc__check input').check()
const weakBlocked = await save.isDisabled()
await page.locator('#bbqone-backup-enc-new').fill('password123')
await page.locator('#bbqone-backup-enc-confirm').fill('password123')
const commonBlocked = await save.isDisabled()
await page.locator('#bbqone-backup-enc-new').fill(PW)
await page.locator('#bbqone-backup-enc-confirm').fill(`${PW}x`)
const mismatchBlocked = await save.isDisabled()
await page.locator('#bbqone-backup-enc-confirm').fill(PW)
await page.locator('.backup-enc__check input').uncheck()
const uncheckedBlocked = await save.isDisabled()
await page.locator('.backup-enc__check input').check()
ok('Bật: mật khẩu ngắn / phổ biến / không khớp / chưa tick "I understand" đều khóa nút Save', weakBlocked && commonBlocked && mismatchBlocked && uncheckedBlocked && !(await save.isDisabled()),
  JSON.stringify({ weakBlocked, commonBlocked, mismatchBlocked, uncheckedBlocked }))
const t0 = Date.now()
await save.click()
await page.waitForFunction(() => /Encryption is on/.test(document.querySelector('.backup__message')?.textContent ?? ''), null, { timeout: 20000 })
const enableMs = Date.now() - t0
const cfg = await page.evaluate(async () => (await chrome.storage.local.get('bbqone_backup_crypto')).bbqone_backup_crypto)
const allStore = await page.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null)]))
ok('Bật xong: kho có bbqone_backup_crypto { v, publicJwk 4 trường, recipient argon2id }; không có khóa bí mật thô (d), không có mật khẩu ở bất kỳ đâu trong chrome.storage; ô mật khẩu đã rời DOM',
  cfg?.v === 1 && Object.keys(cfg.publicJwk).sort().join(',') === 'crv,kty,x,y' && cfg.recipient.kdf === 'argon2id' && cfg.recipient.m === 65536 && !/"d"\s*:/.test(JSON.stringify(cfg)) &&
    !allStore.includes(PW) && !allStore.includes('Zebra 2026') && (await page.locator('#bbqone-backup-enc-new').count()) === 0 && (await page.locator('input[type="password"]').count()) === 0,
  `${enableMs} ms · thông báo: ${(await msg()).slice(0, 80)}`)
ok('Đã bật: cảnh báo chữ thường biến mất, hiện dòng "Backup files are encrypted…" + Change password… / Turn off encryption',
  !(await page.locator('.backup__warn').innerText().catch(() => '')).includes('plain text') && (await page.getByText('Backup files are encrypted with your password.').count()) === 1 &&
    (await btn('Change password…').count()) === 1 && (await btn('Turn off encryption').count()) === 1)

// 3. sao lưu tay → format 2, Node gốc giải được
await btn('Back up now').click()
const f2 = await lastFile()
const encText = f2.text
const inner = tryNodeDecrypt(encText, PW)
ok('Đã bật: "Back up now" ra file format 2, KHÔNG có chữ thường; thông báo có "(encrypted)"; Node gốc (argon2Sync + ECDH + HKDF + AES-GCM + gunzip) giải ra đúng ghi chú',
  JSON.parse(encText).format === 2 && !encText.includes(SECRET) && !encText.includes('Note two') && /\(encrypted\)/.test(await msg()) && inner.includes(SECRET) && JSON.parse(inner).format === 1 &&
    JSON.parse(inner).data.notes.length === 2 && tryNodeDecrypt(encText, 'sai mật khẩu').startsWith('LỖI'),
  `tên=${f2.name} · ${encText.length} ký tự · giải: ${inner.slice(0, 60).replace(/\s+/g, ' ')}`)

// 4. tự sao lưu khi mở: không hỏi gì, ra format 2
await page.evaluate(async () => { const k = 'bbqone_backup_state'; const s = (await chrome.storage.local.get(k))[k] ?? {}; await chrome.storage.local.set({ [k]: { ...s, autoOptIn: true, lastCheckDay: null, lastBackupDigest: null } }) })
await page.goto(`chrome-extension://${id}/index.html`)
await page.waitForSelector('.shell__rail-item')
await wait(4000)
const autoFiles = await files()
const auto = autoFiles[autoFiles.length - 1]
ok('Tự sao lưu khi mở (đã bật mã hóa): ra file bbqone-auto-* format 2 không chữ thường, không hộp hỏi mật khẩu nào',
  !!auto && JSON.parse(auto.text).format === 2 && !auto.text.includes(SECRET) && /bbqone-auto-/.test(auto.name ?? 'bbqone-auto-') && (await page.locator('input[type="password"]').count()) === 0 &&
    tryNodeDecrypt(auto.text, PW).includes(SECRET), `tên=${auto?.name}`)

// 5. khôi phục file mã hóa: sai → đúng mật khẩu; bản before-restore cũng mã hóa
const encPath = path.join(tmp, 'enc.json'); fs.writeFileSync(encPath, encText)
const plainPath = path.join(tmp, 'plain.json'); fs.writeFileSync(plainPath, plainFileText)
await sw.evaluate(async (n) => chrome.storage.local.set({ bbqone_local_notes: [n], bbqone_local_note_bodies: [] }), mkNote(9, 'Chỉ còn ghi chú này'))
await openSettings()
await page.locator('input.backup__file').setInputFiles(encPath)
await page.waitForSelector('#bbqone-backup-ask-password')
const noPreviewYet = (await page.locator('.restore-dialog').count()) === 0
await page.locator('#bbqone-backup-ask-password').fill('mật khẩu sai 999')
await page.locator('#bbqone-backup-ask-password').press('Enter')
await page.waitForFunction(() => /Wrong password/.test(document.body.innerText), null, { timeout: 20000 })
const stillAsking = (await page.locator('#bbqone-backup-ask-password').count()) === 1
await page.locator('#bbqone-backup-ask-password').fill(PW)
await page.locator('#bbqone-backup-ask-password').press('Enter')
await page.waitForSelector('.restore-dialog', { timeout: 20000 })
await wait(600) // hộp hỏi mật khẩu rời DOM sau hiệu ứng đóng
const previewText = (await page.locator('.restore-dialog').innerText()).replace(/\s+/g, ' ')
ok('Khôi phục file mã hóa: hỏi mật khẩu trước (chưa xem trước); sai → "Wrong password", hộp còn mở; đúng → hộp xem trước như file thường, ô mật khẩu rời DOM',
  noPreviewYet && stillAsking && /2 notes|notes: 2|2 note/i.test(previewText) && (await page.locator('#bbqone-backup-ask-password').count()) === 0, JSON.stringify({ noPreviewYet, stillAsking, askGone: (await page.locator('#bbqone-backup-ask-password').count()) === 0 }) + ' ' + previewText.slice(0, 120))
const before = (await files()).length
await page.locator('.restore-dialog button').filter({ hasText: /replace/i }).first().click()
await page.locator('.retro-confirm__confirm-btn').last().click()
await page.waitForSelector('.shell__rail-item')
await wait(3500)
const restored = await sw.evaluate(async () => ((await chrome.storage.local.get('bbqone_local_notes')).bbqone_local_notes ?? []).map((n) => n.title))
const afterFiles = await files()
// trang đã tải lại → __files mới; bản before-restore được tạo TRƯỚC khi tải lại nên đọc từ thư mục tải về
const dlTexts = fs.readdirSync(dl).map((n) => { try { return fs.readFileSync(path.join(dl, n), 'utf8') } catch { return '' } })
const safety = dlTexts.find((t) => { try { return tryNodeDecrypt(t, PW).includes('Chỉ còn ghi chú này') } catch { return false } })
ok('Khôi phục xong: kho có lại 2 ghi chú của file; bản an toàn before-restore tải về là format 2 (giải ra đúng dữ liệu trước khi khôi phục), không file nào trong thư mục tải về chứa "Chỉ còn ghi chú này" dạng chữ thường',
  restored.length === 2 && restored.some((t) => t.includes(SECRET)) && !!safety && !dlTexts.some((t) => t.includes('Chỉ còn ghi chú này')),
  `kho: ${JSON.stringify(restored)} · file tải về: ${dlTexts.length} · trước=${before} sau=${afterFiles.length}`)

// 6. file format 1 cũ vẫn khôi phục được, không hỏi mật khẩu
await openSettings()
await page.locator('input.backup__file').setInputFiles(plainPath)
await page.waitForSelector('.restore-dialog', { timeout: 8000 })
ok('File format 1 (chữ thường, tạo trước khi bật) vẫn mở thẳng hộp xem trước, không hỏi mật khẩu', (await page.locator('#bbqone-backup-ask-password').count()) === 0)
await page.keyboard.press('Escape')
await wait(300)

// 7. file mã hóa ĐỘC
const cfgEvil = await X.createBackupCrypto(PW)
const meta = { exportedAt: iso, appVersion: '2.5.0' }
const feed = async (name, text, password = PW) => {
  const p = path.join(tmp, name); fs.writeFileSync(p, text)
  await openSettings()
  await page.locator('input.backup__file').setInputFiles(p)
  const asked = await page.waitForSelector('#bbqone-backup-ask-password', { timeout: 5000 }).then(() => true, () => false)
  let ms = 0
  if (asked) {
    await page.locator('#bbqone-backup-ask-password').fill(password)
    const t = Date.now()
    await page.locator('#bbqone-backup-ask-password').press('Enter')
    await page.waitForFunction(() => !!document.querySelector('.restore-dialog') || /damaged|not support|too large|Wrong password|failed/i.test(document.querySelector('.backup__message')?.textContent ?? '') || /Wrong password/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {})
    ms = Date.now() - t
  }
  return { asked, ms, message: await msg(), preview: (await page.locator('.restore-dialog').count()) > 0 }
}
const good = JSON.parse(await X.encryptBackupText(plainFileText, cfgEvil, meta))
const hugeKdf = structuredClone(good); hugeKdf.enc.recipient.m = 4194304; hugeKdf.enc.recipient.t = 50
const r7a = await feed('huge-kdf.json', JSON.stringify(hugeKdf))
ok('File độc — tham số Argon2 khổng lồ (4 GiB · 50 lượt): bị từ chối NGAY (< 1,5 s), báo "không hỗ trợ", không treo', r7a.asked && !r7a.preview && /not support/i.test(r7a.message) && r7a.ms < 1500, `${r7a.ms} ms · "${r7a.message}"`)
const bomb = await X.encryptBackupText(JSON.stringify({ app: 'bbqone', format: 1, pad: 'a'.repeat(60 * 1024 * 1024) }), cfgEvil, meta)
const r7b = await feed('bomb.json', bomb)
ok(`File độc — bom nén (${Math.round(bomb.length / 1024)} KB bung ra 60 MB): báo "too large", không xem trước, trang không chết`, r7b.asked && !r7b.preview && /too large/i.test(r7b.message), `${r7b.ms} ms · "${r7b.message}"`)
const tampered = structuredClone(good); tampered.ct = tampered.ct.slice(0, 40) + (tampered.ct[40] === 'A' ? 'B' : 'A') + tampered.ct.slice(41)
const r7c = await feed('tampered.json', JSON.stringify(tampered))
ok('File độc — sửa 1 ký tự bản mã: báo "damaged or was modified", không xem trước', r7c.asked && !r7c.preview && /damaged/i.test(r7c.message), `"${r7c.message}"`)
const evilInner = JSON.stringify({ app: 'bbqone', format: 1, exported_at: iso, app_version: '2.5.0', counts: {}, data: {
  folders: [], notes: [mkNote(7, 'evil <img src=x onerror=alert(1)>')].map(({ __synced, ...n }) => n),
  note_bodies: [mkBody(7, '<p>hi</p><img src="https://evil.example/p.png" onerror="alert(2)"><a href="javascript:alert(3)">x</a><script>alert(4)</script><iframe src="https://evil.example"></iframe>')].map(({ __synced, ...n }) => n),
  calendar_events: [], bookmark_backups: [] } })
const r7d = await feed('evil-inner.json', await X.encryptBackupText(evilInner, cfgEvil, meta))
let stored = '(không tới bước xem trước)'
if (r7d.preview) {
  await page.locator('.restore-dialog button').filter({ hasText: /replace/i }).first().click()
  await page.locator('.retro-confirm__confirm-btn').last().click()
  await page.waitForSelector('.shell__rail-item')
  await wait(3000)
  stored = await sw.evaluate(async () => JSON.stringify((await chrome.storage.local.get('bbqone_local_note_bodies')).bbqone_local_note_bodies ?? []))
}
ok('File mã hóa có nội dung độc bên trong: vẫn đi qua bộ lọc B1 — nội dung lưu vào kho không còn <img> / <a> / <script> / <iframe>', r7d.preview && /hi/.test(stored) && !/<img|<a |<script|<iframe|onerror|javascript:/i.test(stored), stored.slice(0, 200))

// 8. đổi mật khẩu
await openSettings()
await btn('Change password…').click()
await page.waitForSelector('#bbqone-backup-enc-old')
await page.locator('#bbqone-backup-enc-old').fill('mật khẩu cũ sai')
await page.locator('#bbqone-backup-enc-new').fill(PW2)
await page.locator('#bbqone-backup-enc-confirm').fill(PW2)
await btn('Save').click()
await page.waitForFunction(() => /Wrong password/.test(document.querySelector('.backup-enc')?.textContent ?? ''), null, { timeout: 20000 })
const cfgAfterWrong = await page.evaluate(async () => JSON.stringify((await chrome.storage.local.get('bbqone_backup_crypto')).bbqone_backup_crypto))
await page.locator('#bbqone-backup-enc-old').fill(PW)
await btn('Save').click()
await page.waitForFunction(() => /Backup password changed/.test(document.querySelector('.backup__message')?.textContent ?? ''), null, { timeout: 30000 })
const cfgNew = await page.evaluate(async () => (await chrome.storage.local.get('bbqone_backup_crypto')).bbqone_backup_crypto)
await btn('Back up now').click()
const f8 = await lastFile()
ok('Đổi mật khẩu: sai mật khẩu cũ → báo lỗi, cấu hình không đổi; đúng → file mới mở bằng mật khẩu MỚI, không mở bằng mật khẩu cũ; file cũ vẫn mở bằng mật khẩu cũ',
  cfgAfterWrong === JSON.stringify(cfg) && cfgNew.recipient.salt !== cfg.recipient.salt && tryNodeDecrypt(f8.text, PW2).includes('"format"') && tryNodeDecrypt(f8.text, PW).startsWith('LỖI') &&
    tryNodeDecrypt(encText, PW).includes(SECRET),
  `khóa công khai ${cfgNew.publicJwk.x === cfg.publicJwk.x ? 'GIỮ NGUYÊN' : 'đổi'}`)
ok('… và cặp khóa được thay khi đổi mật khẩu (mật khẩu cũ + file cũ không mở được file mới)', cfgNew.publicJwk.x !== cfg.publicJwk.x, cfgNew.publicJwk.x === cfg.publicJwk.x ? 'khóa công khai giữ nguyên → ai có mật khẩu CŨ + một file cũ vẫn giải được file MỚI' : '')

// 9. cấu hình hỏng → không được lặng lẽ ghi chữ thường
await page.evaluate(async () => chrome.storage.local.set({ bbqone_backup_crypto: { v: 1, publicJwk: 'hỏng' } }))
await openSettings()
const nBefore = (await files()).length
await btn('Back up now').click()
await wait(1200)
const fs9 = await files()
const wrote9 = fs9.length > nBefore ? fs9[fs9.length - 1] : null
ok('Cấu hình mã hóa trong kho bị hỏng → KHÔNG ghi file chữ thường (báo lỗi thay vì lặng lẽ bỏ mã hóa)', !wrote9 || JSON.parse(wrote9.text).format === 2, wrote9 ? `đã ghi file format ${JSON.parse(wrote9.text).format} — thông báo: "${await msg()}"` : `thông báo: "${await msg()}"`)
await page.evaluate(async (c) => chrome.storage.local.set({ bbqone_backup_crypto: c }), cfgNew)

// 10. tắt
await openSettings()
await btn('Turn off encryption').click()
await page.locator('.retro-confirm__confirm-btn').last().click()
await page.waitForFunction(() => /Encryption is off/.test(document.querySelector('.backup__message')?.textContent ?? ''), null, { timeout: 8000 })
await btn('Back up now').click()
const f10 = await lastFile()
ok('Tắt mã hóa (hỏi lại một lần) → khóa bbqone_backup_crypto bị xóa, file mới lại là format 1, cảnh báo chữ thường hiện lại',
  JSON.parse(f10.text).format === 1 && (await page.evaluate(async () => !('bbqone_backup_crypto' in (await chrome.storage.local.get(null))))) && (await btn('Set a password to encrypt…').count()) === 1)

// 11. bố cục + lỗi
const overflow = await page.evaluate(() => { const m = document.querySelector('.settings-modal, .settings, [role="dialog"]'); return m ? m.scrollWidth - m.clientWidth : -1 })
ok('Không tràn ngang trong Cài đặt ở 800 × 600; không lỗi JS / console', overflow <= 0 && errors.length === 0, `tràn ${overflow}px · ${errors.slice(0, 3).join(' | ')}`)
const finalStore = await page.evaluate(async () => JSON.stringify([await chrome.storage.local.get(null), await chrome.storage.session.get(null)]))
ok('Sau toàn bộ kịch bản: chrome.storage không chứa mật khẩu sao lưu nào', ![PW, PW2, 'Zebra 2026', 'Sữa đá 2027'].some((s) => finalStore.includes(s)))

await ctx.close()
for (const d of [dir, dl, tmp]) fs.rmSync(d, { recursive: true, force: true })
const failed = results.filter((r) => !r).length
console.log(`\n${results.length - failed} / ${results.length} đạt`)
process.exit(failed ? 1 : 0)
