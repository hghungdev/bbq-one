<script setup lang="ts">
import { computed } from 'vue'
import { useCalendarEventsStore } from '@/stores/calendarEvents'
import { CALENDAR_CELL_EVENT_LIMIT } from '@/constants/calendar'
import { useCalendarPrefsStore } from '@/stores/calendarPrefs'
import { useLangStore } from '@/stores/uiLang'
import { formatLocalDate, isPastLocalDay, normalizeLocalDateKey, todayLocalKey } from '@/utils/calendarDate'
import { calendarEventToneClass } from '@/utils/calendarEventTone'
import { useLunarText } from '@/composables/useLunarText'
import { isLunarKeyDay, toLunar } from '@/utils/lunarCalendar'
import { solarHolidayKey } from '@/utils/solarHolidays'

const props = defineProps<{ date: Date; isCurrentMonth: boolean }>()
const store = useCalendarEventsStore()
const prefs = useCalendarPrefsStore()
const { t } = useLangStore()
const { lunarFull } = useLunarText()

const dateKey = computed(() => formatLocalDate(props.date))
const isToday = computed(() => dateKey.value === todayLocalKey())
const isPastDay = computed(() => isPastLocalDay(dateKey.value))
const events = computed(() => store.eventsMatchingSearchForDate(dateKey.value))
/** L2: ngày lễ dương lịch có sẵn — dòng chữ chỉ để xem, không phải sự kiện. */
const holiday = computed(() => {
  const key = solarHolidayKey(dateKey.value)
  return key ? t(key) : ''
})
const visibleEvents = computed(() => {
  const fit = events.value.slice(0, CALENDAR_CELL_EVENT_LIMIT)
  // Ngày lễ có dòng tên + nút "+n xem thêm" → bớt một pill để hàng không cao thêm.
  return holiday.value && events.value.length > fit.length ? fit.slice(0, -1) : fit
})
const overflowCount = computed(() => events.value.length - visibleEvents.value.length)
/** L1: ngày âm ở góc phải — mùng 1 kèm tháng ("1/12", tháng nhuận "1/6N"), ngày khác chỉ số ngày. */
const lunar = computed(() => (prefs.showLunar ? toLunar(props.date) : null))
const lunarLabel = computed(() => {
  const l = lunar.value
  if (!l) return ''
  return l.day === 1 ? `1/${l.month}${l.leap ? t('calendar.lunar.leapMark') : ''}` : String(l.day)
})
const lunarTitle = computed(() => (lunar.value ? lunarFull(lunar.value) : ''))
const isSearchFocusDay = computed(() => {
  const gfk = store.gridFocusDateKey
  return gfk !== null && normalizeLocalDateKey(gfk) === dateKey.value
})

const isModalTargetDay = computed(() => {
  const ad = store.activeDate
  return ad !== null && normalizeLocalDateKey(ad) === dateKey.value
})

function onCellClick(): void {
  if (isPastDay.value) return
  store.openModalForDate(dateKey.value)
}

function onEventClick(e: Event): void {
  e.stopPropagation()
  store.openModalForDate(dateKey.value)
}

/** U30: "+n xem thêm" → hộp của ngày liệt kê đủ — cả ngày đã qua (bấm khoảng trống ô đã qua vẫn không mở). */
function onMoreClick(e: Event): void {
  e.stopPropagation()
  store.openModalForDate(dateKey.value)
}
</script>

<template>
  <div
    class="cal-cell"
    :data-cal-date="dateKey"
    :class="{
      'cal-cell--other-month': !isCurrentMonth,
      'cal-cell--today': isToday,
      'cal-cell--past': isPastDay,
      'cal-cell--modal-target': isModalTargetDay,
      'cal-cell--search-focus': isSearchFocusDay,
    }"
    :title="isPastDay ? t('calendar.cell.pastTitle') : undefined"
    @click="onCellClick"
  >
    <div class="cal-cell__head">
      <div class="cal-cell__day">{{ date.getDate() }}</div>
      <span
        v-if="lunar"
        class="cal-cell__lunar"
        :class="{ 'cal-cell__lunar--key': isLunarKeyDay(lunar) }"
        role="img"
        :aria-label="lunarTitle"
        :title="lunarTitle"
      >{{ lunarLabel }}</span>
    </div>
    <p v-if="holiday" class="cal-cell__holiday" :title="holiday">{{ holiday }}</p>
    <ul class="cal-cell__events">
      <li
        v-for="ev in visibleEvents"
        :key="ev.id"
        class="cal-cell__event"
        :class="[
          calendarEventToneClass(ev.id),
          { 'cal-cell__event--done': ev.is_done },
        ]"
        :title="ev.title.trim() || undefined"
        @click="onEventClick($event)"
      >
        <span class="cal-cell__event-title">{{ ev.title }}</span>
      </li>
      <li v-if="overflowCount > 0" class="cal-cell__more-row">
        <button
          type="button"
          class="cal-cell__more"
          :title="t('calendar.cell.moreTitle', { n: events.length })"
          @click="onMoreClick($event)"
        >
          {{ t('calendar.cell.more', { n: overflowCount }) }}
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.cal-cell {
  border-right: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  padding: 6px 6px 6px;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  overflow-anchor: none;
  cursor: pointer;
  background: var(--bg-secondary);
  transition:
    background 0.12s ease,
    box-shadow 0.12s ease;
}

