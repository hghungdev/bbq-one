# SEC16a — Bật 2FA: bắt xác nhận "đã lưu chuỗi bí mật" trước khi xác minh (bước đệm cho SEC-16)

> **Failing test:** `specs/SEC16a-mfa-secret-saved.test.mjs`. Nguồn: `specs/SEC-REDTEAM-2026-10-30.md` › SEC-16 (2FA chưa có mã
> khôi phục). Thuộc `specs/ROADMAP-Y.md` (2.5.0). Không migration, không quyền mới.

## Vì sao làm mục nhỏ này trước

Mã khôi phục thật (SEC16) cần API `auth.mfa.recoveryCodes.*` của Supabase — trong supabase-js 2.118 còn đánh dấu
`@experimental` và chưa rõ project hosted có bật được không (chờ Sir xem dashboard). Trong lúc đó, đường khôi phục **duy nhất**
khi mất điện thoại là **chuỗi bí mật** hiện ở bước bật — nhưng hiện người dùng có thể quét QR, gõ mã và bấm Verify mà chưa hề
lưu chuỗi đó → mất điện thoại là chỉ còn nhờ admin gỡ factor.

## Sửa — `src/components/account/MfaSettingsSection.vue`

1. Thêm `const savedSecret = ref(false)`.
2. Trong khối bật (`<template v-if="enroll">`), **ngay trước** nhãn ô mã (`<label … for="mfa-enroll-code">`):

   ```html
   <label class="mfa-set__check">
     <input id="mfa-enroll-saved" v-model="savedSecret" type="checkbox" :disabled="busy" />
     {{ t('mfa.savedSecret') }}
   </label>
   ```

3. Nút Verify: `:disabled="busy || !savedSecret"`. `onConfirm()` thêm chốt đầu hàm: `if (!savedSecret.value) return Promise.resolve()`
   (Enter / gọi thẳng cũng không qua được).
4. `watch(enroll, …)` sẵn có (Y1) thêm `savedSecret.value = false` — lượt bật mới / hủy / xong đều phải tick lại.
5. CSS `.mfa-set__check`: một hàng, ô tick + chữ, cỡ chữ như `.mfa-set__hint`, dùng token sẵn có (theo mẫu `.backup-enc__check`
   của `BackupEncryptPanel.vue`).
6. i18n (en + vi), đặt cạnh `mfa.secretLabel`:

   | Khóa | en | vi |
   |---|---|---|
   | `mfa.savedSecret` | `I have saved the secret somewhere safe — it is the only way back in if I lose my phone` | `Tôi đã lưu chuỗi bí mật ở nơi an toàn — mất điện thoại thì đây là cách duy nhất để vào lại` |

## KHÔNG được đổi

`mfa.service.ts`, `stores/auth.ts`; luồng tắt 2FA; việc chép chuỗi bí mật qua `copySecretToClipboard` (SEC20c); `watch(enroll)`
vẫn xóa dấu "đã chép" (Y1); các file `specs/`.

## Test

| Ca | Kiểm |
|---|---|
| SEC16a.1 | Có `savedSecret` (`ref(false)`); ô tick `#mfa-enroll-saved` `v-model="savedSecret"` nằm trong khối bật, **trước** ô `#mfa-enroll-code`, dùng khóa `mfa.savedSecret` |
| SEC16a.2 | Nút Verify khóa khi chưa tick (`:disabled` có `!savedSecret`); `onConfirm` chốt `!savedSecret.value` trước khi gọi `auth.confirmTotpEnroll` |
| SEC16a.3 | `watch(enroll, …)` đặt lại `savedSecret.value = false` (và vẫn xóa dấu "đã chép") |
| SEC16a.4 | i18n `mfa.savedSecret` có ở en + vi, không trống |

## Nghiệm thu

Test GREEN · mọi harness PASS (S2, SEC20c, Y1 vẫn xanh) · `vue-tsc` sạch · build OK. Writer kiểm trên Chromium với GoTrue giả:
chưa tick → Verify mờ, bấm Enter không gửi gì; tick → bật được; Hủy rồi Bật lại → ô tick trống lại.
