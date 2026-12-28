import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { CALENDAR_EVENTS_CACHE_KEY, CALENDAR_MAX_EVENTS_PER_DAY } from '@/constants/calendar'
import { BBQ_DATA_OWNER_USER_ID_KEY } from '@/constants/storage'
import { trackRowsOwner } from '@/services/localFirst/rowsOwner'
import { useAuthStore } from '@/stores/auth'
import { calendarEventsService } from '@/services/calendarEvents.service'
import { localCalendarEventsService } from '@/services/localFirst/localCalendarEvents.service'
import { normalizeLocalDateKey } from '@/utils/calendarDate'
import { recurrenceDates, type RecurrenceFreq } from '@/utils/calendarRecurrence'
import type {
  CalendarEvent,
  CalendarEventCreateInput,
  CalendarEventUpdateInput,
} from '@/types/calendar'
import { withTimeout } from '@/utils/withTimeout'
import { isOnline } from '@/services/networkReachability.service'
import { isNetworkError } from '@/utils/networkErrors'
import { isRowMissingOnServerError, isSyncConflictError, nextLocalUpdatedAt } from '@/utils/syncConflict'
import { scheduleAutoSync } from '@/services/autoSync.service'
import { isCalendarEventDirty, mergeFreshWithDirtyLocal, mergeSnapshotWithStored, stampsOf } from '@/services/sync.service'
import { CALENDAR_CACHE_LOCK, withWebLock } from '@/utils/webLock'
import { useUndoToastStore } from '@/stores/undoToast'
import { useLangStore } from '@/stores/uiLang'
import { readCachedArray, safeCacheWrite } from '@/utils/cacheWrite'
import { sameRows } from '@/utils/rowsEqual'

const NETWORK_LOAD_MS = 12_000

/** F3: phạm vi khi sửa / xóa sự kiện thuộc chuỗi lặp. */
export type SeriesScope = 'one' | 'following' | 'all'

