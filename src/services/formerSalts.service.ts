import { BBQ_FORMER_SALTS_KEY } from '@/constants/storage'
import { FORMER_SALTS_LOCK, withWebLock } from '@/utils/webLock'

/**
 * A3: mật khẩu thư mục bảo mật đổi ở nơi khác mà máy này còn chữ mang khóa cũ (nháp, bản chưa gửi, bản cất). Khóa cũ chỉ nằm trong RAM, đóng cửa sổ là mất, nên máy nhớ lại
 * salt + số vòng: người dùng gõ mật khẩu cũ thì dẫn lại được khóa. Không nhớ khóa, không nhớ bản kiểm mật khẩu.
 */
export interface FormerSalt {
  salt: string
  iterations: number
}
const KEEP = 5

async function readAll(): Promise<Record<string, FormerSalt[]>> {
  const raw: unknown = (await chrome.storage.local.get(BBQ_FORMER_SALTS_KEY))[BBQ_FORMER_SALTS_KEY]
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, FormerSalt[]>) : {}
}

export async function formerSalts(folderId: string): Promise<FormerSalt[]> {
  return (await readAll())[folderId] ?? []
}

export function rememberFormerSalt(folderId: string, { salt, iterations }: FormerSalt): Promise<void> {
  return withWebLock(FORMER_SALTS_LOCK, async () => {
    const all = await readAll()
    const next = [{ salt, iterations }, ...(all[folderId] ?? []).filter((s) => s.salt !== salt)].slice(0, KEEP)
    await chrome.storage.local.set({ [BBQ_FORMER_SALTS_KEY]: { ...all, [folderId]: next } })
  })
}

export function forgetFormerSalts(folderId: string): Promise<void> {
  return withWebLock(FORMER_SALTS_LOCK, async () => {
    const { [folderId]: _gone, ...rest } = await readAll()
    await chrome.storage.local.set({ [BBQ_FORMER_SALTS_KEY]: rest })
  })
}
