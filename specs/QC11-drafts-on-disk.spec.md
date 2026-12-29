# QC11 — Tắt hẳn Chrome khi chữ chưa lưu xong; hộp thoại đang mở khi người dùng đổi (2.5.2)

> Vòng kiểm độc lập 11 trên `f7cad22` và `e036410`. Test: `QC11-drafts-on-disk.test.mjs`, `e2e/qc11.mjs`. Hai lỗi lộ chữ H1, H2 cùng vòng: xem `QC10-old-store.spec.md`.

| Lỗi | Trước | Nay |
|---|---|---|
| **Q1** (11B; có từ các bản trước, **mất chữ thật**) Tắt hẳn Chrome khi chữ mới chỉ nằm trong nháp: máy chủ treo dưới 12 giây, hết phiên lúc ghi chú đang tạo (không giới hạn thời gian), hoặc trong khoảng 2 giây sau phím cuối | Nháp chỉ ở `chrome.storage.session`, tắt Chrome là hết | Nháp nào cũng có thêm một bản trên đĩa, mang tên tài khoản như phần chưa gửi. Đúng người đó đăng nhập lại thì áp; người khác không thấy |
| **H5** (11A; **lộ chữ**) Hai cửa sổ, A đăng xuất ở cửa sổ 1, cửa sổ 2 đang mở một hộp hay form → chữ của A ở lại, có chỗ ở lại cả sau khi B vào: hộp "Xung đột đồng bộ", form sửa sự kiện, ô tìm trong Lịch. Writer tìm thêm: mật khẩu gõ dở và link lịch riêng trong Cài đặt, tab Mật khẩu, hộp chọn sự kiện khi đồng bộ | Quên hàng trong store, nhưng chữ nằm trong trạng thái riêng của component | `composables/onAccountLeft`: đổi người là đóng mọi hộp và dựng lại các tab |
| **H6** (11A; có từ các bản trước) Xác thực hai bước vừa bật ở máy khác → máy này không hỏi mã, mọi thư mục và ghi chú biến khỏi màn hình và khỏi máy, không báo gì; chữ chưa lưu của ghi chú đó bị coi là của ghi chú đã xóa | Phiên lưu ở đây chưa ghi là có hai bước. Hỏi máy chủ thì biết, nhưng sự kiện phiên cũ đến ngay sau lại ghi đè. Máy chủ giấu mọi hàng mà không báo lỗi (migration 019), app tin là đã xóa hết | Điều máy chủ đã nói được giữ tới khi có phiên đã nhập mã. Danh sách về trống trong khi ở đây đang có hàng thì hỏi máy chủ trước (`auth.trustEmpty`); hỏi không được thì giữ nguyên |
| **H7** (11A; có từ các bản trước) Như H6 nhưng app đang đóng: service worker gửi nền trước khi ai mở app → chữ sửa đang chờ bị coi là xung đột, rút khỏi ghi chú, vào hộp | "Không có hàng này" được hiểu là đã bị xóa | `mfaService.hidesRows()`: trước khi kết luận hàng không còn, hoặc không có thư mục bảo mật nào, thì hỏi máy chủ. Bị giấu hoặc hỏi không được thì giữ nguyên, chờ. App đang mở thì hỏi mã ngay |
| **Q2** (11B; do phần sửa Q1 sinh ra, chưa phát hành) Chữ đã lên máy chủ, tắt Chrome trước khi nghe trả lời, máy khác xóa chữ đó → mở lại thì chữ đã xóa sống lại, đè bản mới | "Nháp gồm đủ chữ của bản đang có" được coi là viết tiếp; máy khác xóa bớt chữ cũng ra như vậy | Chỉ coi là viết tiếp khi bản đang có do chính máy này gửi (sổ lượt gửi). Không thì theo giờ, bản thua vào hộp. Áp cho cả ghi chú mới: nơi khác đã đổi tên thì giữ tên đó |
| **Q3** (11B; có từ các bản trước, **mất chữ thật**) Ghi chú mới chưa lên máy chủ mà thư mục của nó bị xóa ở máy khác → nháp bị bỏ, không báo. Đã xuống kho máy thì còn trên đĩa nhưng không hiện, không gửi được | Không thấy thư mục thì coi như xong với nháp | Cả tên lẫn nội dung vào hộp "Xung đột đồng bộ" rồi mới gỡ; không cất được thì để nguyên. Hộp có nút sao chép trọn chữ cho bản không còn chỗ khôi phục (trước chỉ xem được 160 ký tự đầu) |
| **H9** (11A; có từ các bản trước, **mất chữ thật**) Đang gõ vào ghi chú cũ, lượt lưu còn treo thì phiên hết (hoặc app chuyển sang hỏi mã hai bước) → chữ và tên đang gõ mất cả ở nháp | Ghi chú rời bộ nhớ khi phiên hết; lượt lưu muộn không thấy hàng thì trả về êm, hàng đợi tưởng đã lưu rồi xóa nháp | Khung soạn biết chữ mình giữ thuộc phiên nào. Phiên đổi thì buông hết, không coi lượt nào của phiên cũ là "đã lưu", nháp ở lại chờ đúng người |
| **H8** (11A; do phần sửa Q3 sinh ra, chưa phát hành) Đăng nhập khi danh sách thư mục tới muộn → ghi chú vừa gửi lên bị coi là không còn thư mục, bị xóa khỏi máy chủ | Kết luận từ danh sách vừa tải, là bản chụp cũ | Hỏi thẳng máy chủ đúng id đó (`notesService.isGone`), sau khi xem kho chờ gửi; hỏi không được thì để nguyên. **Chỉ gỡ trên máy, không bao giờ xóa trên máy chủ.** Danh sách thư mục cũ hơn lượt gửi thì tải lại |
| **S3** (11B; có từ các bản trước, **chữ bảo mật nằm trên đĩa ở dạng đọc được**) Thư mục bảo mật bị xóa ở máy khác trong lúc đang mở khóa ở đây, còn chữ chưa gửi | Thư mục rời danh sách thì bị coi là thư mục thường | Nhớ thư mục bảo mật đã thấy trong phiên (`folders.goneSecure`): vẫn niêm phong bằng khóa của nó |
| **Q7** (Writer, 11A rà mã) Chữ chỉ còn ở nháp mà ghi chú hoặc phần nội dung đó đã bị xóa ở máy khác → nháp bị bỏ | Thấy danh sách không có thì coi như xong | Hỏi máy chủ; đúng là không còn thì chữ vào hộp. Chính người dùng xóa ghi chú ở đây thì nháp đi theo |
| **H7, tiếp** Tạo sự kiện, ghi chú, thư mục đúng lúc máy chủ bắt đầu đòi mã → báo "chưa lưu được" | Bị từ chối (42501) coi như lỗi hẳn | Giữ trên máy như khi mất mạng, hỏi mã, nhập xong thì gửi |
| **B1** (11B; chỉ có ở `e036410`) Đăng nhập ngay tại tab Dấu trang, xóa một bản sao lưu, Hoàn tác → dòng không hiện lại | Bộ lọc tên chủ của H2 coi hàng của lúc chưa đăng nhập là của người khác | Hàng của lúc chưa đăng nhập theo người vừa đăng nhập |
| Writer tự tìm: vừa đăng xuất, kho chưa cất xong mà mở tab Dấu trang → bản sao lưu chưa gửi của A có thể hiện như của khách | | Kho chưa cất xong thì chưa hiện; cất xong nạp lại |

