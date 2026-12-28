// Writer audit — U41: hộp đăng nhập — không nhấp nháy, sai mật khẩu thì xóa ô và bắt nhập lại, mất mạng thì giữ, chữ theo ngôn ngữ.
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/u41.mjs <dist build bằng .env.example> [thư mục lưu ảnh]
import { makeServer, chromium, DIST, HOST, EMAIL, ok, wait, results, fs, os, path } from './sec15-lib.mjs'
const SHOTS = process.argv[3] ? path.resolve(process.argv[3]) : null
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const T = { vi: ['Email hoặc mật khẩu không đúng. Hãy nhập lại mật khẩu.', 'Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.'], en: ['Wrong email or password. Please enter your password again.', 'Cannot reach the server. Check your internet connection and try again.'] }
async function run(lang, theme) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bbq-u41-'))
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chromium', headless: true, viewport: { width: 800, height: 600 }, args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`] })
  try {
    const srv = makeServer({ mfa: false })
    let cut = false
    await ctx.route(`${HOST}/**`, (r) => (cut && r.request().url().includes('/token') ? r.abort('failed') : srv.handle(r)))
    const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
    await sw.evaluate((s) => chrome.storage.local.set(s), { bbqone_welcome_seen: true, ui_lang: lang, bbqone_ui_theme: theme })
    const p = await ctx.newPage()
    await p.goto(`chrome-extension://${sw.url().split('/')[2]}/index.html`)
    await p.waitForSelector('.shell__rail-item'); await wait(900)
    await p.locator('.shell__header-right button').last().click()
    await p.waitForSelector('#lm-password'); await wait(400)
    const still = await p.evaluate(() => { const h = document.querySelector('#lm-title'); return { text: h.innerText.trim(), after: [h, ...h.querySelectorAll('*')].map((e) => getComputedStyle(e, '::after').content).filter((c) => c !== 'none' && c !== 'normal'), anim: document.querySelector('.lm-panel').getAnimations({ subtree: true }).length } })
    ok(`[${lang} ${theme}] tiêu đề "BBQOne" đứng yên, không con trỏ giả`, still.text === 'BBQOne' && still.after.length === 0 && still.anim === 0, JSON.stringify(still))
    const pw = p.locator('#lm-password'), err = p.locator('.lm-error')
    const focus = () => p.evaluate(() => document.activeElement?.id)
    await p.locator('#lm-email').fill(EMAIL); await pw.fill('SaiMatKhau-1'); await p.keyboard.press('Enter'); await err.waitFor(); await wait(200)
    const a = { err: await err.innerText(), pw: await pw.inputValue(), email: await p.locator('#lm-email').inputValue(), focus: await focus(), ghost: await pw.getAttribute('placeholder') }
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `dang-nhap-sai-${lang}-${theme}.png`) })
    ok(`[${lang} ${theme}] sai mật khẩu → ô mật khẩu trống thật (không chấm mờ giả như còn mật khẩu), con trỏ sẵn ở đó, email giữ nguyên, báo đúng ngôn ngữ`, a.err === T[lang][0] && a.pw === '' && !a.ghost && a.email === EMAIL && a.focus === 'lm-password', JSON.stringify(a))
    await p.keyboard.type('x'); await wait(150)
    ok(`[${lang} ${theme}] bắt đầu gõ lại → lời báo biến mất`, (await err.count()) === 0)
    cut = true
    await pw.fill('OldPass-2026x'); await p.keyboard.press('Enter'); await err.waitFor(); await wait(200)
    const b = { err: await err.innerText(), kept: (await pw.inputValue()) === 'OldPass-2026x' }
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `mat-mang-${lang}-${theme}.png`) })
    ok(`[${lang} ${theme}] mất mạng → giữ mật khẩu, báo dễ hiểu (không nhắc .env / npm)`, b.err === T[lang][1] && b.kept, JSON.stringify(b))
    cut = false
    await pw.press('Enter'); await p.locator('.lm-panel').waitFor({ state: 'detached', timeout: 8000 })
    ok(`[${lang} ${theme}] có mạng lại, Enter → đăng nhập được, hộp đóng`, (await p.locator('.lm-panel').count()) === 0)
  } finally { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }) }
}
await Promise.all([run('vi', 'light'), run('en', 'light'), run('vi', 'dark')].map((x) => x.catch((e) => ok(`dừng giữa chừng: ${e.message.split('\n')[0]}`, false))))
console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`)
process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) // chạy 0 ca (bộ lọc sai) không phải là đạt
