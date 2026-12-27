/**
 * A1: mã hóa / giải mã văn bản bằng mật khẩu — AES-256-GCM (WebCrypto), khóa dẫn từ mật khẩu bằng Argon2id.
 * Module thuần: không DOM, không API extension, không lưu trữ, không ghi log.
 *
 * Định dạng ghi ra (`bbq1`): `bbqaes:1:` + base64url không đệm của salt(16) ‖ iv(12) ‖ ciphertext ‖ tag(16).
 * Định dạng chỉ đọc (`compat`): Base64 chuẩn không tiền tố, khóa PBKDF2-SHA256 150.000 vòng, không AAD.
 * Đọc `bbq1` chấp nhận chữ bọc quanh khi dán (P20: dấu ngoặc, "> ", dấu câu cuối); chuỗi ghi ra không đổi.
 * Đổi thuật toán / tham số = tiền tố phiên bản mới (`bbqaes:2:`), KHÔNG sửa hằng số của phiên bản 1.
 */
import { argon2idAsync } from '@noble/hashes/argon2.js'

export const TEXT_CRYPTO_PREFIX = 'bbqaes:1:'
export const TEXT_CRYPTO_ARGON2 = { memoryKiB: 65536, passes: 3, parallelism: 1 } as const
export const TEXT_CRYPTO_COMPAT_ITERATIONS = 150_000
/** Giới hạn chữ gốc khi mã hóa (đơn vị UTF-16, như `String.length`). */
export const TEXT_CRYPTO_MAX_CHARS = 200_000
/** Giới hạn chuỗi cần giải (đã bỏ khoảng trắng): 200.000 ký tự × 3 byte × 4/3 ≈ 800.000 ký tự Base64 + phần đầu. */
export const TEXT_CRYPTO_MAX_PAYLOAD_CHARS = 810_000

/** AAD gắn phiên bản định dạng vào thẻ xác thực. */
const AAD = 'bbqaes:1'
const SALT_BYTES = 16
const IV_BYTES = 12
const TAG_BYTES = 16
const KEY_BYTES = 32
const MIN_PAYLOAD_BYTES = SALT_BYTES + IV_BYTES + TAG_BYTES
/** Báo tiến độ mỗi ~2 % — đủ mượt mà không vẽ lại hàng nghìn lần. */
const PROGRESS_STEP = 0.02

/** Bỏ 0 O 1 l I — dễ nhầm khi đọc / chép tay. */
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
const PASSWORD_MIN = 12
const PASSWORD_MAX = 64
const PASSWORD_DEFAULT = 20

export type TextCryptoFormat = 'bbq1' | 'compat'
export type TextCryptoErrorCode = 'emptyText' | 'emptyPassword' | 'tooLong' | 'format' | 'multiple' | 'auth'

export class TextCryptoError extends Error {
  readonly code: TextCryptoErrorCode

  constructor(code: TextCryptoErrorCode) {
    super(`textCrypto: ${code}`)
    this.name = 'TextCryptoError'
    this.code = code
  }
}

type ProgressFn = (fraction: number) => void

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function toBase64Url(bytes: Uint8Array): string {
  // Từng khúc: trải cả mảng vài MB vào một lời gọi sẽ tràn ngăn xếp.
  const CHUNK = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Nhận cả base64url không đệm lẫn Base64 chuẩn — bảng chữ đã được `parsePayload` kiểm trước. */
function fromBase64(body: string): Uint8Array {
  const binary = atob(body.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

/** Dấu trích dẫn "> " (kể cả lồng nhau) ở đầu mỗi dòng của thư / chat. */
const LINE_QUOTE = /^[^\S\r\n\u2028\u2029]*(?:>[^\S\r\n\u2028\u2029]*)+/gm
/** Ký tự hay bọc quanh chuỗi khi dán. Không ký tự nào thuộc bảng chữ base64url nên bỏ đi không thể làm hỏng chuỗi. */
const OPENERS = '"\'`“”„‘’«»([{<'
const CLOSERS = '"\'`“”‘’«»)]}>.,;:!?…'

function withoutQuoting(payload: string): string {
  return payload.replace(LINE_QUOTE, '').replace(/\s+/g, '')
}

/** Chuỗi `bbq1` nằm trong chữ dán vào, đã bỏ mọi thứ bọc ngoài; không phải thì trả `null`. */
function unwrapBbq(payload: string): string | null {
  const compact = withoutQuoting(payload)
  if (!compact.includes(TEXT_CRYPTO_PREFIX)) return null
  // Vòng lặp thay cho regex `[…]+$`: chuỗi dài toàn dấu câu vẫn chạy tuyến tính.
  let start = 0
  let end = compact.length
  while (start < end && OPENERS.includes(compact[start])) start++
  while (end > start && CLOSERS.includes(compact[end - 1])) end--
  const bare = compact.slice(start, end)
  return bare.startsWith(TEXT_CRYPTO_PREFIX) ? bare : null
}

/** Dấu `:` không thuộc bảng chữ base64url nên mỗi tiền tố đúng là một chuỗi. */
function countBbqBlocks(payload: string): number {
  return withoutQuoting(payload).split(TEXT_CRYPTO_PREFIX).length - 1
}

/** Nhận dạng + trả phần thân đã bỏ khoảng trắng (chuỗi dán từ thư hay bị ngắt dòng). Chỉ tính độ dài, chưa giải Base64. */
function parsePayload(payload: string): { format: TextCryptoFormat; body: string } | null {
  const bbq = unwrapBbq(payload)
  if (bbq !== null) {
    const body = bbq.slice(TEXT_CRYPTO_PREFIX.length)
    if (!/^[A-Za-z0-9_-]+$/.test(body) || body.length % 4 === 1) return null
    return Math.floor((body.length * 3) / 4) >= MIN_PAYLOAD_BYTES ? { format: 'bbq1', body } : null
  }
  const compact = payload.replace(/\s+/g, '')
  // A6: công cụ tham khảo xuất Base64 chuẩn BỎ dấu đệm '=' — nhận cả hai dạng (có / không đệm).
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null
  const body = compact.replace(/=+$/, '')
  // Dư 1 ký tự không bao giờ là Base64 hợp lệ.
  if (body.length % 4 === 1) return null
  return Math.floor((body.length * 3) / 4) >= MIN_PAYLOAD_BYTES ? { format: 'compat', body } : null
}

export function detectTextCryptoFormat(payload: string): TextCryptoFormat | null {
  return parsePayload(payload)?.format ?? null
}

async function deriveArgon2Key(
  password: string,
  salt: Uint8Array,
  usage: 'encrypt' | 'decrypt',
  onProgress?: ProgressFn,
): Promise<CryptoKey> {
  let last = 0
  // NFC: cùng một mật khẩu tiếng Việt gõ bằng bộ gõ khác nhau (dựng sẵn / tổ hợp) phải ra cùng khóa.
  const raw = await argon2idAsync(utf8(password.normalize('NFC')), salt, {
    m: TEXT_CRYPTO_ARGON2.memoryKiB,
    t: TEXT_CRYPTO_ARGON2.passes,
    p: TEXT_CRYPTO_ARGON2.parallelism,
    dkLen: KEY_BYTES,
    onProgress: (fraction) => {
      // Mốc 1 chỉ báo một lần, sau khi khóa đã sẵn sàng.
      if (fraction >= 1 || fraction - last < PROGRESS_STEP) return
      last = fraction
      onProgress?.(fraction)
    },
  })
  try {
    return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [usage])
  } finally {
    raw.fill(0)
  }
}

/** Khóa theo công cụ tham khảo — mật khẩu KHÔNG chuẩn hóa để khớp đúng byte bên đó đã dùng. */
async function deriveCompatKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', utf8(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: TEXT_CRYPTO_COMPAT_ITERATIONS },
    material,
    { name: 'AES-GCM', length: KEY_BYTES * 8 },
    false,
    ['decrypt'],
  )
}

