# QC10 — Kho do bản cũ để lại, bỏ dở bước nhập mã, tên ghi chú của phiên trước (2.5.2)

> Hai đợt kiểm độc lập trên `50fe1e2`: Astra QC và Agent QC vòng 10, cùng tìm ra E1. Astra kiểm tiếp `c22ed13` (F1, F2). Agent QC 11A cũng thấy F2. Test: `QC10-old-store.test.mjs` (mã thật của các store, máy chủ giả trong RAM; có đủ 8 ca của Astra) và `e2e/qc10.mjs` (Chromium).

| Lỗi | Trước | Nay |
|---|---|---|
| **E1** A đã đăng xuất từ bản ≤ 2.5.1 (chỉ cần tắt Chrome rồi mở app một lần), nâng cấp, B viết lúc chưa đăng nhập rồi đăng nhập B → chữ của B mất khỏi B và lên tài khoản A, kể cả khi kho của A trống | Kho không có dấu nên tính là của A, và cứ thế mãi | Ngay sau nâng cấp, kho cũ được định đoạt **một lần**; từ đó kho nào cũng có dấu |
| **G1** Cũng máy đó, A còn đồ chưa gửi → ai mở app cũng đọc được | Để nguyên trên màn hình | Cái gì chắc của A thì vào ngăn của A; còn lại **cất riêng**, không hiện, không gửi, không tự vào tài khoản nào |
| **F1** (chỉ có ở `c22ed13`) Tài khoản dùng máy gần nhất bấm một nút là lấy trọn phần chưa rõ → chữ của người dùng chung máy lên tài khoản đó | Coi "đăng nhập đúng tài khoản" là đủ căn cứ | **Bỏ hẳn đường lấy lại.** Sir quyết 2026-12-29: giữ riêng tới khi có cách xác minh |
| **F2** (chỉ có ở `c22ed13`) Bản xung đột của lúc chưa đăng nhập ở bản cũ: đổi tên chủ thành `?` rồi không ai thấy, cũng không báo; ngắt giữa hai lần ghi thì lạc | Nằm ngoài phần cất riêng | Nằm **trong** phần cất riêng, cùng một lần ghi; chỉ còn nó thì vẫn báo |
| **E2** Hai cửa sổ, ghi chú mới đang tạo dở mà máy chủ treo, đăng xuất → cửa sổ kia in tên ghi chú của A ra dòng lỗi | Lượt tạo hỏng muộn không xem phiên còn không | Đã đăng xuất thì không in gì, không tạo gì |
| **E3** Mật khẩu thư mục đổi ở máy khác 5 lần, lần nào ở đây cũng để sau → mật khẩu lúc viết không mở được nữa (2.5.2 sinh ra) | Sổ giữ 5 salt, tính cả salt đang dùng | Giữ 50, dẫn khóa song song cho khỏi chờ lâu; chỉ quên khi người dùng chọn bỏ |
| **E4** Viết lúc chưa đăng nhập, đăng nhập tài khoản có xác thực hai bước rồi bỏ dở ở bước nhập mã → chữ biến mất (2.5.2 sinh ra) | Mới qua mật khẩu đã nhận kho, sau đó coi là hết phiên và cất đi | Chưa nhập mã thì chưa phải đăng nhập, kho giữ nguyên |
| **S1** (Agent QC 11B; có từ 2.5.1 trở về trước, **mất chữ thật**) Phiên của A hết hạn đúng lúc ghi chú mới đang tạo mà máy chủ treo, B đăng nhập trước A → nháp của A ghi thành "không chủ", B nhận, không thấy thư mục, xóa | Tên chủ của nháp đổi ngay khi hết phiên, trước lượt lưu nốt | Còn đang cất kho của A thì nháp vẫn mang tên A. Chính A vào lại ngay khi lượt tạo còn treo: lượt đó vừa xong là áp nháp, không đợi mở lại app |
| **H1** (Agent QC 11A; chỉ có ở 2.5.2 đang làm, **lộ chữ**) Bản xung đột do 2.5.0 cất không ghi chủ; nâng cấp, B đăng nhập rồi mở lại app → hộp "Xung đột đồng bộ" tự hiện chữ của A | Không ghi chủ thì tính là của người đang đăng nhập; đường "kho đã sang tay" (D1) không ghi tên cho nó | `settleOldStore()` ghi tên ngay khi nâng cấp: tên trên hàng, không có thì chủ máy (2.5.0 chỉ cất lúc đang gửi cho người đăng nhập, và xóa hết khi đổi người). Không suy ra được thì giữ riêng. Bản không tên không hiện cho ai |
| **H2** (Agent QC 11A; chỉ có ở 2.5.2 đang làm, **lộ chữ**) A hết phiên vì tắt Chrome, B vào, mất mạng, mở tab Dấu trang → thấy và mở được bản sao lưu dấu trang của A | Danh sách tải về nằm trên đĩa, đường D1 không dọn; chỉ xóa sau khi đăng xuất xong ở cửa sổ đang mở | Dọn chung một lần ghi khi cất kho, khi nâng cấp và khi nhận kho. Store chỉ nhận hàng mang tên người đang dùng, kể cả khi danh sách tải về muộn |
| **H3** (Agent QC 11A) Chưa đăng nhập, có bật tự sao lưu; sau khi cập nhật, file `bbqone-auto-<thứ>.json` ghi đè bản cùng thứ của tuần trước → sau 7 ngày không còn bản đọc được nào của phần cũ giữ riêng | Tên file không đổi | Máy còn phần cũ giữ riêng thì ghi sang `bbqone-auto-after-update-<thứ>.json`; khối tự sao lưu và mục "Dữ liệu cũ trên máy" nói rõ |
| **H4** (Agent QC 11A; Astra tái hiện trên đường 2.5.0; Sir chưa nhận làm giới hạn) Ở bản cũ, mất mạng thì ghi chú trên mây của người vừa đăng xuất vẫn hiện, người ngồi sau sửa vào được → nâng cấp, A đăng nhập là phần sửa đó ghi đè bản trên mây của A. Writer tái hiện thêm trên 2.5.1: A sửa dở, thoát, người sau sửa đè lên phần sửa dở đó | Hàng từng lên máy chủ thì coi mọi thứ trong nó là của A | Phần sửa chỉ được tin khi có dấu vết viết lúc đang đăng nhập; không thì giữ riêng, không ghi đè, không xóa, không hiện cho ai |
| **N1** Hộp "Còn chữ chưa lưu" đang hỏi mà đóng cửa sổ → lần sau mở app tự đăng xuất (2.5.2 sinh ra) | Ghi "đang đăng xuất" từ lúc bấm | Chưa chọn thì chưa ghi |
| **N2** README nói lần mở sau báo nốt cho máy chủ, thật ra không | | Sửa README: phiên trên máy hết ngay, máy chủ không trả lời thì phiên ở đó tự hết hạn |
| Writer tự tìm: tắt Chrome (hết phiên) mà chưa mở lại app → gõ `bbq …` ở thanh địa chỉ vẫn ra ghi chú của A (có từ các bản trước) | Kho chỉ được cất khi mở app | Hết phiên thì không gợi ý |
| Writer tự tìm: bản xung đột của lúc chưa đăng nhập nằm lại cho người đăng xuất sau đó thấy | | Đi theo hàng của nó vào tài khoản đăng nhập kế tiếp |

