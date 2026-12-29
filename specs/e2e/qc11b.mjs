// Writer audit — QC11: đang gõ thì phiên hết hoặc thư mục mất, danh sách tới muộn, hộp đang mở khi đổi người, đóng cửa sổ đang hỏi, thanh địa chỉ (specs/QC11-drafts-on-disk.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc11b.mjs <dist build bằng .env.example> [thư mục lưu ảnh] [chỉ chạy nhóm, vd TYPING,W2]
import { FOLDER, add, addEvent, all, as251, disk, done, escape, expire, go, id, inputs, isOut, kept, looks, note, ok, out, scenario, screen, settings, signIn, signOut, wait } from './qc10-lib.mjs'

const W2 = {
  'hộp xung đột': async (q) => { await q.locator('.conflict-backups-dialog').waitFor({ timeout: 12000 }) },
  'form sửa sự kiện': async (q) => { await go(q, 0); await q.locator('.cal-cell--today').first().click(); const r = q.locator('.cal-modal__row').filter({ hasText: 'RIÊNG-A lịch' }).first(); await r.hover(); await r.locator('.cal-modal__row-act').first().click(); await wait(400) },
  'ô tìm trong Lịch': async (q) => { await go(q, 0); await q.keyboard.press('Control+f'); await wait(400); await q.keyboard.type('RIÊNG-A lịch'); await wait(900) },
  'mật khẩu gõ dở trong Cài đặt': async (q) => { const box = await settings(q); await box.getByText('Tài khoản — mật khẩu').first().click(); await wait(300); await q.locator('#set-acct-pw-current').fill('RIÊNG-A mk'); await wait(200) },
  'tab Mật khẩu': async (q) => { await go(q, 3); await wait(500); await q.locator('.shell__col--full [role=tab]').last().click(); await wait(300); await q.locator('#aes-input').fill('RIÊNG-A mk'); await wait(200) },
}

for (const [what, show] of Object.entries(W2)) await scenario('W2', what, async (s) => {
  const p = s.page; await go(p, 0); await addEvent(p, 'RIÊNG-A lịch'); await wait(1500); if (what === 'hộp xung đột') await s.sw.evaluate(() => chrome.storage.local.set({ bbqone_conflict_backups: [{ id: 'k', kind: 'note', row: { id: '00000000-0000-4000-8000-000000000001', title: 'RIÊNG-A cất' }, at: '2026-12-24T03:00:00.000Z', lost: 'mine', owner: '11111111-1111-4111-8111-111111111111' }] }))
  const q = await s.newPage(); await wait(1500); await show(q); const before = /RIÊNG-A/.test(await inputs(q)); await p.bringToFront(); await escape(p); await out(p); await wait(5000); const gone = await inputs(q), b = s.become('b', () => {}); await signIn(p, 'b@example.com', 7000); const later = await inputs(q)
  ok(`W2 ${what} đang mở ở cửa sổ kia, A đăng xuất ở cửa sổ này: chữ của A không ở lại, cả sau khi B vào`, before && !/RIÊNG-A/.test(gone + later), JSON.stringify([before, gone.match(/.{0,20}RIÊNG-A.{0,12}/)?.[0], later.match(/.{0,20}RIÊNG-A.{0,12}/)?.[0]])); await q.bringToFront(); await escape(q); await go(q, 0); await addEvent(q, 'B viết'); await wait(1500); ok(`W2 ${what}: cửa sổ đó vẫn dùng được cho B`, /B viết/.test(all(b)) && !/RIÊNG-A/.test(all(b)))
})

await scenario('ASK', 'đóng cửa sổ đang hỏi', async (s) => {
  const w2 = s.page, p = await s.newPage(); await go(w2); await w2.locator('.folder-item').first().click(); await wait(300); s.rest.delay = 60000; await add(w2); await wait(300); await w2.keyboard.type('Đang dở'); await wait(1200); await p.bringToFront(); await signOut(p); const asked = await p.getByText(/^Vẫn đăng xuất$/).waitFor({ timeout: 25000 }).then(() => true, () => false); ok('ASK còn chữ chưa lưu: hỏi trước khi đăng xuất', asked)
  await p.close(); s.rest.delay = 0; await w2.bringToFront(); await addEvent(w2, 'Làm tiếp'); await wait(1500); await w2.close(); const q = await s.newPage(); await wait(2500); ok('ASK đóng cửa sổ đang hỏi, làm tiếp ở cửa sổ kia, mở lại app: vẫn đăng nhập', !(await isOut(q)) && /Làm tiếp/.test(await looks(q)))
})

