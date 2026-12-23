# T5 — `vue-tsc` 2 → 3: hết 3 cảnh báo mức vừa còn lại của `npm audit`; CI chặn công cụ build từ mức vừa

> **Failing test:** `specs/T5-vue-tsc-3.test.mjs`. Thuộc `specs/ROADMAP-Y.md` (2.5.0), mục đầu tiên. Nhánh `feat/2.5.0`.
> Người dùng không thấy gì khác: `vue-tsc` là công cụ kiểm kiểu lúc build, không vào `dist/`.

## Hiện trạng (đo trên `19463d3`, bản sao LF)

`npm audit` còn **3 moderate**, đều do `vue-tsc` 2.2.12:

| Gói | Dải lỗi | Vì sao |
|---|---|---|
| `minimatch` 9 | 7.0.0 – 11.0.7 (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4) | `@vue/language-core` 2 kéo theo |
| `@vue/language-core` | ≤ 3.0.1 | phụ thuộc `minimatch` lỗi |
| `vue-tsc` | 1.7.0-alpha.0 – 3.0.1 | phụ thuộc `@vue/language-core` lỗi |

`npm audit --omit=dev` = 0 (không gói nào trong số này vào bản đóng gói). PR Dependabot #13 đề xuất `vue-tsc` 3.4.4 nhưng CI
của PR đỏ.

**Writer đã thử trên bản sao (2026-12-23) với `vue-tsc` 3.4.2:** `npm audit` → `found 0 vulnerabilities`; lock không còn
`minimatch`; `vue-tsc` báo đúng **một** lỗi:

```
src/components/layout/NoteList.vue(110,27): error TS6133: 'sentinel' is declared but its value is never read.
```

Nguyên nhân: `NoteList.vue` lấy `sentinel` từ `useProgressiveList(…)` và chỉ dùng nó qua `ref="sentinel"` trong template
(dòng ~257). `vue-tsc` 3 không còn coi tên trong `ref="…"` tĩnh là "đã dùng biến script" (`noUnusedLocals` đang bật ở
`tsconfig.app.json`). Tách biến (`const sentinel = progressive.sentinel`) vẫn báo lỗi y hệt — đã thử.

## Sửa

### A. Gói

1. Cài **đúng** bản 3.4.2 (đã đủ 7 ngày tuổi theo quy tắc SEC-21; 3.4.3 / 3.4.4 chưa đủ):

   ```bash
   npm install -D vue-tsc@3.4.2
   ```

   npm ghi `"vue-tsc": "^3.4.2"` vào `devDependencies` và lock giữ **3.4.2** — giữ nguyên như vậy (không `npm update`,
   không `--force`, không đụng gói nào khác). `typescript` vẫn `~5.6.3`.
2. Kiểm: `npm audit` → `found 0 vulnerabilities`; `npm audit signatures` không báo gói nào sai chữ ký.

### B. `src/components/layout/NoteList.vue` — lấy phần tử canh bằng `useTemplateRef`

Hiện tại (dòng 2 và ~110):

```ts
import { computed, ref, watch } from 'vue'
…
const { visible, hasMore, sentinel } = useProgressiveList(() => displayedNotes.value, {
  resetKey: () => [folders.activeFolderId, notes.searchQuery, notes.filterTag],
  // Đang tìm thì cột editor ẩn — không kéo dài danh sách tới ghi chú đang mở.
  mustShowIndex: () => (searching.value ? -1 : displayedNotes.value.findIndex((n) => n.id === notes.activeNoteId)),
})
```

Đổi thành (đã thử: `vue-tsc --noEmit -p tsconfig.app.json` và `vue-tsc -b` sạch, harness P3 vẫn PASS):

