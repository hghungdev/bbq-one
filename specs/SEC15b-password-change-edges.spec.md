# SEC15b — Đổi mật khẩu: các ca biên sau audit (mất phản hồi máy chủ, nhận phiên thử lại, 2FA vừa bật ở máy khác, thông báo theo ngôn ngữ, dòng "đã đổi" không hiện)

> **Failing test:** `specs/SEC15b-password-change-edges.test.mjs`. Làm ngay sau SEC15 (`5918a65`). Nguồn: Writer audit E2E trên
> Chromium với GoTrue giả (2026-12-23) + 5 điểm Opus 5.6 nêu khi implement SEC15. Không migration, không quyền mới.

## Các vấn đề

| # | Vấn đề | Bằng chứng |
|---|---|---|
| 1 | **Đổi mật khẩu thành công nhưng dòng "đã đổi" không bao giờ hiện** (có từ bản đầu tiên, không do SEC15) | `SettingsModal.vue`: thành công → xóa trắng 3 ô → `watch([acctPwCurrent, acctPwNew, acctPwConfirm], () => { acctPwOk.value = false })` chạy ngay sau đó và tắt luôn `acctPwOk`. E2E: máy chủ đã đổi, giao diện không báo gì |
| 2 | **Mất phản hồi của `updateUser`** (mạng rớt sau khi máy chủ đã đổi): mã hiện coi là thất bại, **đăng xuất client tạm — phiên duy nhất còn sống** (phiên chính đã bị thu hồi), người dùng tưởng mật khẩu chưa đổi | `auth.service.ts` `changePassword`: mọi lỗi trong khối `try` đều `probe.auth.signOut({ scope: 'local' })` |
| 3 | `setSession` gọi mạng (`getUser`) — hỏng một lần là báo "đăng nhập lại" dù thử lại sẽ được | chỉ gọi một lần |
| 4 | 2FA vừa bật ở máy khác, máy này chưa biết (`mfaEnabled` = false) → không có ô mã → client tạm gửi mã rỗng → hiện lỗi thô của máy chủ | store chỉ kiểm mã khi `mfaEnabled` |
| 5 | Thông báo lỗi của service là tiếng Việt cứng — giao diện tiếng Anh cũng hiện tiếng Việt | `'Mật khẩu hiện tại không đúng.'`, `PASSWORD_CHANGED_RELOGIN` |
| 6 | `DESIGN.md` (bảng header, dòng ~145) còn ghi "tooltip shows UTC offset from settings" — mục UTC offset đã gỡ từ U8 | Opus nêu khi làm Y1 |

## Sửa

### A. `src/services/auth.service.ts`

1. Thêm lớp lỗi có mã (đặt cạnh `PASSWORD_CHANGED_RELOGIN`; **giữ nguyên** hằng số đó và chuỗi `'Mật khẩu hiện tại không đúng.'` làm
   `message` — harness SEC15 / S2 đang so chuỗi):

   ```ts
   /** SEC15b: lỗi đổi mật khẩu có mã — store dịch sang ngôn ngữ giao diện theo `code`. */
   export type PasswordChangeErrorCode = 'wrongCurrent' | 'mfaRequired' | 'relogin' | 'uncertain'
   export class PasswordChangeError extends Error {
     readonly code: PasswordChangeErrorCode
     constructor(code: PasswordChangeErrorCode, message: string) {
       super(message)
       this.name = 'PasswordChangeError'
       this.code = code
     }
   }
   /** SEC15b: không biết máy chủ đã đổi hay chưa (mất phản hồi). */
   export const PASSWORD_CHANGE_UNCERTAIN =
     'Không chắc mật khẩu đã đổi hay chưa (lỗi mạng). Hãy thử đăng nhập bằng mật khẩu mới; không được thì dùng mật khẩu cũ.'
   const ADOPT_ATTEMPTS = 3
   const ADOPT_RETRY_MS = 400
   ```

