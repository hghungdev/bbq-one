import { watch } from 'vue'
import { useAuthStore } from '@/stores/auth'

/**
 * QC11 (H5): gọi `fn` ngay khi người đang dùng app không còn là người trước — đăng xuất, hết phiên, đổi thẳng sang người khác, ở cửa sổ này hay cửa sổ khác. Hộp thoại, form, ô
 * tìm giữ chữ trong trạng thái riêng, quên hàng trong store (settleDataOwner) không đụng tới chúng.
 * Không gọi khi đăng nhập từ lúc chưa đăng nhập (vẫn người đó), khi bỏ dở bước nhập mã, hay khi phiên mở lúc mất mạng vừa đọc được tên.
 */
export function onAccountLeft(fn: () => void): void {
  const auth = useAuthStore()
  watch(
    () => (auth.isAuthenticated ? (auth.user?.id ?? '') : null),
    (now, before) => {
      if (before !== null && !(before === '' && now !== null)) fn()
    },
  )
}
