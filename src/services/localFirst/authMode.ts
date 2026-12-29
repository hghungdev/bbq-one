import { supabase } from '@/services/supabase'
import { recoverSupabaseAuthFromStaleSession } from '@/services/supabaseAuthRecovery.service'
import { isOnline } from '@/services/networkReachability.service'
import { BBQ_AUTH_LOGGED_IN_KEY } from '@/constants/storage'
import { storeOpenedFor } from '@/services/localFirst/foreignStash'
import { mfaService } from '@/services/mfa.service'

/** Cờ cache trạng thái logged-in để tránh gọi Supabase khi offline (getSession có thể
 *  trigger token refresh sang network và hang). Ghi/xóa qua auth store. */
async function readCachedLoggedInFlag(): Promise<boolean> {
  try {
    const r = await chrome.storage.local.get(BBQ_AUTH_LOGGED_IN_KEY)
    return !!r[BBQ_AUTH_LOGGED_IN_KEY]
  } catch {
    return false
  }
}

/**
 * Check if user is authenticated (has active Supabase session).
 * Used by all dual-mode services to decide where to read/write.
 *
 * Offline policy: KHÔNG gọi Supabase.auth.getSession() vì nó có thể trigger
 * token refresh đi network → hang. Đọc cờ cache (set bởi auth store khi
 * login/logout) để biết user có logged-in trước khi mất mạng hay không.
 */
export async function isAuthenticated(): Promise<boolean> {
  if (!isOnline()) {
    return readCachedLoggedInFlag()
  }
  const { data, error } = await supabase.auth.getSession()
  if (error) {
    await recoverSupabaseAuthFromStaleSession(error)
    return false
  }
  // S2: phiên aal1 còn chờ mã 2 bước = chưa đăng nhập (máy chủ cũng chặn bằng RLS aal2).
  return !!data.session && !(await mfaService.isPending())
}

/**
 * D3: phiên vừa mất (cửa sổ khác đăng xuất) mà cửa sổ này còn mở kho của tài khoản → chưa phải chế độ chưa đăng nhập. Báo "hết phiên" để nơi gọi giữ lần sửa trên máy như khi
 * mất mạng, thay vì đi tìm hàng trong kho của lúc chưa đăng nhập rồi báo không có.
 * H12: `startedFor` = storeOpenedFor() lúc bắt đầu, trước khi chờ gì: người đó ra hẳn trong lúc chờ thì cũng là hết phiên, không phải khách đang tạo.
 */
export function assertSignedOut(startedFor: string | null = null): void {
  if (startedFor !== null || storeOpenedFor() !== null) throw new Error('Not authenticated')
}

/** T1: phiên lúc này còn đúng là của người này? (đổi tài khoản giữa lượt đồng bộ → dừng, không gửi hàng của người trước bằng phiên của người sau) */
export async function isStillUser(userId: string): Promise<boolean> {
  return (await getCurrentUserId().catch(() => null)) === userId
}

/** Get current user id, throwing if not logged in. Chỉ dùng cho ghi xuống cloud — gọi
 *  hàm này khi đã online; offline path không nên động vào getCurrentUserId. */
export async function getCurrentUserId(): Promise<string> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession()
  if (error) {
    await recoverSupabaseAuthFromStaleSession(error)
    throw new Error('Not authenticated')
  }
  const id = session?.user?.id
  if (!id) throw new Error('Not authenticated')
  return id
}
