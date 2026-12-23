# SEC15 — Đổi mật khẩu tài khoản không làm tụt phiên đang dùng (dựng trên client tạm, thành công mới thay phiên)

> **Failing test:** `specs/SEC15-change-password-detached.test.mjs`. Nguồn: `specs/SEC-REDTEAM-2026-10-30.md` › SEC-15
> (Thấp). Thuộc `specs/ROADMAP-Y.md` (2.5.0), làm sau Y1. Không migration, không quyền mới, **không cần đổi gì ở dashboard
> Supabase**.

## Hiện trạng

`src/services/auth.service.ts` `changePassword` (dòng 55–82):

```ts
    const { error: signErr } = await supabase.auth.signInWithPassword({
      email: params.email,
      password: params.currentPassword,
    })
    …
    if (await mfaService.isPending()) {
      await mfaService.verify(params.mfaCode ?? '')
    }
    const { error: upErr } = await supabase.auth.updateUser({
      password: params.newPassword,
    })
```

Kiểm mật khẩu cũ bằng cách **đăng nhập lại trên client chính** → phiên đang dùng (aal2) bị thay bằng phiên mới **aal1** ngay
từ bước đầu. Tài khoản bật 2FA mà gõ sai mã 6 số (hoặc mạng rớt giữa chừng, hoặc mật khẩu mới bị máy chủ từ chối) → phiên
kẹt ở aal1 → app coi như chưa đăng nhập, bật hộp nhập mã, đồng bộ dừng.

## Vì sao không chỉ dùng `updateUser({ password, current_password })`

Writer đã đọc mã máy chủ (`supabase/auth` › `internal/api/user.go`, `internal/models/user.go`, 2026-12-23):

- `current_password` **chỉ được kiểm** khi dashboard bật "Require current password when updating"; đang tắt thì máy chủ **bỏ
  qua** tham số → không thể dựa vào nó để kiểm mật khẩu cũ. Bật công tắc đó lại làm bản ≤ 2.4.0 (không gửi
  `current_password`) không đổi được mật khẩu.
- Nếu dashboard bật "Secure password change", máy chủ đòi phiên **mới tạo trong 24 giờ** — phiên chính thường cũ hơn.
- Đổi mật khẩu xong máy chủ **thu hồi mọi phiên khác**, chỉ giữ phiên đã gửi yêu cầu (`LogoutAllExceptMe`).

→ Thiết kế chạy đúng với **mọi** cấu hình: làm toàn bộ trên một client **tạm, không lưu phiên**; chỉ khi máy chủ đã đổi mật
khẩu xong mới đưa phiên (mới, aal2) của client tạm vào client chính. Bất kỳ bước nào hỏng → bỏ client tạm, phiên chính
**không hề bị đụng**.

## Sửa

### A. `src/services/supabase.ts` — thêm **sau** `export const supabase = createClient(…)` (giữ nguyên khối đó từng chữ)

```ts
/**
 * SEC15: client TẠM cho việc cần đăng nhập lại mà không được đụng phiên đang dùng (đổi mật khẩu).
 * Không lưu phiên (chỉ RAM), không tự làm mới token, khóa kho riêng → client chính / service worker không thấy nó.
 */
export function createDetachedAuthClient() {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      persistSession: false,
      autoRefreshToken: false,
      storageKey: 'bbqone-detached-auth',
    },
  })
}
```

Không truyền `storage`, không truyền `lock` (N6.1).

### B. `src/services/auth.service.ts` — viết lại `changePassword` (chữ ký giữ nguyên)

