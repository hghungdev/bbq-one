export const NOTES_CACHE_KEY = 'notes_cache'
/** Bodies tách cache — schema 1 note : N body. */
export const NOTE_BODIES_CACHE_KEY = 'note_bodies_cache'
export const FOLDERS_CACHE_KEY = 'folders_cache'
export const LAST_SYNC_KEY = 'last_sync'
export const BOOKMARKS_CACHE_KEY = 'bookmarks_cache'
export const ACTIVE_TAB_KEY = 'active_tab'
/** SHA-256 hex của tree bookmark đã sync lên Supabase lần cuối (manual hoặc auto). */
export const BOOKMARK_LAST_TREE_HASH_KEY = 'bookmark_last_tree_hash'
/** B3: lượt khôi phục bookmark đang chạy, hoặc kết quả chưa kịp báo (services/bookmarkRestore.service.ts). */
export const BBQ_BOOKMARK_RESTORE_KEY = 'bbqone_bookmark_restore'

/** Chuột phải icon → mở popup tới route này (login hoặc dashboard). */
export const BBQ_PENDING_ROUTE_KEY = 'bbq_pending_route'
/** Đồng bộ với background để đổi nhãn context menu (Login vs Dashboard). */
export const BBQ_AUTH_LOGGED_IN_KEY = 'bbq_auth_logged_in'

/** Ngôn ngữ giao diện người dùng đã chọn ('en' | 'vi'). */
export const UI_LANG_KEY = 'ui_lang'

/** X2: `true` = màn chào lần đầu đã xem (hoặc không cần: đã có dữ liệu / đã đăng nhập) — không hiện lại. */
export const BBQ_WELCOME_SEEN_KEY = 'bbqone_welcome_seen'

/** S12: gợi ý thanh địa chỉ (`bbq …`) — 'full' | 'title' | 'off' (utils/omniboxNotes `parseOmniboxMode`). */
export const BBQ_OMNIBOX_MODE_KEY = 'bbqone_omnibox_mode'

/** L1: hiện ngày âm lịch trong tab Lịch — chỉ `false` mới là tắt (stores/calendarPrefs `parseLunarEnabled`). */
export const BBQ_LUNAR_CALENDAR_KEY = 'bbqone_lunar_calendar'

/** Theme popup: 'light' | 'dark' — đồng bộ chrome.storage.local, áp vào html[data-theme]. */
export const BBQ_UI_THEME_KEY = 'bbqone_ui_theme'

/**
 * chrome.storage.session: ngày (YYYY-MM-DD) của banner “1 ngày trước” user đã đóng.
 * Xóa khi SIGNED_IN để banner hiện lại sau lần đăng nhập tiếp theo.
 */
export const CALENDAR_UPCOMING_BANNER_DISMISSED_SESSION_KEY =
  'bbqone_calendar_upcoming_banner_dismissed'

/** Undo 5s: xóa thật khi đóng popup hoặc flush sau khi context bị kill. */
export const BBQ_PENDING_DELETE_COMMITS_KEY = 'bbqone_pending_delete_commits'

/**
 * chrome.storage.session: nháp của khung soạn (tiền tố, mỗi thứ chưa lưu một khóa) — lưới đỡ khi popup bị kill
 * trước khi debounce-save 2s kịp chạy. Khôi phục + xóa ở lần mở popup sau.
 */
export const BBQ_NOTE_DRAFT_SESSION_KEY = 'bbqone_note_editor_draft'

/** User id sở hữu local data hiện tại (cache + bbqone_local_*). null/absent = anonymous/chưa từng login. */
export const BBQ_DATA_OWNER_USER_ID_KEY = 'bbqone_data_owner_user_id'
/**
 * A2: kho đang mở (cache + bbqone_local_*) là của người đang đăng nhập này. Mở app không có phiên mà còn dấu = phiên mất lúc app đóng → cất kho đi.
 * D1: '' = phần của người trước đã cất, kho từ đó là của lúc chưa đăng nhập. Không có khóa này = kho do bản ≤ 2.5.1 để lại, hoặc chưa ai đăng nhập.
 */
export const BBQ_ACCOUNT_ROWS_KEY = 'bbqone_account_rows'
/** D6, chrome.storage.session: đã bấm Đăng xuất mà chưa xong (popup tự đóng khi bấm ra ngoài) → lần mở sau làm nốt. Hết phiên là khóa này cũng hết. */
export const BBQ_SIGNING_OUT_KEY = 'bbqone_signing_out'
export const BBQ_OWN_WRITES_KEY = 'bbqone_own_writes'
/** Lần đổi khóa thư mục đã gửi mà chưa nghe trả lời (services/localFirst/folderKeyChanges.ts). */
export const BBQ_FOLDER_KEY_CHANGES_KEY = 'bbqone_folder_key_changes'
/** Phần chưa gửi của từng tài khoản, cất lúc người đó đăng xuất hoặc người khác đăng nhập: Record<userId, ForeignStash>. */
export const BBQ_FOREIGN_STASH_KEY = 'bbqone_foreign_stash_v1'
/** QC10: phần chưa gửi do bản ≤ 2.5.1 để lại mà không rõ của ai (services/localFirst/oldStore.service.ts). */
export const BBQ_OLD_ROWS_KEY = 'bbqone_old_rows'

/** A3: salt + số vòng mà thư mục bảo mật từng dùng — đủ để dẫn lại khóa cũ từ mật khẩu cũ, tự nó không mở được gì (services/formerSalts.service.ts). */
export const BBQ_FORMER_SALTS_KEY = 'bbqone_former_salts'
/** Q1, A3: mọi nháp của khung soạn, mỗi cái ghi tên tài khoản — nằm trên đĩa để tắt hẳn Chrome cũng còn (services/noteDraft.service.ts). */
export const BBQ_HELD_DRAFTS_KEY = 'bbqone_held_drafts'

/** B1: trạng thái sao lưu ra file — công tắc tự động, lần sao lưu gần nhất + dấu SHA-256, ngày đã kiểm, lần khôi phục. */
export const BBQ_BACKUP_STATE_KEY = 'bbqone_backup_state'
/** S3: mã hóa file sao lưu đang bật — khóa công khai + khóa bí mật ĐÃ bọc bằng mật khẩu (không bao giờ có mật khẩu). */
export const BBQ_BACKUP_CRYPTO_KEY = 'bbqone_backup_crypto'
/** B1: đổi mỗi lần khôi phục từ file — trang BBQOne khác đang mở thấy thì tải lại (RAM cũ không được ghi đè). */
export const BBQ_RESTORE_EPOCH_KEY = 'bbqone_restore_epoch'