2. `changePassword` — bốn thay đổi, thứ tự các lệnh gọi khác giữ nguyên:

   - Sai mật khẩu hiện tại → `throw new PasswordChangeError('wrongCurrent', 'Mật khẩu hiện tại không đúng.')`.
   - Client tạm cần aal2 mà `(params.mfaCode ?? '').trim()` rỗng → **không** gọi `listFactors` / `challengeAndVerify`;
     `throw new PasswordChangeError('mfaRequired', 'Cần mã xác thực 2 bước.')` (khối `catch` sẵn có sẽ bỏ phiên tạm).
   - `updateUser` lỗi:
     - **không chắc** — `typeof upErr.status !== 'number' || upErr.status === 0 || upErr.status >= 500` (lỗi mạng / cổng / không
       đọc được phản hồi): máy chủ có thể **đã** đổi và thu hồi phiên chính → **không** đăng xuất client tạm; lấy phiên của nó
       (`probe.auth.getSession()`) và đưa vào client chính bằng đúng hàm nhận phiên có thử lại (mục dưới), bỏ qua lỗi của bước
       này; rồi `throw new PasswordChangeError('uncertain', PASSWORD_CHANGE_UNCERTAIN)`. (Mật khẩu chưa đổi thì phiên tạm vẫn là
       một phiên hợp lệ — nhận nó không hại gì.)
     - **chắc chắn bị từ chối** — có `status` 4xx: như hiện tại (ném `Error` với thông báo của máy chủ, bỏ phiên tạm).
   - Nhận phiên vào client chính: tách hàm nội bộ

     ```ts
     /** SEC15b: `setSession` gọi mạng — thử lại vài lần trước khi bảo người dùng đăng nhập lại. */
     async function adoptSession(fresh: { access_token: string; refresh_token: string }): Promise<boolean> {
       for (let i = 0; i < ADOPT_ATTEMPTS; i++) {
         if (i > 0) await new Promise((r) => setTimeout(r, ADOPT_RETRY_MS))
         const { error } = await supabase.auth.setSession(fresh)
         if (!error) return true
       }
       return false
     }
     ```

     Thành công bình thường: `if (!(await adoptSession(fresh))) throw new PasswordChangeError('relogin', PASSWORD_CHANGED_RELOGIN)`.
     `probe.auth.getSession()` không có phiên sau khi đã đổi → cũng `PasswordChangeError('relogin', …)`.

   Lưu ý cấu trúc: ca "không chắc" **không được** rơi vào nhánh `catch` đăng xuất client tạm — đánh dấu bằng một biến
   (`let keepProbe = false`) hoặc ném từ ngoài khối `try`.

### B. `src/stores/auth.ts` `changeAccountPassword` — dịch lỗi + làm mới trạng thái

```ts
    try {
      await authService.changePassword({ email, currentPassword, newPassword, mfaCode })
    } catch (e) {
      if (!(e instanceof PasswordChangeError)) throw e
      const { t } = useLangStore()
      if (e.code === 'mfaRequired') {
        // 2FA vừa bật ở máy khác → nạp lại để ô mã hiện ra.
        await refreshMfa()
        throw new Error(t('mfa.err.codeRequired'))
      }
      if (e.code !== 'wrongCurrent') {
        // 'relogin' / 'uncertain': phiên trong kho có thể đã đổi.
        const { data } = await supabase.auth.getSession()
        await applySession(data.session)
      }
      throw new Error(t(PASSWORD_ERROR_KEYS[e.code]))
    }
```

với (đầu file) `const PASSWORD_ERROR_KEYS = { wrongCurrent: 'settings.pwErrWrongCurrent', relogin: 'settings.pwErrRelogin',
uncertain: 'settings.pwErrUncertain' } as const`. Import `PasswordChangeError` từ `@/services/auth.service`. Phần kiểm "bật 2FA
mà thiếu mã" ở đầu hàm và hai dòng `getSession` + `applySession` sau khi thành công giữ nguyên.

### C. i18n (en + vi) — 3 khóa mới, đặt cạnh `settings.pwErrFailed`

| Khóa | en | vi |
|---|---|---|
| `settings.pwErrWrongCurrent` | `Current password is incorrect.` | `Mật khẩu hiện tại không đúng.` |
| `settings.pwErrRelogin` | `Password changed. Please sign in again with the new password.` | `Đã đổi mật khẩu. Hãy đăng nhập lại bằng mật khẩu mới.` |
| `settings.pwErrUncertain` | `Could not confirm the change (network error). Try signing in with the new password; if that fails, use the old one.` | `Không chắc mật khẩu đã đổi hay chưa (lỗi mạng). Hãy thử đăng nhập bằng mật khẩu mới; không được thì dùng mật khẩu cũ.` |

### D. `src/components/layout/SettingsModal.vue` — dòng "đã đổi" phải hiện

