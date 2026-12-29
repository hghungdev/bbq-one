import { supabase } from './supabase'
import type { NoteBody } from '@/types'
import { assertSignedOut, getCurrentUserId, isAuthenticated } from '@/services/localFirst/authMode'
import { storeOpenedFor } from '@/services/localFirst/foreignStash'
import { localNoteBodiesService } from '@/services/localFirst/localNotes.service'
import { whileDeleting } from '@/services/localFirst/localStore.service'
import {
  acceptServerRow,
  keepOther,
  type OptimisticUpdateOptions,
  resolveExpectedServerUpdatedAt,
} from '@/utils/syncConflict'
import { createRow, guardedUpdate } from './guardedUpdate'
import { fetchAllRows } from '@/utils/supabaseFetchAll'

export const noteBodiesService = {
  async getAll(): Promise<NoteBody[]> {
    if (await isAuthenticated()) {
      const data = await fetchAllRows<NoteBody>(() =>
        supabase
          .from('note_bodies')
          .select('*')
          .order('note_id', { ascending: true })
          .order('position', { ascending: true })
          .order('id', { ascending: true }),
      )
      return data.map(acceptServerRow)
    }

    // Local mode
    const arr = await localNoteBodiesService.getAll()
    return arr.map((b) => ({ ...b, user_id: '' }) as NoteBody)
  },

  async listByNoteId(noteId: string): Promise<NoteBody[]> {
    if (await isAuthenticated()) {
      const { data, error } = await supabase
        .from('note_bodies')
        .select('*')
        .eq('note_id', noteId)
        .order('position', { ascending: true })
      if (error) throw error
      return (data ?? []).map(acceptServerRow)
    }

    // Local mode
    const arr = await localNoteBodiesService.listByNoteId(noteId)
    return arr.map((b) => ({ ...b, user_id: '' }) as NoteBody)
  },

  async create(
    noteId: string,
    /** `id` do máy này đặt → thử lại sau khi mất phản hồi không đẻ thêm hàng (N8). */
    row: Pick<NoteBody, 'label' | 'content' | 'position'> & { id?: string },
  ): Promise<NoteBody> {
    const startedFor = storeOpenedFor()
    if (await isAuthenticated()) {
      const userId = await getCurrentUserId()
      const { id, label, content, position } = row
      return createRow<NoteBody>('note_bodies', { ...(id ? { id } : {}), note_id: noteId, user_id: userId, label, content, position })
    }

    // Local mode
    assertSignedOut(startedFor)
    const local = await localNoteBodiesService.create(noteId, row)
    return { ...local, user_id: '' } as NoteBody
  },

  async update(
    id: string,
    updates: Partial<Pick<NoteBody, 'label' | 'content' | 'position' | 'synced_at'>>,
    options?: OptimisticUpdateOptions & { row?: Pick<NoteBody, 'label' | 'content' | 'position' | 'updated_at' | 'synced_at'> },
  ): Promise<NoteBody> {
    if (await isAuthenticated()) {
      const expected = resolveExpectedServerUpdatedAt(options)
      if (options?.row && (expected !== null || options.background)) {
        return guardedUpdate<NoteBody>({ table: 'note_bodies', id, expected, row: options.row as NoteBody, updates, options })
      }
      const { data, error } = await supabase
        .from('note_bodies')
        .update(updates)
        .eq('id', id)
        .select()
        .single()
      if (error) throw error
      return acceptServerRow(data)
    }

    // Local mode
    assertSignedOut()
    const local = await localNoteBodiesService.update(id, updates, keepOther(options))
    return { ...local, user_id: '' } as NoteBody
  },

  async delete(id: string): Promise<void> {
    if (await isAuthenticated()) {
      return whileDeleting(id, async () => {
        const { error } = await supabase.from('note_bodies').delete().eq('id', id)
        if (error) throw error
        // Body tạo lúc offline / giữ ở máy còn trong store local-first — không xóa thì push đẩy lại.
        await localNoteBodiesService.delete(id)
      })
    }
    await localNoteBodiesService.delete(id)
  },
}
