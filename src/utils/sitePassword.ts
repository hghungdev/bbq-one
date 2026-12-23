/**
 * A2 + A5: tạo mật khẩu từ một mật khẩu gốc — tất định: cùng đầu vào → luôn cùng một mật khẩu, không cần lưu. Tên trang
 * và tài khoản không bắt buộc; bỏ trống tên trang (`''` trong ngữ cảnh) → một mật khẩu dùng chung cho mọi nơi.
 * Module thuần: không DOM, không API extension, không lưu trữ, không ghi log.
 *
 * ⚠ THUẬT TOÁN PHIÊN BẢN 1 ĐÃ ĐÓNG BĂNG. Đổi bất kỳ chi tiết nào (chuẩn hóa, ngữ cảnh, tham số Argon2id, bộ ký tự, thứ
 * tự lấy / chèn) = mọi mật khẩu người dùng đã đăng ký đổi theo và họ mất quyền vào tài khoản. Cần đổi thì thêm phiên
 * bản 2 chạy song song, KHÔNG sửa phiên bản 1. Đặc tả: specs/A2-site-password.spec.md.
 */
import { argon2idAsync } from '@noble/hashes/argon2.js'

export const SITE_PASSWORD_VERSION = 1
export const SITE_PASSWORD_ARGON2 = { memoryKiB: 65536, passes: 3, parallelism: 1, bytes: 64 } as const
export const SITE_PASSWORD_SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%&*?-_=+',
} as const
export const SITE_PASSWORD_DEFAULTS = {
  length: 20,
  counter: 1,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
} as const
export const SITE_PASSWORD_LIMITS = { minLength: 8, maxLength: 64, maxCounter: 9999 } as const

const CONTEXT_LABEL = 'bbqone-site-password'
/** Thứ tự bộ ký tự + chữ cờ của từng bộ trong ngữ cảnh — thuộc phần đóng băng. */
const SET_ORDER = [
  ['lower', 'l'],
  ['upper', 'u'],
  ['digits', 'd'],
  ['symbols', 's'],
] as const
/** Báo tiến độ mỗi ~2 % — đủ mượt mà không vẽ lại hàng nghìn lần. */
const PROGRESS_STEP = 0.02

export interface SitePasswordCharsets {
  lower: boolean
  upper: boolean
  digits: boolean
  symbols: boolean
}

export interface SitePasswordOptions extends Partial<SitePasswordCharsets> {
  master: string
  site: string
  account?: string
  counter?: number
  length?: number
}

export type SitePasswordErrorCode = 'emptyMaster' | 'noCharset' | 'badLength' | 'badCounter'

export class SitePasswordError extends Error {
  readonly code: SitePasswordErrorCode

  constructor(code: SitePasswordErrorCode) {
    super(`sitePassword: ${code}`)
    this.name = 'SitePasswordError'
    this.code = code
  }
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

/** `https://www.Facebook.com/login?x=1` → `facebook.com`; tên tự đặt (`My  Bank`) → `my bank`. */
export function normalizeSite(input: string): string {
  return input
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#][\s\S]*$/, '')
    .replace(/^www\./, '')
    .replace(/\.+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeAccount(input: string): string {
  return input.normalize('NFC').trim().toLowerCase()
}

/** Ánh xạ entropy → mật khẩu: coi mảng byte là một số nguyên không dấu big-endian rồi chia lấy dư liên tiếp. */
export function passwordFromEntropy(entropy: Uint8Array, opts: SitePasswordCharsets & { length: number }): string {
  let rest = 0n
  for (const byte of entropy) rest = (rest << 8n) | BigInt(byte)
  const take = (n: number): number => {
    const size = BigInt(n)
    const picked = Number(rest % size)
    rest /= size
    return picked
  }

  const sets = SET_ORDER.filter(([name]) => opts[name]).map(([name]) => SITE_PASSWORD_SETS[name])
  const alphabet = sets.join('')
  const chars: string[] = []
  for (let i = opts.length - sets.length; i > 0; i--) chars.push(alphabet[take(alphabet.length)])
  // Lấy đủ các ký tự bắt buộc TRƯỚC, rồi mới lấy vị trí chèn — thứ tự này thuộc phần đóng băng.
  const required = sets.map((set) => set[take(set.length)])
  for (const char of required) chars.splice(take(chars.length + 1), 0, char)
  return chars.join('')
}

export async function deriveSitePassword(
  opts: SitePasswordOptions,
  onProgress?: (fraction: number) => void,
): Promise<string> {
  const D = SITE_PASSWORD_DEFAULTS
  const { master, account = '', counter = D.counter, length = D.length } = opts
  const charsets: SitePasswordCharsets = {
    lower: opts.lower ?? D.lower,
    upper: opts.upper ?? D.upper,
    digits: opts.digits ?? D.digits,
    symbols: opts.symbols ?? D.symbols,
  }
  const enabled = SET_ORDER.filter(([name]) => charsets[name])
  const site = normalizeSite(opts.site)

  if (master === '') throw new SitePasswordError('emptyMaster')
  if (enabled.length === 0) throw new SitePasswordError('noCharset')
  const minLength = Math.max(SITE_PASSWORD_LIMITS.minLength, enabled.length)
  if (!Number.isInteger(length) || length < minLength || length > SITE_PASSWORD_LIMITS.maxLength) {
    throw new SitePasswordError('badLength')
  }
  if (!Number.isInteger(counter) || counter < 1 || counter > SITE_PASSWORD_LIMITS.maxCounter) {
    throw new SitePasswordError('badCounter')
  }

  const flags = enabled.map(([, flag]) => flag).join('')
  const context = JSON.stringify([
    CONTEXT_LABEL,
    SITE_PASSWORD_VERSION,
    site,
    normalizeAccount(account),
    counter,
    length,
    flags,
  ])
  const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(context)))

  let last = 0
  // NFC: mật khẩu tiếng Việt gõ bằng bộ gõ khác nhau (dựng sẵn / tổ hợp) phải ra cùng kết quả. Không cắt khoảng trắng.
  const entropy = await argon2idAsync(utf8(master.normalize('NFC')), salt, {
    m: SITE_PASSWORD_ARGON2.memoryKiB,
    t: SITE_PASSWORD_ARGON2.passes,
    p: SITE_PASSWORD_ARGON2.parallelism,
    dkLen: SITE_PASSWORD_ARGON2.bytes,
    onProgress: (fraction) => {
      // Mốc 1 chỉ báo một lần, sau khi mật khẩu đã sẵn sàng.
      if (fraction >= 1 || fraction - last < PROGRESS_STEP) return
      last = fraction
      onProgress?.(fraction)
    },
  })
  try {
    const password = passwordFromEntropy(entropy, { ...charsets, length })
    onProgress?.(1)
    return password
  } finally {
    entropy.fill(0)
  }
}
