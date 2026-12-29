import { supabase } from './supabase'
import { recoverSupabaseAuthFromStaleSession } from '@/services/supabaseAuthRecovery.service'
import { isBookmarkRestoreRunning } from './bookmarkRestore.service'
import { bookmarksService } from './bookmarks.service'
import { mfaService } from './mfa.service'
import { buildBookmarkBackupLabel } from '@/utils/bookmarkBackupLabel'
import {
  getPersistedBookmarkTreeHash,
  hashBookmarkTree,
  setPersistedBookmarkTreeHash,
} from '@/utils/bookmarkFingerprint'

/** Gom nhiều sự kiện bookmark liên tiếp (import / restore) thành một lần backup. */
const DEBOUNCE_MS = 4000

let debounceTimer: ReturnType<typeof setTimeout> | null = null

/**
 * Gọi từ background khi có thay đổi bookmark — debounce rồi backup nếu đã login
 * và cây hiện tại khác snapshot đã sync lần trước.
 */
export function scheduleBookmarkAutoBackup(): void {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void runBookmarkAutoBackup()
  }, DEBOUNCE_MS)
}

async function runBookmarkAutoBackup(): Promise<void> {
  // B3: không chụp cây đang khôi phục dở — khôi phục xong background hẹn lại.
  if (isBookmarkRestoreRunning()) return
  try {
    const {
      data: { session },
      error: sessionErr,
    } = await supabase.auth.getSession()
    if (sessionErr) {
      await recoverSupabaseAuthFromStaleSession(sessionErr)
      return
    }
    // S2: phiên aal1 còn chờ mã 2 bước → chưa phải đăng nhập (RLS cũng chặn).
    if (!session || (await mfaService.isPending())) return

    const tree = await bookmarksService.getFromBrowser()
    const fp = await hashBookmarkTree(tree)
    const last = await getPersistedBookmarkTreeHash()
    if (fp === last) return

    const label = buildBookmarkBackupLabel('auto')
    await bookmarksService.saveBackup(tree, label, true)
  } catch (e) {
    console.warn('[BBQNote] bookmark auto-backup failed', e)
  }
}

/**
 * Lần đầu sau khi cài / khởi động: nếu đã login mà chưa có hash baseline,
 * ghi hash của cây hiện tại (không tạo row trên Supabase) để lần sau chỉ backup khi có delta.
 */
export async function bootstrapBookmarkBaseline(): Promise<void> {
  try {
    const {
      data: { session },
      error: sessionErr,
    } = await supabase.auth.getSession()
    if (sessionErr) {
      await recoverSupabaseAuthFromStaleSession(sessionErr)
      return
    }
    // S2: phiên aal1 còn chờ mã 2 bước → chưa phải đăng nhập (RLS cũng chặn).
    if (!session || (await mfaService.isPending())) return

    const existing = await getPersistedBookmarkTreeHash()
    if (existing !== null) return

    const tree = await bookmarksService.getFromBrowser()
    await setPersistedBookmarkTreeHash(await hashBookmarkTree(tree))
  } catch (e) {
    console.warn('[BBQNote] bookmark baseline bootstrap failed', e)
  }
}
