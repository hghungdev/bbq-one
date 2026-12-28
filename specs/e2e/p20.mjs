// P20: 11 lỗi của mục Mật khẩu & mã hóa (specs/UX-REVIEW-2026-12-27.md, mục 2), mỗi lỗi một lần tái hiện; gồm clipboard sau 60 giây khi popup ĐÃ ĐÓNG.
// Chạy (≈ 80 giây): NODE_PATH=<scratch>/pw/node_modules node specs/e2e/p20.mjs <dist> [thư mục lưu ảnh]
// Chromium headless dùng clipboard riêng trong tiến trình — không đụng clipboard thật của máy.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require(path.join(process.env.NODE_PATH, 'playwright'))
const DIST = path.resolve(process.argv[2])
const SHOTS = process.argv[3] ? path.resolve(process.argv[3]) : null
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const results = []
const ok = (name, pass, detail = '') => { results.push(!!pass); console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`) }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const PW = 'mat-khau-thu-1'
const TEXT = 'nội dung thử\ndòng hai 🔐'

async function open({ lang = 'vi', theme = 'light', debugPort = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-p20-'))
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, ...(debugPort ? ['--remote-debugging-port=0'] : [])] })
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  await sw.evaluate((s) => chrome.storage.local.set(s), { bbqone_welcome_seen: true, ui_lang: lang, bbqone_ui_theme: theme })
  const errors = []
  const url = `chrome-extension://${sw.url().split('/')[2]}/index.html`
  const enter = async (page) => {
    page.on('pageerror', (e) => errors.push(e.message))
    await page.waitForSelector('.shell__rail-item')
    await wait(700)
    await page.locator('.shell__rail-item').nth(3).click()
    await page.waitForSelector('#randpw-output')
    await wait(150)
    return page
  }
  const newPage = async () => { const page = await ctx.newPage(); await page.goto(url); return enter(page) }
  /** Popup THẬT của nút tiện ích. Playwright không thấy nó như một trang → nói thẳng với Chromium qua cổng gỡ lỗi (cần `debugPort`). */
  const popup = async () => {
    await sw.evaluate(() => chrome.action.openPopup())
    await wait(900)
    const port = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]
    const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page' && t.url.startsWith('chrome-extension://'))
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('không nối được popup')) })
    const waiting = new Map()
    let n = 0
    ws.onmessage = (m) => { const { id, result } = JSON.parse(m.data); waiting.get(id)?.(result) }
    const send = (method, params) => new Promise((res) => { waiting.set(++n, res); ws.send(JSON.stringify({ id: n, method, params })) })
    const js = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value
    const ctrlC = () => send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers: 2, key: 'c', code: 'KeyC', windowsVirtualKeyCode: 67, commands: ['copy'] })
    const contexts = () => sw.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ['POPUP'] })).length)
    return { js, ctrlC, contexts }
  }
  const alarm = () => sw.evaluate(async () => { const a = await chrome.alarms.get('bbqone-clipboard-clear'); return a ? Math.round((a.scheduledTime - Date.now()) / 1000) : null })
  const noAlarm = () => sw.evaluate(() => chrome.alarms.clear('bbqone-clipboard-clear'))
  return { ctx, sw, newPage, popup, alarm, noAlarm, errors, close: async () => { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }) } }
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }) }
const mode = async (p, m) => { await p.click(`#aes-tab-${m}`); await wait(120) }
const settled = (p) => p.waitForFunction(() => !document.querySelector('.aes__progress') && (document.querySelector('#aes-output').value !== '' || document.querySelector('.aes__error')), null, { timeout: 20000 }).then(() => wait(80))
const error = (p) => p.evaluate(() => document.querySelector('.aes__error')?.innerText ?? '')
const out = (p) => p.inputValue('#aes-output')
const eye = (p, box) => p.locator(`${box} .ds-icon-action`).first().click()
/** Dán clipboard vào ô Văn bản cần mã hóa rồi đọc lại. */
const pasted = async (p) => { await mode(p, 'encrypt'); await p.fill('#aes-input', ''); await p.click('#aes-input'); await p.keyboard.press('Control+v'); await wait(150); const v = await p.inputValue('#aes-input'); await p.fill('#aes-input', ''); return v }
const encrypt = async (p, text = TEXT) => { await mode(p, 'encrypt'); await p.fill('#aes-input', text); await p.fill('#aes-password', PW); await p.click('.aes__actions button'); await settled(p); return out(p) }
const select = (p, id, a, b) => p.evaluate(([i, x, y]) => { const e = document.querySelector(i); e.focus(); e.setSelectionRange(x, y ?? e.value.length) }, [id, a, b])

