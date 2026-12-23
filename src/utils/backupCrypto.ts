/**
 * S3: file sao lưu mã hóa bằng mật khẩu — ECDH P-256 + HKDF-SHA256 + AES-256-GCM (WebCrypto), khóa bí mật bọc bằng khóa dẫn
 * từ mật khẩu (Argon2id). Mã hóa chỉ cần khóa công khai → tự sao lưu không hỏi mật khẩu; khôi phục cần file + mật khẩu.
 * Module thuần: không DOM, không API extension, không lưu trữ, không ghi log.
 *
 * Đổi thuật toán / tham số = `format` mới + AAD mới, KHÔNG sửa hằng số của format 2.
 */
import { argon2idAsync } from '@noble/hashes/argon2.js'
import { BACKUP_APP, BACKUP_MAX_BYTES } from './backupFile'

export const BACKUP_ENC_FORMAT = 2
export const BACKUP_ENC_ALG = 'ECDH-P256+HKDF-SHA256+A256GCM'
export const BACKUP_KDF = { kdf: 'argon2id', m: 65536, t: 3, p: 1 } as const

/** HKDF info + AAD của nội dung; AAD riêng của khóa bí mật đã bọc. */
const CONTENT_CONTEXT = 'bbqone-backup:2'
const KEY_CONTEXT = 'bbqone-backup-key:1'
const SALT_BYTES = 16
const IV_BYTES = 12
const TAG_BYTES = 16
const KEY_BYTES = 32
const RECIPIENT_CT_MAX = 1024
/** Đưa vào bộ giải nén từng khúc nhỏ: trình duyệt bung trọn một khúc trước khi ta đếm được byte (tối đa ~1000 lần). */
const GUNZIP_CHUNK = 16 * 1024
const PROGRESS_STEP = 0.02
const CURVE = { name: 'ECDH', namedCurve: 'P-256' } as const

export interface BackupRecipient {
  kdf: 'argon2id'
  m: number
  t: number
  p: number
  salt: string
  iv: string
  ct: string
}

export interface BackupPublicJwk {
  kty: 'EC'
  crv: 'P-256'
  x: string
  y: string
}

/** Lưu trên máy: khóa công khai + khóa bí mật ĐÃ bọc bằng mật khẩu. */
export interface BackupCryptoConfig {
  v: 1
  publicJwk: BackupPublicJwk
  recipient: BackupRecipient
}

export interface EncryptedBackupFile {
  app: 'bbqone'
  format: 2
  exported_at: string
  app_version: string
  enc: { alg: string; zip: 'gzip'; epk: BackupPublicJwk; iv: string; recipient: BackupRecipient }
  ct: string
}

export type BackupCryptoErrorCode = 'emptyPassword' | 'wrongPassword' | 'corrupt' | 'unsupported' | 'tooLarge'

export class BackupCryptoError extends Error {
  readonly code: BackupCryptoErrorCode

  constructor(code: BackupCryptoErrorCode) {
    super(`backupCrypto: ${code}`)
    this.name = 'BackupCryptoError'
    this.code = code
  }
}

type ProgressFn = (fraction: number) => void

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function toBase64(bytes: Uint8Array): string {
  // Từng khúc: trải cả mảng vài MB vào một lời gọi sẽ tràn ngăn xếp.
  const CHUNK = 0x8000
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += CHUNK) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + CHUNK)))
  }
  return btoa(parts.join(''))
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Base64 chuẩn có đệm, độ dài trong khoảng cho phép — sai → `corrupt`. */
function decodeBase64(value: unknown, min: number, max = Infinity): Uint8Array {
  // Đo trên chuỗi trước (≤ 4/3 + đệm) để chuỗi quá dài không bị giải ra bộ nhớ.
  if (typeof value !== 'string' || value.length % 4 !== 0 || (value.length / 4) * 3 - 2 > max) throw new BackupCryptoError('corrupt')
  let binary: string
  try {
    binary = atob(value)
  } catch {
    throw new BackupCryptoError('corrupt')
  }
  if (binary.length < min || binary.length > max) throw new BackupCryptoError('corrupt')
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

/** Chỉ lấy 4 trường công khai — mọi trường lạ (kể cả `d`) bị bỏ. */
function pickPublicJwk(value: unknown): BackupPublicJwk {
  const coordinate = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v)
  if (!isRecord(value) || value.kty !== 'EC' || value.crv !== 'P-256' || !coordinate(value.x) || !coordinate(value.y)) {
    throw new BackupCryptoError('corrupt')
  }
  return { kty: 'EC', crv: 'P-256', x: value.x, y: value.y }
}

interface OpenedRecipient {
  salt: Uint8Array
  iv: Uint8Array
  ct: Uint8Array
}

