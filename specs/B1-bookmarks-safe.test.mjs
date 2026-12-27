/**
 * FAILING TEST — B1–B12: khôi phục bookmark không mất gì + các lỗi của tab Bookmark (specs/UX-REVIEW-2026-12-27.md, mục 1).
 *
 * Chạy:   node specs/B1-bookmarks-safe.test.mjs
 * GREEN sau khi áp specs/B1-bookmarks-safe.spec.md. Kịch bản trên Chromium thật: specs/e2e/b1.mjs.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ts = createRequire(path.join(ROOT, 'package.json'))('typescript')
const failures = []
function check(name, ok, detail) {
  console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(`${name}: ${detail}`)
}
const read = (...p) => {
  try {
    return fs.readFileSync(path.join(ROOT, ...p), 'utf8')
  } catch {
    return ''
  }
}
/** Nạp code thật; import trong dự án cũng nạp thật, trừ những gì có trong `mocks`. Mỗi lần gọi = một lần khởi động mới. */
function boot(rel, mocks = {}) {
  const cache = new Map()
  const load = (file) => {
    if (cache.has(file)) return cache.get(file).exports
    const src = read(...file.split('/'))
    if (!src) throw new Error(`chưa có ${file}`)
    const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
    const mod = { exports: {} }
    cache.set(file, mod)
    const req = (s) => {
      if (s in mocks) return mocks[s]
      if (s.startsWith('@/')) return load(`src/${s.slice(2)}.ts`)
      if (s.startsWith('.')) return load(`${path.posix.join(path.posix.dirname(file), s)}.ts`)
      throw new Error(`Unmocked import in ${file}: ${s}`)
    }
    new Function('require', 'module', 'exports', js)(req, mod, mod.exports)
    return mod.exports
  }
  return load(rel)
}
const tryBoot = (...a) => {
  try {
    return boot(...a)
  } catch (e) {
    return { __error: e.message }
  }
}

