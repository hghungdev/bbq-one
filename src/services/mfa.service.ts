import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { withTimeout } from '@/utils/withTimeout'

/**
 * S2: xác thực 2 bước TOTP (tùy chọn). Phiên `aal1` của tài khoản đã có factor xác minh = CHƯA đăng nhập xong — máy chủ
 * cũng chặn (policy RESTRICTIVE `mfa_aal2_if_enrolled`, migration 019).
 */
export interface TotpEnrollment {
  factorId: string
  /** `data:image/svg+xml…` — CSP `img-src 'self' data:` cho phép. */
  qrCode: string
  /** Chuỗi bí mật — nhập tay vào app xác thực; lưu nơi an toàn = cách thêm lại khi mất điện thoại. */
  secret: string
}

/**
 * supabase-js ghép `data:image/svg+xml;utf-8,` + SVG THÔ (chưa mã hóa) — ký tự `#` (màu) trong SVG cắt data URL thành
 * fragment → ảnh hỏng. Mã hóa lại phần SVG.
 */
function svgDataUrl(qr: string): string {
  const svg = qr.replace(/^data:image\/svg\+xml;[^,]*,/, '')
  return svg.trimStart().startsWith('<') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : qr
}

function fail(error: { message?: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback)
}

const ASK_MS = 8_000

/** Nhiều hàng cùng hỏi một lúc thì chỉ hỏi máy chủ một lần. */
let hiddenAsk: { at: number; answer: Promise<boolean> } = { at: 0, answer: Promise.resolve(false) }

export const mfaService = {
  /**
   * QC10: phiên NÀY còn chờ mã 2 bước không — đọc thẳng từ chính nó: không gọi mạng, không hỏi lại kho, không có nhánh "đọc lỗi thì coi như không chờ". Dùng ở nơi quyết định kho là
   * của ai. Đọc không ra mức xác thực mà tài khoản có 2FA → còn chờ.
   */
  pendingIn(session: Session): boolean {
    return !!session.user?.factors?.some((f) => f.status === 'verified') && mfaService.levelIn(session) !== 'aal2'
  },

  /** Mức xác thực ghi trong chính phiên này; đọc không ra → null. */
  levelIn(session: Session): string | null {
    try {
      const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
      return (JSON.parse(atob(payload)) as { aal?: string }).aal ?? null
    } catch {
      return null
    }
  },

  /** Có factor đã xác minh mà phiên mới aal1. Không truyền JWT → chỉ đọc phiên đã lưu, KHÔNG gọi mạng (dùng được trong SW). */
  async isPending(): Promise<boolean> {
    try {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      if (error || !data) return false
      return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2'
    } catch {
      return false
    }
  },

  /** `aal` của phiên đã lưu ('aal1' | 'aal2' | null) — không gọi mạng. */
  async currentLevel(): Promise<string | null> {
    try {
      const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      return data?.currentLevel ?? null
    } catch {
      return null
    }
  },

  /** Nơi có giao diện đặt vào: hỏi mã ngay khi biết máy chủ đang giấu hàng. */
  onHidden: null as (() => void) | null,
  /**
   * H7: tài khoản có hai bước mà phiên này chưa nhập mã → máy chủ giấu mọi hàng, trả lời y như chúng đã bị xóa (migration 019). Hỏi trước khi kết luận "không còn trên máy chủ".
   * Hỏi không được thì ném: chưa biết thì không kết luận.
   */
  async hidesRows(): Promise<boolean> {
    if ((await mfaService.currentLevel()) === 'aal2') return false
    if (Date.now() - hiddenAsk.at > 5_000) hiddenAsk = { at: Date.now(), answer: mfaService.listVerifiedTotp().then((l) => l.length > 0) }
    const hidden = await hiddenAsk.answer
    if (hidden) mfaService.onHidden?.()
    return hidden
  },

  /** Factor TOTP đã xác minh (gọi máy chủ — thấy cả 2FA vừa bật ở máy khác). */
  async listVerifiedTotp(): Promise<{ id: string }[]> {
    // Có hạn chờ: gửi nền giữ khóa đồng bộ trong lúc hỏi, câu hỏi treo thì mọi thứ chờ gửi treo theo.
    const { data, error } = await withTimeout(supabase.auth.mfa.listFactors(), ASK_MS, '2-step status timed out')
    if (error || !data) fail(error, 'Could not load 2-step verification status')
    return data.totp.map((f) => ({ id: f.id }))
  },

  async verify(code: string, factorId?: string): Promise<void> {
    const id = factorId ?? (await mfaService.listVerifiedTotp())[0]?.id
    if (!id) throw new Error('No verified authenticator')
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: id, code: code.trim() })
    if (error) fail(error, 'Invalid code')
  },

  async enrollTotp(): Promise<TotpEnrollment> {
    // Lần bật trước bỏ dở để lại factor chưa xác minh → gỡ trước (không để rác, không vướng trùng tên).
    const { data: list } = await supabase.auth.mfa.listFactors()
    for (const f of list?.all ?? []) {
      if (f.factor_type === 'totp' && f.status !== 'verified') await mfaService.unenroll(f.id)
    }
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: `BBQOne ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    })
    if (error || !data) fail(error, 'Could not start 2-step verification')
    return { factorId: data.id, qrCode: svgDataUrl(data.totp.qr_code), secret: data.totp.secret }
  },

  async unenroll(factorId: string): Promise<void> {
    const { error } = await supabase.auth.mfa.unenroll({ factorId })
    if (error) fail(error, 'Could not remove authenticator')
  },
}