/** File là dữ liệu NGOÀI: tham số KDF phải ĐÚNG BẰNG của BBQOne (chặn file đòi hàng GB RAM). Chạy trước Argon2id. */
function parseRecipient(value: unknown): OpenedRecipient {
  if (!isRecord(value)) throw new BackupCryptoError('corrupt')
  if (value.kdf !== BACKUP_KDF.kdf || value.m !== BACKUP_KDF.m || value.t !== BACKUP_KDF.t || value.p !== BACKUP_KDF.p) {
    throw new BackupCryptoError('unsupported')
  }
  return {
    salt: decodeBase64(value.salt, SALT_BYTES, SALT_BYTES),
    iv: decodeBase64(value.iv, IV_BYTES, IV_BYTES),
    ct: decodeBase64(value.ct, TAG_BYTES + 1, RECIPIENT_CT_MAX),
  }
}

/** Cấu hình đọc từ kho máy có đúng dạng không (không kiểm mật khẩu). */
export function isBackupCryptoConfig(value: unknown): value is BackupCryptoConfig {
  if (!isRecord(value) || value.v !== 1) return false
  try {
    pickPublicJwk(value.publicJwk)
    parseRecipient(value.recipient)
    return true
  } catch {
    return false
  }
}

async function deriveWrapKey(
  password: string,
  salt: Uint8Array,
  usage: 'encrypt' | 'decrypt',
  onProgress?: ProgressFn,
): Promise<CryptoKey> {
  let last = 0
  // NFC: cùng một mật khẩu tiếng Việt gõ bằng bộ gõ khác nhau (dựng sẵn / tổ hợp) phải ra cùng khóa.
  const raw = await argon2idAsync(utf8(password.normalize('NFC')), salt, {
    m: BACKUP_KDF.m,
    t: BACKUP_KDF.t,
    p: BACKUP_KDF.p,
    dkLen: KEY_BYTES,
    onProgress: (fraction) => {
      // Mốc 1 chỉ báo một lần, khi cả thao tác đã xong.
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

async function wrapPrivateKey(pkcs8: Uint8Array, password: string, onProgress?: ProgressFn): Promise<BackupRecipient> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const key = await deriveWrapKey(password, salt, 'encrypt', onProgress)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(KEY_CONTEXT) }, key, pkcs8)
  return { ...BACKUP_KDF, salt: toBase64(salt), iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) }
}

/** Người gọi xóa trắng (`fill(0)`) kết quả sau khi dùng. */
async function unwrapPrivateKey(recipient: OpenedRecipient, password: string, onProgress?: ProgressFn): Promise<Uint8Array> {
  const key = await deriveWrapKey(password, recipient.salt, 'decrypt', onProgress)
  try {
    const algorithm = { name: 'AES-GCM', iv: recipient.iv, additionalData: utf8(KEY_CONTEXT) }
    return new Uint8Array(await crypto.subtle.decrypt(algorithm, key, recipient.ct))
  } catch {
    throw new BackupCryptoError('wrongPassword')
  }
}

function importPublicKey(jwk: BackupPublicJwk): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', { ...jwk }, CURVE, false, [])
}

async function deriveContentKey(privateKey: CryptoKey, publicKey: CryptoKey, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256))
  try {
    const material = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey'])
    return await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8(CONTENT_CONTEXT) },
      material,
      { name: 'AES-GCM', length: KEY_BYTES * 8 },
      false,
      [usage],
    )
  } finally {
    bits.fill(0)
  }
}

