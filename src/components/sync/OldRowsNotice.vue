<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import AppIcon from '@/components/ui/AppIcon.vue'
import IconButton from '@/components/ui/IconButton.vue'
import RetroConfirm from '@/components/ui/RetroConfirm.vue'
import { useAuthStore } from '@/stores/auth'
import { useOldRowsStore } from '@/stores/oldRows'
import { useLangStore } from '@/stores/uiLang'

/**
 * QC10: máy còn dữ liệu có từ trước khi cập nhật mà không rõ của ai. Chỉ nói là còn giữ; số mục và ngày viết chỉ hiện cho tài khoản dùng kho đó gần nhất, tên và nội dung thì
 * không hiện cho ai cho tới khi người đó nhận về.
 */
defineEmits<{ 'sign-in': [] }>()

const store = useOldRowsStore()
const { notice, asking } = storeToRefs(store)
const auth = useAuthStore()
const langStore = useLangStore()
const { t } = langStore
const { lang } = storeToRefs(langStore)

const offer = computed(() => notice.value?.offer)
const day = (iso: string): string => new Date(iso).toLocaleDateString(lang.value === 'vi' ? 'vi-VN' : 'en-US', { dateStyle: 'medium' })
const detail = computed(() => {
  if (!offer.value) return ''
  const from = day(offer.value.from), to = day(offer.value.to)
  return t(from === to ? 'oldRows.askDay' : 'oldRows.ask', { from, to })
})
</script>

<template>
  <div v-if="notice && !notice.hidden" class="old-rows" role="status">
    <AppIcon class="old-rows__icon" name="device" :size="16" />
    <p class="old-rows__text">{{ offer ? t('oldRows.offer', { n: offer.count }) : t('oldRows.kept') }}</p>
    <button v-if="offer" type="button" class="ds-text-action" @click="asking = true">{{ t('oldRows.take') }}</button>
    <button v-else-if="!auth.isAuthenticated" type="button" class="ds-text-action" @click="$emit('sign-in')">{{ t('oldRows.signIn') }}</button>
    <IconButton :label="t('common.close')" @click="store.hide()">
      <AppIcon name="close" :size="16" />
    </IconButton>
  </div>
  <RetroConfirm
    v-model:open="asking"
    :message="t('oldRows.askTitle', { n: offer?.count ?? 0 })"
    :confirm-label="t('oldRows.confirm')"
    @confirm="store.take()"
  >
    <p class="old-rows__detail">{{ detail }}</p>
  </RetroConfirm>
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
.old-rows__detail {
  margin: 0;
  font-size: var(--font-size-sm);
  line-height: 1.5;
  color: var(--text-secondary);
}
</style>
