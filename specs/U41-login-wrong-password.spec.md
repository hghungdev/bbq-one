# U41 — Hộp đăng nhập: sai mật khẩu thì nhập lại từ đầu, hết nhấp nháy

> **Failing test:** `specs/U41-login-wrong-password.test.mjs` (RED trên `261ad08`). Kịch bản Chromium: `specs/e2e/u41.mjs`. Bản 2.5.1.
> **Sir (2026-12-27):** "Text "BBQOne" phía cuối cùng đang bị nhấp nháy ở chữ e" · "Khi user nhập sai password … xóa đi password cũ phải bắt buộc nhập lại từ đầu —
> mang tính bảo mật".

| Việc | Cách làm |
|---|---|
| Nhấp nháy | Con trỏ giả `.cursor-blink` (phong cách terminal cũ) → bỏ, cùng CSS không còn ai dùng |
| Sai email / mật khẩu | Xóa ô mật khẩu **ngay khi máy chủ báo sai** (không đợi người dùng bấm lại vào ô), giữ email, đặt sẵn con trỏ vào ô mật khẩu |
| Mất mạng | **Giữ** mật khẩu: người dùng không gõ sai gì |
| Đăng nhập được | Xóa mật khẩu khỏi bộ nhớ (hộp còn mở ở bước nhập mã 2FA) |
| Chữ mờ `••••••••••` trong ô mật khẩu | Bỏ — ô trống mà trông như mật khẩu cũ còn nguyên |
| "Invalid login credentials" | Theo ngôn ngữ: "Email hoặc mật khẩu không đúng. Hãy nhập lại mật khẩu." Cố ý **không** nói cái nào sai (không cho dò email) |
| Lỗi mạng | Trước là đoạn tiếng Việt cho lập trình viên (sửa `.env`, chạy `npm run build`) hiện cho mọi người dùng → câu ngắn, dễ hiểu, theo ngôn ngữ |

Phần logic chung của `LoginModal.vue` và `Login.vue` vào `src/composables/useLoginForm.ts`; phân loại lỗi ở `authErrorKind` (`src/utils/authErrors.ts`).

**KHÔNG được đổi:** `auth.login`, luồng 2FA, Esc / ✕ của hộp, `autocomplete` (trình quản lý mật khẩu vẫn điền được).
