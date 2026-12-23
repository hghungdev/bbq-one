# T4 — Vá lỗ hổng công cụ build (vite 6.4.6 + `overrides` node-html-parser 9) — CI `npm audit --audit-level=high` xanh lại

> **Failing test:** `specs/T4-build-tools-audit.test.mjs`. **Sir (2026-12-23):** "Ưu tiên vá các lỗi có sẵn, sau đó mình làm
> các task này." Làm **trước** A4 / A5.

## Hiện trạng (đo trên `3eb8140`)

`npm audit` (kể cả công cụ build): **9 lỗi — 1 critical, 2 high, 6 moderate**; bước CI
`npm audit --audit-level=high` (`.github/workflows/ci.yml`) thoát mã 1. Có sẵn từ `main` 2.3.2 (lộ ra sau khi phát hành),
**không** nằm trong gói gửi người dùng: `npm audit --omit=dev` = 0.

| Gói | Mức | Đường phụ thuộc | Bản vá |
|---|---|---|---|
| `vite` 6.4.5 | **critical** — máy chủ dev lộ ra mạng cho chạy mã từ xa (GHSA-p4f5-76q4-ffq7) | trực tiếp (devDependency) | 6.4.6 |
| `css-select` 5.2.2, `domutils` 3.2.2 | **high** — tốn CPU / tràn ngăn xếp với tài liệu lồng sâu | `@crxjs/vite-plugin` → `node-html-parser@7.1.0` → `css-select@^5` → `domutils@3` | `css-select` ≥ 7, `domutils` ≥ 4.1 — chỉ có qua `node-html-parser` ≥ 9.0.20 |
| `css-what`, `node-html-parser`, `@crxjs/vite-plugin` | moderate | cùng đường trên | theo `node-html-parser` 9 |
| `minimatch` 9, `@vue/language-core`, `vue-tsc` 2 | moderate | `vue-tsc` 2.x | cần `vue-tsc` 3 (bản lớn) → **để 2.5.0** (PR Dependabot #13) |

`npm audit fix` một mình chỉ nâng được `vite`: `@crxjs/vite-plugin` (kể cả 3.0.0) vẫn khai `node-html-parser ^7.1.0`.

## Sửa

1. `package.json` › `devDependencies`: `"vite": "^6.4.6"`.
2. `package.json` thêm khối (ngay sau `devDependencies`):

   ```json
   "overrides": {
     "node-html-parser": "^9.0.22"
   }
   ```

   `@crxjs/vite-plugin` chỉ dùng hàm `parse` của gói này (API không đổi giữa 7 và 9).
3. `npm install` → commit `package.json` + `package-lock.json`. Không thêm / bớt gói trực tiếp nào khác, không nâng gì
   ngoài hai điểm trên (không `npm update`, không `--force`).

**Đã thử trên bản sao (Writer):** sau hai bước trên `npm audit` còn **3 moderate** (nhóm `minimatch` / `vue-tsc`),
`npm audit --audit-level=high` thoát mã 0, `npm audit --omit=dev` = 0; `npm run build` OK và `dist/` **giống hệt từng byte**
bản build trước khi vá (`diff -rq`).

## KHÔNG được đổi

`src/`; `dependencies`; phiên bản `vue-tsc` / `typescript` / `@crxjs/vite-plugin`; `.github/workflows/ci.yml`.

## Test

| Ca | Kiểm |
|---|---|
| T4.1 | `package.json`: `vite` `^6.4.6`; `overrides["node-html-parser"]` `^9.0.22`; `dependencies` không đổi (10 gói như cũ) |
| T4.2 | `package-lock.json`: `vite` ≥ 6.4.6 (< 7); `node-html-parser` ≥ 9.0.20; `css-select` ≥ 7; `domutils` ≥ 4.1; `css-what` ≥ 8.1 |
| T4.3 | Lock không còn bản cũ lồng bên trong (`…/node_modules/css-select` < 7, `domutils` < 4.1 ở bất kỳ đâu) |
| T4.4 | `vue-tsc` vẫn 2.x, `@crxjs/vite-plugin` vẫn 2.x, `typescript` vẫn 5.6.x (không nâng lớn lén) |

## Nghiệm thu

Test GREEN · mọi harness PASS · `vue-tsc` sạch · `npm run build` OK · **`npm audit --audit-level=high` thoát mã 0** ·
`npm audit --omit=dev` = 0. Ghi lại trong báo cáo: số lỗi còn lại theo mức.