// ── Chrome giả: đúng hai điều đã đo trên Chromium — Mobile ẩn khi trống, và ẩn thì không tạo / dời vào được ────────
const link = (title, url = `https://x.example.com/${encodeURIComponent(title)}`) => ({ title, url })
const dir = (title, children) => ({ title, children })
function makeChrome({ bar = [], other = [], mobile = [], managed = null, typed = true }) {
  let next = 10
  const root = { id: '0', title: '', children: [] }
  const build = (n) => (n.url ? { id: String(next++), title: n.title, url: n.url } : { id: String(next++), title: n.title, children: n.children.map(build) })
  const top = (id, title, folderType, kids) => ({ id, title, ...(typed ? { folderType, syncing: false } : {}), children: kids.map(build) })
  root.children.push(top('1', 'Bookmarks bar', 'bookmarks-bar', bar), top('2', 'Other bookmarks', 'other', other), top('3', 'Mobile bookmarks', 'mobile', mobile))
  if (managed) root.children.push({ ...top('4', 'Managed', 'managed', managed), unmodifiable: 'managed' })
  const api = { root, store: new Map(), writes: 0, crashAt: Infinity, failAt: Infinity, dead: false, history: [], failSave: null }
  const visible = () => root.children.filter((r) => r.id !== '3' || r.children.length > 0)
  const find = (id, nodes = visible(), parent = root) => {
    for (const n of nodes) {
      if (n.id === id) return { node: n, parent }
      const deep = n.children && find(id, n.children, n)
      if (deep) return deep
    }
    return null
  }
  const must = (id) => find(id) ?? (() => { throw new Error("Can't find bookmark for id.") })()
  const alive = () => { if (api.dead) return new Promise(() => {}); return null }
  /** Mỗi lần ghi bookmark là một điểm có thể chết (worker bị tắt ngay SAU khi ghi). */
  const write = async (fn) => {
    if (api.dead) return alive()
    api.writes++
    if (api.writes === api.failAt) throw new Error('boom')
    const out = fn()
    api.history.push(structuredClone(root))
    if (api.writes === api.crashAt) { api.dead = true; return alive() }
    return structuredClone(out)
  }
  const get = async (fn) => (api.dead ? alive() : structuredClone(fn()))
  api.bookmarks = {
    getTree: () => get(() => [{ ...root, children: visible() }]),
    getSubTree: (id) => get(() => [must(id).node]),
    getChildren: (id) => get(() => must(id).node.children),
    search: ({ title }) => get(() => { const hits = []; const walk = (l) => l.forEach((n) => { if (n.title === title) hits.push(n); if (n.children) walk(n.children) }); visible().forEach((r) => walk(r.children)); return hits }),
    create: ({ parentId, title, url }) => write(() => { const p = find(parentId); if (!p) throw new Error("Can't find parent bookmark for id."); const n = url === undefined ? { id: String(next++), title, children: [] } : { id: String(next++), title, url }; p.node.children.push(n); return n }),
    move: (id, { parentId }) => write(() => { const { node, parent } = must(id), to = find(parentId); if (!to) throw new Error("Can't find parent bookmark for id."); parent.children.splice(parent.children.indexOf(node), 1); to.node.children.push(node); return node }),
    remove: (id) => write(() => { const { node, parent } = must(id); if (node.children?.length) throw new Error("Can't remove non-empty folder (use recursive to force)."); parent.children.splice(parent.children.indexOf(node), 1) }),
    removeTree: (id) => write(() => { const { node, parent } = must(id); if (parent === root) throw new Error("Can't modify the root bookmark folders."); parent.children.splice(parent.children.indexOf(node), 1) }),
  }
  api.chrome = {
    bookmarks: api.bookmarks,
    storage: { local: {
      get: async (k) => (api.dead ? alive() : { [k]: structuredClone(api.store.get(k)) }),
      set: async (o) => { if (api.dead) return alive(); if (api.failSave?.(o)) throw new Error('QUOTA_BYTES'); for (const [k, v] of Object.entries(o)) api.store.set(k, structuredClone(v)) },
      remove: async (k) => { if (api.dead) return alive(); for (const x of [k].flat()) api.store.delete(x) },
    } },
    runtime: { sendMessage: async () => { throw new Error('không có worker') } },
  }
  return api
}
const MOCKS = { './supabase': { supabase: {} }, '@/services/supabase': { supabase: {} }, '@/services/localFirst/authMode': { isAuthenticated: async () => false } }
/** Một lần khởi động service worker trên trình duyệt giả. */
const engine = (api) => {
  // Mỗi lần khởi động có khóa riêng: worker chết thì Chrome nhả khóa của nó.
  const tails = new Map()
  const locks = { request: (name, a, b) => { const fn = b ?? a, opt = b ? a : {}; if (opt.ifAvailable && tails.get(name)) return fn(null); const run = (tails.get(name) ?? Promise.resolve()).then(() => fn({ name })); const tail = run.then(() => {}, () => {}).then(() => { if (tails.get(name) === tail) tails.delete(name) }); tails.set(name, tail); return run } }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Chrome', onLine: true, locks } })
  globalThis.chrome = api.chrome
  return tryBoot('src/services/bookmarkRestore.service.ts', MOCKS)
}
const shape = (nodes) => JSON.stringify(nodes.map(function f(n) { return n.url ? [n.title, n.url] : [n.title, n.children.map(f)] }))
const per = (api) => Object.fromEntries(api.root.children.map((r) => [r.id, shape(r.children)]))
const all = (api) => shape(api.root.children)
const holder = (api) => all(api).includes('BBQOne · ')
const names = (nodes) => nodes.map((n) => n.title).join()
const saved = (api) => api.store.get('bbqone_local_bookmarks') ?? []
const snapshot = (api) => structuredClone([{ ...api.root, children: api.root.children.filter((r) => r.children.length > 0 || r.id !== '3') }])
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn() } finally { console.warn = w } }