```ts
import { computed, ref, useTemplateRef, watch } from 'vue'
…
const { visible, hasMore, sentinel: sentinelTarget } = useProgressiveList(() => displayedNotes.value, {
  resetKey: () => [folders.activeFolderId, notes.searchQuery, notes.filterTag],
  // Đang tìm thì cột editor ẩn — không kéo dài danh sách tới ghi chú đang mở.
  mustShowIndex: () => (searching.value ? -1 : displayedNotes.value.findIndex((n) => n.id === notes.activeNoteId)),
})
// T5: vue-tsc 3 không còn coi ref="sentinel" là đã dùng biến script → lấy phần tử qua useTemplateRef rồi đưa cho composable.
const sentinelEl = useTemplateRef<HTMLElement>('sentinel')
watch(sentinelEl, (el) => {
  sentinelTarget.value = el
})
```

Template **giữ nguyên** `<div v-if="hasMore" ref="sentinel" class="note-list__more" aria-hidden="true" />` (harness P3 ca
T4.3 đòi chuỗi `ref="sentinel"`). Không sửa `src/composables/useProgressiveList.ts`.

### C. `.github/workflows/ci.yml` — bước audit công cụ build chặn từ mức vừa

Sau phần A `npm audit` đã về 0, nên siết bước thứ hai:

```yaml
      - name: Lỗ hổng — công cụ build (chặn từ mức vừa)
        run: npm audit --audit-level=moderate
```

(trước: tên "… (chặn từ mức cao)", lệnh `npm audit --audit-level=high`). Bước đầu (`npm audit --omit=dev
--audit-level=moderate`) và thứ tự các bước giữ nguyên.

## Test cũ đổi có chủ đích (Writer đã sửa sẵn trong commit `docs(T5)` — đang đỏ, xanh lại khi làm xong)

| Test | Trước | Nay |
|---|---|---|
| `T4.4` (`specs/T4-build-tools-audit.test.mjs`) | `vue-tsc` 2.x | `vue-tsc` **3.x**; `@crxjs/vite-plugin` 2.x và `typescript` 5.6.x giữ nguyên |
| `T3.3` (`specs/T3-ci.test.mjs`) | bước `npm audit --audit-level=high` | bước `npm audit --audit-level=moderate` |

## KHÔNG được đổi

`dependencies`; `typescript`, `vite`, `@crxjs/vite-plugin`, `@vitejs/plugin-vue`; `overrides`; `tsconfig*.json` (không tắt
`noUnusedLocals`, không thêm `// @ts-ignore` / `void sentinel`); `src/composables/useProgressiveList.ts`; mọi file `src/`
khác ngoài `NoteList.vue`; `src/utils/sitePassword.ts`, `src/utils/textCrypto.ts`. Không đổi số phiên bản extension.

## Test

| Ca | Kiểm |
|---|---|
| T5.1 | `package.json`: `vue-tsc` khai `^3.x`; `typescript` vẫn `~5.6.3`; script `build` / `build:store` / `type-check` không đổi |
| T5.2 | Lock: `vue-tsc` bản 3 và ≥ 3.4.2; `@vue/language-core` cùng bản với `vue-tsc`; không còn `minimatch` nào trong dải 7.0.0 – 11.0.7 ở bất kỳ đâu trong lock |
| T5.3 | `NoteList.vue`: import `useTemplateRef` từ `vue`; `useTemplateRef<HTMLElement>('sentinel')`; ref `sentinel` của `useProgressiveList` được đổi tên khi destructure và nhận `.value =` trong một `watch`; template còn `ref="sentinel"`; không có `void sentinel` / `@ts-ignore` / `@ts-expect-error` |
| T5.4 | `ci.yml`: có `npm audit --omit=dev --audit-level=moderate` và `npm audit --audit-level=moderate`; không còn `--audit-level=high` |

## Nghiệm thu

Test GREEN · mọi harness PASS (chạy trong bản sao LF) · `npx vue-tsc --noEmit -p tsconfig.app.json` sạch · `npm run build`
OK · **`npm audit` = 0** · `npm audit --omit=dev` = 0. Báo lại: danh sách gói lock thêm / bớt, và kích thước `dist/` trước /
sau.

## FLAG liên đới

- Danh sách ghi chú vẽ dần (P3): phần tử canh nay đi qua một `watch` — Writer sẽ kiểm trên Chromium (thư mục > 60 ghi chú,
  cuộn tới cuối phải vẽ thêm).
- Dependabot PR #13 tự đóng khi nhánh gộp `main`.