```ts
  /**
   * SEC15: đổi mật khẩu trên một client TẠM — đăng nhập lại bằng mật khẩu hiện tại (kiểm mật khẩu cũ + phiên mới < 24 giờ),
   * nhập mã 2FA nếu tài khoản bật, đổi mật khẩu (máy chủ thu hồi mọi phiên khác), rồi mới đưa phiên của client tạm vào
   * client chính. Hỏng ở bước nào thì bỏ client tạm — phiên đang dùng không bị đụng.
   */
  async changePassword(params: {
    email: string
    currentPassword: string
    newPassword: string
    mfaCode?: string
  }): Promise<void> {
    const probe = createDetachedAuthClient()
    const { error: signErr } = await probe.auth.signInWithPassword({
      email: params.email,
      password: params.currentPassword,
    })
    if (signErr) {
      const msg = signErr.message ?? ''
      if (/invalid login|invalid credentials|invalid email or password/i.test(msg)) {
        throw new Error('Mật khẩu hiện tại không đúng.')
      }
      throw new Error(signErr.message || 'Không xác minh được mật khẩu hiện tại.')
    }
    let fresh: { access_token: string; refresh_token: string }
    try {
      const { data: aal } = await probe.auth.mfa.getAuthenticatorAssuranceLevel()
      if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
        const { data: factors, error: listErr } = await probe.auth.mfa.listFactors()
        const factorId = factors?.totp[0]?.id
        if (listErr || !factorId) throw new Error(listErr?.message || 'No verified authenticator')
        const { error: mfaErr } = await probe.auth.mfa.challengeAndVerify({ factorId, code: (params.mfaCode ?? '').trim() })
        if (mfaErr) throw new Error(mfaErr.message || 'Invalid code')
      }
      const { error: upErr } = await probe.auth.updateUser({
        password: params.newPassword,
        current_password: params.currentPassword,
      })
      if (upErr) throw new Error(upErr.message || 'Không cập nhật được mật khẩu mới.')
      const { data } = await probe.auth.getSession()
      if (!data.session) throw new Error(PASSWORD_CHANGED_RELOGIN)
      fresh = { access_token: data.session.access_token, refresh_token: data.session.refresh_token }
    } catch (e) {
      // Bỏ phiên tạm (chỉ phiên này — scope 'local'); lỗi ở đây không được che lỗi gốc.
      await probe.auth.signOut({ scope: 'local' }).catch(() => {})
      throw e
    }
    // Mật khẩu ĐÃ đổi; phiên cũ của client chính đã bị máy chủ thu hồi → nhận phiên mới.
    const { error: adoptErr } = await supabase.auth.setSession(fresh)
    if (adoptErr) throw new Error(PASSWORD_CHANGED_RELOGIN)
    await setLoginDeadline()
  },
```

Hằng số (đầu file, sau các import):

```ts
/** SEC15: mật khẩu đã đổi nhưng không nhận được phiên mới (mạng rớt đúng lúc) — phiên cũ đã bị thu hồi. */
export const PASSWORD_CHANGED_RELOGIN = 'Đã đổi mật khẩu. Hãy đăng nhập lại bằng mật khẩu mới.'
```

Import: `import { createDetachedAuthClient, supabase } from './supabase'`. `mfaService` không còn dùng trong file này → bỏ
import (nếu `vue-tsc` báo thừa).

Ghi chú hành vi:

- Thứ tự gọi bắt buộc: `probe.signInWithPassword` → (`probe.mfa.challengeAndVerify`) → `probe.updateUser` →
  `probe.getSession` → `supabase.auth.setSession`. Client chính **không** được gọi `signInWithPassword` / `updateUser` /
  `signOut` trong hàm này.
- Thành công: **không** `signOut` client tạm (phiên của nó giờ là phiên chính).
- `supabase.auth.setSession` phát sự kiện `SIGNED_IN` như lần đăng nhập lại trước đây → `stores/auth.ts` xử lý y như cũ.

### C. `src/stores/auth.ts` `changeAccountPassword`

Giữ nguyên (thiếu mã khi `mfaEnabled` → báo `mfa.err.codeRequired` **trước** khi gọi service; sau đó `getSession` +
`applySession`). Chỉ sửa chú thích dòng "S2: kiểm mật khẩu cũ = đăng nhập lại → phiên aal1 → phải có mã NGAY…" thành:
`// S2 / SEC15: tài khoản bật 2FA phải có mã — thiếu thì báo trước, không gọi máy chủ.`

### D. Tài liệu

