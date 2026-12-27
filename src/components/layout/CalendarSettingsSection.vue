<script setup lang="ts">
import { storeToRefs } from 'pinia'
import SettingsAccordionSection from '@/components/layout/SettingsAccordionSection.vue'
import ToggleSwitch from '@/components/ui/ToggleSwitch.vue'
import { useCalendarPrefsStore } from '@/stores/calendarPrefs'
import { useLangStore } from '@/stores/uiLang'

/** L1: Cài đặt › Lịch — bật / tắt ngày âm lịch (mặc định bật; áp ngay, không cần Lưu). */
const { t } = useLangStore()
const prefs = useCalendarPrefsStore()
const { lunarEnabled } = storeToRefs(prefs)
</script>

<template>
  <SettingsAccordionSection :title="t('settings.calendar.title')" :default-open="true">
    <div class="calendar-settings__row">
      <div class="calendar-settings__text">
        <span id="bbqone-lunar-label" class="calendar-settings__label">{{ t('settings.calendar.lunar') }}</span>
        <span class="calendar-settings__hint">{{ t('settings.calendar.lunarDesc') }}</span>
      </div>
      <ToggleSwitch
        :model-value="lunarEnabled"
        labelledby="bbqone-lunar-label"
        @update:model-value="prefs.setLunarEnabled($event)"
      />
    </div>
  </SettingsAccordionSection>
</template>

<style scoped>
.calendar-settings__row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.calendar-settings__text {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.calendar-settings__label {
  font-size: var(--font-size-sm);
  font-weight: 600;
  color: var(--text-primary);
}

.calendar-settings__hint {
  font-size: 11px;
  line-height: 1.35;
  color: var(--text-muted);
}
</style>
