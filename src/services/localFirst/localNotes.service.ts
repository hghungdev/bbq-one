import { storeOpenedFor } from './foreignStash'
import { localStore } from './localStore.service'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import type { LocalNote, LocalNoteBody, LocalFolder } from '@/types/localFirst'
import type { Note, NoteBody, Folder } from '@/types'
import { DEFAULT_PBKDF2_ITERATIONS } from '@/utils/secureCrypto'

/** `before` chạy ngoài khóa kho (nó có thể chờ khóa khác). */
async function updateRow<T extends { id: string; updated_at: string }>(key: string, id: string, updates: Partial<T>, missing: string, before?: (current: T) => Promise<void>): Promise<T> {
  const current = (await localStore.getArray<T>(key)).find((r) => r.id === id)
  if (!current) throw new Error(missing)
  await before?.(current)
  let saved: T | undefined
  await localStore.change<T>(key, (rows) => rows.map((r) => (r.id === id ? (saved = { ...r, ...updates, updated_at: new Date().toISOString(), __synced: false }) : r)))
  if (!saved) throw new Error(missing)
  return saved
}

// ─── Notes ───────────────────────────────────────────────────────────────────

export const localNotesService = {
  async getAll(): Promise<LocalNote[]> {
    return localStore.getArray<LocalNote>(LOCAL_STORAGE_KEYS.notes)
  },

  /** H12: `account` = người đang mở kho lúc gọi → tới lúc ghi mà họ đã ra thì vào ngăn của họ. */
  async create(input: Pick<Note, 'title' | 'folder_id' | 'tags'> & { id?: string }, account: string | null = storeOpenedFor()): Promise<LocalNote> {
    const now = new Date().toISOString()
    const note: LocalNote = {
      id: input.id ?? crypto.randomUUID(),
      title: input.title,
      folder_id: input.folder_id,
      tags: input.tags ?? [],
      created_at: now,
      updated_at: now,
      synced_at: null,
      __synced: false,
    }
    await localStore.pushItem(LOCAL_STORAGE_KEYS.notes, note, { account })
    return note
  },

  async update(
    id: string,
    updates: Partial<Pick<Note, 'title' | 'folder_id' | 'tags' | 'synced_at'>>,
    before?: (current: LocalNote) => Promise<void>,
  ): Promise<LocalNote> {
    return updateRow<LocalNote>(LOCAL_STORAGE_KEYS.notes, id, updates, 'Note not found in local store', before)
  },

  async delete(id: string): Promise<void> {
    await localStore.change<LocalNote>(LOCAL_STORAGE_KEYS.notes, (rows) => rows.filter((n) => n.id !== id))
    // Cascade: xóa note_bodies thuộc note này
    await localStore.change<LocalNoteBody>(LOCAL_STORAGE_KEYS.noteBodies, (rows) => rows.filter((b) => b.note_id !== id))
  },

  async pendingSyncCount(): Promise<number> {
    const arr = await this.getAll()
    return arr.filter((n) => !n.__synced).length
  },
}

// ─── Note Bodies ─────────────────────────────────────────────────────────────

export const localNoteBodiesService = {
  async getAll(): Promise<LocalNoteBody[]> {
    const arr = await localStore.getArray<LocalNoteBody>(LOCAL_STORAGE_KEYS.noteBodies)
    return [...arr].sort((a, b) =>
      a.note_id.localeCompare(b.note_id) || a.position - b.position,
    )
  },

  async listByNoteId(noteId: string): Promise<LocalNoteBody[]> {
    const all = await this.getAll()
    return all.filter((b) => b.note_id === noteId)
  },

  async create(
    noteId: string,
    row: Pick<NoteBody, 'label' | 'content' | 'position'> & { id?: string },
    account: string | null = storeOpenedFor(),
  ): Promise<LocalNoteBody> {
    const now = new Date().toISOString()
    const body: LocalNoteBody = {
      id: row.id ?? crypto.randomUUID(),
      note_id: noteId,
      label: row.label,
      content: row.content,
      position: row.position,
      synced_at: null,
      created_at: now,
      updated_at: now,
      __synced: false,
    }
    await localStore.pushItem(LOCAL_STORAGE_KEYS.noteBodies, body, { account })
    return body
  },

  async update(
    id: string,
    updates: Partial<Pick<NoteBody, 'label' | 'content' | 'position' | 'synced_at'>>,
    before?: (current: LocalNoteBody) => Promise<void>,
  ): Promise<LocalNoteBody> {
    return updateRow<LocalNoteBody>(LOCAL_STORAGE_KEYS.noteBodies, id, updates, 'NoteBody not found in local store', before)
  },

  async delete(id: string): Promise<void> {
    await localStore.change<LocalNoteBody>(LOCAL_STORAGE_KEYS.noteBodies, (rows) => rows.filter((b) => b.id !== id))
  },
}

// ─── Folders ─────────────────────────────────────────────────────────────────

export const localFoldersService = {
  async getAll(): Promise<LocalFolder[]> {
    const arr = await localStore.getArray<LocalFolder>(LOCAL_STORAGE_KEYS.folders)
    return [...arr].sort((a, b) => b.updated_at.localeCompare(a.updated_at))
  },

  async create(name: string, position: number, id: string = crypto.randomUUID(), account: string | null = storeOpenedFor()): Promise<LocalFolder> {
    const now = new Date().toISOString()
    const folder: LocalFolder = {
      id,
      name,
      position,
      // Secure folder không hỗ trợ ở local mode — luôn false
      is_secure: false,
      secure_salt: null,
      pbkdf2_iterations: DEFAULT_PBKDF2_ITERATIONS,
      secure_verifier_enc: null,
      created_at: now,
      updated_at: now,
      __synced: false,
    }
    await localStore.pushItem(LOCAL_STORAGE_KEYS.folders, folder, { account })
    return folder
  },

  async update(
    id: string,
    updates: Partial<
      Pick<
        Folder,
        | 'name'
        | 'position'
        | 'is_secure'
        | 'secure_salt'
        | 'pbkdf2_iterations'
        | 'secure_verifier_enc'
      >
    >,
  ): Promise<LocalFolder> {
    return updateRow<LocalFolder>(LOCAL_STORAGE_KEYS.folders, id, updates, 'Folder not found in local store')
  },

  async delete(id: string): Promise<void> {
    await localStore.change<LocalFolder>(LOCAL_STORAGE_KEYS.folders, (rows) => rows.filter((f) => f.id !== id))
  },
}