export const useCalendarEventsStore = defineStore('calendarEvents', () => {
  const events = ref<CalendarEvent[]>([])
  const loadError = ref<string | null>(null)
  /** Date currently displayed in the modal ('YYYY-MM-DD' | null). */
  const activeDate = ref<string | null>(null)
  /** Event currently being edited (null when creating). */
  const activeEventId = ref<string | null>(null)
  /** Lọc theo title — ô 🔍 trong hàng điều hướng tháng (CalendarInlineSearch). */
  const searchQuery = ref('')
  /** Ô được focus khi chọn kết quả search — không bật modal. */
  const gridFocusDateKey = ref<string | null>(null)
  /** U2: Ctrl+F ở tab Calendar → CalendarInlineSearch mở + focus (tăng để kích watch). */
  const searchFocusRequest = ref(0)

  function withNormalizedDates(list: CalendarEvent[]): CalendarEvent[] {
    return list.map((e) => ({ ...e, event_date: normalizeLocalDateKey(e.event_date) }))
  }

  const eventsByDate = computed(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const e of events.value) {
      const list = map.get(e.event_date) ?? []
      list.push(e)
      map.set(e.event_date, list)
    }
    // Sort each bucket by position
    for (const [k, list] of map) {
      list.sort((a, b) => a.position - b.position)
      map.set(k, list)
    }
    return map
  })

  function eventsForDate(dateKey: string): CalendarEvent[] {
    return eventsByDate.value.get(dateKey) ?? []
  }

  /** Ô lịch: khi có search chỉ hiện sự kiện khớp title. */
  function eventsMatchingSearchForDate(dateKey: string): CalendarEvent[] {
    const list = eventsForDate(dateKey)
    const q = searchQuery.value.trim().toLowerCase()
    if (!q) return list
    return list.filter((e) => e.title.toLowerCase().includes(q))
  }

  /** Toàn bộ sự kiện khớp title (có search text) — sắp xếp theo ngày để disambiguate trùng title. */
  const calendarSearchMatches = computed(() => {
    const q = searchQuery.value.trim().toLowerCase()
    if (!q) return [] as CalendarEvent[]
    return events.value
      .filter((e) => e.title.toLowerCase().includes(q))
      .slice()
      .sort((a, b) => a.event_date.localeCompare(b.event_date) || a.position - b.position)
  })

  function setSearchQuery(q: string): void {
    searchQuery.value = q
  }

  function requestSearchFocus(): void {
    searchFocusRequest.value++
  }

  function clearCalendarSearch(): void {
    searchQuery.value = ''
    gridFocusDateKey.value = null
  }

  /** C16: id sự kiện context này cố ý xóa — persistCache không kéo về từ đĩa; khôi phục thì gỡ ra. */
  const removedIds = new Set<string>()

  const rowsOwner = trackRowsOwner()
  /** Giờ sửa của từng sự kiện mà cửa sổ này đọc / ghi ở kho lần gần nhất (như notes.lastOnDisk). */
  const lastOnDisk = new Map<string, string>()
  const rememberDisk = (rows: readonly CalendarEvent[]): void => rows.forEach((e) => lastOnDisk.set(e.id, e.updated_at))

  function persistCache(): Promise<void> {
    return withWebLock(CALENDAR_CACHE_LOCK, writeCache)
  }

  async function writeCache(): Promise<void> {
    const stored = await chrome.storage.local.get([CALENDAR_EVENTS_CACHE_KEY, BBQ_DATA_OWNER_USER_ID_KEY])
    // T1: như notes.writeCache.
    if (rowsOwner.foreign(stored[BBQ_DATA_OWNER_USER_ID_KEY], useAuthStore().user?.id)) return
    const disk = readCachedArray<CalendarEvent>(stored[CALENDAR_EVENTS_CACHE_KEY]) ?? []
    events.value = mergeSnapshotWithStored(events.value, disk, isCalendarEventDirty, removedIds, (e) => lastOnDisk.get(e.id) === e.updated_at)
    rememberDisk(events.value)
    await safeCacheWrite({ [CALENDAR_EVENTS_CACHE_KEY]: events.value }, (e) => {
      loadError.value = e instanceof Error ? e.message : 'Cache write failed'
    })
  }

  /**
   * P5: trả mảng thô trên đĩa — CHỈ khi là mảng chuẩn (cache hỏng `{0:…}` của bản cũ → null → loadAll vẫn ghi lại
   * dạng mảng, C11).
   */
  async function hydrateFromCache(): Promise<CalendarEvent[] | null> {
    const started = signOuts
    const before = stampsOf(events.value)
    const cached = await withWebLock(CALENDAR_CACHE_LOCK, () => chrome.storage.local.get([CALENDAR_EVENTS_CACHE_KEY, BBQ_DATA_OWNER_USER_ID_KEY]))
    // T1: như notes.readCache.
    if (started !== signOuts) return null
    const owner: unknown = cached[BBQ_DATA_OWNER_USER_ID_KEY]
    if (rowsOwner.foreign(owner, useAuthStore().user?.id)) {
      forgetRows()
      return null
    }
    rowsOwner.took(owner)
    const stored: unknown = cached[CALENDAR_EVENTS_CACHE_KEY]
    const raw = readCachedArray<CalendarEvent>(stored)
    rememberDisk(raw ?? [])
    if (raw && raw.length > 0) {
      const normalized = withNormalizedDates(raw)
      // R5: sự kiện vừa sửa / thêm / xóa trong lúc đang đọc đĩa → giữ theo RAM.
      if (!sameRows(normalized, events.value)) {
        events.value = mergeFreshWithDirtyLocal(normalized.filter((e) => !removedIds.has(e.id)), events.value, (e) => before.get(e.id) !== e.updated_at)
      }
    }
    return Array.isArray(stored) ? (stored as CalendarEvent[]) : null
  }

  /** U43: tăng mỗi lần đăng xuất — lượt tải bắt đầu trước đó mà về muộn thì bỏ. */
  let signOuts = 0

  /** QC1: như notes.forgetRows. */
  function forgetRows(keepFor?: string): void {
    if (keepFor !== undefined && !rowsOwner.foreign(keepFor)) return
    signOuts++
    events.value = []
    lastOnDisk.clear()
    rowsOwner.forget()
  }

  async function loadAll(signedOut = false): Promise<void> {
    if (signedOut) signOuts++
    const started = signOuts
    loadError.value = null
    try {
      const disk = await hydrateFromCache()
      if (!isOnline() && !signedOut) return
      const before = stampsOf(events.value)
      const fresh = await withTimeout(
        calendarEventsService.getAll(),
        NETWORK_LOAD_MS,
        'Load calendar timed out',
      )
      if (started !== signOuts) return
      // Không đè row đang dirty (sửa offline chưa push) bằng bản server cũ.
      // U43: sự kiện vừa xóa ở đây trong lúc đang tải không hiện lại.
      const here = new Set(events.value.map((e) => e.id))
      const merged = mergeFreshWithDirtyLocal(
        withNormalizedDates(fresh.filter((e) => !before.has(e.id) || here.has(e.id))),
        events.value,
        (e) => isCalendarEventDirty(e) || before.get(e.id) !== e.updated_at,
      )
      // P5: không có gì mới (RAM lẫn đĩa đã đúng) → không gán lại, không ghi lại cache.
      if (disk && sameRows(merged, events.value) && sameRows(merged, disk)) return
      events.value = merged
      await persistCache()
    } catch (e) {
      loadError.value = e instanceof Error ? e.message : 'Load calendar failed'
      // Fall back to cache
      await hydrateFromCache()
    }
  }

  /** Y7: lượt tạo / sửa đang gửi. */
  const sending = new Set<Promise<unknown>>()
  function track<T>(run: Promise<T>): Promise<T> {
    sending.add(run)
    const done = (): boolean => sending.delete(run)
    run.then(done, done)
    return run
  }
  /** Chờ gửi xong trước khi đăng xuất; tối đa `maxMs`. */
  async function flush(maxMs: number): Promise<void> {
    if (sending.size > 0) await Promise.race([Promise.allSettled([...sending]), new Promise((resolve) => setTimeout(resolve, maxMs))])
  }

  const createEvent = (input: CalendarEventCreateInput): Promise<CalendarEvent> => track(createNow(input))
  async function createNow(input: CalendarEventCreateInput): Promise<CalendarEvent> {
    const dayKey = normalizeLocalDateKey(input.event_date)
    const siblings = eventsForDate(dayKey)
    if (siblings.length >= CALENDAR_MAX_EVENTS_PER_DAY) {
      throw new Error('MAX_EVENTS_PER_DAY')
    }
    const nextPos =
      siblings.length === 0 ? 0 : Math.max(...siblings.map((e) => e.position)) + 1
    const started = signOuts
    const fields = { ...input, id: crypto.randomUUID(), event_date: dayKey, position: nextPos } // cùng id ở mọi nơi: gửi lại vẫn là một sự kiện (N8)
    const show = async (e: CalendarEvent): Promise<CalendarEvent> => {
      const row = { ...e, event_date: normalizeLocalDateKey(e.event_date) }
      if (started !== signOuts) return row // T1: đã đăng xuất / đổi người trong lúc chờ
      events.value = [...events.value.filter((x) => x.id !== row.id), row]
      await persistCache()
      return row
    }
    if (!useAuthStore().isAuthenticated) return show(await calendarEventsService.create(fields))
    // W4: xếp vào kho chờ gửi trước, gửi sau — đóng popup trước khi máy chủ trả lời thì lượt đồng bộ kế tiếp gửi giúp.
    const waiting = await show({ ...(await localCalendarEventsService.create(fields)), user_id: '' } as CalendarEvent)
    try {
      const row = await show(await calendarEventsService.create(fields))
      if (started === signOuts && row.synced_at) await localCalendarEventsService.delete(row.id) // chưa có giờ máy chủ = phiên vừa hết hạn, mới chỉ nằm trên máy
      return row
    } catch (e) {
      if (started !== signOuts) throw e
      if (!isOnline() || isNetworkError(e)) {
        scheduleAutoSync('calendar-create-offline')
        return waiting
      }
      await localCalendarEventsService.delete(fields.id)
      removedIds.add(fields.id)
      events.value = events.value.filter((x) => x.id !== fields.id)
      await persistCache()
      throw e
    }
  }

  /**
   * U3: tạo sự kiện lặp lại = tạo sẵn từng lần lặp qua createEvent (offline / local-first như cũ).
   * Ngày đã đủ CALENDAR_MAX_EVENTS_PER_DAY → bỏ qua, báo lại trong `skipped`. Lỗi khác → dừng và
   * ném như tạo đơn lẻ (các lần đã tạo giữ nguyên).
   */
  const createRecurringEvents = (input: CalendarEventCreateInput, rule: { freq: RecurrenceFreq; count: number }): Promise<{ created: CalendarEvent[]; skipped: string[] }> => track(createSeries(input, rule))
  async function createSeries(
    input: CalendarEventCreateInput,
    rule: { freq: RecurrenceFreq; count: number },
  ): Promise<{ created: CalendarEvent[]; skipped: string[] }> {
    const created: CalendarEvent[] = []
    const skipped: string[] = []
    // F3: mọi lần lặp tạo cùng lúc có chung series_id → sửa / xóa được cả chuỗi.
    const seriesId = crypto.randomUUID()
    for (const dateKey of recurrenceDates(input.event_date, rule.freq, rule.count)) {
      if (eventsForDate(dateKey).length >= CALENDAR_MAX_EVENTS_PER_DAY) {
        skipped.push(dateKey)
        continue
      }
      try {
        created.push(await createEvent({ ...input, event_date: dateKey, series_id: seriesId }))
      } catch (e) {
        if (e instanceof Error && e.message === 'MAX_EVENTS_PER_DAY') {
          skipped.push(dateKey)
          continue
        }
        throw e
      }
    }
    return { created, skipped }
  }

  const updateEvent = (id: string, updates: CalendarEventUpdateInput): Promise<void> => track(updateNow(id, updates))
  async function updateNow(id: string, updates: CalendarEventUpdateInput): Promise<void> {
    const row = events.value.find((e) => e.id === id)
    if (!row) return
    // Danh sách có thể đổi trong lúc chờ máy chủ → thay đúng sự kiện theo id, không theo vị trí cũ.
    const put = (next: CalendarEvent): void => {
      events.value = events.value.map((e) => (e.id === id ? next : e))
    }
    // W4: ghi xuống máy trước, gửi sau — đóng popup trước khi máy chủ trả lời thì syncFromCache gửi giúp (hàng có cột synced_at → nhận ra là chưa gửi).
    const mine: CalendarEvent = { ...row, ...updates, event_date: normalizeLocalDateKey(updates.event_date ?? row.event_date), updated_at: nextLocalUpdatedAt(row) }
    put(mine)
    await persistCache()
    /** Trong lúc chờ, sự kiện này lại được sửa tiếp → để lần sửa sau lo. */
    const current = (): CalendarEvent | undefined => events.value.find((e) => e.id === id)
    try {
      const updated = await calendarEventsService.update(id, updates, {
        row,
        retryOnConflictWithServerState: true,
      })
      const cur = current()
      const older = !!cur && !isCalendarEventDirty(cur) && new Date(updated.updated_at) > new Date(cur.updated_at)
      if (cur?.updated_at !== mine.updated_at && !older) return
      put({ ...updated, event_date: normalizeLocalDateKey(updated.event_date) })
      await persistCache()
    } catch (e) {
      // Sự kiện tạo lúc mất mạng / máy chủ lỗi còn chờ đẩy: máy chủ báo "không có hàng" → cũng sửa trên máy, đẩy sau.
      const notPushedYet = !row.synced_at && isRowMissingOnServerError(e)
      if (isSyncConflictError(e) || (isOnline() && !isNetworkError(e) && !notPushedYet)) {
        if (current()?.updated_at === mine.updated_at) {
          put(row)
          await persistCache()
        }
        throw e
      }
      scheduleAutoSync('calendar-update-offline')
    }
  }

  /** F3: số sự kiện cùng chuỗi (đếm một lượt cho cả kho). */
  const seriesCounts = computed(() => {
    const map = new Map<string, number>()
    for (const e of events.value) {
      if (e.series_id) map.set(e.series_id, (map.get(e.series_id) ?? 0) + 1)
    }
    return map
  })

  /** F3: số sự kiện trong chuỗi của `id` — không thuộc chuỗi = 1. */
  function seriesSize(id: string): number {
    const sid = events.value.find((e) => e.id === id)?.series_id
    return sid ? seriesCounts.value.get(sid) ?? 1 : 1
  }

  /**
   * F3: sự kiện bị ảnh hưởng khi sửa / xóa `id` theo phạm vi — `one` hoặc không thuộc chuỗi → chỉ chính nó;
   * `following` → cùng chuỗi từ ngày của nó trở đi; `all` → cả chuỗi. Sắp theo ngày.
   */
  function seriesTargets(id: string, scope: SeriesScope): CalendarEvent[] {
    const ev = events.value.find((e) => e.id === id)
    if (!ev) return []
    const sid = ev.series_id
    if (scope === 'one' || !sid) return [ev]
    return events.value
      .filter((e) => e.series_id === sid && (scope === 'all' || e.event_date >= ev.event_date))
      .sort((a, b) => a.event_date.localeCompare(b.event_date) || a.position - b.position)
  }

  /** F3: sửa theo phạm vi — từng sự kiện đi qua updateEvent (offline / xung đột như sửa đơn lẻ). */
  async function updateSeries(id: string, scope: SeriesScope, updates: CalendarEventUpdateInput): Promise<void> {
    for (const ev of seriesTargets(id, scope)) {
      await updateEvent(ev.id, updates)
    }
  }

  /** F3: xóa theo phạm vi — một lượt hoàn tác cho cả nhóm. */
  async function deleteSeries(id: string, scope: SeriesScope): Promise<void> {
    await deleteEvents(seriesTargets(id, scope).map((e) => e.id))
  }

  async function deleteEvent(id: string): Promise<void> {
    await deleteEvents([id])
  }

  /**
   * Xóa (có hoàn tác 5 s) một hoặc nhiều sự kiện. F3: nhiều sự kiện = MỘT lượt hoàn tác, id hành động
   * `calendar:<id1>,<id2>,…` (hàng đợi xóa tách từng id khi popup đóng giữa chừng).
   */
  async function deleteEvents(ids: string[]): Promise<void> {
    const snaps: { event: CalendarEvent; index: number }[] = []
    for (const id of ids) {
      const index = events.value.findIndex((e) => e.id === id)
      if (index !== -1) snaps.push({ event: { ...events.value[index] }, index })
    }
    if (snaps.length === 0) return
    const idSet = new Set(snaps.map((s) => s.event.id))
    const prevActiveDate = activeDate.value
    const prevActiveEventId = activeEventId.value

    for (const id of idSet) removedIds.add(id)
    events.value = events.value.filter((e) => !idSet.has(e.id))
    if (activeEventId.value && idSet.has(activeEventId.value)) activeEventId.value = null
    await persistCache()

    // Khôi phục theo vị trí cũ tăng dần — chèn lại đúng chỗ.
    const restore = (list: { event: CalendarEvent; index: number }[]): void => {
      for (const s of [...list].sort((a, b) => a.index - b.index)) restoreEventSnapshot(s.event, s.index)
      if (activeDate.value === null) activeDate.value = prevActiveDate
      if (activeEventId.value === null && prevActiveEventId && list.some((s) => s.event.id === prevActiveEventId)) {
        activeEventId.value = prevActiveEventId
      }
    }

    const first = snaps[0].event
    const undoToast = useUndoToastStore()
    const { t } = useLangStore()
    await undoToast.schedule({
      id: `calendar:${snaps.map((s) => s.event.id).join(',')}`,
      message:
        snaps.length === 1
          ? t('undo.calendarEventDeleted', {
              title: first.title,
              date: first.event_date,
            })
          : t('undo.calendarSeriesDeleted', { n: snaps.length, title: first.title }),
      undo: async () => {
        restore(snaps)
        await persistCache()
      },
      commit: async () => {
        const failed: { event: CalendarEvent; index: number }[] = []
        for (const s of snaps) {
          try {
            await calendarEventsService.delete(s.event.id)
          } catch (e) {
            if (isNetworkError(e)) {
              // Giữ hàng đợi xóa (C3) — flush sau xóa lại cả lượt (xóa lại cái đã xóa không lỗi).
              loadError.value = e instanceof Error ? e.message : 'Delete calendar event failed'
              throw e
            }
            loadError.value = e instanceof Error ? e.message : 'Delete calendar event failed'
            failed.push(s)
          }
        }
        if (failed.length > 0) {
          restore(failed)
          await persistCache()
        }
      },
    })
  }

  function restoreEventSnapshot(event: CalendarEvent, index: number): void {
    removedIds.delete(event.id)
    if (events.value.some((e) => e.id === event.id)) return
    const next = events.value.slice()
    next.splice(Math.min(Math.max(index, 0), next.length), 0, event)
    events.value = next
  }

  async function toggleDone(id: string): Promise<void> {
    const e = events.value.find((x) => x.id === id)
    if (!e) return
    await updateEvent(id, { is_done: !e.is_done })
  }

  async function markEventsDone(ids: string[]): Promise<void> {
    const unique = [...new Set(ids)]
    await Promise.all(unique.map((id) => updateEvent(id, { is_done: true })))
  }

  function openModalForDate(dateKey: string): void {
    gridFocusDateKey.value = null
    activeDate.value = normalizeLocalDateKey(dateKey)
    activeEventId.value = null
  }

  function openModalForEdit(id: string): void {
    const e = events.value.find((x) => x.id === id)
    if (!e) return
    gridFocusDateKey.value = null
    activeDate.value = normalizeLocalDateKey(e.event_date)
    activeEventId.value = id
  }

  function closeModal(): void {
    activeDate.value = null
    activeEventId.value = null
  }

  /** Chỉ định hướng lưới + highlight ô; dùng cho click kết quả search (không popup). */
  function focusCalendarCellFromSearch(dateKey: string): void {
    gridFocusDateKey.value = normalizeLocalDateKey(dateKey)
  }

  return {
    events,
    loadError,
    activeDate,
    activeEventId,
    gridFocusDateKey,
    eventsByDate,
    eventsForDate,
    eventsMatchingSearchForDate,
    searchQuery,
    setSearchQuery,
    searchFocusRequest,
    requestSearchFocus,
    clearCalendarSearch,
    calendarSearchMatches,
    loadAll,
    flush,
    forgetRows,
    hydrateFromCache,
    persistCache,
    createEvent,
    createRecurringEvents,
    updateEvent,
    deleteEvent,
    seriesSize,
    seriesTargets,
    updateSeries,
    deleteSeries,
    toggleDone,
    markEventsDone,
    openModalForDate,
    openModalForEdit,
    closeModal,
    focusCalendarCellFromSearch,
  }
})
