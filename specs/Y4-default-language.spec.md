# Y4 — Ngôn ngữ mặc định theo trình duyệt: Chrome có tiếng Việt → BBQOne mở bằng tiếng Việt

> **Failing test:** `specs/Y4-default-language.test.mjs`. Thuộc `specs/ROADMAP-Y.md` (2.5.0), làm sau R11 (bản 2.5.0 chưa push,
> chưa nộp Store). **Sir (2026-12-24):** "nếu IP VN thì setting tự default tiếng Việt, còn ngoài VN thì default tiếng Anh" → Writer
> đề xuất dùng **ngôn ngữ trình duyệt** thay cho IP, Sir chốt "Làm vào 2.5.0".

## Vì sao không dò IP

Dò IP = gọi một dịch vụ bên ngoài ngay lần mở đầu tiên: trái với cam kết "dùng được ngay không cần tài khoản — mọi thứ nằm trên
máy" (dòng đầu của màn chào), phải mở thêm host trong CSP vừa ghim ở SEC-22, phải sửa privacy policy + khai báo dữ liệu trên
Store, và đoán sai với VPN / người Việt ở nước ngoài. Ngôn ngữ trình duyệt cho cùng kết quả mong muốn mà **không gọi mạng,
không cần quyền, không đổi CSP**.

## Hiện trạng

- `src/stores/uiLang.ts`: `const lang = ref<LangCode>('en')`; `loadLang()` chỉ đổi khi kho có `ui_lang` = `'vi'` / `'en'` →
  người chưa từng chọn luôn thấy tiếng Anh.
- `src/background.ts` (gợi ý thanh địa chỉ): `lang: r[UI_LANG_KEY] === 'vi' ? 'vi' : 'en'`.

## Quy tắc (Sir chốt: áp cho cả người đang dùng lẫn người cài mới)

1. Người dùng **đã chọn** ngôn ngữ trong Cài đặt (kho có `ui_lang` hợp lệ) → giữ đúng lựa chọn đó, như cũ.
2. Chưa chọn → mặc định là **tiếng Việt** nếu ngôn ngữ giao diện của Chrome (`chrome.i18n.getUILanguage()`) là tiếng Việt
   **hoặc** danh sách ngôn ngữ ưu tiên của trình duyệt (`navigator.languages`) có tiếng Việt; còn lại **tiếng Anh**.
3. Mặc định **không được ghi vào kho**: chỉ khi người dùng tự chọn mới ghi `ui_lang` (đổi ngôn ngữ Chrome sau này thì mặc định
   đổi theo).
4. Trang (popup / tab) và service worker (gợi ý thanh địa chỉ) dùng **cùng một hàm**.

## Sửa

### A. Mới: `src/utils/defaultLang.ts` — module thuần, **không import**

```ts
/** Y4: ngôn ngữ giao diện mặc định theo trình duyệt — không gọi mạng, không cần quyền. */
export type UiLang = 'en' | 'vi'

/** 'vi', 'vi-VN', 'vi_VN'… (không khớp 'vie…', 'video'…). */
function isVietnamese(tag: unknown): boolean {
  return typeof tag === 'string' && /^vi(?:[-_]|$)/i.test(tag.trim())
}

/** Thuần: ngôn ngữ giao diện của Chrome hoặc bất kỳ ngôn ngữ ưu tiên nào là tiếng Việt → 'vi'; còn lại 'en'. */
export function pickDefaultLang(uiLanguage: unknown, languages: unknown): UiLang {
  if (isVietnamese(uiLanguage)) return 'vi'
  return Array.isArray(languages) && languages.some(isVietnamese) ? 'vi' : 'en'
}

/** Đọc từ trình duyệt (trang lẫn service worker); API nào thiếu / ném lỗi thì bỏ qua. */
export function detectDefaultLang(): UiLang {
  let ui: unknown
  let list: unknown
  try {
    ui = chrome.i18n.getUILanguage()
  } catch {
    ui = undefined
  }
  try {
    list = navigator.languages
  } catch {
    list = undefined
  }
  return pickDefaultLang(ui, list)
}

/** Giá trị trong kho (`ui_lang`) hợp lệ thì dùng; không thì mặc định theo trình duyệt. */
export function resolveUiLang(stored: unknown): UiLang {
  return stored === 'vi' || stored === 'en' ? stored : detectDefaultLang()
}
```

### B. `src/stores/uiLang.ts`

- `import { detectDefaultLang, resolveUiLang } from '@/utils/defaultLang'`
- `const lang = ref<LangCode>(detectDefaultLang())` (lần vẽ đầu đã đúng ngôn ngữ, không nháy từ tiếng Anh sang).
- `loadLang()`: `lang.value = resolveUiLang(r[UI_LANG_KEY])` (thay cho `if (v === 'vi' || v === 'en') lang.value = v`); nhánh
  `catch` giữ nguyên. **Không** `chrome.storage.local.set` trong `loadLang`.
- `setLang` không đổi.

### C. `src/background.ts`

`lang: resolveUiLang(r[UI_LANG_KEY]),` thay cho `lang: r[UI_LANG_KEY] === 'vi' ? 'vi' : 'en',`; import `resolveUiLang` từ
`@/utils/defaultLang`.

