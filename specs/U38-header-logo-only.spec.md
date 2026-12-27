# U38 — Header chỉ còn logo

> **Failing test:** `specs/U23-brand-logo.test.mjs` (U23.4, U23.5 đổi có chủ đích). Bản 2.5.1.
> **Sir (2026-12-27):** "Text "BBQOne" ở header xóa đi và để lại mỗi logo".

Logo đủ nhận diện (có chữ "One") và đứng thẳng cột với các icon bên dưới (U34: tâm x = 28 px). Tên vẫn có ở tiêu đề trang và chân hộp Cài đặt.

`src/pages/App.vue`: bỏ `<span class="shell__brand">` + `shell__brand-name` và CSS của chúng. Trước đây logo là `alt=""` vì chữ đứng cạnh; nay **phải** có
`alt="BBQOne" title="BBQOne"` để trình đọc màn hình còn đọc được tên. `DESIGN.md` cập nhật dòng Brand + sơ đồ header.

Không đổi: ảnh logo, `srcset`, cỡ 32 px, viền tóc (U25, U26), thứ tự nút bên phải.