```ts
// SEC15b: đổi xong các ô được xóa trắng — chỉ ẩn dòng "đã đổi" khi người dùng gõ lại.
watch([acctPwCurrent, acctPwNew, acctPwConfirm], ([cur, next, again]) => {
  if (cur || next || again) acctPwOk.value = false
})
```

### E. `DESIGN.md`

Dòng bảng header của đồng hồ (~145): bỏ "tooltip shows UTC offset from settings" — viết lại theo hành vi **thật** của nút đồng
hồ trong `src/pages/App.vue` (đọc mã rồi mô tả một câu). Sau khi sửa file không còn chuỗi `UTC offset`.

## Test cũ đổi có chủ đích (Writer đã sửa sẵn trong commit `docs(SEC15b)`)

| Test | Trước | Nay |
|---|---|---|
| Máy chủ giả trong `specs/SEC15-change-password-detached.test.mjs` | lỗi từ chối mật khẩu mới không có `status` | có `status: 422` như auth-js thật (lỗi máy chủ luôn mang mã HTTP) — SEC15.6 giữ nguyên kỳ vọng |
| `SEC15.8` (cùng file) | `supabase.auth.setSession(` nằm ngay trong `changePassword` | chấp nhận gọi qua `adoptSession(`; `setSession` vẫn phải ở trong `auth.service.ts` |

## KHÔNG được đổi

`createDetachedAuthClient`; thứ tự `probe.signIn → (probe.verify) → probe.updateUser → main.setSession` của ca thành công; hằng số
`PASSWORD_CHANGED_RELOGIN` và chuỗi `'Mật khẩu hiện tại không đúng.'`; `login` / `logout`; `mfa.service.ts`; các file `specs/`.

## Test

| Ca | Kiểm |
|---|---|
| SEC15b.1 | Sai mật khẩu hiện tại → `PasswordChangeError` mã `wrongCurrent`, `message` vẫn `'Mật khẩu hiện tại không đúng.'` |
| SEC15b.2 | Cần aal2 mà mã rỗng / toàn khoảng trắng → mã `mfaRequired`; **không** `probe.verify`, không `probe.updateUser`; `probe.signOut(local)`; client chính 0 lệnh gọi |
| SEC15b.3 | `updateUser` mất phản hồi (`status: 0`) **sau khi máy chủ đã đổi** → mã `uncertain`; client tạm **không** `signOut`; client chính nhận phiên của client tạm (phiên còn hiệu lực); mật khẩu máy chủ = mới |
| SEC15b.4 | `updateUser` lỗi 503 khi máy chủ **chưa** đổi → mã `uncertain`; client tạm không `signOut`; client chính có phiên hợp lệ; mật khẩu máy chủ = cũ |
| SEC15b.5 | `updateUser` lỗi không có `status` (không đọc được phản hồi) → cũng `uncertain` |
| SEC15b.6 | `updateUser` bị từ chối 422 → **không** phải `PasswordChangeError`; thông báo nguyên văn; `probe.signOut(local)`; client chính 0 lệnh gọi |
| SEC15b.7 | `setSession` hỏng 2 lần rồi được → thành công, đúng 3 lần gọi |
| SEC15b.8 | `setSession` hỏng mãi → mã `relogin`, `message` = `PASSWORD_CHANGED_RELOGIN`, đúng 3 lần gọi, client tạm không `signOut` |
| SEC15b.9 | Store (đọc mã): bắt `PasswordChangeError`; `mfaRequired` → `refreshMfa()` rồi `mfa.err.codeRequired`; `relogin` / `uncertain` → nạp lại phiên; dịch bằng 3 khóa i18n |
| SEC15b.10 | i18n: 3 khóa có ở en + vi, không trống |
| SEC15b.11 | `SettingsModal.vue`: watcher chỉ tắt `acctPwOk` khi có ô khác rỗng |
| SEC15b.12 | `DESIGN.md` không còn `UTC offset` |

## Nghiệm thu

Test GREEN · mọi harness PASS (SEC15, S2 vẫn xanh) · `vue-tsc` sạch · build OK · `npm audit` 0. Writer chạy lại E2E Chromium:
đổi đúng → **thấy** dòng "Password updated successfully"; thêm ca cắt mạng đúng lúc `PUT /user` và lúc `GET /user` của
`setSession`.