### D. Tài liệu (2.5.0 chưa nộp — thêm vào đúng các chỗ R11 đã viết)

1. `docs/chrome-store-detailed-description.txt`, khối `WHAT'S NEW IN 2.5.0`: thêm **dòng thứ hai** (ngay sau dòng `New: Optional
   password encryption…`):

   ```text
   New: BBQOne opens in Vietnamese when your browser language is Vietnamese — you can switch language at any time
   ```

2. `docs/chrome-store-detailed-description.vi.txt`, khối `CÓ GÌ MỚI TRONG 2.5.0`: thêm dòng thứ hai:
   `Mới: BBQOne tự mở bằng tiếng Việt khi trình duyệt của bạn dùng tiếng Việt — đổi ngôn ngữ bất cứ lúc nào`
3. `README.md` › "What changed in 2.5.0": thêm một gạch đầu dòng **Default language** (theo ngôn ngữ trình duyệt, không gọi
   mạng, lựa chọn trong Settings được giữ; dẫn `specs/Y4-default-language.spec.md`).
4. `docs/DEPLOY-2.5.0.md`: bảng mục 1 thêm một dòng "Ngôn ngữ mặc định"; mục 3 thêm một bước kiểm tay: Chrome đang để tiếng
   Việt (hoặc có tiếng Việt trong `chrome://settings/languages`) + hồ sơ chưa từng chọn ngôn ngữ → BBQOne hiện tiếng Việt; đổi
   sang English trong Cài đặt → mở lại vẫn English.

## Test cũ đổi có chủ đích (Writer đã sửa sẵn trong commit `docs(Y4)`)

| Test | Trước | Nay |
|---|---|---|
| `R11.3` | đúng 5 dòng trong `WHAT'S NEW IN 2.5.0` | đúng **6** dòng (thêm dòng ngôn ngữ ở vị trí thứ hai) |
| `R8.3` | đọc 2.400 ký tự đầu của khối WHAT'S NEW | đọc cả khối (Opus 5.6 phát hiện khi implement: dòng mới đẩy dòng cũ ra ngoài cửa sổ 7 ký tự) |
| `R11.4` | 5 dòng `Mới / Sửa / An toàn hơn / Sửa / Bảo mật` | 6 dòng `Mới / Mới / Sửa / An toàn hơn / Sửa / Bảo mật` |

## KHÔNG được đổi

Không thêm lời gọi mạng nào (`fetch`, dịch vụ dò IP…), không thêm quyền / host / khóa manifest, không đổi CSP; khóa kho
`ui_lang` và ý nghĩa của nó; `setLang`; hai file i18n; `public/_locales`; số phiên bản (vẫn 2.5.0); các file `specs/`.

## Test

| Ca | Kiểm |
|---|---|
| Y4.1 | `pickDefaultLang`: `'vi'`, `'vi-VN'`, `'VI_vn'` → vi; `('en-US', ['en-US', 'vi'])` → vi; `('en-US', ['en-US', 'en'])`, `('fr', ['fr'])`, `(undefined, undefined)`, `('video', ['vie', 'vietnamese'])`, `('en', 'vi')` (không phải mảng) → en |
| Y4.2 | `detectDefaultLang`: đọc `chrome.i18n.getUILanguage()` + `navigator.languages`; `getUILanguage` ném lỗi / không có `chrome.i18n` → vẫn chạy, dựa vào `navigator.languages`; cả hai thiếu → en |
| Y4.3 | `resolveUiLang`: `'vi'` / `'en'` trong kho thắng trình duyệt; `undefined` / `'fr'` / `42` → theo trình duyệt |
| Y4.4 | `defaultLang.ts` thuần: không import, không `fetch` / `XMLHttpRequest` / `chrome.storage` / `console` |
| Y4.5 | Store `uiLang` **thật** (pinia + vue thật): trình duyệt tiếng Việt + kho trống → `lang` = vi ngay khi tạo và sau `loadLang`, **kho không bị ghi**; kho `'en'` + trình duyệt Việt → en; kho `'vi'` + trình duyệt Anh → vi; kho rác → theo trình duyệt; `setLang('en')` ghi kho và các lần sau giữ en; `t()` ra đúng chuỗi của ngôn ngữ đó |
| Y4.6 | `background.ts` dùng `resolveUiLang(r[UI_LANG_KEY])`, không còn `=== 'vi' ? 'vi' : 'en'` |
| Y4.7 | Tài liệu: README có gạch "Default language"; DEPLOY-2.5.0 nhắc kiểm ngôn ngữ mặc định (dòng mới của mô tả Store do `R11.3` / `R11.4` kiểm) |

## Nghiệm thu

Test GREEN · mọi harness PASS · `vue-tsc` sạch · build OK, `dist/manifest.json` vẫn 2.5.0 với quyền / host y nguyên ·
`npm audit` 0. Writer kiểm trên Chromium với `--lang=vi` và `--lang=en-US`: hồ sơ mới → màn chào + thanh dọc đúng ngôn ngữ;
chọn ngôn ngữ trong Cài đặt → mở lại giữ nguyên; gợi ý thanh địa chỉ cùng ngôn ngữ; 0 request ra ngoài.
