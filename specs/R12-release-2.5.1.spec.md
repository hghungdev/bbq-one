# R12 — Phát hành 2.5.1

> **Failing test:** `specs/R12-release-2.5.1.test.mjs`.
> **Sir (2026-12-27):** "Vì đây cho là sửa FE thì nên lên 2.5.1 chứ không phải lên 2.6.0".

Gồm L1 (ngày âm lịch), L2 (ngày lễ thế giới), U37 (hộp sự kiện gọn), U38 (header chỉ logo), U39 (ngày trống mở thẳng form), U40 (ghi chú mới trong khung soạn), U41 (đăng nhập),
U42 (tab Ghi chú gọn). Không quyền mới, không migration, không đổi thư viện.

| File | Sửa |
|---|---|
| `public/manifest.json`, `package.json`, `package-lock.json`, `DESIGN.md` | 2.5.0 → 2.5.1 |
| `README.md` | Version, mục lục, "What changed in 2.5.1" |
| `docs/chrome-store-detailed-description*.txt` | WHAT'S NEW IN 2.5.1 / CÓ GÌ MỚI TRONG 2.5.1 bốn dòng; 6 dòng của 2.5.0 dồn vào "Earlier (2.1 – 2.5.0)"; câu giới thiệu mục Lịch |
| `docs/CHROME-STORE-LISTING.md`, `docs/CHROME-STORE-PERMISSIONS.md` | Release 2.5.1 (highlights); số phiên bản |

**Test cũ đổi có chủ đích:** R11 — chỗ "phiên bản hiện tại" kiểm theo manifest (≥ 2.5.0), 6 dòng của 2.5.0 tìm trong khối cũ (như R10 đã làm với 2.4.0).

**Còn để khi nộp Store:** `docs/DEPLOY-2.5.1.md`, ảnh chụp mới cho trang Store (`design/store/screenshot-1-calendar.png` là giao diện 2.0: còn chữ "BBQOne" và nút ☰, chưa có ngày âm).
