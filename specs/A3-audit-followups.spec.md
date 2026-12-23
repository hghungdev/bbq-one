# A3 — Chỉnh sau audit A2 / X1 / X2 (5 điểm nhỏ)

> **Failing test:** `specs/A3-audit-followups.test.mjs`. Writer audit `93c5505` trên Chromium (2026-12-23): A2 khớp 5 vector
> + tham chiếu độc lập, X1 / X2 / X3 đạt 21 / 21 mục. Năm điểm dưới đây là thứ audit + báo cáo của Opus chỉ ra.

## 1. `U33.1` mâu thuẫn `X2.6d` — đổi assertion có chủ đích (Writer đã sửa trong commit docs)

`U33.1` đếm đúng **một** `bm.backup(` trong template `BookmarkTab.vue`; `X2.6d` buộc ô trống gọi **đúng handler đó** → hai
lần. Ý của U33 (không còn nút chữ trên thanh công cụ) vẫn giữ: `U33.1` nay đếm một lần **ngoài** thẻ `<EmptyState … />`.
Không cần sửa code.

## 2. Màn chào chỉ hiện **một lần**, kể cả khi popup bị đóng bằng cách bấm ra ngoài

Hiện tại (`pages/App.vue`):

```ts
    ) {
      showWelcome.value = true
      return
    }
    await chrome.storage.local.set({ [BBQ_WELCOME_SEEN_KEY]: true })
```

Cờ "đã xem" chỉ ghi khi bấm ✕ / Esc / "Bắt đầu". Popup của extension thường bị đóng bằng cách **bấm ra ngoài** → cờ không
ghi → lần nào mở cũng lại thấy màn chào. Sửa: bỏ `return` — quyết định xong (hiện hay không) là ghi cờ ngay:

```ts
    ) {
      showWelcome.value = true
    }
    // A3: ghi ngay khi đã quyết — popup đóng bằng cách bấm ra ngoài không làm màn chào hiện lại mãi.
    await chrome.storage.local.set({ [BBQ_WELCOME_SEEN_KEY]: true })
```

`onWelcomeClose` giữ nguyên. Mở qua thanh địa chỉ / `?restore=` vẫn không gọi `maybeShowWelcome` (lần mở thường sau đó
mới hiện).

## 3. Màn chào ghi **phím tắt đang gán thật**

`ui/WelcomeCard.vue` luôn in `DEFAULT_GLOBAL_SHORTCUT`, kể cả khi máy đó Chrome không gán được (extension khác giữ phím).
Sửa: `onMounted` đọc `chrome.commands?.getAll()` → lệnh `GLOBAL_COMMAND` (như `ShortcutsSettingsSection.vue`):

- có phím → dòng mẹo dùng đúng chuỗi đó (`welcome.tip.shortcut`, `{shortcut}`);
- `shortcut === ''` → dòng mẹo đổi thành `welcome.tip.shortcutUnset` — en "Set a shortcut to open BBQOne from anywhere in
  Settings › Keyboard shortcuts." · vi "Đặt phím tắt mở BBQOne từ bất kỳ đâu trong Cài đặt › Phím tắt.";
- chưa đọc xong / API lỗi → `DEFAULT_GLOBAL_SHORTCUT` (không ném lỗi, không `console`).

## 4. Ô nhập của Mã hóa / Giải mã không nhận chuỗi khổng lồ

Giới hạn 200.000 ký tự chỉ kiểm khi bấm nút; dán chuỗi vài MB liền nhau vẫn làm ô chữ treo. Thêm
`:maxlength="TEXT_CRYPTO_MAX_PAYLOAD_CHARS"` cho `<textarea id="aes-input">` (`tools/AesTool.vue`). 200.001 ký tự vẫn dán
được → lỗi `tooLong` như cũ.

## 5. Dòng tóm tắt dưới mật khẩu ghi rõ **tên trang đã dùng**

`m.facebook.com` và `facebook.com` cho hai mật khẩu khác nhau (đúng thiết kế), mà dòng "Sẽ dùng: …" ẩn khi chữ gõ đã
chuẩn. Thêm tên trang đã chuẩn hóa vào đầu dòng tóm tắt (`tools/SitePasswordPanel.vue`, `sitepw.summary`):

- en `{site} · {length} characters · {sets} · change no. {counter}`
- vi `{site} · {length} ký tự · {sets} · lần {counter}`

`site` = `normalizeSite(form.site)`.

## KHÔNG được đổi

`utils/sitePassword.ts`, `utils/textCrypto.ts` (không đụng thuật toán); manifest; `specs/` (trừ mock import nếu cần).

## Test

| Ca | Kiểm |
|---|---|
| A3.1 | `App.vue` › `maybeShowWelcome`: sau lời gọi `shouldShowWelcome(` không còn `return`; vẫn ghi cờ |
| A3.2 | `WelcomeCard.vue`: `chrome.commands?.getAll`, `GLOBAL_COMMAND`, nhánh `welcome.tip.shortcutUnset`, vẫn có `DEFAULT_GLOBAL_SHORTCUT`, không `console` |
| A3.3 | i18n: `welcome.tip.shortcutUnset` ở en + vi |
| A3.4 | `AesTool.vue`: `<textarea id="aes-input" … :maxlength="TEXT_CRYPTO_MAX_PAYLOAD_CHARS"` |
| A3.5 | `sitepw.summary` có `{site}` đứng đầu (en + vi); panel truyền `site: normalizeSite(form.site)` |

## Nghiệm thu

Test GREEN · **mọi** harness PASS (kể cả U33) · `vue-tsc` sạch · build OK. **Chromium (Writer):** hồ sơ mới → màn chào →
không bấm gì, mở trang mới → không hiện lại, cờ đã ghi; dòng tóm tắt bắt đầu bằng `facebook.com ·`.