async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Giải nén CÓ TRẦN: đếm byte từng khúc, vượt `maxBytes` → hủy stream (chống "bom nén"). */
async function gunzip(bytes: Uint8Array, maxBytes: number): Promise<Uint8Array> {
  let offset = 0
  const source = new ReadableStream<BufferSource>(
    {
      pull(controller) {
        if (offset >= bytes.length) {
          controller.close()
          return
        }
        controller.enqueue(bytes.slice(offset, offset + GUNZIP_CHUNK))
        offset += GUNZIP_CHUNK
      },
    },
    { highWaterMark: 0 },
  )
  const reader = source.pipeThrough(new DecompressionStream('gzip')).getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    let part: ReadableStreamReadResult<Uint8Array>
    try {
      part = await reader.read()
    } catch {
      throw new BackupCryptoError('corrupt')
    }
    if (part.done) break
    total += part.value.length
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new BackupCryptoError('tooLarge')
    }
    chunks.push(part.value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

/** Bật mã hóa: sinh cặp khóa, bọc khóa bí mật bằng mật khẩu. ~1–2 s (Argon2id). */
export async function createBackupCrypto(password: string, onProgress?: ProgressFn): Promise<BackupCryptoConfig> {
  if (password === '') throw new BackupCryptoError('emptyPassword')
  // `extractable: true` chỉ để xuất PKCS#8 đem bọc ngay bên dưới; bản thô bị xóa trắng.
  const pair = await crypto.subtle.generateKey(CURVE, true, ['deriveBits'])
  const publicJwk = pickPublicJwk(await crypto.subtle.exportKey('jwk', pair.publicKey))
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  try {
    const recipient = await wrapPrivateKey(pkcs8, password, onProgress)
    onProgress?.(1)
    return { v: 1, publicJwk, recipient }
  } finally {
    pkcs8.fill(0)
  }
}

/**
 * Đổi mật khẩu: kiểm mật khẩu cũ (giải khóa bí mật hiện tại) rồi THAY cả cặp khóa, bọc bằng mật khẩu mới. Không giữ cặp khóa
 * cũ: mỗi file mang khóa bí mật đã bọc, nên ai có mật khẩu cũ + một file cũ sẽ giải được mọi file mới (Y2). File cũ không bị
 * ảnh hưởng — vẫn mở bằng mật khẩu cũ.
 */
export async function rewrapBackupCrypto(
  config: BackupCryptoConfig,
  oldPassword: string,
  newPassword: string,
  onProgress?: ProgressFn,
): Promise<BackupCryptoConfig> {
  const current = parseRecipient(config.recipient)
  if (oldPassword === '' || newPassword === '') throw new BackupCryptoError('emptyPassword')
  // Chỉ để kiểm mật khẩu cũ — bản thô không dùng tới, xóa trắng ngay.
  const oldKey = await unwrapPrivateKey(current, oldPassword, (f) => onProgress?.(f / 2))
  oldKey.fill(0)
  return createBackupCrypto(newPassword, (f) => onProgress?.(0.5 + f / 2))
}

/** Mã hóa một file sao lưu (chuỗi JSON format 1). KHÔNG cần mật khẩu. */
export async function encryptBackupText(
  plainJson: string,
  config: BackupCryptoConfig,
  meta: { exportedAt: string; appVersion: string },
): Promise<string> {
  // Cấu hình đọc từ kho: kiểm rồi dựng lại từ đúng 7 trường — trường lạ không được đi vào file.
  parseRecipient(config.recipient)
  const { salt, iv: wrapIv, ct } = config.recipient
  const recipient: BackupRecipient = { ...BACKUP_KDF, salt, iv: wrapIv, ct }
  const recipientKey = await importPublicKey(pickPublicJwk(config.publicJwk))
  // Cặp khóa tạm mới cho mỗi file; khóa công khai vẫn xuất được dù `extractable: false`.
  const ephemeral = await crypto.subtle.generateKey(CURVE, false, ['deriveBits'])
  const epk = pickPublicJwk(await crypto.subtle.exportKey('jwk', ephemeral.publicKey))
  const key = await deriveContentKey(ephemeral.privateKey, recipientKey, 'encrypt')
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8(CONTENT_CONTEXT) },
    key,
    await gzip(utf8(plainJson)),
  )
  const file: EncryptedBackupFile = {
    app: BACKUP_APP,
    format: BACKUP_ENC_FORMAT,
    exported_at: meta.exportedAt,
    app_version: meta.appVersion,
    enc: { alg: BACKUP_ENC_ALG, zip: 'gzip', epk, iv: toBase64(iv), recipient },
    ct: toBase64(new Uint8Array(sealed)),
  }
  return JSON.stringify(file)
}

/** `null` nếu không phải file mã hóa của BBQOne (không ném lỗi); không kiểm sâu. */
export function detectEncryptedBackup(text: string): EncryptedBackupFile | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(raw) || raw.app !== BACKUP_APP || raw.format !== BACKUP_ENC_FORMAT || !raw.enc || !raw.ct) return null
  return raw as unknown as EncryptedBackupFile
}

/** Giải mã → chuỗi JSON format 1. `maxBytes` mặc định `BACKUP_MAX_BYTES`. */
export async function decryptBackupFile(
  file: EncryptedBackupFile,
  password: string,
  opts: { maxBytes?: number; onProgress?: ProgressFn } = {},
): Promise<string> {
  // Mọi kiểm cấu trúc đứng TRƯỚC Argon2id.
  const enc: unknown = file.enc
  if (!isRecord(enc)) throw new BackupCryptoError('corrupt')
  if (enc.alg !== BACKUP_ENC_ALG || enc.zip !== 'gzip') throw new BackupCryptoError('unsupported')
  const recipient = parseRecipient(enc.recipient)
  const epk = pickPublicJwk(enc.epk)
  const iv = decodeBase64(enc.iv, IV_BYTES, IV_BYTES)
  const sealed = decodeBase64(file.ct, TAG_BYTES + 1)
  if (password === '') throw new BackupCryptoError('emptyPassword')

  const pkcs8 = await unwrapPrivateKey(recipient, password, opts.onProgress)
  let zipped: Uint8Array
  try {
    const privateKey = await crypto.subtle.importKey('pkcs8', pkcs8, CURVE, false, ['deriveBits'])
    const key = await deriveContentKey(privateKey, await importPublicKey(epk), 'decrypt')
    zipped = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: utf8(CONTENT_CONTEXT) }, key, sealed),
    )
  } catch {
    throw new BackupCryptoError('corrupt')
  } finally {
    pkcs8.fill(0)
  }

  const plain = await gunzip(zipped, opts.maxBytes ?? BACKUP_MAX_BYTES)
  opts.onProgress?.(1)
  try {
    // ignoreBOM: trả lại đúng từng byte.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plain)
  } catch {
    throw new BackupCryptoError('corrupt')
  }
}
