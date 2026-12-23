<script setup lang="ts">
/** X2: trạng thái trống dùng chung — icon mờ, một câu, gợi ý nhỏ và (nếu có) một nút hành động ngay chỗ mắt đang nhìn. */
import AppIcon from '@/components/ui/AppIcon.vue'
import type { AppIconName } from '@/components/ui/icons'

defineProps<{
  icon?: AppIconName
  title: string
  hint?: string
  actionLabel?: string
  actionDisabled?: boolean
  /** Cột hẹp (Thư mục, Sao lưu). */
  compact?: boolean
}>()

const emit = defineEmits<{ action: [] }>()
</script>

<template>
  <div class="empty-state" :class="{ 'empty-state--compact': compact }">
    <AppIcon v-if="icon" :name="icon" :size="compact ? 18 : 22" class="empty-state__icon" />
    <p class="empty-state__title">{{ title }}</p>
    <p v-if="hint" class="empty-state__hint">{{ hint }}</p>
    <button
      v-if="actionLabel"
      type="button"
      class="ds-text-action empty-state__action"
      :disabled="actionDisabled"
      @click="emit('action')"
    >
      {{ actionLabel }}
    </button>
  </div>
</template>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 32px 16px 16px;
  text-align: center;
}

.empty-state--compact {
  padding: 20px 8px 12px;
}

.empty-state__icon {
  color: var(--text-muted);
  opacity: 0.7;
}

.empty-state__title,
.empty-state__hint {
  max-width: 260px;
  margin: 0;
  /* Chữ đang tìm có thể là một chuỗi dài không dấu cách. */
  overflow-wrap: anywhere;
  text-wrap: balance;
}

.empty-state__title {
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.4;
}

.empty-state__hint {
  color: var(--text-muted);
  font-size: var(--font-size-sm);
  line-height: 1.4;
}

.empty-state__action {
  max-width: 100%;
  white-space: normal;
}
</style>
