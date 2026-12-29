// Dùng chung cho qc10.mjs, qc11.mjs: thao tác trên app, đưa kho về hình dạng của bản cũ, hết phiên, tắt hẳn Chrome.
import { add, FOLDER, id, note, ok, open, results, seed2, shot, signIn, signOut, wait } from './u40-lib.mjs'
export { add, FOLDER, id, note, ok, open, results, seed2, shot, signIn, signOut, wait }

export const ONLY = process.argv[4]?.split(',') ?? null
export const go = async (p, n = 1) => { await p.locator('.shell__rail-item').nth(n).click(); await wait(400) }
export const screen = (p) => p.evaluate(() => document.body.innerText)
/** Hai tab, mở lần lượt mọi thư mục. */
export const looks = async (p) => { let seen = ''; await go(p, 1); for (let i = 0; i < (await p.locator('.folder-item').count()); i++) { await p.locator('.folder-item').nth(i).click(); await wait(150); seen += await screen(p) } await go(p, 0); return seen + (await screen(p)) }
export const escape = async (p) => { for (let i = 0; i < 2; i++) { await p.keyboard.press('Escape'); await wait(200) } }
export const addEvent = async (p, title) => { await go(p, 0); await p.locator('.cal-cell--today').first().click(); await p.waitForSelector('.cal-form__title'); await p.locator('.cal-form__title').fill(title); await p.locator('.cal-form__title').press('Enter'); await wait(400); await escape(p) }
export const isOut = (p) => p.locator('.account__sign-in').count().then((n) => n > 0)
export const out = async (p) => { await signOut(p); for (let i = 0; i < 120 && !(await isOut(p)); i++) { await p.getByText(/^Vẫn đăng xuất$/).click({ timeout: 150 }).catch(() => {}); await wait(100) } }
export const OWNED = ['bbqone_foreign_stash_v1', 'bbqone_old_rows', 'bbqone_conflict_backups', 'bbqone_held_drafts']
/** Mọi kho mà màn hình, thanh địa chỉ và file sao lưu đọc (trừ ngăn mang tên người và phần cất riêng). */
export const disk = (s) => s.sw.evaluate(async (skip) => JSON.stringify(Object.entries(await chrome.storage.local.get(null)).filter(([k]) => !skip.includes(k))), OWNED)
export const kept = (s, k) => s.sw.evaluate(async (key) => JSON.stringify((await chrome.storage.local.get(key))[key] ?? null), k)
export const all = (rest) => JSON.stringify(rest.db)
export const scenario = async (group, name, fn, opts = {}) => { if (ONLY && !ONLY.includes(group)) return; let s = null; try { s = await open({ online: seed2, ...opts }); await fn(s) } catch (e) { ok(`${group} ${name}: chạy được tới hết`, false, e.message.split('\n')[0]) } finally { await s?.close() } }
/** Đưa kho về đúng hình dạng 2.5.1 để lại khi A đã đăng xuất. `rows`: A còn một sự kiện chưa gửi, và có người đã viết ghi chú lúc chưa đăng nhập ở bản cũ. */
export const as251 = async (s, rows) => {
  const T1 = '2026-12-20T03:00:00.000Z', T2 = '2026-12-24T03:00:00.000Z', FK = '00000000-0000-4000-8000-0000000000fa', n = note(71, 'CŨ-tên', '<p>CŨ-thân</p>', FK)
  const ev = { id: id(70), event_date: new Date().toISOString().slice(0, 10), title: 'CŨ-lịch', description: '', is_done: false, position: 0, color: null, start_time: null, end_time: null, created_at: T1, updated_at: T1, synced_at: null, __synced: false }
  for (const r of [n.n, n.b]) Object.assign(r, { created_at: T2, updated_at: T2 }); const f = { ...FOLDER(FK, 'CŨ-mục'), created_at: T2, updated_at: T2, synced_at: undefined, __synced: false }
  const put = rows ? { folders: [f], notes: [n.n], note_bodies: [n.b], calendar_events: [ev] } : { folders: [], notes: [], note_bodies: [], calendar_events: [] }
  await s.sw.evaluate(async ([put, gone]) => { await chrome.storage.session.clear(); await chrome.storage.local.remove(gone); await chrome.storage.local.set({ bbq_auth_logged_in: false, ...Object.fromEntries(Object.entries(put).flatMap(([k, v]) => [[`bbqone_local_${k}`, v], [`${k}_cache`, v.map((r) => ({ ...r, user_id: '' }))]])) }) }, [put, [...OWNED, 'bbqone_account_rows']])
  if (rows) await s.sw.evaluate(async (b) => { const { note_bodies_cache: all = [] } = await chrome.storage.local.get('note_bodies_cache'); await chrome.storage.local.set({ note_bodies_cache: [...all, b] }) }, { ...s.rest.db.note_bodies.find((b) => b.id === id(501)), content: '<p>alpha CŨ-sửa</p>', updated_at: T2 }) // H4: sửa lúc mất mạng trên ghi chú có sẵn, 2.5.0 không ghi ai sửa
}
export const banner = (p) => p.locator('.old-rows'), KEPT = { vi: /còn giữ dữ liệu cũ chưa rõ của ai, hiện chưa lấy lại được/, en: /still keeps older data whose writer is unknown/ }, OLD_WORDS = ['CŨ-sửa', 'CŨ-lịch', 'CŨ-mục', 'CŨ-tên', 'CŨ-thân']
export const settings = async (p) => { await p.locator('.shell__header-right button').nth(2).click(); await wait(500); return p.locator('.settings-panel') }
export async function signOutEn(p) { await signOut(p); for (let i = 0; i < 80 && !(await isOut(p)); i++) await wait(100) }
/** Phiên bị thu hồi hoặc hết hạn, và service worker đã nhận ra (như recoverSupabaseAuthFromStaleSession). */
export const expire = async (s) => { s.auth.sessions.clear(); await s.sw.evaluate(async () => { const all = await chrome.storage.session.get(null), k = Object.keys(all).find((x) => /auth-token/.test(x)), v = JSON.parse(all[k]); v.expires_at = Math.floor(Date.now() / 1000) - 60; await chrome.storage.session.set({ [k]: JSON.stringify(v) }); await chrome.storage.local.set({ bbq_auth_logged_in: false }) }) }
/** Tắt hẳn Chrome: popup đóng, rồi chrome.storage.session mất sạch (gồm cả phiên đăng nhập); mở lại. */
export const quit = async (s, p, ms) => { await wait(ms); await p.close(); await wait(400); await s.sw.evaluate(() => chrome.storage.session.clear()); s.rest.delay = s.rest.updateDelay = 0; const q = await s.newPage(); await wait(1200); return q }
/** Chữ trên màn hình, gồm cả chữ trong ô nhập. */
export const inputs = (p) => p.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('input,textarea')].map((e) => e.value)].join('\n'))
export const done = () => { console.log(`\n${results.filter(Boolean).length} / ${results.length} đạt`); process.exit(results.length > 0 && results.every(Boolean) ? 0 : 1) } // chạy 0 ca không phải là đạt
