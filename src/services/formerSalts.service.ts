import { BBQ_FORMER_SALTS_KEY } from '@/constants/storage'
import { FORMER_SALTS_LOCK, withWebLock } from '@/utils/webLock'

/**
 * A3: mật khẩu thư mục bảo mật đổi ở nơi khác mà máy này còn chữ mang khóa cũ (nháp, bản chưa gửi, bản cất). Khóa cũ chỉ nằm trong RAM, đóng cửa sổ là mất, nên máy nhớ lại
 * salt + số vòng: người dùng gõ mật khẩu cũ thì dẫn lại được khóa. Không nhớ khóa, không nhớ bản kiểm mật khẩu.
 * D2: nhớ NGAY khi khóa được dùng ở đây và trước khi danh sách thư mục bị bỏ, không đợi thấy nó đổi: lúc mật khẩu đổi ở máy khác, máy này có thể đang tắt hoặc đã đăng xuất.
 */
export interface FormerSalt {
  salt: string
  iterations: number
}
/** Bỏ bớt một salt là khóa vĩnh viễn chữ còn mang nó → chỉ chặn sổ phình vô hạn; sổ chỉ được quên khi người dùng chọn bỏ (forgetFormerSalts). */
const KEEP = 50

async function readAll(): Promise<Record<string, FormerSalt[]>> {
  const raw: unknown = (await chrome.storage.local.get(BBQ_FORMER_SALTS_KEY))[BBQ_FORMER_SALTS_KEY]
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, FormerSalt[]>) : {}
}

export async function formerSalts(folderId: string): Promise<FormerSalt[]> {
  return (await readAll())[folderId] ?? []
}

/** Hỏng thì chỉ mất đường lấy lại bằng mật khẩu cũ → không bao giờ ném, không chặn việc đang làm. */
export async function rememberFormerSalts(folders: readonly { id: string; is_secure?: boolean; secure_salt?: string | null; pbkdf2_iterations?: number }[]): Promise<void> {
  const used = folders.filter((f) => f.is_secure && f.secure_salt && f.pbkdf2_iterations)
  if (used.length === 0) return
  try {
    await withWebLock(FORMER_SALTS_LOCK, async () => {
      const all = await readAll()
      const next = { ...all }
      for (const { id, secure_salt, pbkdf2_iterations } of used) next[id] = [{ salt: secure_salt!, iterations: pbkdf2_iterations! }, ...(next[id] ?? []).filter((s) => s.salt !== secure_salt)].slice(0, KEEP)
      if (JSON.stringify(next) !== JSON.stringify(all)) await chrome.storage.local.set({ [BBQ_FORMER_SALTS_KEY]: next })
    })
  } catch (e) {
    console.warn('[BBQOne] Former salts not kept:', e)
  }
}

/** `keep`: salt đang dùng — chữ viết từ giờ vẫn mang nó. */
export function forgetFormerSalts(folderId: string, keep: string | null): Promise<void> {
  return withWebLock(FORMER_SALTS_LOCK, async () => {
    const { [folderId]: before = [], ...rest } = await readAll()
    const left = before.filter((s) => s.salt === keep)
    await chrome.storage.local.set({ [BBQ_FORMER_SALTS_KEY]: left.length > 0 ? { ...rest, [folderId]: left } : rest })
  })
}