## Cách làm

- `services/localFirst/oldStore.service.ts` (mới) › `settleOldStore()`: chạy trước khi có ai đọc hay viết (service worker lúc cập nhật, `auth.init`, `settleDataOwner`, `leaveAccount`, thanh địa chỉ), dưới đủ ba khóa ghi, **một lần** `storage.set`. Đóng app giữa chừng
  hay mở hai cửa sổ thì hoặc chưa đổi gì, hoặc đã xong.
  - Chưa tài khoản nào dùng máy này → dấu `''`, giữ nguyên dữ liệu.
  - Cờ đăng nhập còn bật → kho là của người đó (D4 của QC9).
  - Đã đăng xuất → **chắc là do tài khoản viết** (H4: hàng là của A chưa có nghĩa là phần sửa chưa gửi cũng do A viết). Hàng có sẵn trên máy chủ bị sửa: chỉ khi sổ lượt gửi của 2.5.1 có đúng nội dung đó, hoặc phần nội dung là bản mã (H11: tên là bản mã thì không đủ, người không có khóa vẫn đổi được thư mục và thẻ). Hàng mới: ghi chú có dấu vết gõ lúc đang đăng nhập, nằm trong thư mục không có trên máy này, phần nội dung của những ghi chú đó, **và không ai sửa lúc chưa đăng nhập** (bản cũ sửa lúc đang đăng nhập chỉ ghi cache; giờ sửa trong kho chờ gửi khác giờ tạo = có người sửa lúc chưa đăng nhập; đã chạy mã 2.5.1 và đọc mã 2.5.0) → ngăn của họ, tự về khi đăng nhập. **Không rõ**: phần sửa không có dấu vết như trên (bản trên mây giữ nguyên), sự kiện mới, ghi chú mới chỉ có tên, ghi chú trong thư mục tạo trên máy, bản xung đột của lúc chưa đăng nhập → `bbqone_old_rows`.
