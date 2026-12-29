# Kịch bản audit trên Chromium (Writer) — BBQOne 2.5.0

Các kịch bản Playwright mà Writer dùng để audit bản 2.5.0 trên `dist/` thật (không nằm trong CI: CI chỉ chạy
`specs/*.test.mjs`). Giữ lại để lần sau khỏi dựng lại; payload chỉ dùng tên miền `*.example`.

## Chuẩn bị (một lần, ngoài repo)

```bash
mkdir pw && cd pw && npm init -y && npm i playwright && npx playwright install chromium
```

Mọi lệnh dưới chạy với `NODE_PATH=<đường dẫn>/pw/node_modules`.

| File | Kiểm | Build cần | Chạy |
|---|---|---|---|
| `dotA.mjs` | T5 danh sách ghi chú vẽ dần (150 ghi chú), T6 trình soạn Tiptap (gõ, Ctrl+B, danh sách, khối code, tự lưu, dán HTML độc), T7 đường dẫn sâu `?q=` / `?note=` | `npm run build` | `node specs/e2e/dotA.mjs dist` |
| `y1.mjs` | Y1: màn chào khi chỉ có kho máy, lỗi độ dài chờ 300 ms, dấu "đã chép" | `npm run build` | `node specs/e2e/y1.mjs dist` (`--legacy` để xem hành vi bản cũ) |
| `y4.mjs` | Y4: ngôn ngữ mặc định theo trình duyệt (`--lang=vi` / `--lang=en-US`), người đang dùng, lựa chọn đã lưu, gợi ý thanh địa chỉ trong service worker | `npm run build` | `node specs/e2e/y4.mjs dist` |
| `y5.mjs` | Y5 / Y5b: nút ngôn ngữ trên thanh trên (chỉ chữ VI / EN), menu cờ + tên, bàn phím, `<html lang>`, Cài đặt không còn mục Language, giao diện tối; tham số thứ hai = thư mục lưu ảnh | `npm run build` | `node specs/e2e/y5.mjs dist [ảnh]` |
| `a6.mjs` | A6: chuỗi của công cụ tham khảo không có dấu `=` đệm giải được; tham số 2–3 = chuỗi thật + mật khẩu để thử (không ghi vào repo) | `npm run build` | `node specs/e2e/a6.mjs dist [chuỗi] [mật khẩu]` |
| `l1.mjs` | L1, L2, U37, U39 (2.5.1): ngày âm trong ô lịch (vi / en × sáng / tối: thẳng hàng, không tràn, tương phản), đầu hộp có ngày âm + can chi, công tắc trong Cài đặt (hai trang theo nhau, không nháy), ngày lễ dương lịch, form gọn (tạo, sửa, chuỗi, ngày đã đủ); tham số thứ hai = thư mục lưu ảnh | `npm run build` | `node specs/e2e/l1.mjs dist [ảnh]` |
| `u40.mjs` | U40, U42 (2.5.1): tạo ghi chú trong khung soạn, tên bắt buộc, chuyển qua lại giữa chừng, thư mục bảo mật, **PostgREST giả** với mạng chậm / máy chủ từ chối; tab Ghi chú gọn (tô màu code, thư mục tại chỗ, tìm) | `npm run build` với `.env.example` | `node specs/e2e/u40.mjs dist [ảnh]` |
| `u40-lib.mjs` | PostgREST giả + thao tác tab Ghi chú, dùng chung | — | được `u40.mjs`, `qc1.mjs`, `qc2.mjs` import |
| `qc1.mjs` | QC1 (2.5.1): đóng cửa sổ sớm khi mạng chậm, máy chủ lỗi 500 / từ chối, hỏi trước khi đăng xuất, nháp của thư mục bảo mật là bản mã, hai cửa sổ / hai máy cùng sửa, mở ghi chú không làm đổi nội dung; `ONLY=closeEarly,refused` để chạy vài nhóm | `npm run build` với `.env.example` | `node specs/e2e/qc1.mjs dist [ảnh]` |
| `qc2.mjs` | QC2 (2.5.1): đóng popup đúng lúc đang lưu, mạng chập chờn, đóng mở liên tiếp, máy khác viết cùng lúc, đổi tên rồi đóng → không mất chữ, không báo xung đột nhầm | `npm run build` với `.env.example` | `node specs/e2e/qc2.mjs dist [ảnh]` |
| `qc3.mjs` | QC3 (2.5.1): đổi tài khoản trên cùng máy, hai máy cùng sửa, xóa trong lúc đang gửi, đăng nhập lần đầu | `u40-lib.mjs` | `node specs/e2e/qc3.mjs dist` |
| `qc5.mjs` | QC5 (2.5.1): đổi khóa thư mục khi còn ghi chú chưa gửi, ghi chú hỏng không chặn cả thư mục | `u40-lib.mjs` | `node specs/e2e/qc5.mjs dist [thư mục ảnh]` |
| `qc6.mjs` | QC6 (2.5.1): thư mục bị đổi khóa ở nơi khác lúc đang gõ, cửa sổ mở đã lâu, sai mật khẩu thư mục | `u40-lib.mjs` | `node specs/e2e/qc6.mjs dist [thư mục ảnh]` |
| `qc8.mjs` | QC8 (2.5.2): đăng xuất khi mất mạng / máy chủ chậm không để lại gì đọc được rồi đăng nhập lại thì đủ, chuỗi sự kiện bị cắt ngang, **hai máy** (hai hồ sơ Chrome) đổi mật khẩu thư mục lúc đang gõ và hộp hỏi mật khẩu cũ (vi / en, sáng / tối), 30 ghi chú không sinh xung đột giả | `u40-lib.mjs` | `node specs/e2e/qc8.mjs dist [thư mục ảnh]` |
| `qc9.mjs` | QC9 (2.5.2): máy dùng chung (A ra, khách viết, khách đăng nhập tài khoản B, A về), hai cửa sổ mà một cửa sổ thoát muộn, bấm Đăng xuất lúc máy chủ treo rồi đóng app, **hai máy** đổi mật khẩu thư mục khi máy này đã tắt Chrome hoặc đã đăng xuất, phím Tab trong hộp mật khẩu | `u40-lib.mjs` | `node specs/e2e/qc9.mjs dist [thư mục ảnh]` |
| `qc10.mjs` | QC10 (2.5.2): kho do bản ≤ 2.5.1 để lại (trống / còn đồ / chỉ còn bản xung đột / bản xung đột không ghi chủ, vi / en, file sao lưu), danh sách bản sao lưu dấu trang khi đổi người, hai cửa sổ mà lượt tạo ghi chú treo, bỏ dở ở bước nhập mã | `qc10-lib.mjs`, `u40-lib.mjs` | `node specs/e2e/qc10.mjs dist [thư mục ảnh] [nhóm: OLD,OLD2,COPY,NAMELESS,MARKS,TITLE,MFA]` |
| `qc11.mjs` | QC11 (2.5.2): tắt hẳn Chrome khi chữ chưa lưu, máy khác xóa chữ đã lên hoặc xóa thư mục của ghi chú mới, hai bước vừa bật ở máy khác, hết phiên lúc đang tạo ghi chú | `qc10-lib.mjs`, `u40-lib.mjs` | `node specs/e2e/qc11.mjs dist [thư mục ảnh] [nhóm: AAL,EXPIRE,QUIT,FAR,GONE]` |
| `qc11b.mjs` | QC11 (2.5.2), tiếp: đang gõ thì phiên hết hoặc thư mục bị xóa ở máy khác, danh sách thư mục tới muộn, hộp và form đang mở ở cửa sổ kia khi đổi người, đóng cửa sổ đang hỏi, gợi ý thanh địa chỉ khi hết phiên | `qc10-lib.mjs`, `u40-lib.mjs` | `node specs/e2e/qc11b.mjs dist [thư mục ảnh] [nhóm: TYPING,LATE,STRAY,W2,ASK,BAR]` |
| `u41.mjs` | U41 (2.5.1): đăng nhập sai mật khẩu, mất mạng, hết nhấp nháy (vi / en) | như trên | `node specs/e2e/u41.mjs dist [ảnh]` |
| `p20.mjs` | P20 (2.5.1): 11 lỗi của mục Mật khẩu & mã hóa (vi / en × sáng / tối); clipboard sau 60 giây, có ca **popup thật** đóng ngay sau Ctrl+C (≈ 80 giây) | `npm run build` | `node specs/e2e/p20.mjs dist [ảnh]` |
| `b1.mjs` | B1–B12 (2.5.1): khôi phục bookmark an toàn (bookmark điện thoại, sao lưu trước, đóng popup / tắt service worker giữa lúc khôi phục 3.000 mục, hai trang cùng bấm, **máy chủ giả** từ chối), xem / tìm / xóa bản sao lưu, bàn phím; `--only=B3kill,B7` để chạy vài nhóm | `npm run build` với `.env.example` | `node specs/e2e/b1.mjs dist [ảnh]` |
| `y3.mjs` | Y3: khôi phục từ file xong công tắc tự sao lưu còn bật | `npm run build` | `node specs/e2e/y3.mjs dist` |
| `s3.mjs` | S3 + Y2: bật / đổi / tắt mã hóa file sao lưu, khôi phục, tự sao lưu, file độc (tham số KDF khổng lồ, bom nén, sửa bản mã, nội dung độc bên trong), cấu hình hỏng; **giải mã độc lập bằng API gốc của Node** | `npm run build` | `node specs/e2e/s3.mjs .` (tham số là gốc repo) |
| `sec15-lib.mjs` | GoTrue giả (Playwright `context.route` trên host của `.env.example`): mật khẩu, 2FA, phiên, thu hồi phiên khi đổi mật khẩu, cắt mạng | — | được các file dưới import |
| `sec15-e2e.mjs` | SEC15: sai mật khẩu / sai mã không đụng phiên; đổi đúng nhận phiên mới | `npm run build` với `.env.example` | `node specs/e2e/sec15-e2e.mjs dist` (`--legacy`: kỳ vọng hành vi ≤ 2.4.0) |
| `sec15b-e2e.mjs` | SEC15b / Y2 / Y3: dòng "đã đổi", mất phản hồi `PUT /user`, `GET /user` hỏng khi nhận phiên, 2FA vừa bật ở máy khác | như trên | `node specs/e2e/sec15b-e2e.mjs dist` |
| `sec16a-e2e.mjs` | SEC16a: ô tick "đã lưu chuỗi bí mật" khi bật 2FA | như trên | `node specs/e2e/sec16a-e2e.mjs dist` |
| `csp.mjs` | CSP ghim host: project Supabase khác + host lạ bị chặn ở trang và service worker | `VITE_SUPABASE_URL=https://abcdefghijklmnopqrst.supabase.co VITE_SUPABASE_ANON_KEY=x npm run build:store` | `node specs/e2e/csp.mjs dist` |

PoC hồi quy của hồ sơ red team: xem `specs/REDTEAM-PROFILE.md` › Kịch bản PoC.

Lưu ý khi sửa kịch bản: chờ ~200 ms sau khi click trình soạn rồi mới gõ; `RetroConfirm` rời DOM sau hiệu ứng đóng (~300 ms);
`chrome.downloads` trong hồ sơ tạm ghi vào `downloadsPath` (không đụng thư mục Tải xuống thật); mật khẩu thử phải qua được
`secureFolderPasswordIssue` (≥ 10 ký tự, không nằm trong danh sách phổ biến — "mật khẩu mới…" bị coi là phổ biến).
