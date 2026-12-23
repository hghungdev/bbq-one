# T6 — Tiptap 3.32.1 → 3.35.2 (PR Dependabot #10) — schema ghi chú giữ nguyên

> **Failing test:** `specs/T6-tiptap-3.35.test.mjs`. Thuộc `specs/ROADMAP-Y.md` (2.5.0). Làm **sau SEC17**. Bản nâng nhỏ
> trong cùng dòng 3 — không đổi mã nguồn, chỉ `package.json` + `package-lock.json`.

## Hiện trạng

`package.json` khai bốn gói `@tiptap/core`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/vue-3` ở `^3.32.1`; lock: 28 gói
`@tiptap/*` đều 3.32.1. PR #10 đề xuất 3.35.2; CI của PR đỏ **chỉ vì** harness `T1.1` ghi cứng `^3.32.1`.

**Writer đã thử trên bản sao (2026-12-23):** build OK, `vue-tsc` sạch, `npm audit --omit=dev` 0, 112 / 113 harness (chỉ
T1.1). Schema (`T1.2`) và bộ lọc dán (`T1.5`) không đổi. 3.35.2 phát hành 2026-12-07 (16 ngày tuổi); **không** lấy 3.35.3
(2026-12-18, chưa đủ 7 ngày — SEC-21).

## Sửa

Cài đè thẳng sẽ lỗi `ERESOLVE` (lock còn giữ các gói mở rộng 3.32.1) — phải gỡ trước. `--before` chặn npm lấy bất kỳ gói
nào (kể cả gói kéo theo như `prosemirror-*`) phát hành sau ngày đó:

```bash
npm uninstall @tiptap/core @tiptap/pm @tiptap/starter-kit @tiptap/vue-3
```
```bash
npm install --before=2026-12-16 @tiptap/core@3.35.2 @tiptap/pm@3.35.2 @tiptap/starter-kit@3.35.2 @tiptap/vue-3@3.35.2
```

Kết quả phải có (đã thử): `package.json` bốn gói `^3.35.2`, thứ tự khóa trong `dependencies` như cũ; lock **28 gói
`@tiptap/*` đều 3.35.2**; không gói `@tiptap/*` hay `prosemirror-*` nào bị lồng bản thứ hai; các gói kéo theo đổi:
`prosemirror-view` 1.42.8 → 1.44.4, `prosemirror-model` → 1.25.13, `prosemirror-transform` → 1.13.0,
`prosemirror-inputrules` → 1.7.0, `prosemirror-schema-list` → 1.6.1, `prosemirror-history` → 1.5.3,
`prosemirror-changeset` → 2.4.7. Không gói nào **mới** xuất hiện, không gói nào khác đổi bản. Nếu kết quả khác danh sách
này → **dừng, báo Writer** (đừng `npm update`, đừng `--force`, đừng `--legacy-peer-deps`).

Không sửa `src/`: `NoteEditor.vue` (`setContent(…, { emitUpdate: false })`), `noteEditorExtensions.ts` (`link: false`,
`underline: false`, `trailingNode: false`), `noteHtmlSanitize.ts`, `pastePlainText.ts` giữ nguyên từng chữ.

## Test cũ đổi có chủ đích (Writer đã sửa sẵn trong commit `docs(T6)`)

| Test | Trước | Nay |
|---|---|---|
| `T1.1` (`specs/T1-tiptap-v3.test.mjs`) | bốn gói khai đúng `^3.32.1` | bốn gói khai **cùng một** dải `^3.x.y` với x.y ≥ 32.1; lock vẫn một bản duy nhất ≥ 3.32.1 |

## KHÔNG được đổi

`src/`; `devDependencies`; `overrides`; `@noble/hashes` (`2.5.1`), `@supabase/supabase-js`, `pinia`, `shiki`, `vue`,
`vue-router`; `src/utils/sitePassword.ts`, `src/utils/textCrypto.ts`.

## Test

| Ca | Kiểm |
|---|---|
| T6.1 | `package.json`: bốn gói `@tiptap/*` khai cùng dải `^3.35.2` trở lên (vẫn bản 3) |
| T6.2 | Lock: mọi `node_modules/@tiptap/*` cùng một bản, bản 3, ≥ 3.35.2 |
| T6.3 | Lock không có bản thứ hai lồng bên trong của bất kỳ `@tiptap/*` / `prosemirror-*` nào (hai bản ProseMirror → `instanceof` sai → dán lỗi âm thầm) |
| T6.4 | Schema thật (nạp `noteEditorExtensions()` đã transpile + `getSchema` của `@tiptap/core` đang cài): nodes / marks **đúng bằng** danh sách của 2.x — không `link`, không `underline` |
| T6.5 | Schema của bản đang cài không có quy tắc `parseDOM` nào nhận `<a>` / `<u>` / `<img>` / `<iframe>` / `<script>` / `<svg>`… → bộ lọc B1 (`sanitizeNoteHtml`, dùng chung schema) vẫn bỏ chúng |

T6.4 / T6.5 lặp lại ý của T1.2 / T1.5 một cách có chủ đích: đây là chốt chặn bảo mật của trình soạn, phải đỏ ngay trong
chính test của lần nâng nếu bản mới bật thêm mark / node.

## Nghiệm thu

Test GREEN · mọi harness PASS · `vue-tsc` sạch · `npm run build` OK · `npm audit` 0 · `npm audit signatures` hợp lệ. Báo lại
kích thước `dist/` trước / sau và danh sách gói lock đã đổi.

## FLAG liên đới

Writer chạy lại trên Chromium: gõ, Ctrl+B, danh sách `- `, khối code ```` ``` ````, hoàn tác, **mở ghi chú không tự lưu**,
dán HTML độc, dán code giữ thụt lề, thư mục bảo mật; PoC hồi quy `specs/redteam/`.
