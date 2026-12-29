import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import { FOLDERS_CACHE_KEY } from '@/constants/storage'
import { scheduleAutoSync } from '@/services/autoSync.service'
import { rememberRow } from '@/services/guardedUpdate'
import { amendKeyChange, GIVE_UP_MS } from '@/services/localFirst/folderKeyChanges'
import { withPushPaused } from '@/services/localFirst/pushGate'
import { forgetFormerSalts, formerSalts, rememberFormerSalts, type FormerSalt } from '@/services/formerSalts.service'
import { clearNoteDraft, readNoteDrafts, resealDrafts, type NoteDraft } from '@/services/noteDraft.service'
import { RekeyUndecidedError, secureRekeyService, type RekeyResult } from '@/services/secureRekey.service'
import { isRowDirty } from '@/services/sync.service'
import { useAccountCryptoStore } from '@/stores/accountCrypto'
import { useAuthStore } from '@/stores/auth'
import { useFoldersStore } from '@/stores/folders'
import { useNotesStore } from '@/stores/notes'
import { useLangStore } from '@/stores/uiLang'
import type { Folder, Note, NoteBody } from '@/types'
import { openSealedField, sealMemoId } from '@/utils/secureCache'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import { secureFolderPasswordIssue } from '@/utils/passwordStrength'
import { backupsWith, listConflictBackups, nextLocalUpdatedAt } from '@/utils/syncConflict'
import { CONFLICT_BACKUPS_LOCK, withWebLock } from '@/utils/webLock'
import {
  DEFAULT_PBKDF2_ITERATIONS,
  SECURE_VERIFIER_PLAINTEXT,
  decryptField,
  deriveKeyFromPassword,
  encryptField,
  encryptFieldV2,
  generateSalt16,
  isEncryptedEnvelope,
  isFolderEnvelope,
  openSealedText,
  saltFromBase64,
  saltToBase64,
  wrappedEnvelope,
} from '@/utils/secureCrypto'

/** Y3: lần đổi khóa hỏng mà không biết máy chủ đã nhận hay chưa. */
interface Undecided {
  key: CryptoKey
  salt: string
  /** Khóa đang dùng lúc đó. */
  from: string | null
  at: number
  /** Hàng → bản mã mới đã gửi đi. Máy chủ có thể đang giữ nó. */
  sent: Map<string, { title: string } | { label: string; content: string }>
  /** Hàng → giờ sửa của bản đang nằm trong sổ đổi khóa. */
  stamps: Map<string, string>
}

/**
 * CryptoKey chỉ trong RAM (Pinia); không ghi storage.
 * Đóng popup extension → mất key → phải nhập passphrase lại.
 */
