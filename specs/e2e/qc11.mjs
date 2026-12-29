// Writer audit — QC11: tắt hẳn Chrome khi chữ chưa lưu, hộp thoại đang mở khi đổi người, hai bước bật ở máy khác, hết phiên (specs/QC11-drafts-on-disk.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc11.mjs <dist build bằng .env.example> [thư mục lưu ảnh] [chỉ chạy nhóm, vd QUIT,W2]
import { shot, FOLDER, add, addEvent, all, as251, disk, done, escape, expire, go, id, inputs, isOut, kept, looks, note, ok, out, quit, scenario, screen, settings, signIn, signOut, wait } from './qc10-lib.mjs'

/** Hai bước vừa bật ở máy khác: phiên ở đây chưa biết, máy chủ giấu mọi hàng tới khi nhập mã. */
for (const how of ['mở lại app', 'app đang mở']) await scenario('AAL', how, async (s) => {
  let p = s.page; const a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); await p.getByText('Alpha').first().click(); await wait(500); a.down = true; await s.ctx.setOffline(true); await wait(500); await p.locator('.note-editor__prose').click(); await p.keyboard.press('End'); await p.keyboard.type(' HAI-chờ'); await wait(3000); ok(`AAL ${how}: chữ đang chờ gửi`, !/HAI-chờ/.test(all(a)))
  a.down = false; s.auth.mfa = true; a.hide = () => ![...s.auth.sessions.values()].some((x) => x.aal === 'aal2'); if (how === 'mở lại app') { await p.close(); await s.ctx.setOffline(false); await wait(500); p = await s.newPage() } else await s.ctx.setOffline(false)
  const asked = await p.locator('#mfa-code').waitFor({ timeout: 25000 }).then(() => true, () => false); ok(`AAL hai bước vừa bật ở máy khác, ${how}: app hỏi mã`, asked, (await screen(p)).replace(/\s+/g, ' ').slice(0, 160)); if (!asked) return
  await wait(3000); ok(`AAL ${how}: chờ mã thì chưa hiện chữ của tài khoản, và hộp mã còn đó`, (await p.locator('#mfa-code').count()) === 1 && !/HAI-chờ|Alpha/.test(await screen(p))); await p.locator('#mfa-code').fill('123456'); await p.keyboard.press('Enter'); let got = ''; for (let i = 0; i < 40; i++) { await wait(500); got = all(a); if (/HAI-chờ/.test(got)) break }
  await wait(1500); const seen = await looks(p); ok(`AAL ${how}: nhập mã xong thì ghi chú trên mây có đủ, chữ chờ gửi đi, một bản`, /Alpha/.test(seen) && /Bravo/.test(seen) && got.split('HAI-chờ').length === 2, JSON.stringify([/Alpha/.test(seen), /Bravo/.test(seen), got.split('HAI-chờ').length - 1]))
})

await scenario('EXPIRE', 'hết phiên lúc ghi chú đang tạo, B vào trước', async (s) => {
  const p = s.page, a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); a.delay = 60000; await add(p); await wait(300); await p.keyboard.type('RIÊNG-A tên'); await p.keyboard.press('Enter'); await p.keyboard.type('RIÊNG-A thân'); await wait(1300)
  await expire(s); for (let i = 0; i < 200 && !(await isOut(p)); i++) await wait(100); await wait(4500); ok('EXPIRE hết phiên: đã ra, không còn chữ của A trên màn hình', (await isOut(p)) && !/RIÊNG-A/.test(await looks(p))); a.delay = 0
  const b = s.become('b', (r) => r.db.folders.push({ ...FOLDER('00000000-0000-4000-8000-0000000000fb', 'Của B'), user_id: 'b' })); await signIn(p, 'b@example.com', 8000); ok('EXPIRE B vào: không thấy, không gửi chữ của A', !/RIÊNG-A/.test((await looks(p)) + all(b))); await out(p)
  s.become('a'); await signIn(p, undefined, 9000); const seen = await looks(p); ok('EXPIRE A về: ghi chú còn đủ tên và nội dung, một bản', /RIÊNG-A tên/.test(seen) && all(a).split('RIÊNG-A tên').length === 2 && all(a).split('RIÊNG-A thân').length === 2, JSON.stringify([/RIÊNG-A tên/.test(seen), all(a).split('RIÊNG-A tên').length - 1, all(a).split('RIÊNG-A thân').length - 1]))
})

