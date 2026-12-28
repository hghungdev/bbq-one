/**
 * FAILING TEST — C3+C4+C6+C7 sync/delete hardening.
 *
 * Chạy:   node specs/C3-C4-C6-C7-sync-hardening.test.mjs
 * Smoke:  node specs/C3-C4-C6-C7-sync-hardening.test.mjs <path-to-alt-file>  (chưa hỗ trợ — dùng source thật)
 *
 * RED trên code hiện tại: C3 static + C4 behavior + C6 behavior + C7 static fail.
 * GREEN sau specs/C3-C4-C6-C7-sync-hardening.spec.md.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { realModule } from './real-module.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(path.join(ROOT, 'package.json'))
const ts = require('typescript')

function loadTsModule(filePath, mocks) {
  const src = fs.readFileSync(filePath, 'utf8')
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const mod = { exports: {} }
  const requireShim = (spec) => {
    if (spec in mocks) return mocks[spec]
    const real = realModule(spec, requireShim)
    if (real) return real
    throw new Error(`Unmocked import in ${path.basename(filePath)}: ${spec}`)
  }
  new Function('require', 'module', 'exports', js)(requireShim, mod, mod.exports)
  return mod.exports
}

const failures = []
function check(name, ok, detail) {
  const mark = ok ? 'PASS' : 'FAIL'
  console.log(`  [${mark}] ${name}${ok ? '' : ` — ${detail}`}`)
  if (!ok) failures.push(`${name}: ${detail}`)
}

/** Extract commit callback body inside deleteNote/deleteEvent undoToast.schedule */
function extractDeleteCommitBlock(storeSrc, entityLabel) {
  const scheduleIdx = storeSrc.indexOf(`id: \`${entityLabel}:`)
  if (scheduleIdx < 0) return ''
  const commitIdx = storeSrc.indexOf('commit: async () => {', scheduleIdx)
  if (commitIdx < 0) return ''
  let depth = 0
  let started = false
  for (let i = commitIdx; i < storeSrc.length; i++) {
    const ch = storeSrc[i]
    if (ch === '{') {
      depth++
      started = true
    } else if (ch === '}') {
      depth--
      if (started && depth === 0) {
        return storeSrc.slice(commitIdx, i + 1)
      }
    }
  }
  return ''
}

// ═════════════════════════════════════════════════════════════════════════════
console.log('C3 — offline delete commit: network error không restore (static wiring)')

const notesSrc = fs.readFileSync(path.join(ROOT, 'src', 'stores', 'notes.ts'), 'utf8')
const calStoreSrc = fs.readFileSync(path.join(ROOT, 'src', 'stores', 'calendarEvents.ts'), 'utf8')

const notesCommit = extractDeleteCommitBlock(notesSrc, 'note')
const calCommit = extractDeleteCommitBlock(calStoreSrc, 'calendar')

check(
  'C3a notes.ts delete commit: isNetworkError(e) trước restore + throw (giữ queue pending-delete)',
  /isNetworkError\s*\(\s*e\s*\)[\s\S]*throw/.test(notesCommit),
  'commit catch vẫn restore mọi lỗi → offline delete tự hồi sinh sau 5s',
)
check(
  'C3b calendarEvents.ts delete commit: isNetworkError(e) trước restore + throw',
  /isNetworkError\s*\(\s*e\s*\)[\s\S]*throw/.test(calCommit),
  'commit catch vẫn restore mọi lỗi',
)

// ═════════════════════════════════════════════════════════════════════════════
console.log('\nC4 — authenticated delete phải dọn LocalFirst (behavior, service thật)')

const supabaseDeleteOk = {
  from: () => ({
    delete: () => ({
      eq: async () => ({ error: null }),
    }),
  }),
}

// C9 (commit 852885a) thêm import syncConflict vào services — mock bằng module THẬT để không drift
const syncConflictReal = loadTsModule(path.join(ROOT, 'src', 'utils', 'syncConflict.ts'), { '@/constants/storage': { BBQ_AUTH_LOGGED_IN_KEY: 'bbq_auth_logged_in', BBQ_DATA_OWNER_USER_ID_KEY: 'bbqone_data_owner_user_id' }, '@/utils/webLock': loadTsModule(path.join(ROOT, 'src', 'utils', 'webLock.ts'), {}) })

