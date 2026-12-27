# P20 — Mật khẩu & mã hóa: sửa 11 lỗi trải nghiệm

> **Failing test:** `specs/P20-password-ux.test.mjs` (RED trên `9173c1d`; script của ba panel được chạy thật). Kịch bản Chromium: `specs/e2e/p20.mjs`
> (gồm **popup thật** đóng ngay sau Ctrl+C rồi chờ đủ 60 giây). Bản 2.5.1.
> Nguồn: `specs/UX-REVIEW-2026-12-27.md`, mục 2. **Sir (2026-12-27):** "Sửa hết lỗi rùi backtest và crosstest lại". Chỉ sửa lỗi, không thêm chức năng.

| # | Lỗi | Cách sửa |
|---|---|---|
| P1 | Tự chép bí mật đang hiện (Ctrl+C, Ctrl+X, menu chuột phải) không bị xóa sau 60 giây | `guardSecretCopy` (`utils/clipboard.ts`) nghe sự kiện `copy` / `cut` của ô, hẹn xóa **cùng đường** với nút Sao chép, có dòng báo. Chép một phần cũng tính |
| P2 | Xúc xắc làm ô mật khẩu hiện chữ mãi | Vẫn hiện mật khẩu **vừa tạo**; tự gõ, hoặc đổi Mã hóa ↔ Giải mã, là ẩn lại. Người dùng tự bấm 👁 thì gõ tiếp vẫn hiện |
| P3 | Sai mật khẩu, gõ lại bị nối vào mật khẩu cũ | Giữ con trỏ trong ô và **bôi đen** chữ cũ. Không xóa: có khi chuỗi mã hóa mới là thứ bị hỏng |
| P4 | Enter ở ô mật khẩu không chạy | Enter chạy; đang bận hoặc giữ phím thì không chạy lần hai. Ô văn bản: Enter vẫn xuống dòng |
| P5 | Giải mã khi ô trống báo "không phải chuỗi đã mã hóa" | Mã lỗi `emptyText` → "Hãy dán chuỗi đã mã hóa." |
| P6 | Dán kèm dấu ngoặc, "> ", dấu câu cuối bị từ chối | Bỏ phần bọc ngoài **một** chuỗi `bbqaes:1:`. Hơn một chuỗi → mã lỗi `multiple`, nói thẳng, không đoán |
| P7 | Dòng tóm tắt thiếu tên tài khoản | Ghi sau tên trang, đúng dạng đem đi tính (chữ thường) |
| P8 | Không chép được mà bảo Ctrl+C trong khi mật khẩu đang ẩn | Đang ẩn → bảo hiện mật khẩu trước |
| P9 | Nền tối: nhãn chế độ đang chọn 2,75 : 1 | Pha sáng màu nhấn → 5,2 : 1 |
| P10 | Tooltip ổ khóa che dòng độ mạnh / lỗi | Bấm xong thì ẩn; rê chuột vào lại hoặc đi bằng bàn phím thì hiện |
| P11 | Nút "Tạo mật khẩu" nhảy 45 px khi gõ tên trang | Khối nâng cao đang mở → lời nhắc "chưa có tên trang" nằm cạnh ô Trang web (chỗ chừa sẵn) thay cho khung vàng. Khối đóng → khung vàng như cũ |

## Quyết định cần biết

- **Không** hẹn xóa khi tự chép "Văn bản cần mã hóa" (người dùng đang soạn, hay cắt / dán để sửa chữ) và chuỗi **đã** mã hóa.
- **Không** hẹn xóa khi thật ra không có gì vào clipboard: ô đang ẩn, chưa bôi đen, Ctrl+X ở ô chỉ đọc. Lần xóa là "mù" nên hẹn lúc đó là xóa oan.
- P6 chỉ bỏ dấu ngoặc, dấu trích dẫn và dấu câu. Có **chữ** đứng cạnh chuỗi (vd. "Chuỗi đây: bbqaes:1:…") thì vẫn báo sai định dạng như cũ.

## KHÔNG được đổi

Thuật toán mật khẩu phiên bản 1, định dạng ghi ra và tham số AES, không lưu gì đã gõ, bí mật ẩn sẵn, xóa clipboard sau 60 giây, quyền và kết nối mạng.

## Test cũ đổi có chủ đích

A1.10, A6.5: giải mã chuỗi **rỗng** trả `emptyText` thay cho `format` (P5).