const probe = engine(makeChrome({}))
if (probe.__error) {
  check('B1–B3 src/services/bookmarkRestore.service.ts load được', false, probe.__error)
} else {
  console.log('T1 — B1: ghép thư mục gốc theo loại')
  {
    const api = makeChrome({ bar: [link('b')], other: [link('o')], mobile: [link('m1'), link('m2')] })
    const want = all(api), tree = snapshot(api)
    const r = await engine(api).restoreBookmarks(tree)
    check('B1.1 còn thư mục Mobile → bookmark điện thoại về đúng chỗ', r.ok && all(api) === want, all(api))
    for (const x of api.root.children) x.children = []
    const r2 = await engine(api).restoreBookmarks(tree)
    const other = api.root.children[1].children
    check('B1.2 Mobile đang trống (Chrome ẩn) → Other bookmarks › Mobile bookmarks, không mất mục nào',
      r2.ok && r2.restored === 4 && names(other) === 'o,Mobile bookmarks' && names(other[1].children) === 'm1,m2', all(api))
    check('B1.2b cây hiện tại trống → không tạo thêm bản sao lưu rỗng', saved(api).length === 1 && r2.safetyLabel === null, String(saved(api).length))
  }
  for (const typed of [true, false]) {
    const api = makeChrome({ bar: [link('x')], mobile: [link('y')], typed })
    const t = (type) => (typed ? { folderType: type } : {})
    // có folderType: id của máy khác, đảo thứ tự; không có: chỉ dựa vào id 1 / 2 / 3
    const tree = [{ id: '0', title: '', children: [
      { id: typed ? '70' : '3', title: 'Mobile', ...t('mobile'), children: [link('m')] },
      { id: typed ? '71' : '1', title: 'Bar', ...t('bookmarks-bar'), children: [link('b')] },
    ] }]
    await engine(api).restoreBookmarks(tree)
    const [b, o, m] = api.root.children.map((r) => names(r.children))
    check(`B1.3 ${typed ? 'theo folderType' : 'bản cũ không có folderType → theo id 1 / 2 / 3'}, không theo thứ tự`, b === 'b' && o === '' && m === 'm', JSON.stringify([b, o, m]))
  }
  {
    const { planRestore } = engine(makeChrome({}))
    const roots = [{ id: '1', title: 'Bar', folderType: 'bookmarks-bar', syncing: false, children: [] }, { id: '2', title: 'Other', folderType: 'other', syncing: false, children: [] }, { id: '50', title: 'Bar', folderType: 'bookmarks-bar', syncing: true, children: [] }]
    const plan = planRestore([{ id: '9', title: 'Bar', folderType: 'bookmarks-bar', syncing: true, children: [link('tài khoản')] }, { id: '1', title: 'Bar', folderType: 'bookmarks-bar', syncing: false, children: [link('máy')] }, { id: '4', title: 'Công ty', folderType: 'managed', children: [link('q')] }], roots)
    check('B1.4 hai thanh bookmark (ở máy + theo tài khoản Chrome) → đúng bên; thư mục do quản trị viên đặt mà máy này không có → vào Other',
      names(plan.get('50') ?? []) === 'tài khoản' && names(plan.get('1') ?? []) === 'máy' && names(plan.get('2') ?? []) === 'Công ty', JSON.stringify([...plan]))
    const api = makeChrome({ bar: [link('b')], managed: [link('q')] })
    const tree = snapshot(api)
    const r = await engine(api).restoreBookmarks(tree)
    check('B1.5 thư mục do quản trị viên đặt không bị đụng', r.ok && names(api.root.children[3].children) === 'q' && names(api.root.children[0].children) === 'b', all(api))
  }

  console.log('\nT2 — B2: sao lưu trước, lỗi thì không đổi gì')
  const OLD = { bar: [dir('Cũ', [link('c1'), link('c2')]), link('c3')], other: [link('c4')], mobile: [link('đt')] }
  const NEW = [{ id: '0', title: '', children: [{ id: '1', title: 'Bar', children: [dir('Mới', [link('m1'), dir('Trong', [link('m2')])]), link('m3')] }, { id: '2', title: 'Other', children: [link('m4')] }, { id: '3', title: 'Mobile bookmarks', children: [link('m5')] }] }]
  const NEW_SHAPE = shape(NEW[0].children)
  {
    const api = makeChrome(OLD)
    const before = all(api)
    const r = await engine(api).restoreBookmarks(NEW)
    check('B2.1 bản before-restore chứa đủ cây trước đó; cây mới đúng', r.ok && r.restored === 5 && /^before-restore_backup_/.test(r.safetyLabel) && shape(saved(api)[0].tree_json[0].children) === before && Object.values(per(api)).join() === NEW[0].children.map((x) => shape(x.children)).join() && !holder(api), all(api))
  }
  {
    const api = makeChrome(OLD)
    const before = JSON.stringify(api.root)
    api.failSave = (o) => 'bbqone_local_bookmarks' in o
    const r = await quiet(() => engine(api).restoreBookmarks(NEW))
    check('B2.2 không sao lưu được → backup-failed, chưa ghi gì vào bookmark', r.reason === 'backup-failed' && api.writes === 0 && JSON.stringify(api.root) === before, JSON.stringify(r))
  }
  {
    // Bookmark lỗi ở lần ghi thứ k, với mọi k của giai đoạn thêm + dời.
    const total = await (async () => { const api = makeChrome(OLD); await engine(api).restoreBookmarks(NEW); return api.writes })()
    const bad = []
    for (let k = 1; k <= total; k++) {
      const api = makeChrome(OLD)
      const before = JSON.stringify(api.root)
      api.failAt = k
      const r = await quiet(() => engine(api).restoreBookmarks(NEW))
      const intact = JSON.stringify(api.root) === before
      if (!(r.ok ? !holder(api) && all(api).includes('"m5"') && (r.kept === 1) : r.reason === 'failed' && intact)) bad.push(`${k}: ${JSON.stringify(r)}`)
    }
    check(`B2.3 lỗi ở bất kỳ lần ghi nào (1…${total}) → cây cũ nguyên vẹn kể cả id, hoặc (đã đủ cây mới) chỉ giữ lại mục chưa gỡ được`, total > 10 && bad.length === 0, bad.join(' · '))
  }
  {
    const api = makeChrome(OLD)
    const E = engine(api)
    const before = JSON.stringify(api.root)
    const got = []
    for (const t of [[], [{ id: '0', title: '', children: [{ id: '1', title: 'Bar', children: [] }] }], [{ id: '0', title: '', children: [{ id: '1', title: 'Bar', children: [link('js', 'javascript:alert(1)'), dir('Trống', [])] }] }]]) got.push((await E.restoreBookmarks(t)).reason)
    check('B2.4 bản rỗng / hỏng / chỉ có link bị chặn → từ chối (khôi phục = xóa sạch)', got.join() === 'empty,empty,empty' && JSON.stringify(api.root) === before && saved(api).length === 0, got.join())
  }
  {
    const api = makeChrome(OLD)
    const create = api.bookmarks.create
    let n = 0
    // trong lúc đang thêm, người dùng lưu một trang mới vào thư mục "Cũ" và một trang ở ngoài
    api.bookmarks.create = async (o) => { if (++n === 3) { api.root.children[0].children[0].children.push({ id: '900', ...link('vừa lưu') }); api.root.children[0].children.push({ id: '901', ...link('ngoài') }) } return create(o) }
    const r = await engine(api).restoreBookmarks(NEW)
    check('B2.5 bookmark người dùng thêm đúng lúc đang khôi phục không bị gỡ (chưa có trong bản sao lưu)', r.ok && r.kept === 1 && all(api).includes('vừa lưu') && all(api).includes('ngoài') && !all(api).includes('"c3"'), all(api))
  }

  console.log('\nT3 — B3: worker bị tắt giữa chừng; hai lượt cùng lúc')
  {
    const total = await (async () => { const api = makeChrome(OLD); await engine(api).restoreBookmarks(NEW); return api.writes })()
    const bad = [], seen = { cũ: 0, mới: 0 }
    for (let k = 1; k <= total; k++) {
      const api = makeChrome(OLD)
      const before = all(api)
      api.crashAt = k
      void engine(api).restoreBookmarks(NEW)
      for (let i = 0; i < 400 && !api.dead; i++) await new Promise((r) => setImmediate(r))
      // Trình duyệt sập: file Bookmarks trên đĩa có thể cũ hơn nhật ký — thử mọi bản cũ hơn.
      for (const disk of [api.root, ...api.history.slice(0, k), JSON.parse(JSON.stringify(makeChrome(OLD).root))]) {
        const again = makeChrome({})
        again.root.children = structuredClone(disk.children)
        again.store = structuredClone(api.store)
        const E = engine(again)
        await quiet(() => E.settleBookmarkRestore())
        const now = all(again), done = now === NEW_SHAPE.replace('"Bar"', '"Bookmarks bar"').replace('"Other"', '"Other bookmarks"')
        const r = again.store.get('bbqone_bookmark_restore')?.phase === 'done' ? await E.takeBookmarkRestoreResult() : null
        const kind = now === before ? 'cũ' : done ? 'mới' : null
        if (kind) seen[kind]++
        if (!kind || holder(again) || (kind === 'mới') !== r?.ok || (kind === 'cũ' && r?.reason !== 'interrupted') || again.store.has('bbqone_bookmark_restore')) bad.push(`${k}: ${JSON.stringify(r)} ${now}`)
      }
    }
    check(`B3.1 tắt worker sau lần ghi 1…${total}, kể cả khi đĩa còn bản cũ hơn → như cũ hoặc đủ cây mới, không thư mục tạm, luôn có kết quả để báo`, total > 10 && bad.length === 0 && seen.cũ > 0 && seen.mới > 0, `${bad.length} lỗi: ${bad.slice(0, 2).join(' · ')}`)
  }
  {
    const api = makeChrome(OLD)
    const E = engine(api)
    const [a, b] = await Promise.all([E.restoreBookmarks(NEW), E.restoreBookmarks(NEW)])
    check('B3.2 hai lượt cùng lúc → lượt sau bị từ chối (busy), không nhân đôi', a.ok && b.reason === 'busy' && !E.isBookmarkRestoreRunning() && (all(api).match(/"m1"/g) ?? []).length === 1, JSON.stringify([a, b]))
    // popup đã đóng: kết quả nằm lại, lấy đúng một lần
    const peek = await E.peekBookmarkRestore(), one = await E.takeBookmarkRestoreResult(), two = await E.takeBookmarkRestoreResult()
    check('B3.3 popup đóng rồi mở lại → còn kết quả để báo, đúng một lần', peek === 'done' && one?.ok && two === null, JSON.stringify([peek, one, two]))
  }
  {
    const api = makeChrome(OLD)
    engine(api)
    const svc = boot('src/services/bookmarks.service.ts', MOCKS).bookmarksService
    let inside
    await navigator.locks.request('bbqone-bookmark-write', async () => { inside = await svc.deleteAllFromBrowser() })
    const during = all(api) === all(makeChrome(OLD))
    await new Promise((r) => setImmediate(r))
    const after = await svc.deleteAllFromBrowser()
    check('B3.4 "Xóa tất cả" trong lúc khôi phục → không xóa gì; xong rồi thì xóa được', inside === false && during && after === true && all(api) === shape([dir('Bookmarks bar', []), dir('Other bookmarks', []), dir('Mobile bookmarks', [])]), `${inside} ${after}`)
  }
}