await scenario('EXPIRE', 'hết phiên lúc ghi chú đang tạo, chính A vào lại ngay', async (s) => {
  const p = s.page, a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); a.delay = 60000; await add(p); await wait(300); await p.keyboard.type('RIÊNG-A tên'); await p.keyboard.press('Enter'); await p.keyboard.type('RIÊNG-A thân'); await wait(700)
  await expire(s); for (let i = 0; i < 200 && !(await isOut(p)); i++) await wait(100); a.delay = 0; await signIn(p, undefined, 3000); let ok1 = false; for (let i = 0; i < 40 && !ok1; i++) { await wait(500); ok1 = all(a).split('RIÊNG-A tên').length === 2 && all(a).split('RIÊNG-A thân').length === 2 }
  ok('EXPIRE vào lại ngay khi lượt tạo còn treo: ghi chú tự có lại, không đợi mở lại app', ok1 && /RIÊNG-A tên/.test(await looks(p)), JSON.stringify([all(a).split('RIÊNG-A tên').length - 1, all(a).split('RIÊNG-A thân').length - 1]))
})

for (const [how, ms, hang] of [['máy chủ treo, 5 giây', 5000, true], ['mạng tốt, 0,3 giây', 300, false]]) await scenario('QUIT', how, async (s) => {
  let p = s.page; const a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); await p.getByText('Alpha').first().click(); await wait(500); if (hang) a.delay = a.updateDelay = 60000
  await p.locator('.note-editor__prose').click(); await p.keyboard.press('End'); await p.keyboard.type(' QUIT-cũ'); if (hang) { await add(p); await wait(300); await p.keyboard.type('QUIT-tên'); await p.keyboard.press('Enter'); await p.keyboard.type('QUIT-thân') }
  p = await quit(s, p, ms); const words = hang ? ['QUIT-cũ', 'QUIT-tên', 'QUIT-thân'] : ['QUIT-cũ']; ok(`QUIT ${how}, tắt hẳn Chrome: mở lại chưa đăng nhập thì không thấy chữ của A`, (await isOut(p)) && !/QUIT/.test(await looks(p)))
  const b = s.become('b', () => {}); await signIn(p, 'b@example.com', 6000); ok(`QUIT ${how}: B vào không thấy, không nhận`, !/QUIT/.test((await looks(p)) + all(b))); await out(p)
  s.become('a'); await signIn(p, undefined, 9000); const seen = await looks(p); let got = all(a); for (let i = 0; i < 20 && !words.every((w) => got.includes(w)); i++) { await wait(500); got = all(a) }
  ok(`QUIT ${how}: A vào lại thì đủ chữ, mỗi thứ một bản`, words.every((w) => got.split(w).length === 2), JSON.stringify(words.map((w) => [w, got.split(w).length - 1]))); await wait(500); ok(`QUIT ${how}: xong thì trên đĩa không còn nháp`, !/QUIT/.test(await kept(s, 'bbqone_held_drafts')), await kept(s, 'bbqone_held_drafts')); void seen
})

await scenario('QUIT', 'hết phiên', async (s) => {
  let p = s.page; const a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); a.delay = 60000; await add(p); await wait(300); await p.keyboard.type('QUIT-tên'); await p.keyboard.press('Enter'); await p.keyboard.type('QUIT-thân'); await wait(700); await expire(s); for (let i = 0; i < 200 && !(await isOut(p)); i++) await wait(100)
  p = await quit(s, p, 8000); await signIn(p, undefined, 9000); let got = ''; for (let i = 0; i < 24; i++) { got = all(a); if (/QUIT-thân/.test(got)) break; await wait(500) } ok('QUIT hết phiên lúc ghi chú đang tạo, 8 giây sau tắt hẳn Chrome: A vào lại thì đủ, một bản', got.split('QUIT-tên').length === 2 && got.split('QUIT-thân').length === 2, JSON.stringify([got.split('QUIT-tên').length - 1, got.split('QUIT-thân').length - 1]))
})