await scenario('BAR', 'gợi ý thanh địa chỉ', async (s) => {
  /** Gọi đúng trình nghe `bbq …` trong service worker, như Chrome gọi khi người dùng gõ. */
  const ask = (q) => s.sw.evaluate((text) => new Promise((res) => { const t = setTimeout(() => res('không gọi được'), 3000); chrome.omnibox.onInputChanged.dispatch(text, (list) => { clearTimeout(t); res(JSON.stringify(list)) }) }), q)
  let first; try { first = await ask('Alpha') } catch (e) { first = `không gọi được: ${e.message.split('\n')[0]}` }
  ok('BAR đang đăng nhập: có gợi ý', /Alpha/.test(first), first); await s.page.close(); await s.sw.evaluate(() => chrome.storage.session.clear()); ok('BAR tắt Chrome (hết phiên), chưa mở lại app: không gợi ý chữ của người đã hết phiên', !/Alpha/.test(await ask('Alpha')), await ask('Alpha'))
  await as251(s, true); ok('BAR vừa nâng cấp, chưa mở app: không gợi ý phần cũ chưa rõ của ai', !/CŨ-/.test(await ask('CŨ')) && !/CŨ-/.test(await disk(s)) && /CŨ-tên/.test(await kept(s, 'bbqone_old_rows')), await ask('CŨ'))
  const p = await s.newPage(); await signIn(p, undefined, 5000); ok('BAR đăng nhập lại: có gợi ý trở lại', /Alpha/.test(await ask('Alpha')))
})

const box = (p) => p.locator('.conflict-backups-dialog'), later = () => new Date(Date.now() + 60_000).toISOString()

/** Đang gõ vào ghi chú cũ, chưa lưu được, thì phiên hết (hoặc phải nhập mã) — cùng cửa sổ đó, người đó vào lại. */
for (const how of ['hai bước bật ở máy khác', 'phiên hết hạn', 'phiên hết hạn lúc lượt lưu đang treo']) await scenario('TYPING', how, async (s) => {
  const p = s.page, a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); await p.getByText('Alpha').first().click(); await wait(500); await p.locator('.note-editor__prose').click(); await p.keyboard.press('End'); await p.keyboard.type(' GÕ-trước'); for (let i = 0; i < 40 && !/GÕ-trước/.test(all(a)); i++) await wait(200)
  const hung = /treo/.test(how), over = /^phiên/.test(how); if (hung) a.updateDelay = 60000; else if (over) a.refuse = (m) => (m === 'GET' ? null : { status: 500 }); else { s.auth.mfa = true; a.hide = () => ![...s.auth.sessions.values()].some((x) => x.aal === 'aal2') }
  await p.keyboard.type(' GÕ-sau'); await wait(hung ? 2600 : 3500); if (over) { await expire(s); for (let i = 0; i < 200 && !(await isOut(p)); i++) await wait(100) } else await p.locator('#mfa-code').waitFor({ timeout: 25000 }).catch(() => {})
  await wait(hung ? 16000 : 12000); a.refuse = null; a.updateDelay = 0; ok(`TYPING ${how}: chờ người đó vào lại thì chữ không ở trên màn hình`, !/GÕ-/.test(await screen(p))); if (over) await signIn(p, undefined, 3000); else { await p.locator('#mfa-code').fill('123456'); await p.keyboard.press('Enter') }
  let got = ''; for (let i = 0; i < 40; i++) { await wait(500); got = all(a); if (/GÕ-sau/.test(got)) break } await wait(800); ok(`TYPING ${how}: vào lại thì đủ chữ, một bản, không vào hộp xung đột`, /GÕ-trước/.test(got) && got.split('GÕ-sau').length === 2 && /GÕ-sau/.test(await looks(p)) && (await box(p).count()) === 0, JSON.stringify([/GÕ-trước/.test(got), got.split('GÕ-sau').length - 1, await kept(s, 'bbqone_held_drafts')]).slice(0, 400))
})