/** Sau 60 giây, popup đã đóng: mở trang mới, dán thử. */
async function afterMinute(s, page, name, copiedText, alarm, since) {
  await page.close()
  await wait(Math.max(0, 45_000 - (Date.now() - since)))
  const q = await s.newPage()
  const before = await pasted(q)
  await wait(Math.max(0, 64_000 - (Date.now() - since)))
  const after = await pasted(q)
  ok(`P1 ${name}: hẹn xóa ngay; popup đóng → 45 giây còn nguyên, quá 60 giây clipboard chỉ còn dấu cách`, alarm !== null && alarm > 50 && alarm <= 60 && before === copiedText && after === ' ',
    JSON.stringify({ hẹn: alarm, '45 giây': before === copiedText, '64 giây': after === copiedText ? 'CÒN NGUYÊN' : after }))
}

const clipboardJobs = {
  async popup() {
    const s = await open({ debugPort: true })
    try {
      const pop = await s.popup()
      const opened = await pop.contexts()
      const part = await pop.js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        document.querySelectorAll('.shell__rail-item')[3].click(); await wait(400)
        document.querySelector('.randpw .ds-icon-action').click(); await wait(150)
        const o = document.querySelector('#randpw-output'); o.focus(); o.setSelectionRange(1, 9)
        return o.value.slice(1, 9)
      })()`)
      await pop.ctrlC()
      const since = Date.now()
      void pop.js('window.close()') // đóng ngay sau Ctrl+C, như khi bấm sang trang web để dán
      await wait(400)
      const closed = await pop.contexts()
      const alarm = await s.alarm()
      const q = await s.newPage()
      const before = await pasted(q)
      await wait(Math.max(0, 64_000 - (Date.now() - since)))
      const after = await pasted(q)
      ok('P1 POPUP THẬT: bôi đen một phần + Ctrl+C rồi đóng popup ngay → vẫn được hẹn, quá 60 giây clipboard chỉ còn dấu cách',
        opened === 1 && closed === 0 && alarm !== null && part.length === 8 && before === part && after === ' ', JSON.stringify({ opened, closed, hẹn: alarm, 'đã chép': before === part, '64 giây': after === part ? 'CÒN NGUYÊN' : after }))
    } finally { await s.close() }
  },
  async random() {
    const s = await open()
    try {
      const p = await s.newPage()
      // đang ẩn: Ctrl+C không chép được gì nên cũng không được hẹn (kẻo xóa oan thứ người dùng đang giữ)
      await select(p, '#randpw-output', 0)
      await p.keyboard.press('Control+c')
      await wait(200)
      const hidden = await s.alarm()
      await eye(p, '.randpw')
      const part = (await p.inputValue('#randpw-output')).slice(2, 11)
      await select(p, '#randpw-output', 2, 11)
      await p.keyboard.press('Control+c')
      const since = Date.now()
      await wait(250)
      const alarm = await s.alarm()
      const said = await p.locator('.randpw__clears').innerText()
      await shot(p, 'tu-chep-mot-phan')
      ok('P1 mật khẩu đang ẩn + Ctrl+C: không hẹn xóa; tự chép thì có dòng báo như nút Sao chép', hidden === null && /60/.test(said), JSON.stringify({ hidden, said }))
      await afterMinute(s, p, 'mật khẩu ngẫu nhiên, bôi đen MỘT PHẦN + Ctrl+C', part, alarm, since)
      ok('[clipboard 1] không lỗi trang', s.errors.length === 0, s.errors.join(' | '))
    } finally { await s.close() }
  },
  async decrypted() {
    const s = await open()
    try {
      const p = await s.newPage()
      const cipher = await encrypt(p)
      await select(p, '#aes-output', 0)
      await p.keyboard.press('Control+c')
      await select(p, '#aes-input', 0)
      await p.keyboard.press('Control+c')
      await wait(200)
      ok('P1 chuỗi ĐÃ mã hóa và văn bản đang soạn: tự chép không bị hẹn xóa', (await s.alarm()) === null, `hẹn ${await s.alarm()}`)
      await mode(p, 'decrypt')
      await p.fill('#aes-input', cipher)
      await p.click('.aes__actions button')
      await settled(p)
      // menu chuột phải › Sao chép và execCommand cùng đi qua lệnh Copy của trình duyệt
      await select(p, '#aes-output', 0)
      await p.evaluate(() => document.execCommand('copy'))
      const since = Date.now()
      await wait(250)
      const alarm = await s.alarm()
      await afterMinute(s, p, 'văn bản đã giải mã, lệnh Sao chép (menu chuột phải)', TEXT, alarm, since)
      ok('[clipboard 2] không lỗi trang', s.errors.length === 0, s.errors.join(' | '))
    } finally { await s.close() }
  },
  async master() {
    const s = await open()
    try {
      const p = await s.newPage()
      const probe = async (name, act) => { await s.noAlarm(); await act(); await wait(200); return [name, await s.alarm()] }
      await mode(p, 'encrypt')
      await p.fill('#aes-password', PW)
      await eye(p, '.aes__password')
      const got = [await probe('mật khẩu mã hóa, Ctrl+C', async () => { await select(p, '#aes-password', 0); await p.keyboard.press('Control+c') })]
      await mode(p, 'site')
      await p.fill('#sitepw-master', PW)
      await p.keyboard.press('Enter')
      await p.waitForFunction(() => document.querySelector('#sitepw-output').value !== '', null, { timeout: 20000 })
      await eye(p, '.sitepw__box--output')
      got.push(await probe('mật khẩu đã tạo, Ctrl+C', async () => { await select(p, '#sitepw-output', 0); await p.keyboard.press('Control+c') }))
      await eye(p, '.sitepw__fields')
      got.push(await probe('mật khẩu gốc, Ctrl+C', async () => { await select(p, '#sitepw-master', 0); await p.keyboard.press('Control+c') }))
      const label = await p.locator('.sitepw__box--output .ds-text-action').innerText()
      ok('P1 mọi ô bí mật còn lại đều hẹn xóa; chép mật khẩu gốc không làm nút của kết quả ghi "Đã chép"', got.every(([, a]) => a !== null && a > 50) && label.trim() === 'Sao chép', JSON.stringify({ got, label }))
      await s.noAlarm()
      await select(p, '#sitepw-master', 0)
      await p.keyboard.press('Control+x')
      const since = Date.now()
      await wait(250)
      await afterMinute(s, p, 'mật khẩu gốc, Ctrl+X (cắt)', PW, await s.alarm(), since)
      ok('[clipboard 3] không lỗi trang', s.errors.length === 0, s.errors.join(' | '))
    } finally { await s.close() }
  },
}

async function password(lang) {
  const s = await open({ lang })
  try {
    const p = await s.newPage()
    const type = () => p.getAttribute('#aes-password', 'type')
    const L = `[${lang}]`
    // P2
    await mode(p, 'encrypt')
    const dice = p.locator('.aes__password .ds-icon-action').nth(1)
    await dice.click()
    const made = { type: await type(), v: await p.inputValue('#aes-password') }
    await shot(p, `xuc-xac-${lang}`)
    await p.click('#aes-password')
    await p.keyboard.press('End')
    await p.keyboard.type('abc123')
    const tail = { type: await type(), v: await p.inputValue('#aes-password') }
    await dice.click()
    await p.click('#aes-password')
    await p.keyboard.press('Control+a')
    await p.keyboard.type(PW)
    const own = { type: await type(), v: await p.inputValue('#aes-password') }
    ok(`P2 ${L} xúc xắc hiện mật khẩu vừa tạo; tự gõ thì ẩn lại, không mất / đảo chữ`, made.type === 'text' && made.v.length === 20 && tail.type === 'password' && tail.v === `${made.v}abc123` && own.type === 'password' && own.v === PW, JSON.stringify({ made: made.type, tail: tail.type, order: tail.v === `${made.v}abc123`, own }))
    await dice.click()
    await mode(p, 'decrypt')
    const swapped = await type()
    await eye(p, '.aes__password')
    await p.click('#aes-password')
    await p.keyboard.type('x')
    ok(`P2 ${L} đổi sang Giải mã → ẩn lại; tự bấm 👁 rồi gõ thì vẫn hiện`, swapped === 'password' && (await type()) === 'text', `${swapped} → ${await type()}`)

    // P4
    await mode(p, 'encrypt')
    await p.fill('#aes-input', TEXT)
    await p.fill('#aes-password', PW)
    await p.keyboard.press('Enter')
    await p.keyboard.press('Enter')
    await p.keyboard.press('Enter')
    await settled(p).catch(() => {})
    const cipher = await out(p)
    await wait(1800)
    ok(`P4 ${L} Enter ở ô mật khẩu → mã hóa; bấm dồn ba lần chỉ chạy một lần`, cipher.startsWith('bbqaes:1:') && (await out(p)) === cipher, `${cipher.slice(0, 16) || 'KHÔNG CHẠY'} · đổi sau đó: ${(await out(p)) !== cipher}`)
    await p.click('#aes-input')
    await p.keyboard.press('Control+End')
    await p.keyboard.press('Enter')
    ok(`P4 ${L} Enter ở ô văn bản vẫn xuống dòng`, (await p.inputValue('#aes-input')) === `${TEXT}\n` && (await out(p)) === '')
    const payload = cipher.startsWith('bbqaes:1:') ? cipher : await encrypt(p)

    // P3
    await mode(p, 'decrypt')
    await p.fill('#aes-input', payload)
    await p.fill('#aes-password', 'sai-mat-khau-1')
    await p.click('.aes__actions button')
    await settled(p)
    const wrong = await error(p)
    await shot(p, `sai-mat-khau-${lang}`)
    await p.keyboard.type(PW)
    const retyped = await p.inputValue('#aes-password')
    await p.keyboard.press('Control+Enter')
    await settled(p)
    ok(`P3 ${L} sai mật khẩu → gõ lại đúng là giải được ngay (không nối vào mật khẩu cũ)`, wrong !== '' && retyped === PW && (await out(p)) === TEXT, JSON.stringify({ retyped, out: await out(p), err: await error(p) }))

    // P5
    await p.fill('#aes-input', '')
    await p.click('.aes__actions button')
    await settled(p)
    const blank = await error(p)
    await shot(p, `giai-ma-trong-${lang}`)
    ok(`P5 ${L} Giải mã khi chưa dán gì → nhắc dán chuỗi`, blank === { vi: 'Hãy dán chuỗi đã mã hóa.', en: 'Paste the encrypted text.' }[lang], blank)

    // P6
    const lines = payload.match(/.{1,40}/g)
    const bad = []
    for (const [name, v] of Object.entries({ 'ngoặc kép': `“${payload}”`, 'dấu chấm cuối': `${payload}.`, '"> " nhiều dòng': lines.map((l) => `> ${l}`).join('\n'), 'tất cả': `>\n> "${lines.join('\n> ')}".\n` })) {
      await p.fill('#aes-input', v)
      await p.click('.aes__actions button')
      await settled(p)
      if ((await out(p)) !== TEXT) bad.push(`${name}: ${await error(p)}`)
      if (name === 'tất cả') await shot(p, `dan-kem-trich-dan-${lang}`)
    }
    ok(`P6 ${L} dán kèm dấu ngoặc / "> " / dấu chấm / xuống dòng → giải được`, bad.length === 0, bad.join(' | '))
    await p.fill('#aes-input', `${payload}\n\n${payload}`)
    await p.click('.aes__actions button')
    await settled(p)
    const many = await error(p)
    await shot(p, `nhieu-chuoi-${lang}`)
    ok(`P6 ${L} hai chuỗi → nói có nhiều chuỗi, không đoán`, many === { vi: 'Có nhiều hơn một chuỗi mã hóa. Chỉ để lại một chuỗi.', en: 'More than one encrypted text here. Keep only one.' }[lang], many)

    // P8 (giả lập trình duyệt chặn ghi clipboard)
    await mode(p, 'random')
    await p.evaluate(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('blocked'))
      const send = chrome.runtime.sendMessage.bind(chrome.runtime)
      chrome.runtime.sendMessage = (m, ...r) => (m?.type === 'copy-to-os-clipboard' ? Promise.resolve({ ok: false }) : send(m, ...r))
    })
    await p.click('#randpw-copy')
    await wait(200)
    const hidden = await p.locator('#randpw-status').innerText()
    await shot(p, `khong-chep-duoc-${lang}`)
    await eye(p, '.randpw')
    const shown = await p.locator('#randpw-status').innerText()
    ok(`P8 ${L} không chép được: đang ẩn → bảo hiện mật khẩu trước; đang hiện → bảo Ctrl+C`, { vi: /hiện mật khẩu/i, en: /show the password/i }[lang].test(hidden) && /Ctrl\+C/.test(hidden) && /Ctrl\+C/.test(shown) && shown !== hidden, `${hidden} → ${shown}`)
    ok(`${L} không lỗi trang`, s.errors.length === 0, s.errors.join(' | '))
  } finally { await s.close() }
}

/** Tương phản chữ / nền của một phần tử. */
const contrast = (sel) => {
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const a = m[1].split(/[ ,/]+/).map(Number); return [a[0], a[1], a[2], a[3] ?? 1] } const s = /color\(srgb ([^)]+)\)/.exec(c); const a = s[1].split(/[ /]+/).map(Number); return [a[0] * 255, a[1] * 255, a[2] * 255, a[3] ?? 1] }
  const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3])).concat(1)
  const el = document.querySelector(sel), st = []
  for (let e = el; e; e = e.parentElement) st.push(parse(getComputedStyle(e).backgroundColor))
  const bg = st.reverse().reduce((a, c) => over(c, a), [255, 255, 255, 1])
  const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const [a, b] = [lum(over(parse(getComputedStyle(el).color), bg)), lum(bg)].sort((x, y) => y - x)
  return +((a + 0.05) / (b + 0.05)).toFixed(2)
}

async function look(lang, theme) {
  const s = await open({ lang, theme })
  const L = `[${lang} ${theme}]`
  try {
    const p = await s.newPage()
    // P10: chuột còn nằm trên icon ổ khóa từ lúc bấm mở mục
    const tip = () => p.evaluate(() => +getComputedStyle(document.querySelectorAll('.shell__rail-tip')[3]).opacity)
    await wait(500)
    await shot(p, `ngau-nhien-${lang}-${theme}`)
    const rest = await tip()
    await p.mouse.move(400, 520)
    await wait(300)
    const away = await tip()
    const box = await p.locator('.shell__rail-item').nth(3).boundingBox()
    await p.mouse.move(box.x + 12, box.y + 12, { steps: 4 })
    await wait(500)
    const again = await tip()
    await p.mouse.move(400, 520)
    await wait(300)
    await p.locator('.shell__rail-item').nth(3).focus()
    await p.keyboard.press('ArrowUp')
    await p.keyboard.press('ArrowDown')
    await wait(500)
    const keyboard = await tip()
    ok(`P10 ${L} bấm xong tooltip không che nội dung; rê vào lại / đi bằng bàn phím thì vẫn hiện`, rest === 0 && away === 0 && again === 1 && keyboard === 1, JSON.stringify({ rest, away, again, keyboard }))

    // P9
    const ratios = {}
    for (const m of ['random', 'site', 'encrypt', 'decrypt']) { await mode(p, m); await p.mouse.move(400, 520); await wait(250); ratios[m] = await p.evaluate(contrast, '.aes__mode--on') }
    ok(`P9 ${L} nhãn chế độ đang chọn: tương phản ≥ 4,5`, Object.values(ratios).every((r) => r >= 4.5), JSON.stringify(ratios))

    // P11 + P7
    await mode(p, 'site')
    const banner = await p.locator('#sitepw-no-site').count()
    await shot(p, `mat-khau-goc-${lang}-${theme}`)
    await p.click('#sitepw-add-site')
    await wait(200)
    const top = () => p.evaluate(() => document.querySelector('#sitepw-run').getBoundingClientRect().top)
    const tops = [await top()]
    const warned = await p.evaluate(() => document.querySelector('#sitepw-advanced-panel').innerText + (document.querySelector('#sitepw-no-site')?.innerText ?? ''))
    await shot(p, `ten-trang-trong-${lang}-${theme}`)
    for (const c of 'https://www.trang-thu.example/x') { await p.keyboard.type(c); tops.push(await top()) }
    await p.keyboard.press('Control+a')
    await p.keyboard.press('Delete')
    tops.push(await top())
    await p.fill('#sitepw-master', 'abc')
    tops.push(await top())
    ok(`P11 ${L} gõ / xóa tên trang, mật khẩu gốc yếu: nút "Tạo mật khẩu" đứng yên; chưa có tên trang vẫn được nhắc, khối đóng hay mở`, new Set(tops).size === 1 && banner === 1 && /mọi nơi|everywhere/.test(warned), JSON.stringify({ tops: [...new Set(tops)], banner }))
    await p.fill('#sitepw-master', PW)
    await p.fill('#sitepw-site', 'trang-thu.example')
    await p.fill('#sitepw-account', 'Ten-Thu')
    await p.keyboard.press('Enter')
    await p.waitForFunction(() => document.querySelector('#sitepw-output').value !== '', null, { timeout: 20000 })
    await wait(100)
    const line = (await p.locator('#sitepw-summary').innerText()).split('\n')[0]
    await shot(p, `tom-tat-${lang}-${theme}`)
    const over = await p.evaluate(() => { const e = document.querySelector('.aes'); return [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth] })
    ok(`P7 ${L} dòng tóm tắt có tên tài khoản; không cuộn`, line.startsWith('trang-thu.example · ten-thu · 20 ') && over.every((x) => x <= 0), `${line} · ${over}`)
    ok(`${L} không lỗi trang`, s.errors.length === 0, s.errors.join(' | '))
  } finally { await s.close() }
}

// Các ca clipboard mất hơn một phút nhưng gần như chỉ chờ → chạy cùng lúc với phần còn lại.
const guard = (name, job) => job().catch((e) => ok(`${name}: dừng giữa chừng: ${e.message.split('\n')[0]}`, false))
const jobs = [['mật khẩu vi', () => password('vi')], ['mật khẩu en', () => password('en')], ...['vi', 'en'].flatMap((l) => ['light', 'dark'].map((t) => [`giao diện ${l} ${t}`, () => look(l, t)]))]
const run = async () => { while (jobs.length) await guard(...jobs.shift()) }
await Promise.all([...Object.entries(clipboardJobs).map(([k, f]) => guard(`clipboard ${k}`, f)), run(), run()])
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
