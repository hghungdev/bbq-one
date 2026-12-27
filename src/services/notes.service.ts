import { supabase } from './supabase'
import type { Note } from '@/types'
import { getCurrentUserId, isAuthenticated } from '@/services/localFirst/authMode'
import { localNotesService } from '@/services/localFirst/localNotes.service'
import {
  acceptServerRow,
  isSyncConflictError,
  keepOther,
  type OptimisticUpdateOptions,
  resolveExpectedServerUpdatedAt,
  throwIfSyncConflict,
} from '@/utils/syncConflict'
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
    if (await isAuthenticated()) {
      const userId = await getCurrentUserId()
      const { data, error } = await supabase
        .from('notes')
        .insert({
          ...(note.id ? { id: note.id } : {}),
          title: note.title,
          folder_id: note.folder_id,
          tags: note.tags,
          user_id: userId,
        })
        .select()
        .single()
      if (error?.code === '23505' && note.id) {
        // Id do máy này đặt mà đã có: lượt gửi trước tới nơi nhưng mất phản hồi (Chrome tự gửi lại) → chính là hàng đó.
        const { data: mine } = await supabase.from('notes').select('*').eq('id', note.id).maybeSingle()
        if (mine) return acceptServerRow(mine)
      }
      if (error) throw error
      return acceptServerRow(data)
    }

    // Local mode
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
      const base = options?.row
      if (expected !== null && base) {
        const rpcArgs = (expectedUpdatedAt: string, baseRow: typeof base) => ({
          p_id: id,
          p_expected_updated_at: expectedUpdatedAt,
          p_title: updates.title ?? baseRow.title,
          p_folder_id: updates.folder_id !== undefined ? updates.folder_id : baseRow.folder_id,
          p_tags: updates.tags ?? baseRow.tags,
          p_synced_at: updates.synced_at ?? baseRow.synced_at ?? new Date().toISOString(),
        })
        let attempt = await supabase.rpc('bbq_update_note_if_current', rpcArgs(expected, base))
        if (
          attempt.error
          && isSyncConflictError(attempt.error)
          && (options?.retryOnConflictWithServerState || options?.retryIfTouchedByBody)
        ) {
          const { data: fresh, error: freshErr } = await supabase
            .from('notes')
            .select('*')
            .eq('id', id)
            .single()
          // U44: lưu nội dung làm máy chủ đổi giờ của ghi chú theo, cùng một giao dịch nên hai giờ bằng nhau → không phải máy khác sửa.
          let retry = !freshErr && !!fresh
          if (options?.retryOnConflictWithServerState && freshErr?.code === 'PGRST116') throw freshErr // đã bị xóa ở máy khác
          if (!options?.retryOnConflictWithServerState && freshErr && freshErr.code !== 'PGRST116') throw freshErr // mạng rớt giữa chừng: thử lại sau
          if (retry && !options?.retryOnConflictWithServerState) {
            const { data: touched, error: touchedErr } = await supabase
              .from('note_bodies')
              .select('id')
              .eq('note_id', id)
              .eq('updated_at', fresh.updated_at)
              .limit(1)
            if (touchedErr) throw touchedErr
            retry = Array.isArray(touched) && touched.length > 0
          }
          if (retry) {
            await options?.beforeOverwrite?.(fresh)
            attempt = await supabase.rpc(
              'bbq_update_note_if_current',
              rpcArgs(fresh.updated_at, fresh),
            )
          }
        }
        throwIfSyncConflict(attempt.error)
        if (attempt.error) throw attempt.error
        return acceptServerRow(attempt.data as Note)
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
    const local = await localNotesService.update(id, updates, keepOther(options))
    return { ...local, user_id: '' } as Note
  },

  async delete(id: string): Promise<void> {
    if (await isAuthenticated()) {
      const { error } = await supabase.from('notes').delete().eq('id', id)
      if (error) throw error
      await localNotesService.delete(id)
      return
    }
    await localNotesService.delete(id)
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
