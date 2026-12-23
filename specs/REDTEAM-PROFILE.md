# Hồ sơ red team — BBQOne

Dùng với skill `redteam-hacker` (`.claude/skills/redteam-hacker/`). Đọc file này + chạy `scripts/recon.sh` là đủ bối
cảnh; không cần dò lại repo.

## Quy ước

- Trả lời + báo cáo **tiếng Việt**; tài liệu gọi người dùng là **"Sir"**.
- Báo cáo: `specs/SEC-REDTEAM-<YYYY-MM-DD>.md`, đánh số tiếp **SEC-32** trở đi (SEC-25…31: 2.5.0, 2026-12-23; SEC-1…12: 2026-10-29; SEC-13…18: 2026-10-30; SEC-19: Security Advisor 2026-10-30; SEC-20…24: 2026-12-23).
- Kế hoạch vá: `specs/ROADMAP-SEC.md` (thêm mục + bảng Trạng thái).
- Khi Sir duyệt vá: `specs/<ID>-<slug>.spec.md` + `specs/<ID>-<slug>.test.mjs` → commit `docs(<ID>): spec + failing
  test` (RED) → code → `feat/fix(<ID>): …` (GREEN); làm thẳng trên `main`. Phiên bản: vá = số cuối, chức năng mới = số
  giữa, nâng cấp lớn ảnh hưởng nhiều = số đầu (sửa `public/manifest.json` → `npm run sync-version` chép sang `package.json`).
- Lệnh: test `for f in specs/*.test.mjs; do node "$f" >/dev/null 2>&1 || echo FAIL $f; done`; kiểu
  `npx vue-tsc --noEmit -p tsconfig.app.json`; build `cp -n .env.example .env; npm run build` (ra `dist/`).

## Stack & ranh giới tin cậy

- Chrome extension **MV3** (popup + trang `index.html` mở trong tab + service worker `src/background.ts` + offscreen),
  Vue 3 + TS + Pinia, trình soạn **Tiptap** (ProseMirror), tô màu code **Shiki** (WASM), **Supabase** (Auth email +
  mật khẩu, Postgres + RLS, Edge Function `calendar-feed`). **Local-first**: không đăng nhập vẫn dùng đủ (dữ liệu ở
  `chrome.storage.local`).
- Ranh giới: trang web ↔ extension (không có cửa — xem phòng thủ); người dùng ↔ người dùng (RLS); máy ↔ cloud (dữ liệu
  đồng bộ về coi là không tin cậy: tài khoản có thể bị chiếm); file ngoài (sao lưu B1, bookmark) ↔ app.

## Tài sản

Ghi chú (kể cả thư mục bảo mật — AES-GCM, khóa chỉ ở RAM), bản sao lưu bookmark, lịch (+ link Google Calendar ICS),
phiên Supabase, cây bookmark Chrome của người dùng.

## Cửa vào

| Nguồn | Ai điều khiển | Chỗ code |
|---|---|---|
| Dán HTML vào ghi chú | Trang web vừa sao chép | `utils/pastePlainText.ts`, `components/notes/NoteEditor.vue` |
| Đồng bộ từ Supabase | Kẻ chiếm tài khoản | `services/localFirst/*`, `stores/*` |
| Nạp file sao lưu (B1) | Ai đưa file | `utils/backupFile.ts` `parseBackup` |
| Cây bookmark / bản sao lưu bookmark | Extension khác, Chrome Sync, tài khoản bị chiếm | `services/bookmarks.service.ts` |
| Thanh địa chỉ `bbq …` | Người gõ | `background.ts` ~301–330, `utils/omniboxNotes.ts` |
| Query URL `?restore=` `?note=` `?q=` | Link mở `chrome-extension://…` | `pages/App.vue` ~242–250 |
| Menu chuột phải (chữ chọn) | Trang web | `background.ts` ~142 |
| Tên / mô tả sự kiện → ICS | Người dùng / tài khoản bị chiếm | `supabase/functions/calendar-feed/ics.ts` |

## Phòng thủ đã kiểm (2026-10-29, bản 2.1.1)