console.log('\nT4 — B4, B10, B11')
{
  const api = makeChrome({})
  engine(api)
  const mk = (i, tree) => ({ id: `k${i}`, label: `b${i}`, tree_json: tree, browser_hint: 'chrome', created_at: new Date(Date.UTC(2026, 10, i + 1)).toISOString() })
  api.store.set('bbqone_local_bookmarks', Array.from({ length: 25 }, (_, i) => mk(i, [])))
  const svc = tryBoot('src/services/bookmarks.service.ts', MOCKS).bookmarksService
  const list = svc ? await svc.listBackups() : []
  check('B4 25 bản đang lưu → trả đủ 25, mới nhất trước', list.length === 25 && list[0].label === 'b24', String(list.length))
  const wrap = (...kids) => [{ id: '0', title: '', children: [{ id: '1', title: 'Bookmarks bar', children: kids }] }]
  const live = wrap(link('Phở bò Hà Nội'), link('Tin tức'), link('Tin tức'), dir('Đọc sau', [link('Tin tức')]))
  const older = wrap(link('Phở bò Hà Nội'), link('Bánh mì')), newer = wrap(link('Phở bò Hà Nội'), link('Bánh mì'))
  const find = (q) => (svc ? svc.searchBookmarkGlobalHits(q, live, [mk(2, newer), mk(1, older)]).map((h) => `${h.sourceKey}:${h.title}`).join() : '')
  check('B11.1 tìm bỏ dấu, đ = d', find('pho bo') === 'live:Phở bò Hà Nội' && find('PHỞ BÒ') === 'live:Phở bò Hà Nội' && /Tin tức/.test(find('doc sau')), `${find('pho bo')} | ${find('doc sau')}`)
  check('B11.2 một bookmark hiện một lần; hai thư mục khác nhau vẫn là hai chỗ; chỉ còn trong bản sao lưu → bản mới nhất', find('tin tuc') === 'live:Tin tức,live:Tin tức' && find('banh mi') === 'k2:Bánh mì', `${find('tin tuc')} | ${find('banh mi')}`)
  const open = tryBoot('src/utils/safeUrl.ts').bookmarkOpenMode
  const mode = (u) => (open ? open(u) : null)
  const want = { 'https://a.example/': 'link', 'ftp://a.example/': 'link', 'mailto:a@a.example': 'link', 'chrome://extensions/': 'tab', 'edge://settings': 'tab', 'file:///C:/a.txt': 'tab', 'javascript:void(0)': 'blocked', ' JavaScript:void(0)': 'blocked', 'java\nscript:void(0)': 'blocked', 'data:text/html,x': 'blocked', 'vbscript:x': 'blocked', 'blob:https://a.example/x': 'blocked', 'không phải link': 'blocked' }
  const wrong = Object.entries(want).filter(([u, m]) => mode(u) !== m).map(([u]) => `${JSON.stringify(u)}=${mode(u)}`)
  check('B10.1 chrome:// và file:// mở qua chrome.tabs; javascript: / data: chặn (kể cả viết lách)', wrong.length === 0, wrong.join())
}

