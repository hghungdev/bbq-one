# Rà soát red team — BBQOne 2.4.0 trước khi lên Store (2026-12-23)

> **Phạm vi:** thay đổi `537cd61..700c83b` (2.3.2 → 2.4.0): mục Mật khẩu & mã hóa (`utils/randomPassword.ts`,
> `utils/sitePassword.ts`, `utils/textCrypto.ts`, `components/tools/*`), màn chào + trạng thái trống, phím tắt (`commands`),
> `_locales`, thư viện mới `@noble/hashes`, `overrides` `node-html-parser`, vite 6.4.6. **Sir (2026-12-23):** "Soát lại code và
> các bug có thể phát sinh hiện tại và tương lai trước khi deploy production … thời buổi AI đang phát triển mạnh nên cẩn thận
> về vấn đề bảo mật nhất."
> Chỉ rà soát + báo cáo, chưa sửa gì. Đánh số tiếp từ SEC-19.

## Kết luận ngắn

**Không có ca Nghiêm trọng hay Cao.** Một ca **Vừa** là quyết định thiết kế cần Sir chốt **trước** khi phát hành (SEC-20 — sau
phát hành thuật toán đóng băng); ba ca **Thấp** không chặn phát hành. Bề mặt tấn công từ trang web **không đổi** so với 2.3.2.

| # | Mức | Một câu | Trạng thái | Công |
|---|---|---|---|---|
| SEC-20 | **Vừa** | "Từ mật khẩu gốc" không nhập tên trang → **một mật khẩu cho mọi nơi**, muối giống nhau cho mọi người dùng | ✅ phương án (a) — cảnh báo rõ, hiện trước khi tạo, nút thêm tên trang (`SEC20`); cách tính giữ nguyên | XS–S |
| SEC-21 | Thấp | Thư viện mật mã `@noble/hashes` 2.5.1 mới phát hành **5 ngày**, khai dạng `^` (không ghim) | ✅ ghim đúng 2.5.1 + Dependabot `cooldown` + kiểm chéo ngẫu nhiên trong CI (`SEC20`) | XS |
| SEC-22 | Thấp | CSP / host cho phép **mọi** `*.supabase.co` → mã độc lọt vào gói vẫn gửi dữ liệu ra project Supabase của kẻ gian | ✅ CSP `connect-src` ghim đúng host lúc build; `npm run build:store` chưa ghim là dừng (`SEC20`, `SEC20b`, `SEC20c`) | S–M |
| SEC-23 | Thấp | Mật khẩu ngẫu nhiên hiện sẵn dạng rõ khi mở mục + nằm lại trong clipboard / lịch sử clipboard | ✅ ẩn mặc định + clipboard tự xóa sau 60 giây cho mọi nội dung bí mật (`SEC20`, `SEC20b`, `SEC20c`). **Còn lại (không sửa được):** xóa "mù", lịch sử Win+V | S |
| SEC-24 | Thông tin | Chưa kiểm được: Chrome có đề nghị **lưu** ô mật khẩu gốc không | Sir quan sát khi dùng | — |

## Bản đồ bề mặt của phần mới

| Nguồn | Xử lý | Chìm | Kết quả |
|---|---|---|---|
| Người dùng gõ mật khẩu gốc / tên trang / tài khoản | `normalize*` → SHA-256 → Argon2id → BigInt | ô `readonly`, clipboard | không HTML, không lưu, không mạng |
| Người dùng gõ văn bản + mật khẩu | Argon2id → AES-256-GCM | `<textarea>` | như trên |
| **Chuỗi mã hóa do người khác gửi** (dán vào Giải mã) | kiểm định dạng + trần 810.000 ký tự → giải mã | `<textarea>` (chỉ `value`) | không thực thi được gì |
| Link `chrome-extension://…?q=` | `notes.runSearch` → câu "không có ghi chú nào khớp {q}" | `{{ }}` của Vue | escape |
| Thư viện npm (`@noble/hashes`, công cụ build) | đóng gói lúc build | chạy trong popup / trên máy build | xem SEC-21, SEC-22 |

## Phát hiện

### SEC-20 (Vừa) — "Từ mật khẩu gốc" mặc định không có tên trang