- Không `content_scripts`, `externally_connectable`, `web_accessible_resources` → trang web không nói chuyện được với
  extension. Host chỉ `https://*.supabase.co/*`.
- CSP `extension_pages`: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; style-src 'self'
  'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://*.supabase.co; frame-src
  'none'; base-uri 'none'; form-action 'none'` (SEC-5).
- Mọi `v-html` qua `escapeHtml`; `escapeXml` cho omnibox; `sanitizeNoteHtml` theo schema Tiptap
  (`utils/noteHtmlSanitize.ts`, schema dùng chung `utils/noteEditorExtensions.ts` — **không có mark `link`**).
- Phân tích HTML trên tài liệu trơ: `inertElement()` (`utils/text.ts`) (SEC-6).
- URL bookmark: danh sách trắng `isSafeBookmarkUrl` (`utils/safeUrl.ts`) khi khôi phục + nạp file (SEC-4); xuất HTML
  escape `HREF` (SEC-7).
- Ký tự điều khiển: `stripControlChars` (`utils/controlChars.ts`) khi nạp file; ICS `escapeText` bỏ điều khiển (SEC-8).
- B1: danh sách trắng từng trường, `hasOwnProperty`, UUID, trần 50 MB / 100k dòng / độ sâu 64, PBKDF2 1.000–5.000.000.
- RLS `auth.uid() = user_id` mọi bảng; RPC `bbq_update_*_if_current` là `SECURITY INVOKER`; feed token 256 bit, sai /
  tắt đều 404.

## Phòng thủ thêm (2026-10-30, bản 2.3.0)

- **2FA TOTP (tùy chọn):** phiên aal1 của tài khoản có factor = chưa đăng nhập (`authMode.isAuthenticated`, SW, cờ). Máy chủ:
  migration 019 — policy RESTRICTIVE `mfa_aal2_if_enrolled` gọi `public.bbq_mfa_aal_ok()` (SECURITY DEFINER, `search_path
  = ''`) trên 9 bảng có `user_id`; **không đọc thẳng `auth.mfa_factors`** (role authenticated không có quyền → sự cố
  "permission denied" 2026-10-30). GoTrue: đổi email / mật khẩu + gỡ factor cần aal2; timebox AAL1 chỉ áp user có factor.
- **Thư mục bảo mật:** chốt salt (khóa nhớ salt, `getKey` null khi lệch, nghe `chrome.storage.onChanged`), 600.000 vòng,
  mật khẩu ≥ 10 + chặn phổ biến.
- S11 sao lưu trước khi xóa tất cả bookmark; S12 chế độ thanh địa chỉ; N6.1 không còn `lock`; Shiki 4 escape (đo trực tiếp).
- **Kiểm 2FA trên Chromium không cần Supabase thật:** Playwright `context.route` chặn `https://your_project_ref.supabase.co/*`
  (URL của `.env.example`, khớp CSP) và trả lời như GoTrue (`/auth/v1/token`, `/user`, `/factors`, `/factors/:id/challenge`,
  `/verify`, DELETE `/factors/:id`; `/rest/v1/*` → `[]`); QR trả **SVG thô** (supabase-js tự thêm tiền tố `data:`).
- **SQL chạm schema `auth` phải chạy thử trên DB thật** theo từng bước có câu kiểm (vd `set local role authenticated; select …`)
  + khối gỡ; harness chỉ đọc chữ.

## Phòng thủ thêm (2026-12-23, bản 2.4.0)

- **Mục Mật khẩu & mã hóa** (`components/tools/*`, `utils/randomPassword.ts` / `sitePassword.ts` / `textCrypto.ts`): mã
  không `chrome.storage` / `localStorage` / mạng / `console` / `v-html`; mount bằng `v-if` (rời mục là bỏ); ô chữ
  `spellcheck="false"` + `autocomplete="off"`. Cửa vào mới duy nhất từ bên ngoài: **chuỗi mã hóa người khác gửi** dán vào
  Giải mã (kiểm định dạng, trần 810.000 ký tự, kết quả chỉ vào `<textarea>`).
