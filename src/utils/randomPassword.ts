/**
 * A4: tạo mật khẩu ngẫu nhiên. Module thuần: không phụ thuộc module nào, không DOM, không API extension, không lưu trữ,
 * không ghi log. Nguồn ngẫu nhiên duy nhất là bộ sinh số mật mã của trình duyệt; lấy mẫu loại bỏ nên không lệch.
 */
export const RANDOM_PASSWORD_SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()+',
} as const
/** Ký tự dễ nhìn nhầm với nhau. */
export const RANDOM_PASSWORD_SIMILAR = 'iI1loO0'
export const RANDOM_PASSWORD_DEFAULTS = {
  length: 16,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  excludeSimilar: true,
  noDuplicates: false,
  extra: '',
} as const
export const RANDOM_PASSWORD_LIMITS = { minLength: 8, maxLength: 64, maxExtra: 32 } as const

const SET_ORDER = ['lower', 'upper', 'digits', 'symbols'] as const
const UINT32_RANGE = 2 ** 32

export interface RandomPasswordOptions {
  length: number
  lower: boolean
  upper: boolean
  digits: boolean
  symbols: boolean
  excludeSimilar: boolean
  noDuplicates: boolean
  extra: string
}

export type RandomPasswordErrorCode = 'noCharset' | 'badLength' | 'tooFewChars'

export class RandomPasswordError extends Error {
  readonly code: RandomPasswordErrorCode

  constructor(code: RandomPasswordErrorCode) {
    super(`randomPassword: ${code}`)
    this.name = 'RandomPasswordError'
    this.code = code
  }
}

/** Ô "Ký hiệu khác": chỉ giữ ký hiệu ASCII in được, bỏ ký tự trùng (giữ lần đầu), tối đa 32. */
export function sanitizeExtraSymbols(input: string): string {
  const symbols = input.replace(/[^\x21-\x7e]|[A-Za-z0-9]/g, '')
  return [...new Set(symbols)].slice(0, RANDOM_PASSWORD_LIMITS.maxExtra).join('')
}

/** Số nguyên đều trong `[0, n)`: vứt giá trị ≥ bội lớn nhất của `n` dưới 2³² — `%` thẳng sẽ lệch về các số nhỏ. */
function secureRandomInt(n: number): number {
  const limit = UINT32_RANGE - (UINT32_RANGE % n)
  const buffer = new Uint32Array(1)
  do {
    crypto.getRandomValues(buffer)
  } while (buffer[0] >= limit)
  return buffer[0] % n
}

/** Kiểm thiết lập, trả về các nhóm ký tự đôi một không giao nhau. */
function resolveOptions(opts: Partial<RandomPasswordOptions>): {
  groups: string[]
  alphabet: string
  length: number
  noDuplicates: boolean
} {
  const o: RandomPasswordOptions = { ...RANDOM_PASSWORD_DEFAULTS, ...opts }
  const groups = SET_ORDER.filter((name) => o[name]).map((name) => {
    const set: string = RANDOM_PASSWORD_SETS[name]
    return o.excludeSimilar ? [...set].filter((char) => !RANDOM_PASSWORD_SIMILAR.includes(char)).join('') : set
  })
  const known = groups.join('')
  // Ký hiệu đã có trong bộ chuẩn đang bật thì không tính hai lần.
  const extra = [...sanitizeExtraSymbols(o.extra)].filter((char) => !known.includes(char)).join('')
  if (extra !== '') groups.push(extra)
  const alphabet = known + extra

  if (groups.length === 0) throw new RandomPasswordError('noCharset')
  const { minLength, maxLength } = RANDOM_PASSWORD_LIMITS
  if (!Number.isInteger(o.length) || o.length < minLength || o.length > maxLength) {
    throw new RandomPasswordError('badLength')
  }
  if (o.noDuplicates && o.length > alphabet.length) throw new RandomPasswordError('tooFewChars')
  return { groups, alphabet, length: o.length, noDuplicates: o.noDuplicates }
}

/** `randomInt(n)` trả số nguyên đều trong `[0, n)`; chỉ test mới truyền nguồn khác. */
export function generateRandomPassword(
  opts: Partial<RandomPasswordOptions> = {},
  randomInt: (n: number) => number = secureRandomInt,
): string {
  const { groups, alphabet, length, noDuplicates } = resolveOptions(opts)

  // Mỗi nhóm đang bật góp ≥ 1 ký tự. Tối đa 5 nhóm, độ dài tối thiểu 8 → luôn đủ chỗ.
  const chars = groups.map((group) => group[randomInt(group.length)])
  const pool = noDuplicates ? [...alphabet].filter((char) => !chars.includes(char)) : [...alphabet]
  while (chars.length < length) {
    const index = randomInt(pool.length)
    chars.push(pool[index])
    if (noDuplicates) pool.splice(index, 1)
  }

  // Fisher–Yates: ký tự bắt buộc không được dồn về đầu chuỗi.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** Ước lượng số bit (làm tròn xuống); chưa trừ phần mất đi do bắt buộc đủ mỗi nhóm. */
export function randomPasswordBits(opts: Partial<RandomPasswordOptions> = {}): number {
  const { alphabet, length, noDuplicates } = resolveOptions(opts)
  if (!noDuplicates) return Math.floor(length * Math.log2(alphabet.length))
  let bits = 0
  for (let i = 0; i < length; i++) bits += Math.log2(alphabet.length - i)
  return Math.floor(bits)
}