**Bằng chứng:** `src/utils/sitePassword.ts` — tên trang được phép rỗng (A5), `context = JSON.stringify(['bbqone-site-password',
1, site, account, counter, length, flags])`, muối = `SHA-256(context)`. `SitePasswordPanel.vue` — khối Trang web / Tài khoản
/ Lần đổi **đóng sẵn**. Với thiết lập mặc định, `context` là **một hằng số** cho mọi người dùng BBQOne.

**Kịch bản:**

1. Người dùng gõ một mật khẩu gốc, không mở Tùy chọn nâng cao, dán kết quả vào trang A, B, C → ba trang **cùng một mật khẩu**.
2. Trang A lộ mật khẩu (lưu dạng rõ, hoặc hash yếu bị dò) → kẻ gian thử ngay ở B, C (nhồi thông tin đăng nhập — việc AI tự
   động hóa rất tốt). Không cần biết mật khẩu gốc.
3. Thêm: vì muối giống nhau cho mọi người, một **bảng tính sẵn** (mật khẩu gốc phổ biến → mật khẩu tạo ra) dùng lại được cho
   mọi nạn nhân. Đo trên máy này bằng Argon2id gốc: **2 lần đoán / giây / lõi** → 1 triệu mật khẩu phổ biến ≈ 137 giờ-lõi, làm
   một lần dùng mãi.

**Đang được đỡ bởi:** dòng nhắc "Chưa nhập tên trang: cùng mật khẩu gốc sẽ ra cùng một mật khẩu ở mọi nơi" (chữ thường, hiện
**sau** khi tạo); Argon2id 64 MiB làm mỗi lần đoán đắt; cảnh báo mật khẩu gốc ngắn / phổ biến (không chặn); chế độ Ngẫu nhiên
là mặc định của mục.

**Vì sao phải quyết bây giờ:** phương án đổi cách tính (b, c bên dưới) không làm được sau khi phát hành.

**Cách sửa — Sir chọn một:**

- **(a) Giữ nguyên cách tính, làm cảnh báo rõ hơn** *(Writer khuyên — không đụng thuật toán, đúng ý "bỏ nhập trang")*: dòng
  nhắc thành cảnh báo có màu + icon, hiện **ngay khi** ô tên trang trống (trước khi tạo), kèm nút "Thêm tên trang" mở khối nâng
  cao và câu gợi ý "muốn mỗi trang một mật khẩu mà không cần nhớ gì: dùng Ngẫu nhiên". Công XS.
- (b) Bắt buộc tên trang như bản A2 (ngược yêu cầu của Sir). Công XS.
- (c) Thêm "khóa riêng" của từng máy trộn vào muối → hết bảng tính sẵn, nhưng phải **lưu** khóa đó và mất tính "gõ lại ở máy
  khác là ra". Không khuyên.

### SEC-21 (Thấp) — Thư viện mật mã mới 5 ngày tuổi, không ghim phiên bản

**Bằng chứng:** `package.json` › `"@noble/hashes": "^2.5.1"`; `npm view` → 2.5.1 phát hành **2026-12-18** (2.5.0: 2026-12-06,
2.4.0: 2026-08-27). Các gói công cụ build bị ép nâng ở T4 cũng mới: `node-html-parser` 9.0.22 (2026-12-14), `domutils` 4.1.2
(12-04), `dom-serializer` 3.2.0 (12-03), `css-what` 8.1.0 (12-02).

**Kịch bản:** tài khoản / quy trình phát hành của tác giả gói bị chiếm → bản độc thường bị phát hiện trong vài ngày đầu. Gói
`@noble/hashes` chạy trong popup, nơi người dùng gõ mật khẩu gốc; gói công cụ build chạy trên máy Sir lúc `npm run build`.

