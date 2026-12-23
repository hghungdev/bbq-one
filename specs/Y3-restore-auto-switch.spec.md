# Y3 — Khôi phục xong công tắc "Tự động sao lưu" bị tắt (lỗi có từ 2.3.2) + hai điểm còn lại sau audit Y2

> **Failing test:** `specs/Y3-restore-auto-switch.test.mjs` (≈ 6 s). Làm ngay sau Y2 (`5812d25`). Nguồn: Opus 5.6 nêu khi
> implement Y2; Writer đã đối chiếu mã.

## A. `applyRestore` làm mất công tắc tự sao lưu (lỗi có sẵn từ B2 / 2.3.2)

`src/services/backupFile.service.ts` `applyRestore` ghi thẳng vào kho:

```ts
    [BBQ_BACKUP_STATE_KEY]: {
      ...state,
      lastCheckDay: null,
      lastRestore: { at: opts.now.toISOString(), counts: backupCounts(data) },
    },
```

`state` là kết quả của `readBackupState()` — dạng **trong RAM** (`autoEnabled`). Dạng lưu trong kho từ B2 là `autoOptIn`
(`writeBackupState` đổi `autoEnabled` → `autoOptIn`). Ghi thẳng như trên làm kho có `autoEnabled` mà không có `autoOptIn` →
lần đọc sau `autoEnabled: s.autoOptIn === true` = `false` → người đã bật tự sao lưu, khôi phục một lần là công tắc **lặng lẽ
tắt**.

**Sửa:** tách một hàm dùng chung và dùng nó ở cả `writeBackupState` lẫn `applyRestore` (vẫn **một** lần
`chrome.storage.local.set` cho cả khôi phục — nguyên tắc N5 / B1):

```ts
/** Dạng RAM → dạng lưu trong kho (B2: công tắc nằm ở `autoOptIn`, không bao giờ ghi `autoEnabled`). */
function toStoredState(state: BackupState): StoredBackupState {
  const { autoEnabled, ...rest } = state
  return { ...rest, autoOptIn: autoEnabled }
}
```

`applyRestore`: `[BBQ_BACKUP_STATE_KEY]: toStoredState({ ...state, lastCheckDay: null, lastRestore: { … } })`.

## B. `writeBackupCrypto(config)` ghi hai lần

Y2 ghi cấu hình rồi mới ghi trạng thái; lần hai hỏng thì mã hóa đã bật mà giao diện báo thất bại. **Sửa:** khi `config` khác
`null`, đọc trạng thái rồi **một** lần `chrome.storage.local.set({ [BBQ_BACKUP_CRYPTO_KEY]: config, [BBQ_BACKUP_STATE_KEY]:
toStoredState({ ...state, lastBackupDigest: null, lastCheckDay: null }) })`.

## C. `probe.auth.updateUser` **ném** lỗi (không trả `error`)

`src/services/auth.service.ts` `changePassword`: nếu `updateUser` ném (lỗi mạng ở tầng fetch tùy phiên bản auth-js), mã rơi
vào nhánh `catch` chung và đăng xuất client tạm — trong khi máy chủ có thể đã đổi mật khẩu. **Sửa:** bọc lời gọi `updateUser`
để lỗi bị ném được coi **đúng như** ca "không chắc" của SEC15b (không `status`): giữ client tạm, đưa phiên của nó vào client
chính (best effort), ném `PasswordChangeError('uncertain', PASSWORD_CHANGE_UNCERTAIN)`.

## KHÔNG được đổi

Hành vi khác của `applyRestore` (bản an toàn trước, bỏ hàng đợi xóa chờ, một lần ghi, epoch); định dạng file; `readBackupState`;
thứ tự gọi của ca đổi mật khẩu thành công; các file `specs/`.

## Test

| Ca | Kiểm |
|---|---|
| Y3.1 | Đang bật tự sao lưu → `applyRestore` → kho có `autoOptIn: true`, **không** có khóa `autoEnabled`; `readBackupState().autoEnabled` vẫn `true`; `lastRestore` có, `lastCheckDay` = `null`, `lastBackupAt` giữ nguyên. Đang tắt → vẫn tắt |
| Y3.2 | `applyRestore` vẫn chỉ **một** lần `chrome.storage.local.set` |
| Y3.3 | `writeBackupCrypto(cfg)` = **một** lần `set` chứa cả cấu hình lẫn trạng thái (digest / ngày kiểm về `null`, `autoOptIn` giữ, không có `autoEnabled`); `writeBackupCrypto(null)` không gọi `set` |
| Y3.4 | `updateUser` **ném** sau khi máy chủ đã đổi → `PasswordChangeError` mã `uncertain`; client tạm không `signOut`; client chính nhận phiên còn hiệu lực |
| Y3.5 | `updateUser` ném khi máy chủ chưa đổi → cũng `uncertain`, client tạm không `signOut`, phiên chính hợp lệ |

## Nghiệm thu

Test GREEN · mọi harness PASS (B1, B2, S3, Y2, SEC15, SEC15b vẫn xanh) · `vue-tsc` sạch · build OK · `npm audit` 0.
