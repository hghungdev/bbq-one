import { CALENDAR_MAX_EVENTS_PER_DAY } from '@/constants/calendar'
import { supabase } from './supabase'
import { assertSignedOut, isAuthenticated } from '@/services/localFirst/authMode'
import { localCalendarEventsService } from '@/services/localFirst/localCalendarEvents.service'
import { whileDeleting } from '@/services/localFirst/localStore.service'
import type {
  CalendarEvent,
  CalendarEventCreateInput,
  CalendarEventUpdateInput,
} from '@/types/calendar'
import {
  acceptServerRow,
  type OptimisticUpdateOptions,
  resolveExpectedServerUpdatedAt,
} from '@/utils/syncConflict'
import { createRow, guardedUpdate } from './guardedUpdate'
import { fetchAllRows } from '@/utils/supabaseFetchAll'

export const calendarEventsService = {
  async getAll(): Promise<CalendarEvent[]> {
    if (await isAuthenticated()) {
      const data = await fetchAllRows<CalendarEvent>(() =>
        supabase
          .from('calendar_events')
          .select('*')
          .order('event_date', { ascending: true })
          .order('position', { ascending: true })
          .order('id', { ascending: true }),
      )
      return data.map(acceptServerRow) as CalendarEvent[]
    }
    const arr = await localCalendarEventsService.getAll()
    return arr
      .sort((a, b) => {
        if (a.event_date !== b.event_date) return a.event_date.localeCompare(b.event_date)
        return a.position - b.position
      })
      .map((e) => ({ ...e, user_id: '' }) as CalendarEvent)
  },

  async listByDateRange(startISO: string, endISO: string): Promise<CalendarEvent[]> {
    if (await isAuthenticated()) {
      const { data, error } = await supabase
        .from('calendar_events')
        .select('*')
        .gte('event_date', startISO)
        .lte('event_date', endISO)
        .order('event_date', { ascending: true })
        .order('position', { ascending: true })
      if (error) throw error
      return (data ?? []).map(acceptServerRow) as CalendarEvent[]
    }
    const arr = await localCalendarEventsService.listByDateRange(startISO, endISO)
    return arr
      .sort((a, b) => {
        if (a.event_date !== b.event_date) return a.event_date.localeCompare(b.event_date)
        return a.position - b.position
      })
      .map((e) => ({ ...e, user_id: '' }) as CalendarEvent)
  },

  /** A2: `signedIn` = người dùng tạo lúc đang đăng nhập. Phiên hết trong lúc chờ gửi thì báo lỗi, đừng rơi vào kho của lúc chưa đăng nhập. */
  async create(input: CalendarEventCreateInput & { id?: string }, signedIn = false): Promise<CalendarEvent> {
    if (await isAuthenticated()) {
      const { data: { user }, error: authErr } = await supabase.auth.getUser()
      if (authErr) throw authErr
      if (!user) throw new Error('Not authenticated')
      const { count, error: countErr } = await supabase
        .from('calendar_events')
        .select('id', { count: 'exact', head: true })
        .eq('event_date', input.event_date)
      if (countErr) throw countErr
      if ((count ?? 0) >= CALENDAR_MAX_EVENTS_PER_DAY) {
        throw new Error('MAX_EVENTS_PER_DAY')
      }
      return createRow<CalendarEvent>('calendar_events', {
        ...(input.id ? { id: input.id } : {}),
        event_date: input.event_date,
        title: input.title,
        description: input.description ?? '',
        position: input.position ?? 0,
        color: input.color ?? null,
        is_done: false,
        // F3: chỉ gửi khi có — sự kiện đơn vẫn tạo được dù server chưa chạy migration 018.
        ...(input.series_id ? { series_id: input.series_id } : {}),
        user_id: user.id,
      })
    }
    if (signedIn) throw new Error('Not authenticated')
    const local = await localCalendarEventsService.create(input)
    return { ...local, user_id: '' } as CalendarEvent
  },

  async update(
    id: string,
    updates: CalendarEventUpdateInput,
    options?: OptimisticUpdateOptions & { row?: CalendarEvent },
  ): Promise<CalendarEvent> {
    if (await isAuthenticated()) {
      const expected = resolveExpectedServerUpdatedAt(options)
      if (options?.row && (expected !== null || options.background)) {
        return guardedUpdate<CalendarEvent>({ table: 'calendar_events', id, expected, row: options.row, updates, options })
      }
      const { data, error } = await supabase
        .from('calendar_events')
        .update(updates)
        .eq('id', id)
        .select()
        .single()
      if (error) throw error
      return acceptServerRow(data) as CalendarEvent
    }
    assertSignedOut()
    const local = await localCalendarEventsService.update(id, updates)
    return { ...local, user_id: '' } as CalendarEvent
  },

  async delete(id: string): Promise<void> {
    if (await isAuthenticated()) {
      return whileDeleting(id, async () => {
        const { error } = await supabase.from('calendar_events').delete().eq('id', id)
        if (error) throw error
        await localCalendarEventsService.delete(id)
      })
    }
    await localCalendarEventsService.delete(id)
  },
}
