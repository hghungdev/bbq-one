# X3 — Listing tiếng Việt trên Chrome Web Store (`_locales` en + vi)

> **Failing test:** `specs/X3-store-vietnamese.test.mjs`. **Sir (2026-12-23):** chọn "Listing tiếng Việt trên Store".
> Làm **sau X1** (cùng đụng `public/manifest.json`; khóa `commands` của X1 giữ nguyên).

## Hiện trạng

Trang Store ghi **Languages: English** dù giao diện có tiếng Việt: `public/manifest.json` không có `default_locale`,
không có thư mục `_locales` → Store chỉ cho nhập một bản mô tả (tiếng Anh), người dùng Chrome tiếng Việt thấy tên + mô
tả ngắn bằng tiếng Anh ở Store và ở `chrome://extensions`.

```json
  "name": "BBQOne",
  "version": "2.3.2",
  "description": "Local-first notes, bookmarks, and calendar. Optional cloud sync. Privacy-respecting, offline-capable.",
```

## Sửa

1. **`public/_locales/en/messages.json`** và **`public/_locales/vi/messages.json`** (mới; UTF-8 **không BOM**, LF) — cùng
   bộ khóa:

   | Khóa | en | vi |
   |---|---|---|
   | `extDescription` | `Local-first notes, bookmarks, calendar, a site-password generator and AES encryption. Optional cloud sync. Private, works offline.` | `Ghi chú, bookmark, lịch, tạo mật khẩu cho trang web và mã hóa AES ngay trên máy. Đồng bộ tùy chọn. Riêng tư, dùng được khi mất mạng.` |

   Mỗi khóa dạng `{ "message": "…", "description": "…" }` (`description` = ghi chú cho người dịch, tiếng Anh). Mô tả ngắn
   ≤ **132 ký tự** (giới hạn của Store).
2. **`public/manifest.json`**: thêm `"default_locale": "en"` (ngay sau `"name"`); `"description": "__MSG_extDescription__"`.
   **`"name"` giữ chữ `"BBQOne"`** (tên riêng, không
   dịch). Quyền / host / CSP không đổi.
3. Thư mục đặt trong `public/` để Vite chép nguyên sang `dist/_locales/` (đã thử trên bản sao: build OK, `dist/` có đủ
   hai file, `dist/manifest.json` giữ `default_locale`).

Không đụng `src/i18n/*` (chữ trong app do `uiLang` store lo, độc lập với ngôn ngữ Chrome). Mô tả chi tiết tiếng Việt để
Sir dán vào Store thuộc **R10** (viết cùng lúc với bản tiếng Anh 2.4.0).

## FLAG liên đới

- Harness nào so `manifest.description` với chuỗi tiếng Anh cũ (nếu có) → báo Writer, **không** tự sửa assertion.
- Sau khi upload bản có `_locales`, trang Developer Dashboard hiện thêm ô chọn ngôn ngữ **Vietnamese** cho mô tả chi
  tiết + ảnh; chưa dán thì Store dùng bản tiếng Anh (không lỗi).

## Test

| Ca | Kiểm |
|---|---|
| X3.1 | manifest: `default_locale` = `en`, `description` = `__MSG_extDescription__`, `name` = `BBQOne`; `commands` của X1 còn nguyên |
| X3.2 | Hai file `messages.json` đọc được, **cùng bộ khóa**, mỗi khóa có `message` không rỗng; không BOM, không CRLF |
| X3.3 | `extDescription`: en / vi đúng chuỗi trong bảng, ≤ 132 ký tự; mọi `__MSG_x__` trong manifest có khóa `x` ở cả hai file |
| X3.4 | Quyền / host / CSP y như 2.3.2 |

## Nghiệm thu

Test GREEN · mọi harness khác PASS · build OK: `dist/_locales/en/messages.json` + `dist/_locales/vi/messages.json` có,
`dist/manifest.json` có `default_locale`. **Chromium (Writer):** nạp `dist/` không báo lỗi manifest;
`chrome.i18n.getMessage('extDescription')` trả chuỗi; chạy Chromium với `--lang=vi` → `chrome.runtime.getManifest().description`
là chuỗi tiếng Việt.
