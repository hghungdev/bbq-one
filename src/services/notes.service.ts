import { supabase } from './supabase'
import { mfaService } from '@/services/mfa.service'
import { dropDraftsOf } from '@/services/noteDraft.service'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import { localStore } from '@/services/localFirst/localStore.service'
import type { Note } from '@/types'
import { assertSignedOut, getCurrentUserId, isAuthenticated } from '@/services/localFirst/authMode'
import { storeOpenedFor } from '@/services/localFirst/foreignStash'
import { localNotesService } from '@/services/localFirst/localNotes.service'
import { whileDeleting } from '@/services/localFirst/localStore.service'
import {
  acceptServerRow,
  keepOther,
  type OptimisticUpdateOptions,
  resolveExpectedServerUpdatedAt,
} from '@/utils/syncConflict'
import { createRow, guardedUpdate } from './guardedUpdate'
import { fetchAllRows } from '@/utils/supabaseFetchAll'

export const notesService = {
  async getAll(): Promise<Note[]> {
    if (await isAuthenticated()) {
      const data = await fetchAllRows<Note>(() =>
        supabase
          .from('notes')
          .select('*')
          .order('updated_at', { ascending: false })
          .order('id', { ascending: true }),
      )
      return data.map(acceptServerRow)
    }

    // Local mode
    const arr = await localNotesService.getAll()
    return arr
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((n) => ({ ...n, user_id: '' }) as Note)
  },

  /** `id` do máy này đặt → thử lại sau khi mất phản hồi không đẻ thêm ghi chú (N8). */
  async create(note: Pick<Note, 'title' | 'folder_id' | 'tags'> & { id?: string }): Promise<Note> {
    const startedFor = storeOpenedFor()
    if (await isAuthenticated()) {
      const userId = await getCurrentUserId()
      const { id, title, folder_id, tags } = note
      return createRow<Note>('notes', { ...(id ? { id } : {}), title, folder_id, tags, user_id: userId })
    }

    // Local mode
    assertSignedOut(startedFor)
    const local = await localNotesService.create(note)
    return { ...local, user_id: '' } as Note
  },

  async update(
    id: string,
    updates: Partial<Pick<Note, 'title' | 'folder_id' | 'tags' | 'synced_at'>>,
    options?: OptimisticUpdateOptions & { row?: Pick<Note, 'title' | 'folder_id' | 'tags' | 'updated_at' | 'synced_at'> },
  ): Promise<Note> {
    if (await isAuthenticated()) {
      const expected = resolveExpectedServerUpdatedAt(options)
      if (options?.row && (expected !== null || options.background)) {
        return guardedUpdate<Note>({
          table: 'notes',
          id,
          expected,
          row: options.row as Note,
          updates,
          options,
          // U44: lưu nội dung làm máy chủ đổi giờ của ghi chú theo, cùng một giao dịch nên hai giờ bằng nhau → không phải máy khác sửa.
          harmless: async (fresh) => {
            const { data: touched, error: touchedErr } = await supabase
              .from('note_bodies')
              .select('id')
              .eq('note_id', id)
              .eq('updated_at', fresh.updated_at)
              .limit(1)
            if (touchedErr) throw touchedErr
            return Array.isArray(touched) && touched.length > 0
          },
        })
      }
      const { data, error } = await supabase
        .from('notes')
        .update(updates)
        .eq('id', id)
        .select()
        .single()
      if (error) throw error
      return acceptServerRow(data)
    }

    // Local mode
    assertSignedOut()
    const local = await localNotesService.update(id, updates, keepOther(options))
    return { ...local, user_id: '' } as Note
  },

  async delete(id: string): Promise<void> {
    if (await isAuthenticated()) {
      await whileDeleting(id, async () => {
        const { error } = await supabase.from('notes').delete().eq('id', id)
        if (error) throw error
        await localNotesService.delete(id)
      })
    } else await localNotesService.delete(id)
    await dropDraftsOf(id) // Q7: chính người dùng bỏ ghi chú này → chữ gõ dở của nó cũng đi theo
  },

  /**
   * H8 (QC11): hàng này chắc chắn không còn trên máy chủ? Danh sách vừa tải KHÔNG đủ để kết luận: nó có thể là bản chụp trước khi hàng được gửi lên. Hỏi thẳng đúng id, và loại trường
   * hợp máy chủ đang giấu hàng (hai bước). Chưa đăng nhập: theo kho máy. Lỗi mạng → ném.
   * stillWaiting: hàng vốn đang nằm trong kho chờ gửi, chỉ hỏi máy chủ.
   */
  async isGone(table: 'folders' | 'notes' | 'note_bodies', id: string, stillWaiting = false): Promise<boolean> {
    const key = { folders: LOCAL_STORAGE_KEYS.folders, notes: LOCAL_STORAGE_KEYS.notes, note_bodies: LOCAL_STORAGE_KEYS.noteBodies }[table]
    // Kho chờ gửi đọc TRƯỚC khi hỏi máy chủ: hàng rời kho này là lúc máy chủ đã có nó.
    if (!stillWaiting && (await localStore.getArray<{ id: string }>(key)).some((r) => r.id === id)) return false
    if (!(await isAuthenticated())) return true
    const { data, error } = await supabase.from(table).select('id').eq('id', id).maybeSingle()
    if (error) throw error
    return !data && !(await mfaService.hidesRows())
  },

  /**
   * Full-text phía server (đăng nhập): title/tags trên notes + label/content trên note_bodies, gốc từ tiếng Anh.
   * P4: không đăng nhập / lỗi / không khớp → [] — store đã tìm trên RAM (filterNotesByText); không tải cả kho
   * (getAll) về lọc ở mỗi nhịp gõ nữa.
   */
  async searchFullText(query: string): Promise<Note[]> {
    const q = query.trim()
    if (!q || !(await isAuthenticated())) return []

    const { data: titleRows, error: errTitle } = await supabase
      .from('notes')
      .select('*')
      .textSearch('fts', q, { type: 'plain', config: 'english' })
      .order('updated_at', { ascending: false })

    const { data: bodyIdRows, error: errBody } = await supabase
      .from('note_bodies')
      .select('note_id')
      .textSearch('fts', q, { type: 'plain', config: 'english' })

    if (errTitle || errBody) return []

    const ids = new Set<string>()
    for (const n of titleRows ?? []) ids.add(n.id)
    for (const b of bodyIdRows ?? []) ids.add(b.note_id)
    if (ids.size === 0) return []

    const { data: merged, error: errIn } = await supabase
      .from('notes')
      .select('*')
      .in('id', [...ids])
      .order('updated_at', { ascending: false })

    if (errIn) return []
    return (merged ?? []).map(acceptServerRow)
  },
}