**Đang được đỡ bởi (đã kiểm từng mục):** lockfile ghim đúng bản + `sha512`, mọi gói lấy từ `registry.npmjs.org`;
`npm audit signatures` → **194 gói chữ ký hợp lệ, 93 gói có provenance** (cả 13 gói mới / bị nâng đều có provenance từ GitHub
Actions của repo gốc: `paulmillr/noble-hashes`, `taoqf/node-html-parser`, `fb55/*`, `vitejs/vite`); không gói nào trong số đó có
install script (toàn lock chỉ `esbuild`, `fsevents` — có từ trước). Mã `@noble/hashes` đi vào gói (`argon2.js`, `blake2.js`,
`_blake.js`, `utils.js`, `_md.js`, `_u64.js`) **không có** `fetch` / `XMLHttpRequest` / `WebSocket` / `eval` / `new Function` /
`chrome.*` / `document.*`. Kết quả Argon2id của nó **khớp Argon2id gốc của Node** ở mọi vector (harness A1 / A2 / A5 + kiểm trên
Chromium). `dist/` 2.4.0: chỉ có host `w3.org` (namespace), `github.com` / `vuejs.org` / `prosemirror.net` (chữ trong thông báo
lỗi), host Supabase của `.env`; không `eval`, không source map.

**Cách sửa:** ghim chính xác `"@noble/hashes": "2.5.1"` (bỏ `^` — gói đã build không đổi vì lock vẫn 2.5.1) + thêm `cooldown`
(≥ 7 ngày) cho Dependabot trong `.github/dependabot.yml` để PR nâng cấp không đề xuất bản vừa ra. Thận trọng hơn nữa: lùi về
2.4.0 (4 tháng tuổi) — khi đó `A1.14b` phải đổi có chủ đích. Công XS.

### SEC-22 (Thấp, có từ trước) — CSP cho phép mọi project Supabase

**Bằng chứng:** `public/manifest.json` › `connect-src 'self' https://*.supabase.co`, `host_permissions`
`https://*.supabase.co/*`.

**Kịch bản:** một thư viện trong gói bị cài mã độc (SEC-21) → CSP chặn gửi ra `evil.example`, nhưng kẻ gian chỉ cần tạo một
project Supabase miễn phí (`xyz.supabase.co`) là nhận được dữ liệu — mật khẩu gốc, ghi chú, phiên đăng nhập.

**Đang được đỡ bởi:** không có mã độc nào trong gói hiện tại (SEC-21); không content script nên trang web không chèn mã vào
được.

**Cách sửa (2.5.0):** lúc build thay `*.supabase.co` bằng đúng host của project (đọc từ `.env`) ở cả CSP lẫn
`host_permissions`. Thu hẹp host không làm Chrome hỏi lại quyền. Công S–M (đụng `vite.config.ts` + test R / X3 đang so chuỗi
CSP).

### SEC-23 (Thấp) — Mật khẩu ngẫu nhiên hiện sẵn + clipboard

**Bằng chứng:** `RandomPasswordPanel.vue` — `onMounted` tạo mật khẩu và ô kết quả hiện chữ (`type="text"`); `utils/clipboard.ts`
ghi thẳng vào clipboard hệ điều hành.

**Kịch bản:** (1) đang chia sẻ màn hình / họp trực tuyến / có trợ lý AI đọc màn hình hoặc điều khiển trình duyệt → mở mục là
lộ mật khẩu sắp dùng; ở chế độ mở trong tab (`index.html`) nó nằm đó tới khi đổi mục. (2) Windows **Clipboard History**
(Win+V) và "đồng bộ clipboard giữa các thiết bị" giữ mật khẩu đã chép; extension không có cách đánh dấu "đừng lưu lịch sử".

**Đang được đỡ bởi:** nút ẩn; rời chế độ / đóng popup là bỏ; đã ghi trong privacy policy + SECURITY.md.

**Cách sửa:** tùy chọn "ẩn mật khẩu khi mở" (mặc định vẫn hiện để nhanh — Sir quyết); tự xóa clipboard sau 60 giây qua
offscreen (giảm thời gian nằm trong clipboard, **không** xóa được lịch sử Win+V); thêm một câu vào ghi chú chân. Công S.

### SEC-24 (Thông tin) — chưa kiểm được trên máy thật

- Chrome có hiện "Lưu mật khẩu?" cho ô mật khẩu gốc (`type="password"`, `autocomplete="off"`, không nằm trong `<form>`) hay
  không — chạy không màn hình không quan sát được. Nếu có hiện: bấm **Không bao giờ** và báo Writer (đổi sang ô chữ có che).
- Cảnh báo Dependabot trên GitHub sau khi push (lúc push GitHub còn báo 3 cảnh báo của nhánh cũ) — Sir xem tab Security.

