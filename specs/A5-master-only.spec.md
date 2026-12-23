# A5 — "Từ mật khẩu gốc": bỏ bước nhập trang (tên trang thành tùy chọn nâng cao)

> **Failing test:** `specs/A5-master-only.test.mjs`. Làm **sau A4**.
> **Sir (2026-12-23):** "mình mong muốn chỉnh lại xíu bỏ nhập trang giúp mình."

## Quyết định của Writer (Sir xem lại nếu muốn bỏ hẳn)

Luồng chính chỉ còn **gõ mật khẩu gốc → Tạo → Sao chép**. Ô Trang web / Tài khoản / Lần đổi **không xóa** mà gom vào một
khối **"Tùy chọn nâng cao" đóng sẵn**, đều không bắt buộc. Lý do giữ lại: không có tên trang thì cùng một mật khẩu gốc cho
ra **cùng một mật khẩu ở mọi nơi** — lộ ở một trang là kẻ gian thử được ở trang khác; ai muốn mỗi trang một mật khẩu mà vẫn
gõ lại là ra thì mở khối này. (Người chỉ cần mật khẩu khác nhau cho từng trang đã có chế độ Ngẫu nhiên của A4.)

2.4.0 chưa phát hành nên đổi được mà không ảnh hưởng ai: 5 vector cũ của thuật toán phiên bản 1 **giữ nguyên**, chỉ thêm
trường hợp tên trang rỗng (trước đây là lỗi `emptySite`) + 1 vector mới. Từ bản phát hành trở đi mới thật sự đóng băng.

## Sửa

### 1. `src/utils/sitePassword.ts`

- Tên trang **được phép rỗng**: bỏ nhánh `if (site === '') throw new SitePasswordError('emptySite')` và bỏ `'emptySite'`
  khỏi `SitePasswordErrorCode`. `context` vẫn y công thức cũ với `site = ''`.
- Không đổi gì khác (chuẩn hóa, Argon2id, ánh xạ, hằng số). Sửa chú thích đầu file: tên trang / tài khoản không bắt buộc.
- Vector mới: `{ master: 'correct horse battery staple', site: '' }` (mặc định còn lại) → `f?%k!mqPrDxKZ3h*sutd`.

### 2. `src/components/tools/SitePasswordPanel.vue`

```
 Mật khẩu gốc  [ ••••••••••••••• ] 👁        ⚠ …
 Độ dài [ 20 ]  [✓] a–z  [✓] A–Z  [✓] 0–9  [✓] !@#
 ▸ Tùy chọn nâng cao — mật khẩu riêng cho từng trang          ← nút, aria-expanded="false"
 [ Tạo mật khẩu ]  [ Xóa ]
 Mật khẩu đã tạo  [ •••••••••••••••••••• ] 👁 ⧉ Sao chép
 20 ký tự · a–z A–Z 0–9 !@# · lần 1
 Chưa nhập tên trang: cùng mật khẩu gốc sẽ ra cùng một mật khẩu ở mọi nơi — đừng dùng chung cho nhiều trang.
```

- Nút `id="sitepw-advanced"` (`type="button"`, `aria-expanded`, `aria-controls="sitepw-advanced-panel"`), nhãn
  `sitepw.advanced`; khối `id="sitepw-advanced-panel"` chứa **nguyên** ba ô `sitepw-site`, `sitepw-account`,
  `sitepw-counter` (kèm dòng "Sẽ dùng: …" và gợi ý lần đổi) — ẩn / hiện bằng **`v-show`** (đóng lại không mất giá trị đã
  gõ). Mặc định **đóng**. Đang đóng mà có giá trị khác mặc định (có tên trang / tài khoản / lần đổi ≠ 1) → nhãn nút thêm
  `sitepw.advancedOn` ("đang dùng") để người dùng biết có thiết lập ẩn đang áp.
- Dòng tóm tắt: có tên trang → `sitepw.summary` như A3 (`{site} · …`); **không** có → `sitepw.summaryNoSite`
  (`{length} ký tự · {sets} · lần {counter}`).
