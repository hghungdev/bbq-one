<script setup lang="ts">
import { storeToRefs } from 'pinia'
import AppIcon from '@/components/ui/AppIcon.vue'
import IconButton from '@/components/ui/IconButton.vue'
import { useOldRowsStore } from '@/stores/oldRows'
import { useLangStore } from '@/stores/uiLang'

/** QC10: máy còn dữ liệu có từ trước khi cập nhật mà không rõ của ai. Ai xem cũng chỉ thấy đúng câu này: không số mục, không ngày, không tên, không hứa là đăng nhập sẽ lấy lại được. */
const store = useOldRowsStore()
const { notice } = storeToRefs(store)
const { t } = useLangStore()
</script>

<template>
  <div v-if="notice && !notice.hidden" class="old-rows" role="status">
    <AppIcon class="old-rows__icon" name="device" :size="16" />
    <p class="old-rows__text">{{ t('oldRows.kept') }}</p>
    <IconButton :label="t('common.close')" @click="store.hide()">
      <AppIcon name="close" :size="16" />
    </IconButton>
  </div>
</template>

<style scoped>
.old-rows {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 12px 0;
  padding: 4px 6px 4px 12px;
  border: 1px solid color-mix(in srgb, var(--accent) 32%, var(--border));
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--accent) 6%, var(--bg-secondary));
  font-size: var(--font-size-sm);
  color: var(--text-primary);
}
.old-rows__icon {
  flex: 0 0 auto;
  color: var(--accent);
}
.old-rows__text {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  line-height: 1.4;
}
</style>