export async function encryptText(plaintext: string, password: string, onProgress?: ProgressFn): Promise<string> {
  if (plaintext === '') throw new TextCryptoError('emptyText')
  if (password === '') throw new TextCryptoError('emptyPassword')
  if (plaintext.length > TEXT_CRYPTO_MAX_CHARS) throw new TextCryptoError('tooLong')

  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const key = await deriveArgon2Key(password, salt, 'encrypt', onProgress)
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(AAD) }, key, utf8(plaintext)),
  )

  const out = new Uint8Array(SALT_BYTES + IV_BYTES + sealed.length)
  out.set(salt, 0)
  out.set(iv, SALT_BYTES)
  out.set(sealed, SALT_BYTES + IV_BYTES)
  onProgress?.(1)
  return TEXT_CRYPTO_PREFIX + toBase64Url(out)
}

export async function decryptText(
  payload: string,
  password: string,
  onProgress?: ProgressFn,
): Promise<{ text: string; format: TextCryptoFormat }> {
  const size = payload.replace(/\s+/g, '').length
  if (size === 0) throw new TextCryptoError('emptyText')
  if (size > TEXT_CRYPTO_MAX_PAYLOAD_CHARS) throw new TextCryptoError('tooLong')
  // Dán nhầm nhiều chuỗi: ghép lại thì chắc chắn sai, chọn hộ một chuỗi là đoán mò → nói thẳng.
  if (countBbqBlocks(payload) > 1) throw new TextCryptoError('multiple')
  const parsed = parsePayload(payload)
  if (!parsed) throw new TextCryptoError('format')
  if (password === '') throw new TextCryptoError('emptyPassword')

  const bytes = fromBase64(parsed.body)
  const salt = bytes.slice(0, SALT_BYTES)
  const iv = bytes.slice(SALT_BYTES, SALT_BYTES + IV_BYTES)
  const sealed = bytes.slice(SALT_BYTES + IV_BYTES)
  const isBbq = parsed.format === 'bbq1'
  const key = isBbq
    ? await deriveArgon2Key(password, salt, 'decrypt', onProgress)
    : await deriveCompatKey(password, salt)
  onProgress?.(1)

  try {
    const algorithm: AesGcmParams = isBbq
      ? { name: 'AES-GCM', iv, additionalData: utf8(AAD) }
      : { name: 'AES-GCM', iv }
    const plain = await crypto.subtle.decrypt(algorithm, key, sealed)
    // ignoreBOM: chữ gốc bắt đầu bằng U+FEFF cũng phải trả lại nguyên vẹn.
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plain), format: parsed.format }
  } catch {
    throw new TextCryptoError('auth')
  }
}

/** Mật khẩu ngẫu nhiên (20 ký tự ≈ 116 bit). Lấy mẫu loại bỏ: byte ngoài bội số của bảng chữ bị bỏ nên không lệch. */
export function generatePassword(length = PASSWORD_DEFAULT): string {
  const wanted = Number.isFinite(length) ? Math.floor(length) : PASSWORD_DEFAULT
  const size = Math.min(PASSWORD_MAX, Math.max(PASSWORD_MIN, wanted))
  const limit = 256 - (256 % PASSWORD_ALPHABET.length)
  const buffer = new Uint8Array(PASSWORD_MAX)
  let out = ''
  while (out.length < size) {
    crypto.getRandomValues(buffer)
    for (const byte of buffer) {
      if (byte < limit && out.length < size) out += PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length]
    }
  }
  return out
}