console.log('\nT5 — giao diện')
const vue = (n) => read('src', 'components', 'bookmarks', n)
const tab = vue('BookmarkTab.vue'), treeVue = vue('BookmarkTree.vue'), linkVue = vue('BookmarkLink.vue')
const bg = read('src', 'background.ts'), confirmVue = read('src', 'components', 'ui', 'RetroConfirm.vue')
check('B3.5 chạy ở service worker: worker khởi động là dọn lượt dở; popup chỉ gửi yêu cầu; đang khôi phục thì không tự sao lưu',
  /\nvoid settleBookmarkRestore\(\)/.test(bg) && /isRestoreBookmarksMessage\(msg\)[\s\S]{0,80}await restoreBookmarks\(msg\.tree\)/.test(bg) && /if \(isBookmarkRestoreRunning\(\)\) return/.test(read('src', 'services', 'bookmarkAutoBackup.service.ts')) &&
    /requestBookmarkRestore\(bk\.tree_json\)/.test(read('src', 'stores', 'bookmarks.ts')) && !/restoreToChrome/.test(read('src', 'services', 'bookmarks.service.ts')), 'chưa nối')
check('B5, B6 chế độ xem suy từ bản đang chọn', /const viewMode = computed/.test(tab) && !/viewMode\.value = /.test(tab), 'viewMode còn là trạng thái riêng')
check('B7 dòng sao lưu và thư mục là <button>; Tab đi vòng trong hộp', /<button type="button" class="bm-tab__backup-main"/.test(tab) && /<button[\s\S]{0,140}bm-tree__row--folder[\s\S]{0,80}aria-expanded/.test(treeVue) && /keepTabInside\(e, panelRef\.value\)/.test(confirmVue), 'còn <div @click>')
check('B8 xóa bản sao lưu: hộp xác nhận chung, không ô gõ', !fs.existsSync(path.join(ROOT, 'src', 'components', 'bookmarks', 'DeleteBackupModal.vue')) && /<RetroConfirm\s+v-model:open="confirmDeleteBackup"[\s\S]{0,260}\/>/.test(tab), 'còn DeleteBackupModal')
check('B9 ô gõ XOA / DELETE nhận con trỏ khi hộp mở', /id="bm-delete-all-word"[\s\S]{0,160}data-autofocus/.test(tab) && /querySelector<HTMLElement>\('\[data-autofocus\]'\)/.test(confirmVue), 'chưa có data-autofocus')
check('B10.2 cây và kết quả tìm dùng chung BookmarkLink; không quyền mới', /<BookmarkLink/.test(tab) && /<BookmarkLink/.test(treeVue) && /chrome\.tabs\.create/.test(linkVue) && !/"tabs"/.test(read('public', 'manifest.json') || read('vite.config.ts')), 'chưa có BookmarkLink')
check('B12 khung chờ chỉ hiện khi chưa có gì', /v-if="bm\.loading && treeToShow\.length === 0"/.test(tab), 'sao lưu làm dựng lại cây')

