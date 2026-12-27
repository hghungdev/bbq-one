import { computed, nextTick, ref, watch } from 'vue'
import { isSupabaseConfigured, missingEnvHint } from '@/env'
import { useAuthStore } from '@/stores/auth'
import { useLangStore } from '@/stores/uiLang'
import { authErrorKind, formatAuthErrorMessage } from '@/utils/authErrors'

/** U41: phần chung của hộp đăng nhập và trang Login. */
export function useLoginForm(focusPassword: () => void) {
  const auth = useAuthStore()
  const { t } = useLangStore()

  const email = ref('')
  const password = ref('')
  const loading = ref(false)
  const error = ref<string | null>(null)
  const initWarning = computed(() => (auth.initError ? formatAuthErrorMessage(auth.initError, t) : null))

  // Bắt đầu gõ mật khẩu mới thì lời báo cũ hết đúng.
  watch(password, (v) => {
    if (v !== '') error.value = null
  })

  async function submit(): Promise<void> {
    error.value = null
    if (!isSupabaseConfigured) {
      error.value = missingEnvHint
      return
    }
    loading.value = true
    let retype = false
    try {
      // S2: tài khoản bật 2FA → màn hình chuyển sang bước nhập mã (auth.mfaPending).
      await auth.login(email.value.trim(), password.value)
      password.value = ''
    } catch (e) {
      error.value = formatAuthErrorMessage(e, t)
      // Sai thông tin → xóa mật khẩu, bắt nhập lại từ đầu. Mất mạng thì giữ: người dùng không gõ sai gì.
      retype = authErrorKind(e) === 'credentials'
      if (retype) password.value = ''
    } finally {
      loading.value = false
    }
    if (!retype) return
    await nextTick() // ô đang khóa lúc gửi — chờ mở lại rồi mới focus được
    focusPassword()
  }

  return { email, password, loading, error, initWarning, submit }
}
