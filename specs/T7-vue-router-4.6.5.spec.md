# T7 — `vue-router` 4.6.4 → 4.6.5 (ở lại dòng 4; **không** lên bản 5)

> **Failing test:** `specs/T7-vue-router-4.6.5.test.mjs`. Thuộc `specs/ROADMAP-Y.md` (2.5.0). Làm **sau T6**. Chỉ
> `package.json` + `package-lock.json`.

## Hiện trạng và quyết định

`package.json` khai `"vue-router": "^4.5.0"`, lock 4.6.4. PR Dependabot #15 đề xuất 5.5.1 (CI của PR xanh).

**Writer đã thử PR #15 trên bản sao (2026-12-23):** build, `vue-tsc`, 113 / 113 harness đều qua — nhưng bản 5 gộp
`unplugin-vue-router` vào chính gói `vue-router`, nên lock thêm ~32 gói (`unplugin`, `chokidar`, `@vue-macros/common`,
`ast-walker-scope`, `@babel/parser`, `mlly`, `local-pkg`…) và số gói được tính là phụ thuộc **chính** (không phải dev) tăng
**136 → 227**. Không gói nào trong số đó vào `dist/`, nhưng bước CI `npm audit --omit=dev` (và mọi rà soát chuỗi cung ứng —
SEC-21) phải gánh thêm chừng ấy gói. BBQOne chỉ dùng `createRouter` + `createWebHashHistory` + 3 route
(`src/router/index.ts`) → bản 5 không đem lại gì.

Dòng 4 vẫn được bảo trì (nhãn npm `v4-latest` = **4.6.5**, phát hành 2026-11-13 — 40 ngày tuổi). → Lấy bản vá 4.6.5; chặn
bản lớn bằng `ignore` trong `dependabot.yml` (đã làm ở SEC17).

## Sửa

```bash
npm install --before=2026-12-16 vue-router@4.6.5
```

Kết quả phải có (đã thử): `package.json` › `"vue-router": "^4.6.5"`; lock `vue-router` 4.6.5; **không gói nào khác đổi**,
không gói nào thêm / bớt. Khác thế → dừng, báo Writer.

## KHÔNG được đổi

`src/` (kể cả `src/router/index.ts`); mọi gói khác; `devDependencies`; `overrides`.

## Test

| Ca | Kiểm |
|---|---|
| T7.1 | `package.json`: `vue-router` khai `^4.x.y`, x.y ≥ 6.5 |
| T7.2 | Lock: `vue-router` bản 4, ≥ 4.6.5 |
| T7.3 | Lock không có gói công cụ chỉ đi kèm bản 5 (`unplugin`, `unplugin-utils`, `chokidar`, `@vue-macros/common`, `ast-walker-scope`, `mlly`, `local-pkg`, `scule`, `webpack-virtual-modules`) — chốt chặn, đang PASS |
| T7.4 | Số gói phụ thuộc chính trong lock ≤ 150 (hiện 136) — chốt chặn, đang PASS |

## Nghiệm thu

Test GREEN · mọi harness PASS · `vue-tsc` sạch · `npm run build` OK · `npm audit` 0. Writer kiểm trên Chromium: mở popup →
`#/dashboard`; link `?q=` / `?note=` / `?restore=`; đăng nhập / đăng xuất chuyển trang đúng.

## FLAG liên đới

Sir đóng tay PR #15 (`vue-router` 5), #12 (`@types/node` 26), #11 (build-tools) trên GitHub — Dependabot sẽ không mở lại nhờ
`ignore` của SEC17. PR #10 / #13 tự đóng khi nhánh gộp `main`.
