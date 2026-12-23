import { AUTH_SESSION_DEADLINE_KEY, SESSION_LOGIN_TIMEOUT_MS } from '@/constants/auth'
import { createDetachedAuthClient, supabase } from './supabase'

/** SEC15: mật khẩu đã đổi nhưng không nhận được phiên mới (mạng rớt đúng lúc) — phiên cũ đã bị thu hồi. */
export const PASSWORD_CHANGED_RELOGIN = 'Đã đổi mật khẩu. Hãy đăng nhập lại bằng mật khẩu mới.'

export async function setLoginDeadline(): Promise<void> {
  await chrome.storage.session.set({
    [AUTH_SESSION_DEADLINE_KEY]: Date.now() + SESSION_LOGIN_TIMEOUT_MS,
  })
}

export async function getLoginDeadline(): Promise<number | null> {
  const r = await chrome.storage.session.get(AUTH_SESSION_DEADLINE_KEY)
  const v = r[AUTH_SESSION_DEADLINE_KEY]
  return typeof v === 'number' ? v : null
}

export async function clearLoginDeadline(): Promise<void> {
  await chrome.storage.session.remove(AUTH_SESSION_DEADLINE_KEY)
}

export const authService = {
  async login(email: string, password: string) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })
    if (error) throw error
    await setLoginDeadline()
    return data
  },

  async logout(): Promise<void> {
    await supabase.auth.signOut()
    await clearLoginDeadline()
    await chrome.storage.session.clear()
    /* Không gọi local.clear(): hành vi cũ xóa hết cache offline trong local. Chỉ gỡ key auth legacy (sb-*) nếu còn. */
    const all = await chrome.storage.local.get(null)
    const legacy = Object.keys(all).filter(
      (k) => k.startsWith('sb-') || k.includes('supabase.auth'),
    )
    if (legacy.length > 0) {
      await chrome.storage.local.remove(legacy)
    }
  },

  async getSession() {
    const { data } = await supabase.auth.getSession()
    return data.session
  },

  /**
   * SEC15: đổi mật khẩu trên một client TẠM — đăng nhập lại bằng mật khẩu hiện tại (kiểm mật khẩu cũ + phiên mới < 24 giờ),
   * nhập mã 2FA nếu tài khoản bật, đổi mật khẩu (máy chủ thu hồi mọi phiên khác), rồi mới đưa phiên của client tạm vào
   * client chính. Hỏng ở bước nào thì bỏ client tạm — phiên đang dùng không bị đụng.
   */
  async changePassword(params: {
    email: string
    currentPassword: string
    newPassword: string
    mfaCode?: string
  }): Promise<void> {
    const probe = createDetachedAuthClient()
    const { error: signErr } = await probe.auth.signInWithPassword({
      email: params.email,
      password: params.currentPassword,
    })
    if (signErr) {
      const msg = signErr.message ?? ''
      if (/invalid login|invalid credentials|invalid email or password/i.test(msg)) {
        throw new Error('Mật khẩu hiện tại không đúng.')
      }
      throw new Error(signErr.message || 'Không xác minh được mật khẩu hiện tại.')
    }
    let fresh: { access_token: string; refresh_token: string }
    try {
      const { data: aal } = await probe.auth.mfa.getAuthenticatorAssuranceLevel()
      if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
        const { data: factors, error: listErr } = await probe.auth.mfa.listFactors()
        const factorId = factors?.totp[0]?.id
        if (listErr || !factorId) throw new Error(listErr?.message || 'No verified authenticator')
        const { error: mfaErr } = await probe.auth.mfa.challengeAndVerify({ factorId, code: (params.mfaCode ?? '').trim() })
        if (mfaErr) throw new Error(mfaErr.message || 'Invalid code')
      }
      const { error: upErr } = await probe.auth.updateUser({
        password: params.newPassword,
        current_password: params.currentPassword,
      })
      if (upErr) throw new Error(upErr.message || 'Không cập nhật được mật khẩu mới.')
      const { data } = await probe.auth.getSession()
      if (!data.session) throw new Error(PASSWORD_CHANGED_RELOGIN)
      fresh = { access_token: data.session.access_token, refresh_token: data.session.refresh_token }
    } catch (e) {
      // Bỏ phiên tạm (chỉ phiên này — scope 'local'); lỗi ở đây không được che lỗi gốc.
      await probe.auth.signOut({ scope: 'local' }).catch(() => {})
      throw e
    }
    // Mật khẩu ĐÃ đổi; phiên cũ của client chính đã bị máy chủ thu hồi → nhận phiên mới.
    const { error: adoptErr } = await supabase.auth.setSession(fresh)
    if (adoptErr) throw new Error(PASSWORD_CHANGED_RELOGIN)
    await setLoginDeadline()
  },
}
