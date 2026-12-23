/**
 * SEC-22: ghim `connect-src` của CSP vào đúng host project Supabase lúc build (vite.config.ts gọi).
 *
 * Host không hợp lệ trong ngữ pháp CSP (vd `YOUR_PROJECT_REF` có dấu `_`) thì trình duyệt bỏ cả nguồn đó → chặn luôn máy chủ
 * của chính mình. Vì vậy chỉ ghim khi chắc chắn host hợp lệ; mọi trường hợp khác giữ wildcard.
 */

export const SUPABASE_CSP_WILDCARD = 'https://*.supabase.co'

/** Đúng MỘT nhãn DNS (chữ thường, số, gạch nối ở giữa, tối đa 63 ký tự) trước `.supabase.co`. */
const SUPABASE_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.supabase\.co$/

/** `https://<ref>.supabase.co` khi URL là https + đúng một nhãn hợp lệ trước `.supabase.co`; còn lại → `null`. */
export function supabaseCspSource(url: string | null | undefined): string | null {
  let parsed: URL
  try {
    parsed = new URL((url ?? '').trim())
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.port !== '' || parsed.username !== '' || parsed.password !== '') return null
  const host = parsed.hostname.toLowerCase()
  return SUPABASE_HOST.test(host) ? `https://${host}` : null
}

/** Trả bản sao của manifest (không sửa bản truyền vào); chỉ `content_security_policy.extension_pages` có thể khác. */
export function pinSupabaseCsp<T extends { content_security_policy?: { extension_pages?: string } }>(
  manifest: T,
  url: string | null | undefined,
): { manifest: T; pinned: boolean; source: string | null } {
  const copy = JSON.parse(JSON.stringify(manifest)) as T
  const source = supabaseCspSource(url)
  const csp = copy.content_security_policy
  if (source === null || !csp?.extension_pages?.includes(SUPABASE_CSP_WILDCARD)) {
    return { manifest: copy, pinned: false, source }
  }
  csp.extension_pages = csp.extension_pages.split(SUPABASE_CSP_WILDCARD).join(source)
  return { manifest: copy, pinned: true, source }
}
