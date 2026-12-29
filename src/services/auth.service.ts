import type { Session } from '@supabase/supabase-js'
import { AUTH_SESSION_DEADLINE_KEY, SESSION_LOGIN_TIMEOUT_MS } from '@/constants/auth'
import { BBQ_SIGNING_OUT_KEY } from '@/constants/storage'
import { createDetachedAuthClient, supabase } from './supabase'
import { draftsOfOtherAccounts, dropDraftsAtSignOut } from '@/services/noteDraft.service'
import { chromeSessionStorageAdapter } from '@/utils/storage'
import { SIGN_OUT_LOCK, withWebLock } from '@/utils/webLock'

/** SEC15: mật khẩu đã đổi nhưng không nhận được phiên mới (mạng rớt đúng lúc) — phiên cũ đã bị thu hồi. */
export const PASSWORD_CHANGED_RELOGIN = 'Đã đổi mật khẩu. Hãy đăng nhập lại bằng mật khẩu mới.'

/** SEC15b: lỗi đổi mật khẩu có mã — store dịch sang ngôn ngữ giao diện theo `code`. */
export type PasswordChangeErrorCode = 'wrongCurrent' | 'mfaRequired' | 'relogin' | 'uncertain'
export class PasswordChangeError extends Error {
  readonly code: PasswordChangeErrorCode
  constructor(code: PasswordChangeErrorCode, message: string) {
    super(message)
    this.name = 'PasswordChangeError'
    this.code = code
  }
}
/** SEC15b: không biết máy chủ đã đổi hay chưa (mất phản hồi). */
export const PASSWORD_CHANGE_UNCERTAIN =
  'Không chắc mật khẩu đã đổi hay chưa (lỗi mạng). Hãy thử đăng nhập bằng mật khẩu mới; không được thì dùng mật khẩu cũ.'
const ADOPT_ATTEMPTS = 3
const ADOPT_RETRY_MS = 400

/** SEC15b: `setSession` gọi mạng — thử lại vài lần trước khi bảo người dùng đăng nhập lại. */
async function adoptSession(fresh: { access_token: string; refresh_token: string }): Promise<boolean> {
  for (let i = 0; i < ADOPT_ATTEMPTS; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, ADOPT_RETRY_MS))
    try {
      const { error } = await supabase.auth.setSession(fresh)
      if (!error) return true
    } catch {
      /* ném lỗi (mạng / kho) = một lần hỏng — thử tiếp */
    }
  }
  return false
}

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

/** Phiên lưu trên máy, đọc thẳng — không chờ làm mới phiên (mở popup lúc mất mạng / máy chủ chậm). */
async function storedSession(): Promise<Partial<Session> | null> {
  const key = (supabase.auth as unknown as { storageKey?: string }).storageKey
  if (!key) return null
  try {
    return JSON.parse((await chromeSessionStorageAdapter.getItem(key)) ?? 'null') as Partial<Session> | null
  } catch {
    return null
  }
}

/** Máy chủ thu hồi mọi phiên của người này, ở mọi máy. Vé vào đã hết hạn thì xin vé mới (client tạm, không đụng phiên trên máy) rồi mới thu hồi được. */
async function revokeOnServer(old: Partial<Session>): Promise<void> {
  let token = old.access_token
  if ((old.expires_at ?? 0) * 1000 < Date.now() + 10_000 && old.refresh_token) {
    token = (await createDetachedAuthClient().auth.refreshSession({ refresh_token: old.refresh_token })).data.session?.access_token
  }
  if (token) await supabase.auth.admin.signOut(token, 'global')
}
/** D6: phần còn lại của lần đăng xuất trước, đang chạy nền. Đăng nhập phải chờ nó: lệnh thu hồi tới sau thì thu hồi luôn cả phiên mới. */
let signingOut: Promise<unknown> = Promise.resolve()
const atMost = (ms: number, work: Promise<unknown>): Promise<unknown> => Promise.race([work.catch(() => undefined), new Promise((r) => setTimeout(r, ms))])

