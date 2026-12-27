import { createClient } from '@supabase/supabase-js'
import { chromeSessionStorageAdapter } from '@/utils/storage'

const SUPABASE_URL = (
  import.meta.env.VITE_SUPABASE_URL as string | undefined
)?.trim() ?? ''
const SUPABASE_ANON_KEY = (
  import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
)?.trim() ?? ''

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  const msg =
    '[BBQOne] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to .env and set values.'
  if (import.meta.env.PROD) {
    throw new Error(msg)
  }
  console.warn(msg)
}

/** U43: máy chủ treo thì yêu cầu đăng xuất tự hủy sau 5 giây; phiên trên máy vẫn được xóa như khi mất mạng. */
const LOGOUT_MS = 5_000
export const fetchWithLogoutLimit: typeof fetch = (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!url.includes('/auth/v1/logout')) return fetch(input, init)
  const limit = AbortSignal.timeout(LOGOUT_MS)
  return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit })
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { fetch: fetchWithLogoutLimit },
  auth: {
    flowType: 'pkce',
    /** Extension không có OAuth redirect URL — tránh GoTrue parse hash/query sai. */
    detectSessionInUrl: false,
    storage: chromeSessionStorageAdapter,
    autoRefreshToken: true,
    persistSession: true,
    /**
     * N6.1: KHÔNG truyền `lock` (deprecated từ auth-js 2.107, bỏ ở v3) — auth-js tự điều phối refresh token giữa popup /
     * tab / SW: single-flight + commit guard đọc lại kho phiên chung ở trên + máy chủ trả token đang hiệu lực.
     */
  },
})

/**
 * SEC15: client TẠM cho việc cần đăng nhập lại mà không được đụng phiên đang dùng (đổi mật khẩu).
 * Không lưu phiên (chỉ RAM), không tự làm mới token, khóa kho riêng → client chính / service worker không thấy nó.
 */
export function createDetachedAuthClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      persistSession: false,
      autoRefreshToken: false,
      storageKey: 'bbqone-detached-auth',
    },
  })
}