.cal-cell:hover:not(.cal-cell--past) {
  background: color-mix(in srgb, var(--bg-panel) 72%, var(--bg-secondary));
}

.cal-cell--past {
  cursor: default;
  background: var(--bg-primary);
}

.cal-cell--past .cal-cell__day,
.cal-cell--other-month .cal-cell__day {
  color: var(--text-muted);
}

.cal-cell--other-month .cal-cell__event,
.cal-cell--other-month .cal-cell__more {
  opacity: 0.62;
}

.cal-cell--today {
  background: var(--accent-soft-bg);
  box-shadow: inset 0 0 0 1px var(--accent-soft-border), inset 0 1px 0 color-mix(in srgb, var(--bg-secondary) 70%, transparent);
}

/* U11: số ngày hôm nay trong vòng tròn màu nhấn (kiểu lịch hiện đại). */
.cal-cell--today .cal-cell__day {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  align-self: flex-start;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: var(--radius-pill);
  background: var(--accent);
  color: var(--on-accent);
  font-weight: 700;
}

.cal-cell--modal-target {
  box-shadow: inset 0 0 0 2px var(--accent), inset 0 1px 0 color-mix(in srgb, var(--bg-secondary) 70%, transparent);
  background: var(--surface-accent-muted, var(--bg-secondary));
}

.cal-cell--search-focus {
  box-shadow: inset 0 0 0 2px var(--calendar-search-focus-border);
  background: var(--calendar-search-focus-bg);
}

.cal-cell--today.cal-cell--search-focus {
  box-shadow: inset 0 0 0 2px var(--calendar-search-focus-border);
}

/* L1: ngày dương trái, ngày âm phải — cùng một hàng nên ô không cao thêm; căn giữa để thẳng với vòng tròn hôm nay. */
.cal-cell__head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  margin-bottom: 4px;
}

/* L1: ngày dương to + đậm hơn ngày âm để không đọc nhầm hai con số. */
.cal-cell__day {
  font-size: 12px;
  font-weight: 600;
  line-height: 16px;
  color: var(--text-secondary);
}

.cal-cell__lunar {
  flex: 0 0 auto;
  font-size: 10px;
  line-height: 16px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.cal-cell__lunar--key {
  font-weight: 700;
  color: var(--accent);
}

/* Nền tối: xanh sáng hơn — ô hôm nay / đang rê chuột / đang được tìm vẫn đủ tương phản 4,5 cho chữ 10 px. */
html[data-theme='dark'] .cal-cell__lunar--key {
  color: var(--color-primary-on-dark);
}

/* L2: ngày lễ = chữ trơn, không khung / không vạch màu → không lẫn với sự kiện của người dùng. */
.cal-cell__holiday {
  flex: 0 0 auto;
  /* phải −4 px: lấn vào lề ô để tên dài nhất ("Ngày Chiến thắng") không bị cắt "…" */
  margin: 0 -4px 4px 0;
  font-size: var(--font-size-sm);
  font-weight: 600;
  line-height: 16px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cal-cell--past .cal-cell__holiday,
.cal-cell--other-month .cal-cell__holiday {
  color: var(--text-muted);
}

.cal-cell__events {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 0;
  flex: 1 1 auto;
  overflow: hidden;
}

.cal-cell__event {
  flex: 0 0 auto;
  min-height: 28px;
  padding: 5px 8px;
  border: 1px solid var(--border);
  font-size: var(--font-size-sm);
  line-height: 1.3;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-radius: 6px;
  cursor: pointer;
  display: flex;
  align-items: center;
  transition:
    background 0.12s ease,
    border-color 0.12s ease,
    filter 0.12s ease;
}

.cal-cell--past .cal-cell__event {
  cursor: pointer;
}

.cal-cell--past .cal-cell__event:hover {
  filter: brightness(1.02);
}

.cal-cell__event--done .cal-cell__event-title {
  text-decoration: line-through;
}

.cal-cell__more-row {
  flex: 0 0 auto;
  display: flex;
  min-width: 0;
}

/* U32: thẻ "+n xem thêm" là một dòng của danh sách — rộng hết cột, cùng bo góc + lề chữ với pill (chữ thẳng cột
   tên sự kiện); viền đứt, nền trong, thấp hơn pill để vẫn là nút phụ. Bấm được cả ở ngày đã qua (U30). */
.cal-cell__more {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 24px;
  margin: 0;
  /* trái 10 px = vạch màu 3 px của pill + 8 px − viền 1 px → chữ thẳng cột tên sự kiện; phải 6 px + đậm 500 để
     "+4 xem thêm" vừa cột ~90 px (đậm 600 / lề 8 px tràn 0,2 px → bị cắt "…") */
  padding: 3px 6px 3px 10px;
  border: 1px dashed var(--border);
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-sm);
  font-weight: 500;
  line-height: 1.3;
  text-align: left;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition:
    background 0.12s ease,
    color 0.12s ease,
    border-color 0.12s ease;
}

.cal-cell__more:hover {
  color: var(--accent);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  background: color-mix(in srgb, var(--accent) 8%, transparent);
}

.cal-cell__more:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}
</style>