const dict = (lang) => Object.fromEntries([...read('src', 'i18n', `${lang}.ts`).matchAll(/'(bookmark\.[^']+)':\s*'([^']*)'/g)].map((m) => [m[1], m[2]]))
const en = dict('en'), vi = dict('vi')
const NEED = ['confirmRestore', 'confirmRestoreNote', 'restoreUnsafe', 'restoring', 'restoreDone', 'restorePrevious', 'restoreKept', 'restoreEmpty', 'restoreBusy', 'restoreBackupFailed', 'restoreFailed', 'restoreInterrupted', 'openBlocked', 'openRefused'].map((k) => `bookmark.${k}`)
check('B2.6 đủ chữ vi + en; hộp khôi phục có tên bản + số bookmark + nói sao lưu trước; cảnh báo gọi đúng tên chrome:',
  Object.keys(en).sort().join() === Object.keys(vi).sort().join() && NEED.every((k) => en[k] && vi[k]) &&
    [en, vi].every((d) => /\{label\}.*\{n\}/.test(d['bookmark.confirmRestore'] ?? '') && /\{n\}/.test(d['bookmark.confirmRestoreNote'] ?? '') && /javascript:.*data:.*chrome:/.test(d['bookmark.restoreUnsafe'] ?? '')) &&
    /backs them up first/.test(en['bookmark.confirmRestoreNote'] ?? '') && /sao lưu chúng trước/.test(vi['bookmark.confirmRestoreNote'] ?? ''),
  `thiếu: ${NEED.filter((k) => !en[k] || !vi[k]).join() || 'chữ chưa đúng'}`)

console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/B1-bookmarks-safe.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — mọi case đạt. B1–B12 đúng spec.')
