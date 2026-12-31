/**
 * SEC32: chặn khóa, mật khẩu, bản xuất dữ liệu và ghi nhớ riêng trước khi chúng vào repo công khai.
 *
 *   node scripts/scan-leaks.mjs staged   # những gì sắp commit (hook pre-commit)
 *   node scripts/scan-leaks.mjs tree     # mọi file git đang giữ (CI)
 *
 * Chỉ in chỗ và loại, KHÔNG in giá trị. Có chỗ khớp → thoát mã 1. Dòng chắc chắn vô hại (ví dụ trong tài liệu): thêm `leak-ok` vào chính dòng đó.
 */
import { execFileSync } from 'node:child_process'

const git = (args, input) => execFileSync('git', args, { maxBuffer: 1 << 30, input })
const mode = process.argv[2] ?? 'staged'
if (mode !== 'staged' && mode !== 'tree') {
  console.error('Usage: node scripts/scan-leaks.mjs <staged|tree>')
  process.exit(2)
}

/** File không bao giờ được nằm trong repo, xét theo tên. */
const NAMES = [
  ['file môi trường', /(^|\/)\.env(?!\.example$)(\.|$)/],
  ['khóa / chứng chỉ', /\.(pem|key|p12|pfx|jks|keystore)$|(^|\/)id_(rsa|ed25519|ecdsa)$/i],
  ['bản xuất dữ liệu', /(_rows|[-_.]dump|[-_.]backup)\.(sql|csv|json)$|\.(dump|bak|sqlite3?|csv|xlsx?|har)$/i],
  ['gói phát hành', /\.(zip|crx)$/i],
  ['nhật ký', /\.log$/i],
  ['ghi nhớ riêng', /(^|\/)\.claude\/(memory\/|settings\.local\.json$)/],
]

/** `ref` 20 chữ của project Supabase; địa chỉ mẫu của .env.example thì bỏ qua. */
const SAMPLE_REFS = new Set(['abcdefghijklmnopqrst'])
const privateIp = (ip) => {
  const [a, b, c, d] = ip.split('.').map(Number)
  if ([a, b, c, d].some((x) => x > 255)) return true
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) ||
    (a === 192 && b === 0) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) // dải dành cho tài liệu
}
/** Bản xuất bảng của Supabase / psql: INSERT mà giá trị đầu là UUID thật. */
const DATA_INSERT = /insert\s+into\b.*\bvalues\s*\(\s*'[0-9a-f]{8}-[0-9a-f]{4}-/i

const LINES = [
  ['khóa riêng', (l) => /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(l)],
  ['khóa Supabase bí mật', (l) => /\bsb_secret_[A-Za-z0-9_-]{16,}/.test(l)],
  ['JWT của Supabase', (l) => [...l.matchAll(/\beyJ[\w-]{10,}\.(eyJ[\w-]{10,})\.[\w-]{20,}/g)].some((m) => /"(role|ref)"/.test(Buffer.from(m[1], 'base64url').toString()))],
  ['khóa Google', (l) => /\bAIza[\w-]{35}/.test(l)],
  ['khóa AWS', (l) => /\b(AKIA|ASIA)[A-Z0-9]{16}\b/.test(l)],
  ['token GitHub', (l) => /\b(gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{40,})/.test(l)],
  ['token Slack / AI', (l) => /\bxox[abprs]-[\w-]{20,}|\bsk-(ant-|proj-)?[A-Za-z0-9_-]{32,}/.test(l)],
  ['chuỗi kết nối có mật khẩu', (l) => /\b(postgres(ql)?|mysql|mongodb(\+srv)?|redis|amqps?|ssh|s?ftp):\/\/[^\s:/@'"<>]+:[^\s@'"<>]{4,}@/i.test(l)],
  ['tài khoản thử', (l) => /\bUSER_TEST_\w+\s*=\s*[^\s<…]/.test(l)],
  ['địa chỉ project Supabase thật', (l) => [...l.matchAll(/\b([a-z]{20})\.supabase\.co\b/g)].some((m) => !SAMPLE_REFS.has(m[1]))],
  ['địa chỉ máy chủ công khai', (l) => [...l.matchAll(/(?<![\w.-])(\d{1,3}(?:\.\d{1,3}){3})(?![\w.-])/g)].some((m) => !privateIp(m[1]))],
  ['dữ liệu bảng xuất ra', (l) => DATA_INSERT.test(l)],
]

const split = (buf) => buf.toString('utf8').split('\0').filter(Boolean)
const files = mode === 'tree' ? split(git(['ls-files', '-z'])) : split(git(['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=d', '-z']))

/** Đọc bản trong index (đúng thứ sẽ được commit, không phải bản đang sửa dở trên đĩa), một lệnh git cho mọi file. */
function readIndexed(paths) {
  const ids = new Map()
  for (const entry of split(git(['ls-files', '-s', '-z']))) {
    const [meta, file] = entry.split('\t')
    const [type, id] = meta.split(' ')
    if (type !== '160000') ids.set(file, id)
  }
  const wanted = paths.filter((p) => ids.has(p))
  const out = new Map()
  if (wanted.length === 0) return out
  const raw = git(['cat-file', '--batch'], wanted.map((p) => ids.get(p)).join('\n') + '\n')
  let at = 0
  for (const p of wanted) {
    const end = raw.indexOf(10, at)
    const size = Number(raw.subarray(at, end).toString().split(' ')[2])
    out.set(p, raw.subarray(end + 1, end + 1 + size))
    at = end + 1 + size + 1
  }
  return out
}

const contents = readIndexed(files)
const found = []
for (const file of files) {
  for (const [kind, re] of NAMES) if (re.test(file)) found.push(`${file}: ${kind}`)
  const raw = contents.get(file)
  if (!raw || raw.includes(0)) continue // file nhị phân
  for (const [i, line] of raw.toString('utf8').split('\n').entries()) {
    if (line.includes('leak-ok')) continue
    for (const [kind, hit] of LINES) if (hit(line)) found.push(`${file}:${i + 1}: ${kind}`)
  }
}

if (found.length > 0) {
  console.error(`[scan-leaks] DỪNG: ${found.length} chỗ không được đưa lên repo công khai`)
  for (const f of found) console.error(`  - ${f}`)
  console.error('Bỏ file ra khỏi commit (git restore --staged <file>). Khóa đã từng push lên thì phải đổi khóa, xóa file là chưa đủ.')
  process.exit(1)
}
console.log(`[scan-leaks] sạch: ${files.length} file`)