/** Đang gõ liền tay mà thư mục của ghi chú bị xóa ở máy khác: app tự mở ghi chú khác, chữ gõ tiếp không được rơi vào đó. */
for (const where of ['nội dung', 'tên', 'ghi chú mới đang tạo']) await scenario('STRAY', where, async (s) => {
  const p = s.page, a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); const making = where === 'ghi chú mới đang tạo'; if (making) a.delay = 60000; else { a.down = true; await s.ctx.setOffline(true); await wait(400) } await add(p); await wait(300); await p.keyboard.type('STRAY-tên'); await p.keyboard.press('Enter'); await p.keyboard.type('STRAY-thân '); await wait(making ? 1200 : 3000); if (making) { a.down = true; await s.ctx.setOffline(true); await wait(300); a.delay = 0 } if (where === 'tên') { await p.locator('.note-editor__title').click(); await p.keyboard.press('End') }
  a.db.folders = [{ ...FOLDER('00000000-0000-4000-8000-0000000000fc', 'Thư mục khác'), user_id: 'x' }]; const o = note(61, 'Ghi chú khác', '<p>khác</p>', '00000000-0000-4000-8000-0000000000fc'); for (const [t, v] of [['notes', o.n], ['note_bodies', o.b]]) { const { __synced, ...q } = v; a.db[t] = [{ ...q, synced_at: '2026-12-01T00:00:00.000Z', user_id: 'x' }] }
  if (where === 'nội dung') { await p.locator('.note-editor__prose').click(); await p.keyboard.press('Control+End') }
  a.down = false; await s.ctx.setOffline(false); for (let i = 0; i < 60; i++) { await p.keyboard.type(`w${i} `); await wait(140) } await wait(5000)
  const other = JSON.stringify([a.db.notes.filter((n) => n.title.startsWith('Ghi chú khác')), a.db.note_bodies.filter((b) => b.id === o.b.id)]), seen = await inputs(p); ok(`STRAY đang gõ ${where}, thư mục bị xóa ở máy khác: ghi chú khác không bị lẫn chữ, trên máy chủ và trên màn hình`, !/w\d+ w\d+/.test(all(a)) && other.includes('"Ghi chú khác"') && !/w\d+ w\d+/.test(seen), JSON.stringify([all(a).match(/.{0,30}w\d+ w\d+.{0,20}/)?.[0], /STRAY/.test(await kept(s, 'bbqone_conflict_backups')), seen.match(/w\d+ w\d+/)?.[0]]))
  if (where === 'nội dung') { await escape(p); await p.locator('.note-editor__prose').click(); await p.keyboard.press('Control+End'); await p.keyboard.type(' GÕ-TAY'); await wait(3500); ok('STRAY bấm vào khung soạn rồi gõ: chữ vào đúng ghi chú đang mở', all(a).includes('GÕ-TAY'), all(a).slice(0, 200)) }
  await p.close(); const q = await s.newPage(); await wait(6000); ok(`STRAY đang gõ ${where}: chữ đã gõ trước lúc đó nằm trong hộp xung đột`, /STRAY-tên/.test(await kept(s, 'bbqone_conflict_backups')) && /STRAY-thân/.test(await kept(s, 'bbqone_conflict_backups')) && (await box(q).count()) === 1, JSON.stringify([await kept(s, 'bbqone_conflict_backups'), await kept(s, 'bbqone_held_drafts')]).slice(0, 500))
})

await scenario('LATE', 'danh sách tới muộn', async (s) => {
  const p = s.page; await go(p); await out(p); await go(p); await p.getByText('Tạo thư mục đầu tiên').click(); await wait(300); await p.keyboard.type('KHÁCH mục'); await p.keyboard.press('Enter'); await wait(700)
  for (const n of ['một', 'hai']) { await add(p); await wait(300); await p.keyboard.type(`KHÁCH-${n}`); await p.keyboard.press('Enter'); await p.keyboard.type(`KHÁCH-${n} thân`); await wait(2600) }
  const b = s.become('b', () => {}); const real = b.handle; let first = true; b.handle = async (r) => { const u = r.request().url(); if (first && r.request().method() === 'GET' && /\/folders\?/.test(u) && !/is_secure/.test(u)) { first = false; const old = JSON.stringify(b.db.folders); await wait(2500); return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: old }) } return real(r) }
  await signIn(p, 'b@example.com', 12000); await escape(p); const seen = await looks(p), up = all(b); ok('LATE đăng nhập khi danh sách thư mục tới muộn (bản chụp trước khi gửi lên): ghi chú viết lúc chưa đăng nhập còn đủ, trên máy chủ và trên màn hình', !first && ['KHÁCH-một', 'KHÁCH-hai'].every((x) => up.includes(x) && seen.includes(x)) && b.db.notes.length === 2, JSON.stringify([!first, b.db.notes.map((n) => n.title), (await box(p).count())]))
})

done()