let notesLocalDeleteCalls = []
const notesMod = loadTsModule(path.join(ROOT, 'src', 'services', 'notes.service.ts'), {
  './supabase': { supabase: supabaseDeleteOk },
  './noteBodies.service': { noteBodiesService: {} },
  '@/utils/syncConflict': syncConflictReal,
  '@/utils/supabaseFetchAll': loadTsModule(path.join(ROOT, 'src', 'utils', 'supabaseFetchAll.ts'), {}),
  '@/services/localFirst/authMode': { isAuthenticated: async () => true },
  '@/services/localFirst/localNotes.service': {
    localNotesService: {
      delete: async (id) => {
        notesLocalDeleteCalls.push(id)
      },
    },
  },
})

notesLocalDeleteCalls = []
await notesMod.notesService.delete('note-local-orphan')
check(
  'C4a notes.service delete(authenticated) gọi localNotesService.delete',
  notesLocalDeleteCalls.includes('note-local-orphan'),
  `local delete calls = ${JSON.stringify(notesLocalDeleteCalls)} — LocalFirst entry sống → resurrect qua pushLocalToCloud`,
)

let calLocalDeleteCalls = []
const calMod = loadTsModule(path.join(ROOT, 'src', 'services', 'calendarEvents.service.ts'), {
  '@/constants/calendar': { CALENDAR_MAX_EVENTS_PER_DAY: 50 },
  './supabase': { supabase: supabaseDeleteOk },
  '@/utils/syncConflict': syncConflictReal,
  '@/utils/supabaseFetchAll': loadTsModule(path.join(ROOT, 'src', 'utils', 'supabaseFetchAll.ts'), {}),
  '@/services/localFirst/authMode': { isAuthenticated: async () => true },
  '@/services/localFirst/localCalendarEvents.service': {
    localCalendarEventsService: {
      delete: async (id) => {
        calLocalDeleteCalls.push(id)
      },
    },
  },
})

calLocalDeleteCalls = []
await calMod.calendarEventsService.delete('ev-local-orphan')
check(
  'C4b calendarEvents.service delete(authenticated) gọi localCalendarEventsService.delete',
  calLocalDeleteCalls.includes('ev-local-orphan'),
  `local delete calls = ${JSON.stringify(calLocalDeleteCalls)}`,
)

// ═════════════════════════════════════════════════════════════════════════════
console.log('\nC6 — pushLocalToCloud happy path: selective clear, không clearAllLocal mid-push orphans')

const LOCAL_KEYS = {
  notes: 'bbqone_local_notes',
  noteBodies: 'bbqone_local_note_bodies',
  folders: 'bbqone_local_folders',
  bookmarks: 'bbqone_local_bookmarks',
  calendarEvents: 'bbqone_local_calendar_events',
  metadata: 'bbqone_local_metadata',
}

const storeData = new Map([
  [LOCAL_KEYS.notes, [{ id: 'n1', title: 't', folder_id: null, tags: [], __synced: false }]],
  [LOCAL_KEYS.folders, []],
  [LOCAL_KEYS.noteBodies, []],
  [LOCAL_KEYS.bookmarks, []],
  [LOCAL_KEYS.calendarEvents, []],
])

let clearAllLocalCalled = false
let setArrayAfterPush = false

const localStoreMock = {
  async getArray(key) {
    return storeData.get(key) ?? []
  },
  async setArray(key, arr) {
    storeData.set(key, arr)
    if (key === LOCAL_KEYS.notes) setArrayAfterPush = true
  },
  // QC8: sửa kho đi qua `change` (có khóa), vẫn ghi bằng setArray.
  async change(key, fn) {
    await this.setArray(key, fn(await this.getArray(key)))
  },
  async clearAllLocal() {
    clearAllLocalCalled = true
    for (const k of storeData.keys()) storeData.set(k, [])
  },
}

const syncEngine = loadTsModule(
  path.join(ROOT, 'src', 'services', 'localFirst', 'syncEngine.service.ts'),
  {
    '@/services/supabase': {
      supabase: {
        auth: {
          onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
        },
        from: () => ({
          upsert: async () => ({ error: null }),
          select: () => { const q = { eq: () => q, order: () => q, range: async () => ({ data: [], error: null }) }; return q }, // QC5: hỏi thư mục nào đang bảo mật trước khi gửi
        }),
      },
    },
    './authMode': { getCurrentUserId: async () => 'user-1', isStillUser: async () => true },
    './localStore.service': { localStore: localStoreMock, isDeletedHere: () => false },
    '@/types/localFirst': { LOCAL_STORAGE_KEYS: LOCAL_KEYS },
    './conflictDetector': { detectSyncConflicts: async () => ({ totalConflicts: 0 }) },
    './dataOwner.service': { isPushAllowedFor: async () => true },
    // S2C1.4: syncEngine import secureCrypto + accountSession — account tắt (resolve → null).
    '@/utils/secureCrypto': loadTsModule(path.join(ROOT, 'src', 'utils', 'secureCrypto.ts'), {}),
    '@/utils/accountSession': { resolveAccountForPush: async () => null },
  },
)

