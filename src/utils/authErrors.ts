import type { I18nKey } from '@/i18n/en'

/** Hai lỗi đăng nhập thường gặp; null = lỗi khác (hiện nguyên thông báo của máy chủ). */
export type AuthErrorKind = 'credentials' | 'network'

const NETWORK_HINTS = ['failed to fetch', 'networkerror', 'network request failed', 'load failed', 'timed out', 'timeout']

function rawMessage(error: unknown): string {
  if (typeof error === 'string') return error
  return error instanceof Error ? error.message : String(error)
}

export function authErrorKind(error: unknown): AuthErrorKind | null {
  const code = (error as { code?: unknown } | null)?.code
  const lower = rawMessage(error).toLowerCase()
  if (code === 'invalid_credentials' || lower.includes('invalid login credentials')) return 'credentials'
  return NETWORK_HINTS.some((h) => lower.includes(h)) ? 'network' : null
}

/**
 * Thông báo lỗi đăng nhập theo ngôn ngữ giao diện. "Email hoặc mật khẩu không đúng" — cố ý không nói cái nào sai (không để
 * dò xem email nào có tài khoản).
 */
export function formatAuthErrorMessage(error: unknown, t: (key: I18nKey) => string): string {
  const kind = authErrorKind(error)
  if (kind === 'credentials') return t('login.errCredentials')
  if (kind === 'network') return t('login.errNetwork')
  return rawMessage(error)
}
