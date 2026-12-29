// Writer audit — QC11: tắt hẳn Chrome khi chữ chưa lưu, máy khác xóa chữ hoặc thư mục, hai bước bật ở máy khác, hết phiên (specs/QC11-drafts-on-disk.spec.md).
// Chạy: NODE_PATH=<scratch>/pw/node_modules node specs/e2e/qc11.mjs <dist build bằng .env.example> [thư mục lưu ảnh] [chỉ chạy nhóm, vd QUIT,GONE]
import { FOLDER, add, all, disk, done, escape, expire, go, isOut, kept, looks, note, ok, out, quit, scenario, screen, shot, signIn, signOut, wait } from './qc10-lib.mjs'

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

done()
