# A6 — Giải mã: nhận chuỗi của công cụ tham khảo khi Base64 **không có dấu `=` đệm**

> **Failing test:** `specs/A6-compat-unpadded-base64.test.mjs`. Thuộc `specs/ROADMAP-Y.md` (2.5.0). **Sir (2026-12-24):** chuỗi mã
> hóa ở trang AES của W3Schools giải được ở đó nhưng dán vào BBQOne › Giải mã thì báo "This is not text encrypted by this tool".
> Lỗi đang có trên bản 2.4.0.

## Nguyên nhân (Writer đã tái hiện)

Chuỗi trong ảnh của Sir dài 78 ký tự, không có `=`, 78 chia 4 dư 2 → trang tham khảo xuất Base64 chuẩn **bỏ dấu đệm**. Giải bằng
Node với đúng thông số tương thích (salt 16 ‖ iv 12 ‖ bản mã, PBKDF2-SHA256 150.000 vòng, AES-256-GCM) và mật khẩu Sir gõ: **giải
được**. BBQOne từ chối trước khi thử mật khẩu, tại `src/utils/textCrypto.ts` `parsePayload`:

```ts
  if (compact.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null
  const padding = compact.endsWith('==') ? 2 : compact.endsWith('=') ? 1 : 0
  return (compact.length / 4) * 3 - padding >= MIN_PAYLOAD_BYTES ? { format: 'compat', body: compact } : null
```

Chỉ chuỗi có số byte chia hết cho 3 (không cần đệm) mới lọt — khoảng 1 / 3 số chuỗi thật. Harness A1.8 dùng chuỗi tự dựng **có**
đệm nên không bắt được; Writer khi đó chưa đọc được mã nguồn trang tham khảo.

## Sửa — chỉ nhánh `compat` của `parsePayload` (định dạng `bbqaes:1:` và mọi hằng số **không đổi**)

```ts
  // A6: công cụ tham khảo xuất Base64 chuẩn BỎ dấu đệm '=' — nhận cả hai dạng (có / không đệm).
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null
  const body = compact.replace(/=+$/, '')
  // Dư 1 ký tự không bao giờ là Base64 hợp lệ.
  if (body.length % 4 === 1) return null
  return Math.floor((body.length * 3) / 4) >= MIN_PAYLOAD_BYTES ? { format: 'compat', body } : null
```

`fromBase64` dùng `atob`, vốn nhận chuỗi không đệm. Không đổi gì khác trong file: nhánh `bbq1`, `deriveCompatKey`, `encryptText`,
`decryptText`, các hằng số, thông báo lỗi.

Tài liệu: `SECURITY.md` mục "Công cụ mã hóa văn bản (A1, 2.4.0)" — chỗ mô tả định dạng tương thích thêm "(có hoặc không có dấu `=`
đệm)"; `README.md` › "What changed in 2.5.0" thêm một gạch **Decrypt fix** (chuỗi của công cụ tham khảo không có `=` nay giải
được; dẫn spec này).

## KHÔNG được đổi

Thuật toán / tham số / tiền tố của `bbqaes:1:`; 6 vector "Từ mật khẩu gốc" (`sitePassword.ts` không đụng); giao diện `AesTool.vue`;
i18n; mô tả Store (R11 đang kiểm đúng 6 dòng); các file `specs/`.

## Test

Harness tự mã hóa theo định dạng tham khảo bằng WebCrypto của Node (PBKDF2-SHA256 150.000 + AES-256-GCM) rồi đưa cho
`decryptText` thật.

| Ca | Kiểm |
|---|---|
| A6.1 | Chữ gốc dài 1 … 9 byte (đủ ba kiểu dư: không đệm / `=` / `==`) → chuỗi **bỏ đệm** đều giải được, `format` = `compat`; ít nhất 6 trong 9 chuỗi có độ dài không chia hết cho 4 |
| A6.2 | Cùng các chuỗi **có** đệm vẫn giải được như trước |
| A6.3 | Chuỗi bỏ đệm bị ngắt dòng / có khoảng trắng → vẫn giải được |
| A6.4 | Sai mật khẩu với chuỗi bỏ đệm → `auth` (không phải `format`) |
| A6.5 | Vẫn từ chối (`format`, `detectTextCryptoFormat` = `null`): độ dài chia 4 dư 1; `=` nằm giữa chuỗi; ba dấu `=`; bảng chữ base64url (`-` `_`) không có tiền tố; chuỗi quá ngắn; chữ thường `hello world` |
| A6.6 | `bbqaes:1:` không bị ảnh hưởng: mã hóa → giải mã vẫn đúng, `format` = `bbq1`; chuỗi `bbqaes:1:` thêm `=` cuối vẫn bị từ chối như cũ |
| A6.7 | Mã nguồn: `TEXT_CRYPTO_PREFIX`, `TEXT_CRYPTO_ARGON2`, `TEXT_CRYPTO_COMPAT_ITERATIONS` giữ nguyên giá trị; README có gạch **Decrypt fix** |

## Nghiệm thu

Test GREEN · mọi harness PASS (A1, A2, A5, SEC20 vẫn xanh) · `vue-tsc` sạch · build OK. Writer kiểm trên Chromium: dán một chuỗi
tham khảo không đệm vào Giải mã → ra chữ gốc, ghi "định dạng tương thích"; và thử lại đúng chuỗi trong ảnh của Sir (không đưa
chuỗi / mật khẩu của Sir vào repo).