- Có kết quả mà **không** có tên trang → thêm dòng nhắc `sitepw.noSiteHint` dưới tóm tắt. Dòng `sitepw.nonDefault` giữ
  như cũ.
- "Xóa" đưa mọi ô về mặc định **và đóng** khối nâng cao. Lỗi ở ô trong khối (`badCounter`) → tự mở khối rồi mới focus ô.
- Bỏ `emptySite` khỏi `ERROR_FIELD`. Các `id`, hành vi khác (Enter chạy, đổi ô xóa kết quả, ẩn / hiện, sao chép, riêng tư)
  giữ nguyên.

### 3. i18n (en + vi)

- Đổi chữ: `crypto.mode.site` → "From master password" / "Từ mật khẩu gốc"; `sitepw.output` → "Password created" / "Mật
  khẩu đã tạo"; `sitepw.note` bỏ ý "cùng trang": en "Same master password + same settings → always the same password. Runs
  on this device, never sent, never stored. If you forget the master password, these passwords cannot be created again." ·
  vi "Cùng mật khẩu gốc + cùng thiết lập → luôn ra đúng mật khẩu này. Chạy trên máy, không gửi đi đâu, không lưu lại. Quên
  mật khẩu gốc thì không tạo lại được."
- Thêm: `sitepw.advanced` ("Advanced — a different password per site" / "Tùy chọn nâng cao — mật khẩu riêng cho từng
  trang"), `sitepw.advancedOn` ("in use" / "đang dùng"), `sitepw.summaryNoSite`, `sitepw.noSiteHint` (en "No site name: this
  master password gives the same password everywhere — do not reuse it on several sites." · vi "Chưa nhập tên trang: cùng
  mật khẩu gốc sẽ ra cùng một mật khẩu ở mọi nơi — đừng dùng chung cho nhiều trang.").
- Xóa: `sitepw.error.emptySite`.

## Đổi assertion có chủ đích (Writer đã sửa trong commit docs của A5)

- `A2.8`: bỏ ca `emptySite` (tên trang rỗng nay hợp lệ). `A2.15`: bỏ khóa `sitepw.error.emptySite`.

## KHÔNG được đổi

Thuật toán + 5 vector cũ; `utils/textCrypto.ts`; `utils/randomPassword.ts`; manifest; tài liệu (R10).

## Test

| Ca | Kiểm |
|---|---|
| A5.1 | Tên trang rỗng / chỉ khoảng trắng → **không lỗi**, ra đúng vector mới `f?%k!mqPrDxKZ3h*sutd`; khớp bản tham chiếu độc lập; 2 vector cũ vẫn đúng |
| A5.2 | `SitePasswordErrorCode` không còn `emptySite`; source không còn chuỗi `emptySite` |
| A5.3 | Panel: nút `sitepw-advanced` (`aria-expanded`, `aria-controls`), khối `sitepw-advanced-panel` dùng `v-show`, chứa đủ 3 ô; mặc định đóng |
| A5.4 | Panel: `sitepw.summaryNoSite`, `sitepw.noSiteHint`, `sitepw.advancedOn`; `ERROR_FIELD` không còn `emptySite` |
| A5.5 | i18n: chữ mới của `crypto.mode.site` / `sitepw.output` / `sitepw.note`; 4 khóa mới ở en + vi; `sitepw.error.emptySite` đã xóa ở cả hai |

## Nghiệm thu

Test GREEN · A2 + mọi harness khác PASS · `vue-tsc` sạch · build OK.
**Chromium (Writer):** chế độ "Từ mật khẩu gốc": chỉ thấy ô mật khẩu gốc + độ dài + bộ ký tự; gõ `correct horse battery
staple` → Tạo → `f?%k!mqPrDxKZ3h*sutd`, có dòng nhắc "chưa nhập tên trang"; mở Tùy chọn nâng cao, gõ `facebook.com` →
`N@@@o%TZ@nQbTQ$f@ti2` (vector cũ), tóm tắt bắt đầu bằng `facebook.com ·`, hết dòng nhắc; đóng khối → nhãn có "đang dùng",
kết quả không đổi; Xóa → khối đóng, ô trống.
