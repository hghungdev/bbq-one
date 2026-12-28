# R13 — Phát hành 2.5.2

> **Failing test:** `specs/R13-release-2.5.2.test.mjs`.
> **Sir (2026-12-29):** "Sửa cả bốn. Sửa trong bản sao thành 2.5.2, QC mới kiểm lại; 2.5.1 vẫn chờ duyệt."

Chỉ gồm QC8 (`QC8-sign-out-and-former-key.spec.md`) và phần siết `specs/e2e` (0 ca = hỏng). Không quyền mới, không migration, không đổi thư viện.

| File | Sửa |
|---|---|
| `public/manifest.json`, `package.json`, `package-lock.json`, `DESIGN.md`, `docs/CHROME-STORE-PERMISSIONS.md` | 2.5.1 → 2.5.2 |
| `README.md` | Version, mục lục, "What changed in 2.5.2" |
| `docs/chrome-store-detailed-description*.txt` | Khối 2.5.2 ba dòng, đứng trước khối 2.5.1 |
| `docs/CHROME-STORE-LISTING.md` | Release 2.5.2 (highlights) |
| `docs/privacy-policy.html` | Đăng xuất: phần chưa gửi nằm lại trên máy, ẩn, tới lần đăng nhập sau |
| `docs/DEPLOY-2.5.2.md` | Hướng dẫn nộp |

**Test cũ đổi có chủ đích:** R12 (phiên bản hiện tại theo manifest). Test so nguyên văn mã hoặc giả lập module, đổi theo tên hàm mới, vẫn kiểm đúng điều cũ: C10, C3-C4-C6-C7, F3, N6-N7, QC1 (N8b), S2C1.4, S9, SEC13, U3, U30, U43.
