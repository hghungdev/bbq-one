import {
  backupCounts,
  backupDigest,
  backupFileName,
  buildBackup,
  isBackupEmpty,
  localDayKey,
  restoreWrites,
  serializeBackup,
  shouldCheckAutoBackup,
  toBackupData,
  type BackupCounts,
  type BackupData,
} from '@/utils/backupFile'
import { encryptBackupText, isBackupCryptoConfig, type BackupCryptoConfig } from '@/utils/backupCrypto'
import {
  BBQ_ACCOUNT_ROWS_KEY,
  BBQ_AUTH_LOGGED_IN_KEY,
  BBQ_BACKUP_CRYPTO_KEY,
  BBQ_BACKUP_STATE_KEY,
  BBQ_PENDING_DELETE_COMMITS_KEY,
  BBQ_RESTORE_EPOCH_KEY,
  BOOKMARKS_CACHE_KEY,
  FOLDERS_CACHE_KEY,
  NOTE_BODIES_CACHE_KEY,
  NOTES_CACHE_KEY,
} from '@/constants/storage'
import { clearAllNoteDrafts } from '@/services/noteDraft.service'
import { oldRowsNotice } from '@/services/localFirst/oldStore.service'
import { CALENDAR_EVENTS_CACHE_KEY } from '@/constants/calendar'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'

/**
 * B1: sao lưu ra file (Tải xuống) + khôi phục "thay toàn bộ" — chế độ không đăng nhập. Quyền `downloads` sẵn có.
 * Đọc từ kho (dạng lưu thật): ghi chú thư mục bảo mật giữ nguyên mã hóa, không lấy bản đã giải mã trong RAM.
 */

export interface BackupState {
  /**
   * Công tắc "Tự động sao lưu" — B2: mặc định TẮT, chỉ bật khi người dùng tự bật trong Cài đặt (tự tải file khi mở
   * extension làm người dùng tưởng virus — Sir 2026-11-03).
   */
  autoEnabled: boolean
  lastBackupAt: string | null
  /** SHA-256 phần dữ liệu của lần sao lưu gần nhất (tự động hoặc tay). */
  lastBackupDigest: string | null
  /** Ngày (giờ máy) tự sao lưu đã kiểm — mỗi ngày đọc toàn kho tối đa 1 lần. */
  lastCheckDay: string | null
  lastRestore: { at: string; counts: BackupCounts } | null
}

/**
 * Dạng lưu trong kho. B2: công tắc ở `autoOptIn`; `autoEnabled` cũ (2.1.0–2.3.1 tự ghi `true` mặc định ở lần ghi trạng
 * thái đầu tiên) bị bỏ qua → mọi máy về TẮT.
 */
type StoredBackupState = Omit<Partial<BackupState>, 'autoEnabled'> & { autoOptIn?: boolean }

/** Dạng RAM → dạng lưu trong kho (B2: công tắc nằm ở `autoOptIn`, không bao giờ ghi `autoEnabled`). */
function toStoredState(state: BackupState): StoredBackupState {
  const { autoEnabled, ...rest } = state
  return { ...rest, autoOptIn: autoEnabled }
}

export async function readBackupState(): Promise<BackupState> {
  const r = await chrome.storage.local.get(BBQ_BACKUP_STATE_KEY)
  const s = (r[BBQ_BACKUP_STATE_KEY] ?? {}) as StoredBackupState
  return {
    autoEnabled: s.autoOptIn === true,
    lastBackupAt: s.lastBackupAt ?? null,
    lastBackupDigest: s.lastBackupDigest ?? null,
    lastCheckDay: s.lastCheckDay ?? null,
    lastRestore: s.lastRestore ?? null,
  }
}

export async function writeBackupState(patch: Partial<BackupState>): Promise<void> {
  const next = toStoredState({ ...(await readBackupState()), ...patch })
  await chrome.storage.local.set({ [BBQ_BACKUP_STATE_KEY]: next })
}

export type BackupCryptoState = { status: 'off' } | { status: 'on'; config: BackupCryptoConfig } | { status: 'broken' }

/** Y2: cần ghi file mà cấu hình mã hóa trong kho hỏng — dừng, không ghi chữ thường. */
export class BackupCryptoBrokenError extends Error {
  constructor(message = 'backup encryption config is broken') {
    super(message)
    this.name = 'BackupCryptoBrokenError'
  }
}