- Phần không rõ **không ai lấy được**. Mọi người xem thấy cùng một câu, không số mục, không ngày, không tên. Bấm × thì ẩn với người đó; mục "Dữ liệu cũ trên máy" trong Cài đặt vẫn còn, dặn đừng gỡ tiện ích. Sao lưu xong thì nói file không có phần này.
  `last` (tài khoản dùng máy gần nhất) được ghi lại cho cách xác minh sau này, không phải là chủ.
- `dataOwner.service.ts` › `openStoreFor()`: đăng nhập nhận kho = trả phần đã cất + bản xung đột + tên chủ + dấu, **một lần ghi**.
- `services/mfa.service.ts` › `pendingIn(session)`: đọc "còn chờ mã không" từ chính phiên vừa nhận, không hỏi mạng hay kho. `stores/auth.ts` › `applySession` nhờ vậy gán xong trong một nhịp. `App.vue` chỉ nhận kho khi đã qua bước mã (`MFA_CHALLENGE_VERIFIED`).
- Test O10 là sổ kiểm mọi khóa trên máy: khóa mới chưa xếp loại thì đỏ, khóa thuộc loại phải dọn thì thử qua năm đường đổi người. H1 và H2 đều do một đường đổi người mới (D1) bỏ sót thứ mà đường cũ có dọn.
- `stores/notes.ts` › `sessionMark()`: khung soạn biết ghi chú đang tạo thuộc phiên nào.

**Không đổi:** thuật toán mật khẩu, dạng bản mã, quyền, máy chủ, bảng dữ liệu.

## Giới hạn còn lại

- **Phần cũ không rõ của ai thì chưa ai lấy lại được**, kể cả người viết và kể cả khi còn vào được tài khoản. Sir nhận ngày 2026-12-29, với điều kiện giữ riêng và không tự xóa. Nặng nhất với người từng đăng nhập rồi thoát, sau đó viết ghi chú không đăng nhập: cập nhật xong mở app thấy trống
  và một câu báo. Hướng đang xét: ai mở được thư mục bảo mật bằng mật khẩu của nó thì lấy lại được đúng thư mục đó (Astra gợi ý).
- **Kho của 2.5.0, A đã đăng xuất (hoặc tắt Chrome rồi mở app một lần mà không đăng nhập):** phần A **tự sửa** lúc mất mạng trên ghi chú, sự kiện có sẵn cũng bị giữ riêng, vì trên đĩa nó giống hệt phần người khác sửa. Bản trên mây còn nguyên; phần sửa không mất, nhưng bản này chưa lấy lại được. Còn đăng nhập tới lần cuối dùng bản cũ, hoặc đã dùng 2.5.1 lúc sửa, thì không bị.
- Lỗi tìm thấy tiếp ở vòng 11 (tắt hẳn Chrome, hộp thoại đang mở): `QC11-drafts-on-disk.spec.md`.
- Còn từ các bản trước, chưa sửa ở đây: ra vào thật nhanh lúc máy chủ chậm có thể bị đẩy ra (N3, N4 của QC10); đăng xuất đúng lúc thư mục mới còn đang tạo mà máy chủ treo thì mất tên thư mục (N5). Không mất ghi chú nào.