export const authService = {
  async login(email: string, password: string) {
    await signingOut
    await withWebLock(SIGN_OUT_LOCK, async () => {}) // … cả khi đăng xuất ở cửa sổ khác
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })
    if (error) throw error
    await chrome.storage.session.remove(BBQ_SIGNING_OUT_KEY)
    await setLoginDeadline()
    return data
  },

  /**
   * D6: phiên trên máy bị xóa TRƯỚC, báo máy chủ sau và không bắt chờ — trước đây máy chủ treo mà popup bị đóng thì vẫn còn đăng nhập. Phiên đã rời kho thì lượt làm mới
   * phiên còn dở (ở cửa sổ nào cũng vậy) tự bỏ kết quả, không ghi lại được.
   */
  async logout(): Promise<void> {
    // M4: hỏi trước khi signOut — sau đó cửa sổ đã quên mình là ai.
    const waiting = await draftsOfOtherAccounts().catch(() => ({}))
    const old = await storedSession()
    await chrome.storage.session.clear()
    if (Object.keys(waiting).length > 0) await chrome.storage.session.set(waiting)
    await dropDraftsAtSignOut().catch(() => {})
    /* Không gọi local.clear(): hành vi cũ xóa hết cache offline trong local. Chỉ gỡ key auth legacy (sb-*) nếu còn. */
    const all = await chrome.storage.local.get(null)
    const legacy = Object.keys(all).filter(
      (k) => k.startsWith('sb-') || k.includes('supabase.auth'),
    )
    if (legacy.length > 0) {
      await chrome.storage.local.remove(legacy)
    }
    // Không còn phiên → lệnh này không gọi mạng, chỉ báo cho app và các cửa sổ khác.
    const told = atMost(8_000, supabase.auth.signOut({ scope: 'local' }))
    signingOut = withWebLock(SIGN_OUT_LOCK, () => Promise.all([told, atMost(8_000, old ? revokeOnServer(old) : Promise.resolve())]))
    await atMost(2_000, told)
  },

  async getSession() {
    const { data } = await supabase.auth.getSession()
    return data.session
  },

  /** T1: ai đang đăng nhập. */
  async storedUserId(): Promise<string | null> {
    const id: unknown = (await storedSession())?.user?.id
    return typeof id === 'string' ? id : null
  },

  /**
   * SEC15: đổi mật khẩu trên một client TẠM — đăng nhập lại bằng mật khẩu hiện tại (kiểm mật khẩu cũ + phiên mới < 24 giờ),
   * nhập mã 2FA nếu tài khoản bật, đổi mật khẩu (máy chủ thu hồi mọi phiên khác), rồi mới đưa phiên của client tạm vào
   * client chính. Hỏng ở bước nào thì bỏ client tạm — phiên đang dùng không bị đụng.
   * SEC15b: riêng khi mất phản hồi của `updateUser` thì GIỮ phiên tạm và đưa vào client chính (có thể máy chủ đã đổi).
   * Y2: máy chủ đã đổi xong thì cũng không bao giờ đăng xuất phiên tạm — đó là phiên duy nhất còn sống.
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
        throw new PasswordChangeError('wrongCurrent', 'Mật khẩu hiện tại không đúng.')
      }
      throw new Error(signErr.message || 'Không xác minh được mật khẩu hiện tại.')
    }
    let fresh: { access_token: string; refresh_token: string }
    let keepProbe = false
    try {
      const { data: aal } = await probe.auth.mfa.getAuthenticatorAssuranceLevel()
      if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') {
        const code = (params.mfaCode ?? '').trim()
        // 2FA vừa bật ở máy khác: máy này chưa hỏi mã → báo cần mã, không gửi mã rỗng.
        if (!code) throw new PasswordChangeError('mfaRequired', 'Cần mã xác thực 2 bước.')
        const { data: factors, error: listErr } = await probe.auth.mfa.listFactors()
        const factorId = factors?.totp[0]?.id
        if (listErr || !factorId) throw new Error(listErr?.message || 'No verified authenticator')
        const { error: mfaErr } = await probe.auth.mfa.challengeAndVerify({ factorId, code })
        if (mfaErr) throw new Error(mfaErr.message || 'Invalid code')
      }
      const { error: upErr } = await probe.auth
        .updateUser({
          password: params.newPassword,
          current_password: params.currentPassword,
        })
        // Y3: ném lỗi (mạng ở tầng fetch) = mất phản hồi — không có `status` → đi nhánh "không chắc" bên dưới.
        .catch(() => ({ error: { message: '', status: undefined } }))
      if (upErr) {
        const rejected = typeof upErr.status === 'number' && upErr.status > 0 && upErr.status < 500
        if (rejected) throw new Error(upErr.message || 'Không cập nhật được mật khẩu mới.')
        // Mất phản hồi: máy chủ có thể ĐÃ đổi và thu hồi phiên chính → phiên tạm là phiên duy nhất còn sống.
        keepProbe = true
        try {
          const { data } = await probe.auth.getSession()
          if (data.session) {
            await adoptSession({ access_token: data.session.access_token, refresh_token: data.session.refresh_token })
          }
        } catch {
          /* best effort — vẫn báo "không chắc" bên dưới */
        }
        throw new PasswordChangeError('uncertain', PASSWORD_CHANGE_UNCERTAIN)
      }
      keepProbe = true
      const { data } = await probe.auth.getSession().catch(() => ({ data: { session: null } }))
      if (!data.session) throw new PasswordChangeError('relogin', PASSWORD_CHANGED_RELOGIN)
      fresh = { access_token: data.session.access_token, refresh_token: data.session.refresh_token }
    } catch (e) {
      // Bỏ phiên tạm (chỉ phiên này — scope 'local'); lỗi ở đây không được che lỗi gốc.
      if (!keepProbe) await probe.auth.signOut({ scope: 'local' }).catch(() => {})
      throw e
    }
    // Mật khẩu ĐÃ đổi; phiên cũ của client chính đã bị máy chủ thu hồi → nhận phiên mới.
    if (!(await adoptSession(fresh))) throw new PasswordChangeError('relogin', PASSWORD_CHANGED_RELOGIN)
    await setLoginDeadline()
  },
}