/** S3: cấu hình mã hóa file sao lưu. 'off' = không có khóa trong kho; 'broken' = có khóa nhưng sai dạng (KHÔNG coi là tắt). */
export async function readBackupCryptoState(): Promise<BackupCryptoState> {
  const raw: unknown = (await chrome.storage.local.get(BBQ_BACKUP_CRYPTO_KEY))[BBQ_BACKUP_CRYPTO_KEY]
  if (raw === undefined) return { status: 'off' }
  return isBackupCryptoConfig(raw) ? { status: 'on', config: raw } : { status: 'broken' }
}

/** Cho nơi chỉ cần cấu hình hợp lệ: 'on' → config; 'off' / 'broken' → `null`. */
export async function readBackupCrypto(): Promise<BackupCryptoConfig | null> {
  const cryptoState = await readBackupCryptoState()
  return cryptoState.status === 'on' ? cryptoState.config : null
}

/** `null` = tắt mã hóa (file đã tạo vẫn mở được bằng mật khẩu của nó). */
export async function writeBackupCrypto(config: BackupCryptoConfig | null): Promise<void> {
  if (!config) {
    await chrome.storage.local.remove(BBQ_BACKUP_CRYPTO_KEY)
    return
  }
  const state = await readBackupState()
  // Dữ liệu không đổi vẫn phải tự sao lưu lại: ghi đè file hôm nay (chữ thường / mật khẩu cũ) bằng bản mã hóa mới.
  // Y3: MỘT lần ghi — không có cảnh mã hóa đã bật mà giao diện báo thất bại.
  await chrome.storage.local.set({
    [BBQ_BACKUP_CRYPTO_KEY]: config,
    [BBQ_BACKUP_STATE_KEY]: toStoredState({ ...state, lastBackupDigest: null, lastCheckDay: null }),
  })
}

const SOURCES = {
  /** Không đăng nhập: kho máy là nguồn gốc. */
  local: {
    folders: LOCAL_STORAGE_KEYS.folders,
    notes: LOCAL_STORAGE_KEYS.notes,
    note_bodies: LOCAL_STORAGE_KEYS.noteBodies,
    calendar_events: LOCAL_STORAGE_KEYS.calendarEvents,
    bookmark_backups: LOCAL_STORAGE_KEYS.bookmarks,
  },
  /** Đã đăng nhập (cờ FEATURES.backupFileSignedIn): cache của tài khoản. */
  'account-cache': {
    folders: FOLDERS_CACHE_KEY,
    notes: NOTES_CACHE_KEY,
    note_bodies: NOTE_BODIES_CACHE_KEY,
    calendar_events: CALENDAR_EVENTS_CACHE_KEY,
    bookmark_backups: BOOKMARKS_CACHE_KEY,
  },
} as const

export type BackupSource = keyof typeof SOURCES

export async function readBackupData(source: BackupSource): Promise<BackupData> {
  const keys = SOURCES[source]
  const r = await chrome.storage.local.get(Object.values(keys))
  return toBackupData({
    folders: r[keys.folders],
    notes: r[keys.notes],
    note_bodies: r[keys.note_bodies],
    calendar_events: r[keys.calendar_events],
    bookmark_backups: r[keys.bookmark_backups],
  })
}

/**
 * Lưu vào Tải xuống, KHÔNG hỏi chỗ lưu (`saveAs: false`). Blob URL giữ 60 s rồi thu hồi — trình tải đã đọc xong từ
 * lâu (vài MB trong RAM).
 */
