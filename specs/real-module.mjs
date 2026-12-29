/**
 * Các file test chặn mọi import chưa giả lập. Những mô-đun dưới đây tự nó không gọi mạng, không cần giả → nạp MÃ THẬT; thứ chúng import tiếp vẫn lấy
 * bản giả của chính file test (`req`), trừ hằng số.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ts = createRequire(path.join(ROOT, 'package.json'))('typescript')
const REAL = {
  '@/utils/text': 'utils/text',
  '@/utils/webLock': 'utils/webLock',
  '@/utils/syncConflict': 'utils/syncConflict',
  './guardedUpdate': 'services/guardedUpdate',
  '@/services/guardedUpdate': 'services/guardedUpdate',
  './ownWrites.service': 'services/ownWrites.service',
  '@/services/ownWrites.service': 'services/ownWrites.service',
  '@/services/noteDraft.service': 'services/noteDraft.service',
  './cachedEdits': 'services/localFirst/cachedEdits',
  './localFirst/cachedEdits': 'services/localFirst/cachedEdits',
  './localStore.service': 'services/localFirst/localStore.service',
  './localFirst/localStore.service': 'services/localFirst/localStore.service',
  '@/services/localFirst/localStore.service': 'services/localFirst/localStore.service',
  '@/services/localFirst/rowsOwner': 'services/localFirst/rowsOwner',
  './foreignStash': 'services/localFirst/foreignStash',
  '@/services/localFirst/foreignStash': 'services/localFirst/foreignStash',
  '@/services/formerSalts.service': 'services/formerSalts.service',
  '@/utils/cacheWrite': 'utils/cacheWrite',
  './pushGate': 'services/localFirst/pushGate',
  './localFirst/pushGate': 'services/localFirst/pushGate',
  '@/services/localFirst/pushGate': 'services/localFirst/pushGate',
  './folderKeyChanges': 'services/localFirst/folderKeyChanges',
  './localFirst/folderKeyChanges': 'services/localFirst/folderKeyChanges',
  '@/services/localFirst/folderKeyChanges': 'services/localFirst/folderKeyChanges',
  './secureFoldersInUse': 'services/localFirst/secureFoldersInUse',
  '@/services/localFirst/secureFoldersInUse': 'services/localFirst/secureFoldersInUse',
  '@/utils/secureCrypto': 'utils/secureCrypto',
  '@/utils/supabaseFetchAll': 'utils/supabaseFetchAll',
  '@/utils/storage': 'utils/storage',
  '@/types/localFirst': 'types/localFirst',
}
/** QC6: những thứ store thư mục bảo mật dùng quanh lần đổi khóa, cho file test chỉ xét bản thân lần đổi khóa (kịch bản thật: QC5, QC6). */
export const AROUND_REKEY = {
  '@/services/guardedUpdate': { rememberRow: async () => '' },
  '@/services/localFirst/folderKeyChanges': { amendKeyChange: async () => false, GIVE_UP_MS: 120_000 },
  '@/services/noteDraft.service': { resealDrafts: async () => {} },
  '@/stores/accountCrypto': { useAccountCryptoStore: () => ({ isEnabled: () => false, getContentKey: () => null, getDekId: () => 'k1' }) },
  '@/stores/auth': { useAuthStore: () => ({ isAuthenticated: false, user: null }) },
  '@/utils/syncConflict': { listConflictBackups: async () => [], backupsWith: async () => ({}), nextLocalUpdatedAt: () => new Date().toISOString() },
  '@/utils/webLock': { withWebLock: (_n, fn) => fn(), CONFLICT_BACKUPS_LOCK: 'x' },
}
export const NOTES_AROUND_REKEY = { flushEditor: async () => {}, setAsideTyped() {}, releaseTyped() {}, keepServerEdits: async () => {} }

/** QC9: hai việc mà các store và auth gọi sang dataOwner.service. File test không xét chuyện đổi người thì để chúng không làm gì (kịch bản thật: QC8, QC9). */
const IDLE = { '@/services/localFirst/dataOwner.service': { putAwayLate: async () => {} }, '@/services/localFirst/oldStore.service': { settleOldStore: async () => {}, oldRowsNotice: async () => null },
  /** QC11 (H7): tài khoản không bật hai bước (kịch bản thật: QC11). */
  '@/services/mfa.service': { mfaService: { hidesRows: async () => false } } }

const loaded = new WeakMap()
function nested(s, req) {
  if (s.startsWith('@/constants/')) return realModule(s, req)
  try {
    return req(s)
  } catch (e) {
    if (!/\/supabase$/.test(s)) throw e
    for (const other of ['@/services/supabase', './supabase']) { // file test giả nó dưới tên khác
      if (other !== s) try { return req(other) } catch { /* thử tên sau */ }
    }
    return { supabase: { from: () => { throw new Error('file test này không giả máy chủ') } } }
  }
}

export function realModule(spec, req) {
  const constants = /^@\/constants\/(storage|calendar)$/.test(spec) && spec.slice(2)
  const rel = constants || REAL[spec]
  if (!rel) return IDLE[spec] ?? null
  const mine = loaded.get(req) ?? new Map()
  loaded.set(req, mine)
  if (!mine.has(rel)) {
    const js = ts.transpileModule(fs.readFileSync(path.join(ROOT, 'src', `${rel}.ts`), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
    const mod = { exports: {} }
    mine.set(rel, mod)
    new Function('require', 'module', 'exports', js)((s) => nested(s, req), mod, mod.exports)
  }
  return mine.get(rel).exports
}
