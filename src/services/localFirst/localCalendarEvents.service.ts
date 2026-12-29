import { CALENDAR_MAX_EVENTS_PER_DAY } from '@/constants/calendar'
import { storeOpenedFor } from './foreignStash'
import { localStore } from './localStore.service'
import { LOCAL_STORAGE_KEYS } from '@/types/localFirst'
import type { LocalCalendarEvent } from '@/types/localFirst'
import type { CalendarEventCreateInput, CalendarEventUpdateInput } from '@/types/calendar'

// ─── Calendar events (local-first, chrome.storage.local) ──────────────────────

export const localCalendarEventsService = {
  async getAll(): Promise<LocalCalendarEvent[]> {
    return localStore.getArray<LocalCalendarEvent>(LOCAL_STORAGE_KEYS.calendarEvents)
  },

  async listByDateRange(startISO: string, endISO: string): Promise<LocalCalendarEvent[]> {
    const all = await this.getAll()
    return all.filter((e) => e.event_date >= startISO && e.event_date <= endISO)
  },

  async create(input: CalendarEventCreateInput & { id?: string }): Promise<LocalCalendarEvent> {
    const all = await this.getAll()
    const sameDay = all.filter((e) => e.event_date === input.event_date).length
    if (sameDay >= CALENDAR_MAX_EVENTS_PER_DAY) {
      throw new Error('MAX_EVENTS_PER_DAY')
    }
    return (await this.createMany([input]))[0]
  },

  /** A4: cả chuỗi vào kho trong một lần ghi. H12: `account` như localNotesService.create. */
  async createMany(inputs: (CalendarEventCreateInput & { id?: string })[], account: string | null = storeOpenedFor()): Promise<LocalCalendarEvent[]> {
    const now = new Date().toISOString()
    const events = inputs.map((input): LocalCalendarEvent => ({
      id: input.id ?? crypto.randomUUID(),
      event_date: input.event_date,
      title: input.title,
      description: input.description ?? '',
      is_done: false,
      position: input.position ?? 0,
      color: input.color ?? null,
      start_time: null,
      end_time: null,
      created_at: now,
      updated_at: now,
      synced_at: null,
      __synced: false,
      // F3: chỉ ghi khi có — đẩy lên server (upsert mọi trường) không gửi cột mới cho sự kiện đơn.
      ...(input.series_id ? { series_id: input.series_id } : {}),
    }))
    const ids = new Set(events.map((e) => e.id))
    await localStore.change<LocalCalendarEvent>(LOCAL_STORAGE_KEYS.calendarEvents, (rows) => [...rows.filter((e) => !ids.has(e.id)), ...events], { account })
    return events
  },

  async update(id: string, updates: CalendarEventUpdateInput): Promise<LocalCalendarEvent> {
    let saved: LocalCalendarEvent | undefined
    await localStore.change<LocalCalendarEvent>(LOCAL_STORAGE_KEYS.calendarEvents, (rows) =>
      rows.map((e) => (e.id === id ? (saved = { ...e, ...updates, updated_at: new Date().toISOString(), __synced: false }) : e)),
    )
    if (!saved) throw new Error('Calendar event not found in local store')
    return saved
  },

  async delete(id: string): Promise<void> {
    await localStore.change<LocalCalendarEvent>(LOCAL_STORAGE_KEYS.calendarEvents, (rows) => rows.filter((e) => e.id !== id))
  },

  async pendingSyncCount(): Promise<number> {
    const arr = await this.getAll()
    return arr.filter((e) => !e.__synced).length
  },
}