`SECURITY.md`: thêm một đoạn ngắn ở mục 2FA / tài khoản: đổi mật khẩu được dựng trên phiên tạm; sai mật khẩu hiện tại hoặc
sai mã không ảnh hưởng phiên đang dùng; đổi xong mọi phiên khác (máy khác) bị đăng xuất.

## Test cũ đổi có chủ đích (Writer đã sửa sẵn trong commit `docs(SEC15)`)

| Test | Trước | Nay |
|---|---|---|
| `S2.10` (`specs/S2-mfa-totp.test.mjs`) | "có mã → signIn → verify → updateUser" trên client chính | mock `./supabase` có thêm `createDetachedAuthClient` (dùng chung Supabase giả) + `setSession`; thứ tự `signIn → verify → updateUser → setSession` |

## KHÔNG được đổi

Khối `export const supabase = createClient(…)` (N6.1 đang kiểm); `login` / `logout` / `getSession` của `authService`;
`mfa.service.ts`; giao diện `SettingsModal.vue` (ô mã 6 số khi bật 2FA giữ nguyên); migration; manifest; i18n;
`src/utils/sitePassword.ts`, `src/utils/textCrypto.ts`.

## Test (harness nạp `auth.service.ts` THẬT với hai Supabase giả: client chính + client tạm, chung một "máy chủ" giả)

| Ca | Kiểm |
|---|---|
| SEC15.1 | `supabase.ts`: `createDetachedAuthClient` có `persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false`, `storageKey` riêng, không `storage:` / `lock:`; khối client chính không đổi |
| SEC15.2 | Sai mật khẩu hiện tại → lỗi "Mật khẩu hiện tại không đúng."; client chính **0 lệnh gọi**; phiên chính nguyên (cùng token, aal2) |
| SEC15.3 | Không 2FA, đúng mật khẩu → thứ tự `probe.signIn → probe.updateUser → probe.getSession → main.setSession`; `updateUser` nhận `{ password, current_password }`; client chính chỉ gọi `setSession`; client tạm không `signOut`; phiên chính = phiên mới |
| SEC15.4 | Có 2FA, **sai mã** → lỗi; `probe.updateUser` không được gọi; `probe.signOut({ scope: 'local' })` được gọi; client chính 0 lệnh gọi, phiên chính vẫn aal2 token cũ |
| SEC15.5 | Có 2FA, đúng mã → `probe.signIn → probe.verify → probe.updateUser → main.setSession`; phiên chính sau cùng là aal2 |
| SEC15.6 | Máy chủ từ chối mật khẩu mới (`updateUser` lỗi) → lỗi nguyên văn; client tạm `signOut` local; client chính 0 lệnh gọi |
| SEC15.7 | `setSession` lỗi (mạng rớt sau khi đã đổi) → lỗi `PASSWORD_CHANGED_RELOGIN`; client tạm **không** `signOut` |
| SEC15.8 | Mã nguồn: trong `changePassword` không còn `supabase.auth.signInWithPassword` / `supabase.auth.updateUser`; `signOut` của client tạm dùng `scope: 'local'` |
| SEC15.9 | Store (`S2.10` đã đổi): bật 2FA mà thiếu mã → `mfa.err.codeRequired`, **không** lệnh gọi nào tới máy chủ |

## Nghiệm thu

Test GREEN · mọi harness PASS (S2, N6.1 vẫn xanh) · `vue-tsc` sạch · build OK · `npm audit` 0.

## FLAG liên đới

- Writer kiểm E2E trên Chromium với GoTrue giả (Playwright `context.route` trên host của `.env.example`): sai mật khẩu / sai mã
  → vẫn đăng nhập, không hiện hộp nhập mã; đúng → báo thành công, kho phiên chứa token mới aal2.
- Nếu project Supabase bật "Single session per user" (gói Pro) thì lần đăng nhập của client tạm tự đá phiên chính — khi đó sai
  mã vẫn bị đăng xuất. BBQOne không bật tùy chọn này; ghi vào SECURITY.md.
- Cửa sổ hẹp còn lại: mạng rớt giữa `updateUser` và `setSession` → mật khẩu đã đổi, phải đăng nhập lại (có thông báo riêng).