async function downloadJson(text: string, filename: string, overwrite: boolean): Promise<void> {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  try {
    await chrome.downloads.download({
      url,
      filename,
      saveAs: false,
      conflictAction: overwrite ? 'overwrite' : 'uniquify',
    })
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

function appVersion(): string {
  try {
    return chrome.runtime.getManifest().version
  } catch {
    return ''
  }
}

/** S3: đang bật mã hóa → file format 2; chưa bật → chữ thường như cũ. Cấu hình hỏng / mã hóa lỗi thì ném — không lùi về chữ thường. */
async function fileText(data: BackupData, now: Date): Promise<{ text: string; encrypted: boolean }> {
  const cryptoState = await readBackupCryptoState()
  if (cryptoState.status === 'broken') throw new BackupCryptoBrokenError()
  const plain = serializeBackup(buildBackup(data, { appVersion: appVersion(), now }))
  if (cryptoState.status === 'off') return { text: plain, encrypted: false }
  const text = await encryptBackupText(plain, cryptoState.config, { exportedAt: now.toISOString(), appVersion: appVersion() })
  return { text, encrypted: true }
}

/** "Sao lưu ngay" — file có ngày giờ, không ghi đè. */
export async function backupNow(opts: {
  source: BackupSource
  now: Date
}): Promise<{ filename: string; counts: BackupCounts; encrypted: boolean }> {
  const data = await readBackupData(opts.source)
  const filename = backupFileName('manual', opts.now)
  const { text, encrypted } = await fileText(data, opts.now)
  await downloadJson(text, filename, false)
  await writeBackupState({ lastBackupAt: opts.now.toISOString(), lastBackupDigest: await backupDigest(data) })
  return { filename, counts: backupCounts(data), encrypted }
}

export type AutoBackupResult = 'saved' | 'skipped' | 'unchanged' | 'empty' | 'failed'

/**
 * Tự sao lưu khi mở BBQOne (kiểu Termius "sync khi mở app"): công tắc bật, CHƯA đăng nhập, hôm nay chưa kiểm, có dữ
 * liệu, dữ liệu khác lần sao lưu trước → `BBQOne/bbqone-auto-<thứ>.json` (ghi đè cùng thứ → 7 ngày gần nhất).
 */
export async function maybeAutoBackup(opts: { signedIn: boolean; now: Date }): Promise<AutoBackupResult> {
  const state = await readBackupState()
  const todayKey = localDayKey(opts.now)
  // Cờ đăng nhập trong kho: phiên Supabase có thể chưa khôi phục xong lúc mở popup.
  const flag = await chrome.storage.local.get(BBQ_AUTH_LOGGED_IN_KEY)
  const signedIn = opts.signedIn || !!flag[BBQ_AUTH_LOGGED_IN_KEY]
  if (!shouldCheckAutoBackup({ enabled: state.autoEnabled, signedIn, todayKey, lastCheckDay: state.lastCheckDay })) {
    return 'skipped'
  }
  const data = await readBackupData('local')
  if (isBackupEmpty(data)) {
    await writeBackupState({ lastCheckDay: todayKey })
    return 'empty'
  }
  const digest = await backupDigest(data)
  if (digest === state.lastBackupDigest) {
    await writeBackupState({ lastCheckDay: todayKey })
    return 'unchanged'
  }
  try {
    const { text } = await fileText(data, opts.now)
    await downloadJson(text, backupFileName('auto', opts.now, (await oldRowsNotice('')) !== null), true)
  } catch (e) {
    // Lần mở sau thử lại (không ghi "đã kiểm").
    console.error('[BBQOne] auto backup failed', e)
    return 'failed'
  }
  await writeBackupState({ lastCheckDay: todayKey, lastBackupAt: opts.now.toISOString(), lastBackupDigest: digest })
  return 'saved'
}

/**
 * Khôi phục "thay toàn bộ" (đã xác nhận 2 lần ở giao diện):
 * 1. còn dữ liệu → tải bản an toàn `bbqone-before-restore-…` (đường lui nếu nạp nhầm);
 * 2. bỏ hàng đợi xóa chờ hoàn tác TRƯỚC (background không được xóa nhầm id của dữ liệu mới) + nháp editor;
 * 3. MỘT lần ghi: kho máy + cache + epoch (trang khác đang mở tự tải lại) + trạng thái (hôm nay kiểm lại → bản mới
 *    được tự sao lưu làm mốc).
 * Người gọi tải lại trang ngay sau đó — RAM cũ không được ghi đè dữ liệu mới (N5).
 */
export async function applyRestore(input: BackupData, opts: { now: Date }): Promise<void> {
  // Bản thuần JSON: dữ liệu bọc Proxy (vd ref của Vue) bị chrome.storage ghi mảng thành object {"0": …}.
  const data = JSON.parse(JSON.stringify(input)) as BackupData
  const current = await readBackupData('local')
  if (!isBackupEmpty(current)) {
    const { text } = await fileText(current, opts.now)
    await downloadJson(text, backupFileName('before-restore', opts.now), false)
  }
  await chrome.storage.local.remove(BBQ_PENDING_DELETE_COMMITS_KEY)
  await clearAllNoteDrafts().catch(() => {})
  const state = await readBackupState()
  await chrome.storage.local.set({
    ...restoreWrites(data),
    [BBQ_ACCOUNT_ROWS_KEY]: '', // chỉ khôi phục được lúc chưa đăng nhập → kho giờ không còn là của tài khoản nào (D1)
    [BBQ_RESTORE_EPOCH_KEY]: Date.now(),
    [BBQ_BACKUP_STATE_KEY]: toStoredState({
      ...state,
      lastCheckDay: null,
      lastRestore: { at: opts.now.toISOString(), counts: backupCounts(data) },
    }),
  })
}