## Lỗi có thể phát sinh (không phải lỗ hổng)

| # | Mô tả | Khi nào gặp | Đề xuất |
|---|---|---|---|
| B-1 | Màn chào quyết định **trước** khi kho `bbqone_local_*` nạp xong → hồ sơ có dữ liệu trong kho máy mà cache rỗng vẫn thấy màn chào một lần | hiếm (kịch bản PoC hồi quy cũ vấp vì thế); người dùng thật có cache | chờ `loadAll` xong rồi mới quyết; thêm `bbqone_welcome_seen` vào `specs/redteam/seed.json` |
| B-2 | Thuật toán đóng băng dựa vào `normalize('NFC')` + `toLowerCase()` của trình duyệt — ký tự **mới thêm vào Unicode** sau này có thể được xử lý khác giữa các bản Chrome | mật khẩu gốc / tên trang dùng ký tự rất lạ | ghi vào tài liệu: dùng chữ, số, dấu tiếng Việt thông dụng |
| B-3 | `overrides` `node-html-parser` ^9 có thể xung đột khi `@crxjs/vite-plugin` tự nâng gói này | lần nâng crxjs sau | gỡ `overrides` khi crxjs khai ≥ 9.0.20; T4.1 sẽ báo |
| B-4 | Argon2id cần 64 MiB một lần — máy rất ít RAM báo lỗi chung "Operation failed" | Chromebook đời cũ | chưa thử được; nếu có phản hồi thì thêm thông báo riêng |
| B-5 | Gõ độ dài từng chữ số ("3" rồi "32") thoáng hiện lỗi độ dài | chế độ Ngẫu nhiên | trễ 300 ms trước khi báo lỗi |
| B-6 | Người cập nhật từ 2.3.2 có thể không được Chrome tự gán Alt+Shift+O | sau khi lên Store | đã có nhánh "Chưa gán" + nút mở trang gán phím |

Bảo vệ đã có cho tương lai: 6 vector cố định + kiểm chéo Argon2id gốc chạy trong CI — nâng `@noble/hashes` hay sửa nhầm
thuật toán là test đỏ ngay.

## Đã kiểm — đang ổn

- **Trang web ↔ extension:** không `content_scripts` / `externally_connectable` / `web_accessible_resources`; quyền + host y
  như 2.3.2; `commands` chỉ mở popup; `_locales` là chữ tĩnh. PoC: trang ngoài không tải được `chrome-extension://…`, không có
  `chrome.runtime.sendMessage` tới extension.
- **Chèn mã:** mã mới không có `v-html` / `innerHTML` / `eval`. PoC payload (`<img onerror>`, `<svg onload>`, `{{…}}`, `$&`)
  qua `?q=`, ô Trang web / Tài khoản / mật khẩu gốc, ô Ký hiệu khác, văn bản giải mã → 0 thẻ được tạo, 0 alert, 0 vi phạm CSP.
  `t()` thay tham số bằng hàm (hết lỗi `$&`).
- **Bí mật:** mã mới không `chrome.storage` / `localStorage` / `sessionStorage` / `fetch` / `console`. PoC: sau khi dùng đủ 4 chế
  độ, `chrome.storage` local + session **không đổi một byte** và không chứa mật khẩu / chuỗi mã hóa; rời mục → DOM không còn
  mật khẩu; 0 request ra ngoài. Ô chữ đều `spellcheck="false"` + `autocomplete="off"`.
- **Mật mã:** AES-256-GCM, salt 16 byte + IV 12 byte **mới mỗi lần** (khóa không bao giờ dùng lại với IV khác nhau), AAD gắn
  phiên bản; Argon2id 64 MiB · 3 lượt; sai mật khẩu / sửa 1 ký tự → lỗi, không trả chữ rác; chuỗi giải có trần độ dài (không
  treo máy bằng chuỗi khổng lồ). Ngẫu nhiên: `crypto.getRandomValues` + lấy mẫu loại bỏ, 20.000 mẫu phân bố đều, không
  `Math.random`. (`Math.random` duy nhất còn lại trong `src/` chọn 2 vị trí để hỏi lại recovery key — không phải bí mật.)
