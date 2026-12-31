# SEC32: khóa, bản xuất dữ liệu và ghi nhớ riêng không vào được repo công khai

## A. Vì sao

Repo này công khai. Đẩy nhầm một lần là coi như đã lộ: xóa file ở commit sau thì lịch sử vẫn giữ. Trước bản này không có gì chặn, và hook `pre-commit` còn **tự chép** ghi nhớ của Claude Code (`~/.claude/projects/…/memory`) vào mọi commit.

## B. Làm gì

1. `scripts/scan-leaks.mjs`: soát tên file và từng dòng. `staged` = thứ sắp commit, đọc trong index chứ không đọc trên đĩa. `tree` = mọi file git đang giữ.
2. `.githooks/pre-commit` chạy `staged`, có chỗ khớp thì **dừng commit**. Không tự thêm file nào vào commit.
3. CI chạy `tree` trước mọi bước khác, để máy chưa bật hook cũng bị bắt.
4. `.gitignore` bỏ qua bản xuất dữ liệu, khóa, nhật ký, `.claude/memory/`.
5. Bỏ hook `post-merge` (bản cũ trong repo đè lên ghi nhớ trên máy). `scripts/sync-claude-memory.mjs` chỉ còn chạy tay.

## C. KHÔNG được đổi

- Không in giá trị tìm thấy: nhật ký CI cũng công khai.
- Không đụng `src/`, `public/`, `vite.config.ts`: gói cho Store không đổi.
- Dòng chắc chắn vô hại thì thêm `leak-ok` vào chính dòng đó, không nới luật.

## D. Giới hạn

- Chỉ bắt được dạng đã biết. Mật khẩu viết bằng chữ thường trong một câu thì không máy nào nhận ra.
- `git commit --no-verify` bỏ qua hook. CI vẫn báo đỏ, nhưng lúc đó thứ kia đã lên GitHub: phải đổi khóa.
- Mỗi máy mới phải bật hook một lần: `npm run memory:setup`.
