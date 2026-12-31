/**
 * SEC32 — khóa, bản xuất dữ liệu, ghi nhớ riêng không vào được repo công khai (specs/SEC32-no-leaks.spec.md).
 * Chạy: node specs/SEC32-no-leaks.test.mjs — dựng repo git tạm, chạy scripts/scan-leaks.mjs và hook THẬT.
 * Mẫu khóa được ghép lúc chạy: file này cũng bị chính chốt đó soát.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), SCAN = path.join(ROOT, 'scripts', 'scan-leaks.mjs')
const read = (...p) => { try { return fs.readFileSync(path.join(ROOT, ...p), 'utf8') } catch { return '' } }
let bad = 0
const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${n}${ok ? '' : ` — ${typeof d === 'string' ? d : JSON.stringify(d)}`}`) }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sec32-'))
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...a], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const put = (f, s) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s) }
const scan = (mode = 'staged') => { const r = spawnSync('node', [SCAN, mode], { cwd: dir, env, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr } }
/** Đưa một file vào index của repo tạm, soát, rồi gỡ ra. */
const one = (f, s) => { put(f, s); git('add', '-f', '--', f); const r = scan(); git('rm', '-q', '-f', '--cached', '--', f); fs.rmSync(path.join(dir, f)); return r }
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), many = (c, n) => c.repeat(n)
const jwt = (payload) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}.${many('aB3_', 11)}`

try {
  git('init', '-q')
  put('a.txt', 'chữ thường\n'); git('add', '.'); git('commit', '-q', '-m', 'dau')

  console.log('S1 — bắt được, chỉ rõ chỗ, không in giá trị')
  const U = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b', ip = ['159', '1', '2', '3'].join('.')
  const secrets = {
    'khóa riêng': `-----BEGIN ${'RSA PRIVATE'} KEY-----`,
    'khóa Supabase bí mật': `sb_${'secret'}_${many('Ab9', 8)}`,
    'JWT của Supabase': jwt({ role: 'service_role', ref: many('q', 20) }),
    'khóa Google': `AI${'za'}${many('Xy1_-', 7)}`,
    'khóa AWS': `AK${'IA'}${many('Q7', 8)}`,
    'token GitHub': `gh${'p_'}${many('a1B', 12)}`,
    'token Slack / AI': `sk${'-ant-'}${many('Zz9_', 10)}`,
    'chuỗi kết nối có mật khẩu': `mysql${'://'}root:matkhau123@db.example/x`,
    'tài khoản thử': `USER_${'TEST'}_PASSWORD=abc12345`,
    'địa chỉ project Supabase thật': `https://${many('zq', 10)}.supabase.co`,
    'địa chỉ máy chủ công khai': `ssh deploy ${ip}`,
    'dữ liệu bảng xuất ra': `INSERT INTO "public"."notes" ("id", "title") ${'VALUES'} ('${U}', 'x')`,
  }
  for (const [kind, s] of Object.entries(secrets)) { const r = one('src/x.ts', `dòng một\nconst v = "${s}"\n`); check(`S1 ${kind}`, r.code === 1 && r.out.includes(`src/x.ts:2: ${kind}`) && !r.out.includes(s), r) }

  console.log('S2 — tên file')
  for (const f of ['.env', '.env.production', 'backend/.env.local', 'khoa.pem', 'supabase/migrations/notes_rows.sql', 'data/users.csv', 'db.dump', 'goi.zip', 'app.log', '.claude/memory/x.md', '.claude/settings.local.json']) { const r = one(f, 'x\n'); check(`S2 ${f}`, r.code === 1, r) }
  for (const f of ['.env.example', 'supabase/migrations/022_them_cot.sql', '.claude/skills/a/SKILL.md', 'docs/backup.md']) { const r = one(f, 'x\n'); check(`S2 không chặn oan ${f}`, r.code === 0, r) }

  console.log('S3 — không báo oan')
  const fine = ['https://abcdefghijklmnopqrst.supabase.co', 'https://your_project_ref.supabase.co', '127.0.0.1 10.0.0.8 192.168.1.5 203.0.113.9', 'phiên bản 1.2.3.4-beta', 'postgres://localhost:5432/x', `insert into public.folders (id, name) values (gen_random_uuid(), 'x')`, 'USER_TEST_PASSWORD=<đặt ở máy>'].join('\n')
  const ok3 = one('docs/x.md', fine); check('S3.1 địa chỉ mẫu, IP nội bộ và IP tài liệu, số phiên bản, câu lệnh thường', ok3.code === 0, ok3)
  const mark = one('docs/x.md', `ví dụ ${ip} (leak-ok)\n`); check('S3.2 dòng đánh dấu leak-ok thì bỏ qua', mark.code === 0, mark)

  console.log('S4 — hook thật')
  fs.mkdirSync(path.join(dir, 'scripts')); fs.copyFileSync(SCAN, path.join(dir, 'scripts', 'scan-leaks.mjs')); fs.cpSync(path.join(ROOT, '.githooks'), path.join(dir, '.githooks'), { recursive: true }); fs.chmodSync(path.join(dir, '.githooks', 'pre-commit'), 0o755)
  git('add', '-f', 'scripts', '.githooks'); git('commit', '-q', '-m', 'hook'); git('config', 'core.hooksPath', '.githooks')
  const commit = () => { try { git('commit', '-q', '-m', 'x'); return true } catch { return false } }, head = () => git('rev-parse', 'HEAD').trim()
  put('b.txt', 'lành\n'); git('add', 'b.txt'); const h0 = head(); check('S4.1 commit bình thường vẫn chạy', commit() && head() !== h0)
  const h1 = head(); put('b.txt', `${secrets['khóa Google']}\n`); git('add', 'b.txt'); put('b.txt', 'đã xóa trên đĩa nhưng quên add\n')
  check('S4.2 khóa còn trong phần sắp commit (dù trên đĩa đã xóa) → commit bị dừng', !commit() && head() === h1)
  git('add', 'b.txt'); check('S4.3 bỏ khóa ra rồi thì commit được', commit() && head() !== h1)
  check('S4.4 hook không tự thêm file nào vào commit', !/git add|memory/.test(read('.githooks', 'pre-commit')) && !fs.existsSync(path.join(ROOT, '.githooks', 'post-merge')))

  console.log('S5 — repo này')
  const here = spawnSync('node', [SCAN, 'tree'], { cwd: ROOT, env, encoding: 'utf8' }); check('S5.1 mọi file git đang giữ đều sạch', here.status === 0, here.stdout + here.stderr)
  const ci = read('.github', 'workflows', 'ci.yml'); check('S5.2 CI soát trước khi cài thư viện', ci.indexOf('node scripts/scan-leaks.mjs tree') > 0 && ci.indexOf('node scripts/scan-leaks.mjs tree') < ci.indexOf('npm ci'))
  const ig = read('.gitignore').split(/\r?\n/); check('S5.3 .gitignore: bản xuất dữ liệu, ghi nhớ riêng, .env', ['*_rows.sql', '.claude/memory/', '.env', '.env.*', '*.zip'].every((x) => ig.includes(x)))
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
console.log(bad ? `❌ FAIL — ${bad} ca` : '✅ PASS — SEC32 đúng spec.')
process.exit(bad ? 1 : 0)