## Cách làm

- `services/noteDraft.service.ts`: `saveNoteDraft` ghi cả hai nơi (`bbqone_held_drafts` trên đĩa), `clearNoteDraft` gỡ cả hai. Nháp chờ mở khóa thư mục (A3) mang dấu `waiting`: đăng xuất không xóa. Đổi khóa thư mục thì bản trên đĩa cũng được mã hóa lại, không đè bản mới hơn.
- **Không đưa thêm chữ đọc được xuống đĩa so với trước:** thư mục bảo mật và tài khoản mã hóa ghi bản mã; thư mục thường của tài khoản không mã hóa thì ghi chú đó vốn đã nằm trên đĩa. Chưa biết tài khoản có mã hóa không (`notes.plainMayStay()` = false) thì nháp chữ thường chỉ ở bộ nhớ phiên như cũ.
- Người dùng chọn đăng xuất (đã được hỏi nếu còn chữ chưa lưu): `dropDraftsAtSignOut()` gỡ nháp của họ khỏi đĩa. Nháp của tài khoản khác ở lại.
- Khung soạn ghi chú không dựng lại khi đổi người: nó còn phải làm nốt việc cho người vừa ra và đã tự dọn chữ của mình (QC10 E2, S1).

## Giới hạn còn lại

- Chrome bị tắt đột ngột (mất điện, treo máy) trong khoảng 0,3 giây sau phím cuối: mất tối đa phần chữ của khoảng đó.
- Thư mục **bảo mật** bị xóa ở máy khác khi ở đây còn chữ chưa gửi trong đó: chữ nằm lại trên đĩa ở dạng bản mã, chưa có đường mở ra, và app không báo.
- Hết phiên lúc form sự kiện đang gõ dở mà chưa bấm Lưu: form đóng, như khi đóng popup.
- Nháp chữ thường nằm trên đĩa máy này, rồi **máy khác** mới bật bảo mật cho thư mục đó: tới khi mở khóa ở đây, chữ của nháp vẫn ở dạng đọc được trong hồ sơ Chrome.