- **Hồi quy:** kịch bản PoC của hồ sơ (ghi chú có ảnh theo dõi / `onerror` / `javascript:`, dán HTML độc, khôi phục bookmark
  `javascript:` / `data:`) trên `dist/` 2.4.0 → 0 alert, 0 request ra ngoài, 0 vi phạm CSP, cây Chrome chỉ còn `https:`.
- **Chuỗi cung ứng:** `npm audit --omit=dev` 0; `npm audit --audit-level=high` thoát 0 (còn 3 mức vừa của `vue-tsc` 2, công cụ
  dev); chữ ký registry + provenance hợp lệ; CI GitHub xanh trên `700c83b`.
- `.env` không bị git theo dõi; không khóa bí mật nào trong mã mới.

## Còn mở từ các lần trước (không do 2.4.0, Sir đã dời sang 2.5.0)

SEC-3 (file sao lưu chữ thường), SEC-15 (đổi mật khẩu tụt phiên aal1), SEC-16 (2FA chưa có mã khôi phục), SEC-17 (action CI
ghim theo nhãn `@v7`), SEC-18 (thông tin).

## Đề xuất gom việc

| Khi nào | Việc |
|---|---|
| **Trước khi upload 2.4.0** | Chốt SEC-20 (Writer khuyên phương án a). SEC-21 phần ghim `2.5.1` (XS, không đổi gói build) nếu Sir muốn |
| 2.4.1 hoặc 2.5.0 | SEC-23, B-1, B-5; Dependabot `cooldown` |
| 2.5.0 (đợt bảo mật) | SEC-22 + SEC-15 / 16 / 17 / 3, `vue-tsc` 3 |

## Chưa kiểm được

Popup thật trên thanh công cụ và bộ gõ tiếng Việt (Sir đã kiểm tay); hộp "Lưu mật khẩu?" của Chrome (SEC-24); cấu hình
Supabase dashboard (không đổi trong 2.4.0); máy ít RAM (B-4); macOS.

## Cập nhật sau khi vá (2026-12-23, `700447a`)

Sir: "Lên plan FIX SEC-21-22-23 … không muốn dự án đầu tiên bị dính bug này." Ba lượt: `SEC20` (4 phần) → `SEC20b` (3 điểm Opus
nêu sau audit) → `SEC20c` (lượt chốt). Writer audit từng lượt trên Chromium:

- **SEC-22:** bản build có host hợp lệ → `fetch` tới `attacker-project.supabase.co` bị CSP chặn ở trang **và** service worker,
  host của chính mình không bị chặn; `host_permissions` + quyền không đổi (không làm Chrome tạm tắt extension). Host mẫu của
  `.env.example` (có `_`, không hợp lệ trong CSP) → giữ wildcard + cảnh báo. `npm run build:store`: chưa ghim → dừng và xóa
  `dist/` cũ.
- **SEC-23:** mật khẩu ngẫu nhiên tạo sẵn nhưng ẩn; chép khi ẩn đúng chuỗi; alarm `bbqone-clipboard-clear` ~60 s cho mật khẩu
  ngẫu nhiên / mật khẩu đã tạo / mật khẩu mã hóa / văn bản đã giải mã / chuỗi bí mật 2FA / recovery key; alarm nổ → clipboard
  còn một dấu cách; chép thứ **không** bí mật (chuỗi đã mã hóa, ghi chú…) → **hủy** lần hẹn (không xóa oan). Message tới service
  worker chỉ mang `type`.
- **SEC-20:** cảnh báo hiện ngay khi tên trang trống; 6 vector cố định vẫn đúng (cách tính không đổi).
- **SEC-21:** `"@noble/hashes": "2.5.1"`; giữ 2.5.1 thay vì lùi 2.4.0 vì 2.5.x có các bản sửa do nhà nghiên cứu báo.
- Hồi quy: kịch bản A4 / A5 / X / kiểm mù / 8 PoC chèn mã / PoC của hồ sơ (seed đã có `bbqone_welcome_seen`) đều sạch.

**Giới hạn còn lại, đã ghi trong tài liệu:** xóa clipboard là "mù" — nội dung chép từ chương trình **khác** trong 60 giây đó cũng
bị ghi đè; Clipboard History của Windows (Win+V) không xóa được; đóng Chrome trong 60 giây thì lần xóa có thể không chạy.
SEC-24 vẫn chờ Sir quan sát.
