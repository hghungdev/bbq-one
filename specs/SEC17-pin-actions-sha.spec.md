# SEC17 — Ghim action CI theo commit SHA + Dependabot bỏ qua các bản lớn đã quyết không nâng

> **Failing test:** `specs/SEC17-pin-actions-sha.test.mjs`. Nguồn: `specs/SEC-REDTEAM-2026-10-30.md` › SEC-17 (Thấp) và
> `specs/ROADMAP-Y.md` mục 1 + 3. Làm **sau T5**. Chỉ đụng `.github/` — không vào `dist/`.

## Hiện trạng

`.github/workflows/ci.yml` dòng 15 và 18:

```yaml
      - uses: actions/checkout@v7
      …
      - uses: actions/setup-node@v7
```

Nhãn `v7` là nhãn **di chuyển được**: ai chiếm được repo action (kiểu vụ tj-actions 2025) đẩy nhãn sang commit độc là CI của
BBQOne chạy mã đó ở lần kế tiếp. Đang được đỡ bởi: action chính chủ GitHub, `permissions: contents: read`,
`persist-credentials: false`, không secret.

`.github/dependabot.yml` đang mở lại các PR nâng bản lớn mà ROADMAP-Y đã quyết **không** nâng (đã thử trên bản sao):
`vue-router` 5 (kéo ~32 gói công cụ vào phụ thuộc chính), `@types/node` 26 (phải khớp Node 24 đang chạy), `typescript` 7 /
`vite` 8 / `@crxjs/vite-plugin` 3 / `@vitejs/plugin-vue` 6 (TypeScript 7 làm gãy `vue-tsc` + 71 / 113 harness).

## Sửa

### A. `ci.yml` — ghim SHA đầy đủ 40 ký tự, kèm chú thích nhãn

```yaml
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
          cache: npm
```

Hai SHA trên là commit mà nhãn `v7` của mỗi repo đang trỏ tới (Writer đọc từ GitHub API 2026-12-23:
`GET /repos/actions/checkout/git/matching-refs/tags/v7` → `v7` = `v7.0.1` = `3d3c42e5…`;
`GET /repos/actions/setup-node/git/matching-refs/tags/v7` → `v7` = `v7.2.0` = `8fccf151…`). **Dùng đúng hai SHA này**, không
tự tra SHA khác. Dependabot (`package-ecosystem: github-actions`, đã bật) hiểu dạng `@<sha> # vX.Y.Z` và tự nâng cả SHA lẫn
chú thích. Mọi dòng khác của `ci.yml` giữ nguyên.

### B. `dependabot.yml` — thêm `ignore` vào khối `npm` (đặt **sau** khối `cooldown` của `npm`, thụt 4 dấu cách như `cooldown`)

```yaml
    # SEC17 / ROADMAP-Y: các bản LỚN đã thử trên bản sao và quyết không nâng trong 2.5.0 — không mở PR lại.
    # (`update-types` chỉ áp cho cập nhật phiên bản; cập nhật bảo mật của Dependabot không bị chặn.)
    ignore:
      - dependency-name: '@types/node' # kiểu phải khớp Node 24 đang chạy CI
        update-types: ['version-update:semver-major']
      - dependency-name: 'vue-router' # bản 5 kéo ~32 gói công cụ vào phụ thuộc chính
        update-types: ['version-update:semver-major']
      - dependency-name: 'typescript' # bản 7 bỏ API JS cũ → vue-tsc + harness gãy
        update-types: ['version-update:semver-major']
      - dependency-name: 'vite'
        update-types: ['version-update:semver-major']
      - dependency-name: '@crxjs/vite-plugin'
        update-types: ['version-update:semver-major']
      - dependency-name: '@vitejs/plugin-vue'
        update-types: ['version-update:semver-major']
```

Các khóa cũ (`schedule`, `open-pull-requests-limit`, `groups`, `cooldown` của cả hai hệ) giữ nguyên từng chữ.

## Test cũ đổi có chủ đích (Writer đã sửa sẵn trong commit `docs(SEC17)`)

| Test | Trước | Nay |
|---|---|---|
| `T3.4` (`specs/T3-ci.test.mjs`) | mọi `uses:` khớp `actions/<tên>@v<số>` | mọi `uses:` khớp `actions/<tên>@<40 ký tự hex>` |

## KHÔNG được đổi

`package.json`, `package-lock.json`, `src/`, `public/`; các bước / thứ tự / quyền trong `ci.yml`; không thêm workflow, không
thêm action bên thứ ba.

## Test

| Ca | Kiểm |
|---|---|
| SEC17.1 | Mọi `uses:` trong mọi file `.github/workflows/*.yml`: `actions/<tên>@<40 hex thường>` + cùng dòng có chú thích `# v<số>.<số>.<số>`; không còn `@v<số>` |
| SEC17.2 | `ci.yml` vẫn có `actions/checkout` (kèm `persist-credentials: false`) và `actions/setup-node` (`node-version: 24`, `cache: npm`) |
| SEC17.3 | `dependabot.yml` khối `npm` có `ignore` đủ 6 gói, mỗi gói `update-types` chỉ gồm `version-update:semver-major`; khối `github-actions` **không** có `ignore` |
| SEC17.4 | Không gói nào trong `ignore` trùng với gói phải theo sát: `@noble/hashes`, `@supabase/supabase-js`, `@tiptap/*`, `vue-tsc`, `vue`, `pinia`, `shiki` |

## Nghiệm thu

Test GREEN · mọi harness PASS (T3, SEC20 vẫn xanh) · không file nào ngoài `.github/` thay đổi. Writer đối chiếu hai SHA với
GitHub API khi audit; kết quả chạy CI thật chỉ thấy được sau khi Sir cho push.