clearAllLocalCalled = false
setArrayAfterPush = false
globalThis.chrome ??= { storage: { local: { get: async () => ({}), set: async () => {} } } } // QC2: pushLocalToCloud đọc cache trước khi gửi
await syncEngine.pushLocalToCloud('use-local')

check(
  'C6.1 happy push KHÔNG gọi clearAllLocal (tránh xóa entry mới mid-push)',
  !clearAllLocalCalled,
  'clearAllLocal() vẫn chạy trên happy path → entry LocalFirst mới bị mất',
)
check(
  'C6.2 happy push dùng setArray selective (_clearSyncedEntries)',
  setArrayAfterPush,
  'không thấy setArray sau push — chưa dọn theo id đã sync',
)

// ═════════════════════════════════════════════════════════════════════════════
console.log('\nC7 — overdue reminder sau refresh + auth init (static App.vue)')

const appSrc = fs.readFileSync(path.join(ROOT, 'src', 'pages', 'App.vue'), 'utf8')

const onMountedBlock = appSrc.match(/onMounted\(async \(\) => \{([\s\S]*?)\n  \}\)/)?.[1] ?? ''

// U12 (đổi có chủ đích — Sir chốt 2026-10-28): quá hạn không còn là hộp thoại tự bật mà là một mục
// trong chip lịch. Chip là computed theo calendar.events → tự cập nhật sau mỗi lần pull / đăng nhập
// muộn (đúng mục đích cũ của C7a / C7b: không nhắc trên dữ liệu cache cũ, không bỏ sót khi login chậm).
const chipSrcC7 = fs.readFileSync(path.join(ROOT, 'src', 'components', 'calendar', 'CalendarAgendaChip.vue'), 'utf8')
check(
  'C7a quá hạn tính lại theo calendar.events (computed trong chip), không tự bật hộp thoại trên cache cũ',
  !appSrc.includes('maybeShowOverdueReminder') && /computed\([\s\S]{0,200}listOverdueIncompleteEvents\(calendar\.events\)/.test(chipSrcC7),
  'còn hộp thoại tự bật / chip không đọc store',
)

check(
  'C7b đăng nhập muộn vẫn thấy quá hạn (chip phụ thuộc store, không phụ thuộc lúc mount)',
  !/isOverdueReminderDismissed/.test(appSrc) && chipSrcC7.includes('calendar.events'),
  'còn phụ thuộc cờ / thời điểm mount',
)

// ═════════════════════════════════════════════════════════════════════════════
console.log('\nR4 — flush pending-delete trước pull (chống resurrect tạm thời sau offline delete)')

const refreshFnStart = appSrc.indexOf('async function refreshStoresFromNetwork')
const refreshFn =
  refreshFnStart === -1 ? '' : appSrc.slice(refreshFnStart, appSrc.indexOf('}', refreshFnStart) + 1)
const iFlush = refreshFn.indexOf("flushOrphanedPendingDeleteCommits('respect-expiry')")
const iPullR4 = refreshFn.indexOf('loadStores()')

check(
  "R4 refreshStoresFromNetwork: flushOrphanedPendingDeleteCommits('respect-expiry') TRƯỚC pull",
  iFlush !== -1 && iPullR4 !== -1 && iFlush < iPullR4,
  `offline delete (C3, entry còn treo trong queue) → mạng về khi popup mở → pull thấy row còn trên server → row hiện lại UI cho tới lần mở popup sau (iFlush=${iFlush}, iPull=${iPullR4})`,
)

// ═════════════════════════════════════════════════════════════════════════════
console.log('\n──────────────────────────────────────────────')
if (failures.length > 0) {
  console.log(`❌ FAIL (${failures.length}):\n- ${failures.join('\n- ')}`)
  console.log('\n→ Áp specs/C3-C4-C6-C7-sync-hardening.spec.md để chuyển sang PASS.')
  process.exit(1)
}
console.log('✅ PASS — C3/C4/C6/C7 sync hardening đúng spec.')