await scenario('QUIT', 'chọn đăng xuất', async (s) => {
  const w2 = s.page, p = await s.newPage(); await go(w2); await w2.locator('.folder-item').first().click(); await wait(300); s.rest.delay = 60000; await add(w2); await wait(300); await w2.keyboard.type('QUIT-bỏ'); await wait(1200); await p.bringToFront(); await signOut(p); const asked = await p.getByText(/^Vẫn đăng xuất$/).waitFor({ timeout: 25000 }).then(() => true, () => false)
  await w2.close(); await wait(500); const before = /QUIT-bỏ/.test(await kept(s, 'bbqone_held_drafts')); await p.getByText(/^Vẫn đăng xuất$/).click(); for (let i = 0; i < 200 && !(await isOut(p)); i++) await wait(100); await wait(800)
  ok('QUIT được hỏi rồi chọn vẫn đăng xuất: chữ đó rời đĩa', asked && before && !/QUIT/.test((await kept(s, 'bbqone_held_drafts')) + (await disk(s))), JSON.stringify([asked, before, (await kept(s, 'bbqone_held_drafts')).slice(0, 200)]))
})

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
await scenario('FAR', 'máy khác xóa chữ đã lên', async (s) => {
  let p = s.page; const a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); await p.getByText('Alpha').first().click(); await wait(500); const real = a.handle; a.handle = (r) => (r.request().method() === 'POST' && /rpc|note_bodies/.test(r.request().url()) ? (async () => { const send = r.fulfill.bind(r); r.fulfill = async (o) => { await wait(60000); return send(o).catch(() => {}) }; return real(r) })() : real(r)) // máy chủ nhận, app không nghe trả lời
  await p.locator('.note-editor__prose').click(); await p.keyboard.press('End'); await p.keyboard.type(' FAR-đã-lên'); for (let i = 0; i < 40 && !/FAR-đã-lên/.test(all(a)); i++) await wait(200); const sent = /FAR-đã-lên/.test(all(a)); await p.close(); await wait(400); await s.sw.evaluate(() => chrome.storage.session.clear()); a.handle = real
  const row = a.db.note_bodies.find((b) => /FAR/.test(b.content)); if (row) Object.assign(row, { content: '<p>alpha</p>', updated_at: later(), synced_at: later() }); p = await s.newPage(); await signIn(p, undefined, 9000); await box(p).waitFor({ timeout: 8000 }).catch(() => {}); const said = (await box(p).allInnerTexts()).join(' '); await escape(p); const seen = await looks(p)
  ok('FAR chữ đã lên máy chủ, tắt Chrome, máy khác xóa chữ đó: không sống lại, bản của mình nằm trong hộp', sent && !!row && !/FAR/.test(seen + all(a)) && /FAR-đã-lên/.test(said), JSON.stringify([sent, /FAR/.test(seen), /FAR/.test(all(a)), said.slice(0, 160)]))
})

for (const how of ['nháp', 'kho máy']) await scenario('GONE', how, async (s) => {
  let p = s.page; const a = s.rest; await go(p); await p.locator('.folder-item').first().click(); await wait(300); if (how === 'nháp') a.delay = 60000; else { a.down = true; await s.ctx.setOffline(true); await wait(500) }
  await add(p); await wait(300); await p.keyboard.type('GONE-tên'); await p.keyboard.press('Enter'); await p.keyboard.type(`GONE-thân ${'dài '.repeat(60)}HẾT`); await wait(how === 'nháp' ? 1200 : 4000); await p.close(); await wait(400); a.db.folders = [{ ...FOLDER('00000000-0000-4000-8000-0000000000fc', 'Thư mục khác'), user_id: 'x' }]; a.db.notes = []; a.db.note_bodies = []; a.delay = 0; a.down = false; if (how !== 'nháp') await s.ctx.setOffline(false)
  p = await s.newPage(); await box(p).waitFor({ timeout: 15000 }).catch(() => {}); const said = (await box(p).allInnerTexts()).join(' '); ok(`GONE ghi chú mới còn ở ${how}, thư mục của nó bị xóa ở máy khác: vào hộp, có cả tên`, /GONE-tên/.test(said) && /GONE-thân/.test(said), said.slice(0, 200)); await shot(p, `hop-chep-${how === 'nháp' ? 'nhap' : 'kho'}`)
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write']); await box(p).getByRole('button', { name: 'Sao chép' }).click(); await wait(500); const text = await p.evaluate(() => navigator.clipboard.readText()).catch((e) => e.message); ok(`GONE ${how}: chép ra được trọn chữ, không chỉ 160 ký tự đầu`, /GONE-tên/.test(text) && /HẾT/.test(text), text.slice(0, 60)); await escape(p); await p.close(); p = await s.newPage(); await wait(3000); ok(`GONE ${how}: mở lại vẫn còn trong hộp, một bản, không lỗi`, (await box(p).allInnerTexts()).join().split('GONE-tên').length === 2 && s.errors.length === 0, s.errors.slice(0, 2).join(' | '))
})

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
