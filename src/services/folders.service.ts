import { supabase } from './supabase'
import type { Folder } from '@/types'
import { DEFAULT_PBKDF2_ITERATIONS } from '@/utils/secureCrypto'
import { assertSignedOut, isAuthenticated } from '@/services/localFirst/authMode'
import { storeOpenedFor } from '@/services/localFirst/foreignStash'
import { localFoldersService } from '@/services/localFirst/localNotes.service'
import { fetchAllRows } from '@/utils/supabaseFetchAll'
import { insertRow } from './guardedUpdate'

function normalizeFolder(row: Folder): Folder {
  return {
    ...row,
    updated_at: row.updated_at ?? row.created_at,
    is_secure: row.is_secure ?? false,
    secure_salt: row.secure_salt ?? null,
    pbkdf2_iterations: row.pbkdf2_iterations ?? DEFAULT_PBKDF2_ITERATIONS,
    secure_verifier_enc: row.secure_verifier_enc ?? null,
  }
}

export const foldersService = {
  async getAll(): Promise<Folder[]> {
    if (await isAuthenticated()) {
      const data = await fetchAllRows<Folder>(() =>
        supabase
          .from('folders')
          .select('*')
          .order('updated_at', { ascending: false })
          .order('id', { ascending: true }),
      )
      return data.map(normalizeFolder)
    }

    // Local mode: folders đã được normalize khi tạo
    const arr = await localFoldersService.getAll()
    return arr.map((f) => ({ ...f, user_id: '' }) as Folder)
  },

  async create(name: string, position: number, id?: string): Promise<Folder> {
    const startedFor = storeOpenedFor()
    if (await isAuthenticated()) {
      const { data: { user }, error: authErr } = await supabase.auth.getUser()
      if (authErr) throw authErr
      if (!user) throw new Error('Not authenticated')
      return normalizeFolder(await insertRow<Folder>('folders', { ...(id ? { id } : {}), name, position, user_id: user.id }))
    }

    // Local mode
    assertSignedOut(startedFor)
    const local = await localFoldersService.create(name, position, id)
    return { ...local, user_id: '' } as Folder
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
  ): Promise<Folder> {
    if (await isAuthenticated()) {
      const { data, error } = await supabase
        .from('folders')
        .update(updates)
        .eq('id', id)
        .select()
        .single()
      if (error) throw error
      return normalizeFolder(data)
    }

    // Local mode
    const local = await localFoldersService.update(id, updates)
    return { ...local, user_id: '' } as Folder
  },

  async delete(id: string): Promise<void> {
    if (await isAuthenticated()) {
      const { error } = await supabase.from('folders').delete().eq('id', id)
      if (error) throw error
      // Folder tạo lúc offline còn trong store local-first — không xóa thì push tạo lại.
      await localFoldersService.delete(id)
      return
    }
    await localFoldersService.delete(id)
  },
}
