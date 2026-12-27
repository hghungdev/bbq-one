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
const AUTH_MS = 20_000
const READ_MS = 15_000
const WRITE_MS = 12_000

/** QC1: hạn chờ PHẢN HỒI ĐẦU TIÊN. Ghi thì cộng 1 giây cho mỗi 50 KB phải gửi (bản sao lưu bookmark lớn, mạng chậm). */
function limitFor(url: string, method: string, body: unknown): number {
  if (url.includes('/auth/v1/logout')) return LOGOUT_MS
  if (url.includes('/auth/v1/')) return AUTH_MS
  if (method === 'GET' || method === 'HEAD') return READ_MS
  return WRITE_MS + (typeof body === 'string' ? body.length / 50 : 0)
}

/**
 * QC1: không yêu cầu nào chờ mãi, và máy chủ trục trặc (5xx) được coi như mất mạng → bản sửa nằm lại trên máy, gửi lại sau.
 * Tên lỗi là AbortError để postgrest-js không tự thử lại thêm ba lần; 503 / 520 khi đọc thì để nó tự thử như cũ.
 */
export const fetchWithLimits: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const method = (init?.method ?? 'GET').toUpperCase()
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(new DOMException('Request timed out', 'AbortError')), limitFor(url, method, init?.body))
  try {
    const res = await fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit.signal]) : limit.signal })
    const retriedByClient = method === 'GET' && (res.status === 503 || res.status === 520)
    if (res.status >= 500 && url.includes('/rest/v1/') && !retriedByClient) {
      throw new DOMException(`Failed to fetch (HTTP ${res.status})`, 'AbortError')
    }
    return res
  } finally {
    clearTimeout(timer)
  }
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { fetch: fetchWithLimits },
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