- **Mật mã:** AES-256-GCM (salt + IV mới mỗi lần, AAD `bbqaes:1`), Argon2id 64 MiB · 3 lượt (`@noble/hashes`, kiểm chéo
  với `crypto.argon2Sync` của Node trong harness A1 / A2 / A5); ngẫu nhiên = `crypto.getRandomValues` + lấy mẫu loại bỏ.
  Thuật toán "Từ mật khẩu gốc" phiên bản 1 **đóng băng** từ khi 2.4.0 phát hành (6 vector cố định).
- **Chuỗi cung ứng:** kiểm bằng `npm audit signatures` (chữ ký registry + provenance), `npm view <gói>@<bản> time` (tuổi bản
  phát hành), quét `dist/` tìm host lạ / `eval`. T4: vite 6.4.6 + `overrides` `node-html-parser` ^9.
- Manifest: thêm `commands` (`_execute_action`) + `default_locale` — không phải quyền, không mở cửa nào cho trang web.

## Phòng thủ thêm (2026-12-23, bản 2.5.0)

- **File sao lưu mã hóa** (`utils/backupCrypto.ts`, tùy chọn, `format: 2`): ECDH P-256 (cặp khóa tạm mỗi file) → HKDF-SHA256 →
  AES-256-GCM, AAD `bbqone-backup:2`; khóa bí mật (PKCS#8) bọc bằng Argon2id 64 MiB · 3 lượt, AAD `bbqone-backup-key:1`; tham số KDF
  trong file phải **đúng bằng** hằng số (kiểm trước khi chạy Argon2id); giải nén từng khúc có trần 50 MB; sau giải mã vẫn đi qua
  `parseBackup`. Đổi mật khẩu thay cả cặp khóa; cấu hình hỏng (`broken`) → dừng, không ghi chữ thường. Cửa vào mới: **file mã hóa
  người khác đưa** (đã có PoC ở `specs/e2e/s3.mjs`).
- **Đổi mật khẩu tài khoản** dựng trên client Supabase tạm (`createDetachedAuthClient`, không lưu phiên) — phiên chính chỉ đổi khi
  máy chủ đã đổi xong; mất phản hồi → giữ phiên tạm. GoTrue: đổi mật khẩu thu hồi mọi phiên khác; `current_password` chỉ được kiểm
  khi dashboard bật "Require current password".
- **Chuỗi cung ứng:** `npm audit` 0 kể cả công cụ build (`vue-tsc` 3), CI chặn từ mức vừa, action ghim theo commit SHA, Dependabot
  `ignore` bản lớn `vue-router` / `typescript` / `vite` / `@crxjs/vite-plugin` / `@vitejs/plugin-vue` / `@types/node`; cài gói mới bằng
  `npm install --before=<hôm nay − 7 ngày>`.
- **Kịch bản audit + E2E với GoTrue giả:** `specs/e2e/` (xem README ở đó) — không cần dựng lại.

## Còn mở (xem `specs/ROADMAP-SEC.md` + `specs/SEC-REDTEAM-2026-10-30.md` + `specs/SEC-REDTEAM-2026-12-23.md`)

SEC-20…23 ✅ vá trong 2.4.0 trước khi phát hành (`SEC20`, `SEC20b`, `SEC20c`): cảnh báo tên trang; `@noble/hashes` ghim 2.5.1 +
Dependabot cooldown; CSP `connect-src` ghim host lúc build (`build/pinSupabaseCsp.ts`, `npm run build:store`); mật khẩu ngẫu nhiên
ẩn mặc định + clipboard tự xóa 60 giây (`services/clipboardClear.service.ts`, mọi bí mật chép qua `copySecretToClipboard`).
Còn mở: SEC-24 (chưa kiểm: Chrome hỏi lưu ô mật khẩu gốc); giới hạn xóa clipboard "mù" + Win+V.

2.5.0 (`specs/SEC-REDTEAM-2026-12-23-2.5.0.md`, `specs/ROADMAP-Y.md`): SEC-15 ✅, SEC-17 ✅, SEC-3 ✅ (file sao lưu mã hóa, tùy chọn),
SEC-25…27 + SEC-31 ✅ vá trong bản; SEC-28…30 giới hạn thiết kế. Còn mở: **SEC-16** (mới có bước đệm SEC16a), SEC-18, SEC-24, SEC-3c.
**PoC CSP:** build với `VITE_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co` rồi `fetch` tới project khác từ trang +
service worker, nghe `securitypolicyviolation`.

SEC-13 ✅ 2.3.1 (đổi khóa nguyên tử — RPC `bbq_rekey_secure_folder` migration 020 / một lần ghi local), SEC-14 (Store còn 2.0.1, báo cáo công khai),
SEC-15…18 (thấp / thông tin), SEC-3 (file sao lưu chữ thường → 2.4.0).

## Còn mở trước 2026-10-30 (lịch sử)

SEC-1 phần Tiptap 3 (T1), vite dev (T2), SEC-2 2FA, SEC-3 file sao lưu chữ thường, SEC-9 PBKDF2 310k + lỗi đổi salt
nhiều máy, SEC-10 CI, SEC-11 xóa tất cả bookmark, SEC-12 omnibox.

## Kịch bản PoC (hồi quy bảo mật)

```bash
npm run build
```
```bash
node .claude/skills/redteam-hacker/references/poc-browser.mjs --extension dist --seed specs/redteam/seed.json --scenario specs/redteam/bbqone-scenario.mjs --out /tmp/bbqone-poc
```
`seed.json` gieo ghi chú có ảnh theo dõi / `onerror` / `javascript:` + bản sao lưu bookmark có `javascript:` / `data:`;
kịch bản đi Lịch → Ghi chú (Shiki, tìm, dán HTML độc) → Bookmark (khôi phục). **Từ 2.4.0:** hồ sơ chỉ có `bbqone_local_*` sẽ
hiện màn chào che thanh dọc → thêm `"bbqone_welcome_seen": true` vào seed (2026-12-23 chạy bằng bản seed tạm; `seed.json`
trong repo chưa sửa). Mục thứ 4: `.shell__rail-item` chỉ số 3; ô `#randpw-*`, `#sitepw-*`, `#aes-*`. Kết quả 2026-10-29: 0 alert, 0 request
ra ngoài, 0 vi phạm CSP, cây Chrome chỉ còn `https:`. Selector chính: `.shell__rail-item` (0 Lịch, 1 Ghi chú,
2 Bookmark), `.note-item`, `.note-editor__prose`, `#bbqone-notes-search`, `.bm-tab__backup-item`, `.retro-confirm`.

## Các lần rà soát

| Ngày | Phạm vi | Báo cáo | Kết quả |
|---|---|---|---|
| 2026-10-29 | Toàn bộ (bản 2.1.0) | `specs/SEC-REDTEAM-2026-10-29.md` | 12 ca; SEC-1 (phần vá), 4, 5, 6, 7, 8 đã vá ở 2.1.1 |
| 2026-10-30 | Toàn bộ, trọng tâm 2.1.2 → 2.3.0 (`fec9ac9`) | `specs/SEC-REDTEAM-2026-10-30.md` | 6 ca mới (SEC-13 Cao có PoC mất dữ liệu); SEC-1/2/9/10/11/12 của lần trước đã vá |
| 2026-12-23 | Diff 2.3.2 → 2.4.0 (`537cd61..700c83b`) | `specs/SEC-REDTEAM-2026-12-23.md` | 0 Nghiêm trọng / Cao; SEC-20 Vừa (thiết kế, chốt trước phát hành), SEC-21…23 Thấp, SEC-24 chưa kiểm; PoC hồi quy + 8 PoC chèn mã mới đều sạch |
| 2026-12-23 | Diff 2.4.0 → 2.5.0 (`19463d3..` nhánh `feat/2.5.0`) | `specs/SEC-REDTEAM-2026-12-23-2.5.0.md` | 0 ca mở từ Vừa trở lên; SEC-25 Vừa + SEC-26 / 27 / 31 Thấp tìm ra khi audit và vá ngay; SEC-28…30 thông tin; PoC file mã hóa độc, CSP, hồi quy đều sạch |