export const useSecureFolderStore = defineStore('secureFolder', () => {
  const sessionKeys = shallowRef<Map<string, CryptoKey>>(new Map())
  /**
   * S9: salt đã dùng để dẫn từng khóa. Khác `secure_salt` hiện tại của thư mục = mật khẩu đã đổi ở máy khác → khóa cũ
   * mã hóa ra thứ mật khẩu mới không mở được. Luôn đổi cùng `sessionKeys` (reactivity đi theo `sessionKeys`).
   */
  const keySalts = new Map<string, string>()
  /** S9: thư mục bị quên khóa vì đổi mật khẩu ở máy khác — hộp mở khóa báo lý do. */
  const saltChangedIds = shallowRef<Set<string>>(new Set())
  /**
   * S9: thư mục đang đổi khóa NGAY TẠI ngữ cảnh này — chính lần ghi của mình phát onChanged trước setKey, và
   * folders.loadAll nạp folders_cache (salt cũ) trước → không được coi là "đổi ở máy khác".
   */
  const rekeying = new Set<string>()
  /** W1: ghi chú của thư mục đang mở mà khóa không giải được (bản mã của mật khẩu cũ) — danh sách nói rõ, không mở vào khung soạn. */
  const unreadable = shallowRef<ReadonlySet<string>>(new Set())
  /** Thư mục mà cửa sổ này từng thấy là thư mục thường. */
  const plainFolders = new Set<string>()
  /** Y2: thư mục do người dùng tự khóa ở đây (hoặc đăng xuất) — không giữ lại chữ đang gõ như khi bị khóa vì nơi khác đổi. */
  const lockedHere = new Set<string>()
  const undecided = new Map<string, Undecided>()
  /**
   * Khóa vừa phải bỏ vì mật khẩu đổi ở nơi khác. Chỉ trong RAM, chỉ để mở nốt chữ của máy này còn mang nó (chưa gửi, nháp, bản cất) khi người dùng mở khóa bằng mật khẩu mới.
   */
  const formerKeys = new Map<string, CryptoKey[]>()
  /**
   * Mật khẩu vừa đổi ở nơi khác, mở khóa xong nhưng bản ghi chú mới chưa về: nháp phải chờ. Áp lên bản cũ thì máy chủ coi là xung đột, chữ vừa gõ rơi vào hộp xung đột thay vì
   * nằm trong ghi chú.
   */
  const refreshing = new Set<string>()
  const isRefreshing = (folderId: string): boolean => refreshing.has(folderId)
  /** A3: thư mục (salt + số vòng) mà cửa sổ này thấy lần gần nhất. */
  const seenSalts = new Map<string, Folder>()
  /** D2: salt cũ của thư mục — salt đang dùng cũng nằm trong sổ, nhưng mật khẩu hiện tại thì không phải hỏi. */
  async function oldSalts(folderId: string): Promise<FormerSalt[]> {
    return (await formerSalts(folderId)).filter((s) => s.salt !== keySalts.get(folderId))
  }
  /** A3: thư mục vừa mở khóa mà máy này còn chữ mang khóa cũ (cửa sổ giữ khóa đó đã đóng) → App hỏi mật khẩu cũ. */
  const formerWaiting = shallowRef<ReadonlySet<string>>(new Set())
  function setFormerWaiting(folderId: string, waits: boolean): void {
    if (formerWaiting.value.has(folderId) === waits) return
    const next = new Set(formerWaiting.value)
    if (waits) next.add(folderId)
    else next.delete(folderId)
    formerWaiting.value = next
  }
  /** Tăng mỗi lần mở khóa xong và đã tải lại ghi chú — App áp nốt nháp đang chờ. */
  const unlocks = ref(0)

  function keyMatchesFolder(folderId: string): boolean {
    const f = useFoldersStore().folders.find((x) => x.id === folderId) ?? useFoldersStore().goneSecure?.(folderId)
    return !!f?.is_secure && !!f.secure_salt && f.secure_salt === keySalts.get(folderId)
  }

  /** Lệch salt → null NGAY: mọi đường ghi (notes / sync / secureCache) đã từ chối khi không có khóa. */
  function getKey(folderId: string): CryptoKey | null {
    const key = sessionKeys.value.get(folderId)
    if (!key) return null
    return keyMatchesFolder(folderId) ? key : null
  }

  /** Khóa hiện hành trước, rồi các khóa vừa bỏ. Đang khóa → rỗng. */
  function keysFor(folderId: string): CryptoKey[] {
    const key = getKey(folderId)
    return key ? [key, ...(formerKeys.get(folderId) ?? [])] : []
  }

  function setKey(folderId: string, key: CryptoKey, saltB64: string, iterations: number): void {
    keySalts.set(folderId, saltB64)
    // D2: từ giờ có thể có chữ mang khóa này nằm lại trên máy.
    void rememberFormerSalts([{ id: folderId, is_secure: true, secure_salt: saltB64, pbkdf2_iterations: iterations }])
    lockedHere.delete(folderId)
    undecided.delete(folderId)
    const next = new Map(sessionKeys.value)
    next.set(folderId, key)
    sessionKeys.value = next
    if (saltChangedIds.value.has(folderId)) {
      const ids = new Set(saltChangedIds.value)
      ids.delete(folderId)
      saltChangedIds.value = ids
    }
  }

  function deleteKey(folderId: string): void {
    keySalts.delete(folderId)
    setFormerWaiting(folderId, false)
    if (!sessionKeys.value.has(folderId)) return
    const next = new Map(sessionKeys.value)
    next.delete(folderId)
    sessionKeys.value = next
  }

  function isFolderLocked(folderId: string): boolean {
    const folders = useFoldersStore()
    const f = folders.folders.find((x) => x.id === folderId) ?? folders.goneSecure?.(folderId)
    if (!f?.is_secure) return false
    return getKey(folderId) === null
  }

  /**
   * Y2: cách niêm phong chữ đang gõ của thư mục vừa phải khóa vì bị đổi ở nơi khác, để cất xuống đĩa. null = không có cách nào, chỉ giữ trong RAM. `undefined` = người
   * dùng tự khóa ở đây → đừng giữ.
   */
  function sealerBeforeLock(folderId: string): ((text: string) => Promise<string>) | null | undefined {
    if (lockedHere.has(folderId)) return undefined
    const key = sessionKeys.value.get(folderId)
    if (key) return (text) => encryptField(text, key)
    if (!plainFolders.has(folderId)) return null
    // Cửa sổ này vừa còn coi nó là thư mục thường → như mọi nháp trước đó của nó; cửa sổ vừa bảo mật thư mục sẽ mã hóa lại (resealDrafts).
    const account = useAccountCryptoStore()
    if (!account.isEnabled()) return async (text) => text
    const accountKey = account.getContentKey()
    const kid = account.getDekId()
    return accountKey && ((text) => encryptFieldV2(text, accountKey, kid))
  }

  /** U40: thư mục vừa thành khóa → đóng ghi chú đang mở, nạp lại để bản rõ rời màn hình. */
  function closeFolder(folderId: string): void {
    const notes = useNotesStore()
    if (notes.activeNote?.folder_id === folderId || notes.newNote?.folderId === folderId) notes.selectNote(null)
    void notes.loadAll()
  }

  /**
   * S9: thư mục đồng bộ về mang salt mới (đổi mật khẩu ở máy khác) → quên khóa cũ, nạp lại ghi chú như khóa tay (bản rõ
   * rời RAM). Đổi trên chính máy này: setKey(…, salt mới) chạy TRƯỚC khi thư mục mới vào store → ở đây thấy khớp.
   */
  function reviewFolders(): void {
    const all = useFoldersStore().folders
    for (const f of all) {
      if (!f.is_secure || !f.secure_salt) continue
      const seen = seenSalts.get(f.id)
      if (seen && seen.secure_salt !== f.secure_salt) void rememberFormerSalts([seen])
      seenSalts.set(f.id, { ...f })
    }
    for (const [folderId, u] of undecided) if ((all.find((f) => f.id === folderId)?.secure_salt ?? null) !== u.from) undecided.delete(folderId)
    for (const folderId of [...sessionKeys.value.keys()]) {
      if (rekeying.has(folderId) || keyMatchesFolder(folderId)) continue
      const f = all.find((x) => x.id === folderId)
      if (f?.is_secure) {
        useNotesStore().setAsideTyped(folderId) // còn khóa mới cất được
        formerKeys.set(folderId, [sessionKeys.value.get(folderId)!, ...(formerKeys.get(folderId) ?? [])])
      }
      deleteKey(folderId)
      if (!f?.is_secure) continue
      const ids = new Set(saltChangedIds.value)
      ids.add(folderId)
      saltChangedIds.value = ids
      closeFolder(folderId)
    }
    // W2: vừa được bảo mật ở cửa sổ / máy khác.
    for (const f of all) {
      if (!f.is_secure) plainFolders.add(f.id)
      else if (plainFolders.has(f.id) && !rekeying.has(f.id)) {
        if (!getKey(f.id)) useNotesStore().setAsideTyped(f.id)
        plainFolders.delete(f.id)
        if (!getKey(f.id)) closeFolder(f.id)
      }
    }
  }
  watch(() => useFoldersStore().folders.map((f) => `${f.id}:${f.is_secure ? (f.secure_salt ?? '') : '-'}`).join('|'), reviewFolders, { immediate: true })

  /**
   * S9: tab khác / popup / SW (đồng bộ về) ghi danh sách thư mục — ngữ cảnh này không tự nạp lại. Salt trên đĩa khác salt
   * cửa sổ này biết (W2: kể cả thư mục vừa mới được bảo mật) → nạp lại thư mục, watcher ở trên lo phần còn lại. Khớp → không làm gì. Không có chrome → bỏ qua.
   */
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(FOLDERS_CACHE_KEY in changes || LOCAL_STORAGE_KEYS.folders in changes)) return
      const saltHere = new Map(useFoldersStore().folders.map((f) => [f.id, f.secure_salt ?? null]))
      for (const k of [FOLDERS_CACHE_KEY, LOCAL_STORAGE_KEYS.folders]) {
        const rows = changes[k]?.newValue
        if (!Array.isArray(rows)) continue
        const stale = (rows as Folder[]).some(
          (f) => f.is_secure && !rekeying.has(f.id) && saltHere.has(f.id) && f.secure_salt !== saltHere.get(f.id),
        )
        if (stale) {
          void useFoldersStore().loadAll()
          return
        }
      }
    })
  }

  function strengthError(newPassword: string): Error | null {
    const issue = secureFolderPasswordIssue(newPassword)
    if (!issue) return null
    const { t } = useLangStore()
    return new Error(t(issue === 'tooShort' ? 'secureFolder.err.tooShort' : 'secureFolder.err.common'))
  }

  /** Cửa sổ mở đã lâu có thể chưa biết mật khẩu vừa đổi ở nơi khác → sai mật khẩu thì tải lại thư mục, đúng là đã đổi thì thử lại. */
  async function withFreshFolder<T>(folderId: string, attempt: () => Promise<T>): Promise<T> {
    const salt = (): string | null | undefined => useFoldersStore().folders.find((f) => f.id === folderId)?.secure_salt
    const before = salt()
    try {
      return await attempt()
    } catch (e) {
      if (!useAuthStore().isAuthenticated || !(e instanceof Error && /wrong/i.test(e.message))) throw e
      // Máy chủ treo thì đừng bắt chờ mới được nghe là sai.
      const asked = await Promise.race([useFoldersStore().loadAll().then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000))])
      // A5: chưa hỏi được thì đừng nói là sai — lượt tải vẫn chạy tiếp, bấm lại là biết.
      if (salt() === before) throw asked ? e : new Error(useLangStore().t('secureFolder.err.notAsked'))
      return attempt()
    }
  }

  async function verifyPassphrase(
    folderId: string,
    password: string,
  ): Promise<void> {
    const folders = useFoldersStore()
    const folder = folders.folders.find((x) => x.id === folderId)
    if (!folder?.is_secure || !folder.secure_salt) {
      throw new Error('Folder is not secure')
    }
    const saltB64 = folder.secure_salt
    const salt = saltFromBase64(saltB64)
    if (salt.length !== 16) throw new Error('Invalid salt')
    const key = await deriveKeyFromPassword(
      password,
      salt,
      folder.pbkdf2_iterations,
    )
    const notes = useNotesStore()
    const list = notes.notes.filter((n) => n.folder_id === folderId)
    try {
      if (folder.secure_verifier_enc) {
        const plain = await decryptField(folder.secure_verifier_enc, key)
        if (plain !== SECURE_VERIFIER_PLAINTEXT) {
          throw new Error('Wrong passphrase')
        }
      } else if (list.length > 0) {
        await decryptField(list[0].title, key)
        const firstBodies = notes.bodiesForNote(list[0].id)
        const firstBody = firstBodies[0]
        if (firstBody) {
          await decryptField(firstBody.label, key)
          await decryptField(wrappedEnvelope(firstBody.content) ?? firstBody.content, key)
        }
      }
    } catch {
      throw new Error('Wrong passphrase')
    }
    if (formerKeys.has(folderId)) refreshing.add(folderId)
    setKey(folderId, key, saltB64, folder.pbkdf2_iterations)
    notes.releaseTyped(folderId)
  }

  /**
   * S1: decrypt in-place mọi row envelope thuộc folder ĐANG unlock.
   * KHÔNG ghi cache — `persistCache()` gọi hàm này sau merge, gọi ngược lại sẽ thành đệ quy.
   * `loaded`: lượt tải vừa xong — hàng máy chủ vừa trả (id → giờ sửa), và khóa của từng thư mục lúc BẮT ĐẦU tải.
   */
  async function decryptLoadedSecureRows(loaded?: { stamps: ReadonlyMap<string, string>; keys: ReadonlyMap<string, CryptoKey> }): Promise<void> {
    if (sessionKeys.value.size === 0) return
    const notes = useNotesStore()
    const failed = new Set<string>()
    /** Mỗi hàng một lượt: một hàng hỏng không được chặn cả thư mục. Nhớ bản mã đã mở → lần niêm phong sau dùng lại đúng nó, máy chủ không thấy "đổi". */
    const open = async (noteId: string, read: () => Promise<string>): Promise<string | null> => {
      try {
        return await read()
      } catch {
        failed.add(noteId)
        return null
      }
    }
    for (const folderId of sessionKeys.value.keys()) {
      const keys = keysFor(folderId)
      /** Hàng này mở được bằng khóa vừa bỏ. */
      let old = false
      const openField = async (memoId: string, env: string): Promise<string> => {
        for (const k of keys.slice(0, -1)) {
          const text = await openSealedField(k, memoId, env).catch(() => null)
          if (text !== null) {
            old ||= k !== keys[0]
            return text
          }
        }
        const text = await openSealedField(keys[keys.length - 1], memoId, env)
        old ||= keys.length > 1
        return text
      }
      /**
       * Z2: máy chủ còn giữ bản mang khóa đã bỏ → coi như vừa sửa, để nó được gửi lại bằng khóa mới. A1: chỉ hàng vừa tải về, trong lượt tải bắt đầu SAU khi có khóa mới. Bản cũ
       * nằm trong cache cũng mang khóa đã bỏ, nhưng máy chủ đã có bản mới rồi — gửi lại nó là đẻ xung đột giả cho cả thư mục.
       */
      const afterChange = !!loaded && loaded.keys.get(folderId) === sessionKeys.value.get(folderId)
      const stamp = (r: Note | NoteBody): { updated_at?: string } => (old && afterChange && loaded.stamps.get(r.id) === r.updated_at && !isRowDirty(r) ? { updated_at: nextLocalUpdatedAt(r) } : {})
      // S9: khóa dẫn từ salt cũ không giải mã được bản của mật khẩu mới — bỏ qua (watcher sẽ quên khóa).
      if (!keyMatchesFolder(folderId)) continue
      for (let i = 0; i < notes.notes.length; i++) {
        const n = notes.notes[i]
        if (n.folder_id !== folderId) continue
        if (!isEncryptedEnvelope(n.title)) {
          continue
        }
        old = false
        const title = await open(n.id, () => openField(sealMemoId.noteTitle(n.id), n.title))
        if (title !== null) notes.notes[i] = { ...n, title, ...stamp(n) }
      }
      for (let j = 0; j < notes.bodies.length; j++) {
        const b = notes.bodies[j]
        const note = notes.notes.find((x) => x.id === b.note_id)
        if (note?.folder_id !== folderId) continue
        // U40: từng trường một — hàng do bản ≤ 2.5.0 lưu có nhãn rỗng KHÔNG mã hóa, trước đây bị bỏ qua cả nội dung.
        const sealedLabel = isEncryptedEnvelope(b.label)
        const sealedContent = isEncryptedEnvelope(b.content) || wrappedEnvelope(b.content) !== null
        if (!sealedLabel && !sealedContent) continue
        old = false
        const label = sealedLabel ? await open(note.id, () => openField(sealMemoId.bodyLabel(b.id), b.label)) : b.label
        const content = sealedContent ? await open(note.id, async () => openSealedText(isEncryptedEnvelope(b.content) ? await openField(sealMemoId.bodyContent(b.id), b.content) : b.content, keys[0])) : b.content
        if (label === null || content === null) continue
        if (content === b.content && label === b.label) continue
        notes.bodies[j] = { ...b, label, content, ...stamp(b) }
      }
    }
    if (failed.size > 0 || unreadable.value.size > 0) unreadable.value = failed
  }

  async function unlockFolder(folderId: string, password: string): Promise<void> {
    await withFreshFolder(folderId, () => verifyPassphrase(folderId, password))
    const notes = useNotesStore()
    const loaded = await notes.loadAll().finally(() => refreshing.delete(folderId))
    // W3: thư mục được bảo mật lúc ở đây còn chữ chưa gửi → giờ có khóa: niêm phong trên đĩa rồi gửi.
    const waits = notes.notes.some((n) => n.folder_id === folderId && (isRowDirty(n) || notes.bodiesForNote(n.id).some(isRowDirty)))
    await moveToNewKey(folderId)
    unlocks.value++
    if (waits) {
      await notes.persistCache()
      scheduleAutoSync('folder-unlocked')
    }
    await reviewFormer(folderId, loaded)
  }

  /**
   * A3: mọi bản mã của thư mục này trên máy (ghi chú, nháp, bản cất) mà khóa đang có không mở được. `loaded` false = chưa tải được bản mới: hàng đã gửi rồi thì chỉ là bản cũ
   * trong cache, lượt tải sau sẽ thay, không phải chữ đang chờ.
   */
  async function stuckTexts(folderId: string, loaded = true): Promise<{ texts: string[]; drafts: NoteDraft[] }> {
    const keys = keysFor(folderId)
    const stuck = async (v: unknown): Promise<string[]> => {
      if (typeof v !== 'string' || v === '') return []
      const env = wrappedEnvelope(v) ?? v
      if (!isFolderEnvelope(env)) return []
      for (const k of keys) if (await decryptField(env, k).then(() => true, () => false)) return []
      return [env]
    }
    const all = async (rows: readonly object[]): Promise<string[]> => (await Promise.all(rows.flatMap((r) => ['title', 'label', 'content', 'base'].map((f) => stuck((r as Record<string, unknown>)[f]))))).flat()
    const notes = useNotesStore()
    const mine = new Set(notes.notes.filter((n) => n.folder_id === folderId).map((n) => n.id))
    const rows = [...notes.notes.filter((n) => mine.has(n.id)), ...notes.bodies.filter((b) => mine.has(b.note_id))].filter((r) => loaded || isRowDirty(r))
    const kept = (await listConflictBackups(useAuthStore().user?.id ?? '')).filter((e) => e.kind !== 'calendar' && mine.has(String(e.kind === 'note' ? e.row.id : e.row.note_id))).map((e) => e.row)
    const drafts: NoteDraft[] = []
    for (const d of await readNoteDrafts()) if (d.folderId === folderId && (await all([d])).length > 0) drafts.push(d)
    return { texts: [...(await all(rows)), ...(await all(kept)), ...(await all(drafts))], drafts }
  }

  /** Vừa mở khóa: còn chữ mang khóa cũ mà máy nhớ salt cũ → hỏi. Lỗi ở đây không được làm hỏng việc mở khóa. */
  async function reviewFormer(folderId: string, loaded: boolean): Promise<void> {
    try {
      const waits = (await oldSalts(folderId)).length > 0 && (await stuckTexts(folderId, loaded)).texts.length > 0
      setFormerWaiting(folderId, waits && getKey(folderId) !== null)
    } catch (e) {
      console.warn('[BBQOne] Former-key check failed:', e)
    }
  }

  /** A3: mật khẩu cũ → dẫn lại khóa cũ, mở chữ còn mang nó, chuyển sang khóa mới rồi gửi. Không mở được gì → 'Wrong passphrase'. */
  async function openWithFormer(folderId: string, password: string): Promise<void> {
    if (!getKey(folderId)) throw new Error('Folder locked')
    const { texts } = await stuckTexts(folderId)
    if (texts.length === 0) return setFormerWaiting(folderId, false) // cửa sổ khác vừa chuyển xong
    const found: CryptoKey[] = []
    // Dẫn mọi khóa cùng lúc: sổ có thể dài tới 50 salt, lần lượt từng cái thì chờ nhiều giây.
    for (const key of await Promise.all((await oldSalts(folderId)).map((s) => deriveKeyFromPassword(password, saltFromBase64(s.salt), s.iterations)))) {
      for (const v of texts) {
        if (!(await decryptField(v, key).then(() => true, () => false))) continue
        found.push(key)
        break
      }
    }
    if (found.length === 0) throw new Error('Wrong passphrase')
    formerKeys.set(folderId, [...(formerKeys.get(folderId) ?? []), ...found])
    const notes = useNotesStore()
    const loaded = await notes.loadAll()
    await moveToNewKey(folderId)
    unlocks.value++
    await notes.persistCache()
    scheduleAutoSync('former-key')
    await reviewFormer(folderId, loaded)
  }

  /** Người dùng không nhớ mật khẩu cũ và chọn bỏ: quên salt cũ, xóa nháp không mở được. Ghi chú không mở được vẫn nằm trong danh sách. */
  async function dismissFormer(folderId: string): Promise<void> {
    const { drafts } = await stuckTexts(folderId)
    await forgetFormerSalts(folderId, keySalts.get(folderId) ?? null)
    for (const d of drafts) await clearNoteDraft(d, true)
    setFormerWaiting(folderId, false)
  }

  async function lockFolder(folderId: string): Promise<void> {
    const notes = useNotesStore()
    // U40: còn khóa thì lưu nốt chữ đang gõ, rồi đóng ghi chú của thư mục này — trước đây nội dung vẫn nằm trên màn hình.
    await notes.flushEditor()
    if (notes.activeNote?.folder_id === folderId || notes.newNote?.folderId === folderId) notes.selectNote(null)
    lockedHere.add(folderId)
    formerKeys.delete(folderId)
    deleteKey(folderId)
    await notes.loadAll()
  }

  function lockAll(): void {
    for (const folderId of sessionKeys.value.keys()) lockedHere.add(folderId)
    undecided.clear()
    formerKeys.clear()
    keySalts.clear()
    sessionKeys.value = new Map()
  }

  async function enableSecureFolder(
    folderId: string,
    password: string,
    confirmPassword: string,
  ): Promise<void> {
    const weak = strengthError(password)
    if (weak) throw weak
    if (password !== confirmPassword) {
      throw new Error('Passphrases do not match')
    }
    const folders = useFoldersStore()
    const folder = folders.folders.find((x) => x.id === folderId)
    if (!folder) throw new Error('Folder not found')
    if (folder.is_secure) throw new Error('Folder is already secure')

    const salt = generateSalt16()
    const saltB64 = saltToBase64(salt)
    const key = await deriveKeyFromPassword(password, salt, DEFAULT_PBKDF2_ITERATIONS)

    // Trên màn hình là bản rõ. Nháp và bản cất của tài khoản mã hóa thì mang khóa tài khoản.
    const accountKey = useAccountCryptoStore().getContentKey()
    const plainOf = async (v: string): Promise<string> => {
      if (!isEncryptedEnvelope(v)) return v
      if (!accountKey) throw new Error('Account locked')
      return openSealedText(v, accountKey)
    }
    rekeying.add(folderId)
    try {
      await commitFolderKey(folder, key, saltB64, plainOf)
    } finally {
      rekeying.delete(folderId)
      reviewFolders()
    }
  }

  /**
   * SEC-13: mã hóa sẵn MỌI ghi chú + section của thư mục bằng khóa mới (chưa ghi gì) rồi MỘT lần
   * secureRekeyService.apply (RPC giao dịch / một lô ghi local). Lỗi → ném, KHÔNG đổi RAM / khóa / thư mục — thử lại an
   * toàn. `plainOf`: bản rõ của một trường (đang khóa → giải bằng khóa cũ; đang mở / thư mục thường → giữ nguyên).
   */
  async function commitFolderKey(
    folder: Folder,
    newKey: CryptoKey,
    newSaltB64: string,
    plainOf: (v: string) => Promise<string>,
  ): Promise<void> {
    await useNotesStore().flushEditor()
    await withPushPaused(async () => {
      await loadBeforeChange(folder)
      await replaceFolderKey(folder, newKey, newSaltB64, plainOf)
    })
    scheduleAutoSync('folder-key') // lượt gửi vừa nhường chỗ còn phần chưa gửi
    const loaded = await useNotesStore().loadAll()
    useNotesStore().releaseTyped(folder.id) // đổi mật khẩu cũng là mở khóa
    await moveToNewKey(folder.id)
    unlocks.value++
    await reviewFormer(folder.id, loaded)
  }

  /**
   * Y1: cửa sổ có thể mở đã lâu, mà đổi khóa thì ghi đè MỌI ghi chú của thư mục trên máy chủ → tải lại ngay trước đó. Tải không được thì không đổi gì.
   */
  async function loadBeforeChange(folder: Folder): Promise<void> {
    const folders = useFoldersStore()
    const notes = useNotesStore()
    const { t } = useLangStore()
    await folders.loadAll()
    if ((folders.folders.find((f) => f.id === folder.id)?.secure_salt ?? null) !== (folder.secure_salt ?? null)) {
      void notes.loadAll()
      throw new Error(t('secureFolder.err.rekeyStale'))
    }
    const loaded = await notes.loadAll()
    if (!useAuthStore().isAuthenticated) return
    if (!loaded || !(await notes.keepServerEdits(folder.id).then(() => true, () => false))) throw new Error(t('secureFolder.err.rekeyFailed'))
  }

  /** Y4: bản cất trong hộp xung đột của các ghi chú này, mang khóa mới. */
  async function resealCopies(noteIds: ReadonlySet<string>, newKey: CryptoKey, plainOf: (v: string) => Promise<string>): Promise<Record<string, Record<string, string>>> {
    const out: Record<string, Record<string, string>> = {}
    for (const e of await listConflictBackups(useAuthStore().user?.id ?? '')) {
      if (e.kind === 'calendar' || !noteIds.has(String(e.kind === 'note' ? e.row.id : e.row.note_id))) continue
      for (const field of ['title', 'label', 'content']) {
        const v = e.row[field]
        const text = typeof v === 'string' ? await plainOf(v).catch(() => null) : null
        if (text !== null) (out[e.id] ??= {})[field] = await encryptField(text, newKey)
      }
    }
    return out
  }

  /** Nháp mang khóa mới. */
  async function resealDraft(d: NoteDraft, newKey: CryptoKey, plainOf: (v: string) => Promise<string>): Promise<NoteDraft> {
    const next = { ...d }
    for (const field of ['title', 'base', 'content'] as const) {
      const v = d[field]
      if (v !== undefined) next[field] = await encryptField(await plainOf(v), newKey)
    }
    return next
  }

  /** Vừa mở khóa bằng mật khẩu mới mà cửa sổ này còn giữ khóa vừa bỏ → bản cất và nháp của máy này đổi sang khóa mới. */
  async function moveToNewKey(folderId: string): Promise<void> {
    const [key, ...former] = keysFor(folderId)
    if (former.length === 0) return
    try {
      await moveCopies(folderId, key, former)
    } catch (e) {
      console.warn('[BBQOne] Old-key copies not moved:', e)
    }
  }
  async function moveCopies(folderId: string, key: CryptoKey, former: CryptoKey[]): Promise<void> {
    const plainOf = async (v: string): Promise<string> => {
      if (await openSealedText(v, key).then(() => true, () => false)) throw new Error('Nothing to move')
      for (const k of former.slice(0, -1)) {
        const text = await openSealedText(v, k).catch(() => null)
        if (text !== null) return text
      }
      return openSealedText(v, former[former.length - 1])
    }
    const copies = await resealCopies(new Set(useNotesStore().notes.filter((n) => n.folder_id === folderId).map((n) => n.id)), key, plainOf)
    if (Object.keys(copies).length > 0) await withWebLock(CONFLICT_BACKUPS_LOCK, async () => chrome.storage.local.set(await backupsWith(copies)))
    await resealDrafts(folderId, (d) => resealDraft(d, key, plainOf))
  }

  const isUndecided = (folderId: string | null): boolean => Date.now() - ((folderId && undecided.get(folderId)?.at) || 0) < GIVE_UP_MS

  /** Y3: notes.writeCache gọi (đang giữ khóa kho): chữ viết tiếp trong lúc chưa ngã ngũ vào luôn sổ đổi khóa, bằng khóa mới. */
  async function followUndecided(allNotes: readonly Note[], allBodies: readonly NoteBody[]): Promise<void> {
    for (const [folderId, u] of undecided) {
      const later = (r: Note | NoteBody): boolean => isRowDirty(r) && u.stamps.get(r.id) !== r.updated_at && !isEncryptedEnvelope('title' in r ? r.title : r.content)
      const inFolder = new Set(allNotes.filter((n) => n.folder_id === folderId).map((n) => n.id))
      const newNotes = allNotes.filter((n) => inFolder.has(n.id) && later(n))
      const newBodies = allBodies.filter((b) => inFolder.has(b.note_id) && later(b))
      if (newNotes.length + newBodies.length === 0) continue
      const stillOpen = await amendKeyChange(u.salt, {
        notes: await Promise.all(newNotes.map(async (n) => ({ id: n.id, title: await encryptField(n.title, u.key) }))),
        bodies: await Promise.all(newBodies.map(async (b) => ({ id: b.id, label: await encryptField(b.label, u.key), content: await encryptField(b.content, u.key) }))),
        unsent: Object.fromEntries([...newNotes, ...newBodies].map((r) => [r.id, r.updated_at])),
      })
      if (!stillOpen) {
        undecided.delete(folderId)
        continue
      }
      for (const r of [...newNotes, ...newBodies]) {
        u.stamps.set(r.id, r.updated_at)
        // Lúc gửi, máy chủ có thể đang giữ bản mà lần đổi khóa mang theo → ghi sổ đó là bản của máy này, cũ hơn.
        const sent = u.sent.get(r.id)
        if (sent) await rememberRow('title' in r ? 'notes' : 'note_bodies', { ...r, ...sent, updated_at: new Date(new Date(r.updated_at).getTime() - 1).toISOString() })
        u.sent.delete(r.id)
      }
    }
  }

  async function replaceFolderKey(
    folder: Folder,
    newKey: CryptoKey,
    newSaltB64: string,
    plainOf: (v: string) => Promise<string>,
  ): Promise<void> {
    const folders = useFoldersStore()
    const notes = useNotesStore()
    const list = notes.notes.filter((n) => n.folder_id === folder.id)
    if (!folder.is_secure && list.some((n) => isEncryptedEnvelope(n.title) || notes.bodiesForNote(n.id).some((b) => isEncryptedEnvelope(b.label) || isEncryptedEnvelope(b.content)))) {
      throw new Error('Note already encrypted')
    }
    const stamps = new Map<string, string>()
    const noteRows: { id: string; title: string }[] = []
    const bodyRows: { id: string; label: string; content: string }[] = []
    const unsent: Record<string, string> = {}
    /** W1: hàng mà khóa cũ (đã kiểm là đúng) không giải được thì để nguyên như thế, không chặn cả thư mục và không mã hóa chồng. */
    const reseal = async (id: string, value: string): Promise<string> => {
      const text = await plainOf(value).catch(() => null)
      plain.set(id, text ?? value)
      return text === null ? value : encryptField(text, newKey)
    }
    const plain = new Map<string, string>()
    for (const n of list) {
      if (isRowDirty(n)) unsent[n.id] = n.updated_at
      noteRows.push({ id: n.id, title: await reseal(`n:${n.id}`, n.title) })
      for (const b of notes.bodiesForNote(n.id)) {
        stamps.set(b.id, b.updated_at)
        if (isRowDirty(b)) unsent[b.id] = b.updated_at
        bodyRows.push({ id: b.id, label: await reseal(`l:${b.id}`, b.label), content: await reseal(`c:${b.id}`, b.content) })
      }
    }
    const verifier = await encryptField(SECURE_VERIFIER_PLAINTEXT, newKey)
    const copies = await resealCopies(new Set(list.map((n) => n.id)), newKey, plainOf)

    let res: RekeyResult
    try {
      res = await secureRekeyService.apply({
        folderId: folder.id,
        expectedSalt: folder.secure_salt,
        secure: { salt: newSaltB64, iterations: DEFAULT_PBKDF2_ITERATIONS, verifier },
        notes: noteRows,
        bodies: bodyRows,
        unsent,
        copies,
      })
    } catch (e) {
      const { t } = useLangStore()
      if (e instanceof RekeyUndecidedError) {
        const sent = new Map([...noteRows, ...bodyRows].map(({ id, ...text }) => [id, text]))
        setTimeout(() => scheduleAutoSync('folder-key-settle'), GIVE_UP_MS) // tới lúc đó mới được gửi ghi chú của thư mục này — gửi ngay, không đợi lần sửa sau
        undecided.set(folder.id, { key: newKey, salt: newSaltB64, from: folder.secure_salt ?? null, at: Date.now(), sent, stamps: new Map(Object.entries(unsent)) })
      }
      if (/BBQ_REKEY_(STALE|INCOMPLETE)/.test(e instanceof Error ? e.message : '')) {
        // Máy khác vừa đổi khóa / thêm ghi chú → nạp lại để lần sau đủ dữ liệu.
        void folders.loadAll()
        void notes.loadAll()
        throw new Error(t('secureFolder.err.rekeyStale'))
      }
      // A8: không nghe trả lời thì chưa biết máy chủ đã đổi hay chưa — đừng nói là chưa.
      throw new Error(t(e instanceof RekeyUndecidedError ? 'secureFolder.err.rekeyUnknown' : 'secureFolder.err.rekeyFailed'))
    }

    // Đã ghi xong — giờ mới đổi khóa + RAM. S9: setKey TRƯỚC khi thư mục mới vào store (chốt salt không báo nhầm).
    setKey(folder.id, newKey, newSaltB64, DEFAULT_PBKDF2_ITERATIONS)
    const fIdx = folders.folders.findIndex((f) => f.id === folder.id)
    if (fIdx !== -1) folders.folders[fIdx] = res.folder
    const meta = new Map([...res.notes, ...res.bodies].map((m) => [m.id, { updated_at: m.updated_at, synced_at: m.synced_at }]))
    const newTitle = new Map(noteRows.map((r) => [r.id, r.title]))
    const newBody = new Map(bodyRows.map((r) => [r.id, r]))
    // RAM giữ đúng dạng cũ: đang là bản rõ → bản rõ; đang là bản mã (thư mục khóa) → bản mã mới.
    for (let i = 0; i < notes.notes.length; i++) {
      const n = notes.notes[i]
      if (n.folder_id !== folder.id || !newTitle.has(n.id)) continue
      notes.notes[i] = {
        ...n,
        ...meta.get(n.id),
        title: isEncryptedEnvelope(n.title) ? newTitle.get(n.id)! : plain.get(`n:${n.id}`)!,
      }
    }
    for (let j = 0; j < notes.bodies.length; j++) {
      const b = notes.bodies[j]
      const nb = newBody.get(b.id)
      if (!nb) continue
      notes.bodies[j] = {
        ...b,
        ...meta.get(b.id),
        label: isEncryptedEnvelope(b.label) ? nb.label : plain.get(`l:${b.id}`)!,
        content: isEncryptedEnvelope(b.content) ? nb.content : plain.get(`c:${b.id}`)!,
      }
    }
    folders.reorderFoldersByUpdated()
    await folders.persistCache()
    // Cache trên đĩa niêm phong lại bằng khóa mới (seal memo theo CryptoKey → không dùng lại bản mã của khóa cũ).
    await notes.persistCache()

    // Y4: nháp của cửa sổ đã đóng đổi khóa theo. Cửa sổ khác đang gõ thì giờ mới biết mà cất chữ (bằng khóa cũ) → làm lại vài lượt.
    const redo = async (d: NoteDraft): Promise<NoteDraft> => {
      const next = await resealDraft(d, newKey, plainOf)
      const continues = d.kind === 'body' && d.baselineUpdatedAt !== undefined && stamps.get(d.bodyId!) === d.baselineUpdatedAt
      if (continues) next.base = await encryptField(plain.get(`c:${d.bodyId}`)!, newKey)
      return next
    }
    await resealDrafts(folder.id, redo)
    for (const ms of [500, 1500, 4000]) setTimeout(() => void resealDrafts(folder.id, redo), ms)
  }

  /** S9: hai khóa AES-GCM có trùng không — mã hóa thử bằng a, giải bằng b (khóa không trích ra được). */
  async function sameKey(a: CryptoKey, b: CryptoKey): Promise<boolean> {
    try {
      return (await decryptField(await encryptField(SECURE_VERIFIER_PLAINTEXT, a), b)) === SECURE_VERIFIER_PLAINTEXT
    } catch {
      return false
    }
  }

  /**
   * Mật khẩu cũ đúng? Có verifier → giải verifier. Không verifier mà đang mở (RAM là bản rõ, S1) → so với khóa phiên.
   * Đang khóa → giải ghi chú đầu (RAM là bản mã). Thư mục rỗng chưa có verifier → không có gì để so (như trước).
   */
  async function oldPasswordMatches(
    folderId: string,
    verifierEnc: string | null,
    oldKey: CryptoKey,
    firstNoteId: string | null,
  ): Promise<boolean> {
    try {
      if (verifierEnc) return (await decryptField(verifierEnc, oldKey)) === SECURE_VERIFIER_PLAINTEXT
      const session = getKey(folderId)
      if (session) return await sameKey(oldKey, session)
      if (!firstNoteId) return true
      const notes = useNotesStore()
      await decryptField(notes.notes.find((n) => n.id === firstNoteId)!.title, oldKey)
      const fb = notes.bodiesForNote(firstNoteId)[0]
      if (fb) {
        await decryptField(fb.label, oldKey)
        await decryptField(wrappedEnvelope(fb.content) ?? fb.content, oldKey)
      }
      return true
    } catch {
      return false
    }
  }

  /**
   * Kiểm mật khẩu cũ → mã hóa lại mọi ghi chú bằng khóa mới (salt mới, DEFAULT vòng) → ghi thư mục.
   * Dùng chung cho đổi mật khẩu và S9 nâng cấp số vòng (giữ mật khẩu: oldPassword === newPassword).
   * S9: chạy được cả khi thư mục ĐANG MỞ — RAM khi đó là bản rõ (trước đây giải mã bản rõ → luôn "sai mật khẩu").
   */
  const rekeyFolder = (folderId: string, oldPassword: string, newPassword: string): Promise<void> => withFreshFolder(folderId, () => rekeyNow(folderId, oldPassword, newPassword))
  async function rekeyNow(
    folderId: string,
    oldPassword: string,
    newPassword: string,
  ): Promise<void> {
    rekeying.add(folderId)
    try {
      const folders = useFoldersStore()
      const folder = folders.folders.find((x) => x.id === folderId)
      if (!folder?.is_secure || !folder.secure_salt) {
        throw new Error('Folder is not secure')
      }

      const oldSalt = saltFromBase64(folder.secure_salt)
      if (oldSalt.length !== 16) throw new Error('Invalid salt')
      const oldKey = await deriveKeyFromPassword(
        oldPassword,
        oldSalt,
        folder.pbkdf2_iterations,
      )

      const notes = useNotesStore()
      const list = notes.notes.filter((n) => n.folder_id === folderId)
      if (!(await oldPasswordMatches(folderId, folder.secure_verifier_enc, oldKey, list[0]?.id ?? null))) {
        throw new Error('Current passphrase is wrong')
      }

      const newSalt = generateSalt16()
      const newSaltB64 = saltToBase64(newSalt)
      const newKey = await deriveKeyFromPassword(
        newPassword,
        newSalt,
        DEFAULT_PBKDF2_ITERATIONS,
      )
      /** Bản rõ của một trường: RAM là bản mã (đang khóa) → giải bằng khóa cũ; đang mở → RAM đã là bản rõ. */
      const plainOf = (v: string): Promise<string> => openSealedText(v, oldKey)

      await commitFolderKey(folder, newKey, newSaltB64, plainOf)
    } finally {
      rekeying.delete(folderId)
      reviewFolders()
    }
  }

  async function changePassphrase(
    folderId: string,
    oldPassword: string,
    newPassword: string,
    confirmNew: string,
  ): Promise<void> {
    const weak = strengthError(newPassword)
    if (weak) throw weak
    if (newPassword !== confirmNew) {
      throw new Error('New passphrases do not match')
    }
    await rekeyFolder(folderId, oldPassword, newPassword)
  }

  /**
   * S9: nâng thư mục cũ (< DEFAULT vòng) lên DEFAULT — giữ nguyên mật khẩu (không áp độ mạnh mới). Chỉ khi người dùng
   * bấm: máy chưa có chốt salt (bản < 2.2.0) vẫn ghi bằng khóa cũ nếu đang mở thư mục lúc nâng cấp.
   */
  async function upgradeIterations(folderId: string, password: string): Promise<void> {
    await rekeyFolder(folderId, password, password)
  }

  /** Sau khi xóa folder trên server: bỏ key khỏi phiên. */
  function forgetFolderKey(folderId: string): void {
    deleteKey(folderId)
  }

  return {
    sessionKeys,
    saltChangedIds,
    unreadable,
    unlocks,
    isRefreshing,
    formerWaiting,
    openWithFormer,
    dismissFormer,
    getKey,
    keysFor,
    sealerBeforeLock,
    isUndecided,
    followUndecided,
    forgetFolderKey,
    isFolderLocked,
    unlockFolder,
    lockFolder,
    lockAll,
    enableSecureFolder,
    changePassphrase,
    upgradeIterations,
    decryptLoadedSecureRows,
  }
})
