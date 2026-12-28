<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import IconButton from '@/components/ui/IconButton.vue'
import RetroButton from '@/components/ui/RetroButton.vue'
import RetroConfirm from '@/components/ui/RetroConfirm.vue'
import RetroInput from '@/components/ui/RetroInput.vue'
import { useFoldersStore } from '@/stores/folders'
import { useSecureFolderStore } from '@/stores/secureFolder'
import { useLangStore } from '@/stores/uiLang'
import { keepTabInside } from '@/utils/dialogs'
import type { I18nKey } from '@/i18n/en'

const props = defineProps<{
  open: boolean
  /** S9: 'upgrade' = nâng số vòng PBKDF2, giữ mật khẩu hiện tại. A3: 'former' = nhập mật khẩu CŨ để lấy lại chữ viết trước khi đổi. */
  mode: 'enable' | 'unlock' | 'change' | 'upgrade' | 'former'
  folderId: string
}>()

const emit = defineEmits<{
  close: []
  done: []
}>()

const secure = useSecureFolderStore()
const { t } = useLangStore()
const busy = ref(false)
const error = ref('')
const password = ref('')
const confirmPassword = ref('')
const oldPassword = ref('')
const panelRef = ref<HTMLElement | null>(null)
const firstInputRef = ref<InstanceType<typeof RetroInput> | null>(null)
const confirmInputRef = ref<InstanceType<typeof RetroInput> | null>(null)
const skipAsked = ref(false)
/** Vừa lấy lại một phần, còn chữ mang một mật khẩu cũ khác nữa. */
const moreLeft = ref(false)
const folderName = (): string => useFoldersStore().folders.find((f) => f.id === props.folderId)?.name ?? ''

watch(
  () => props.open,
  async (open) => {
    if (open) {
      error.value = ''
      password.value = ''
      confirmPassword.value = ''
      oldPassword.value = ''
      await nextTick()
      panelRef.value?.focus()
      firstInputRef.value?.focus()
    }
  },
  { immediate: true }, // hộp dựng ra là mở luôn (mode 'former')
)
// Bấm Esc ở hộp "bỏ phần này" → về lại ô mật khẩu.
watch(skipAsked, async (asked) => {
  if (asked) return
  await nextTick()
  firstInputRef.value?.focus()
})

const KNOWN_ERRORS: Record<string, I18nKey> = {
  'Wrong passphrase': 'secureFolder.err.wrong',
  'Current passphrase is wrong': 'secureFolder.err.wrongCurrent',
  'Passphrases do not match': 'secureFolder.err.mismatch',
  'New passphrases do not match': 'secureFolder.err.mismatch',
}

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  moreLeft.value = false
  busy.value = true
  let cleared: InstanceType<typeof RetroInput> | null = null
  try {
    if (props.mode === 'enable') {
      await secure.enableSecureFolder(
        props.folderId,
        password.value,
        confirmPassword.value,
      )
    } else if (props.mode === 'unlock') {
      await secure.unlockFolder(props.folderId, password.value)
    } else if (props.mode === 'former') {
      await secure.openWithFormer(props.folderId, password.value)
      moreLeft.value = secure.formerWaiting.has(props.folderId)
    } else if (props.mode === 'upgrade') {
      await secure.upgradeIterations(props.folderId, password.value)
    } else {
      await secure.changePassphrase(
        props.folderId,
        oldPassword.value,
        password.value,
        confirmPassword.value,
      )
    }
    if (moreLeft.value) {
      password.value = ''
      cleared = firstInputRef.value
    } else {
      emit('done')
      emit('close')
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : ''
    const known = KNOWN_ERRORS[message]
    error.value = known ? t(known) : message || t('common.operationFailed')
    // Như hộp đăng nhập (U41): sai mật khẩu thì xóa, nhập lại từ đầu.
    if (known === 'secureFolder.err.mismatch') {
      confirmPassword.value = ''
      cleared = confirmInputRef.value
    } else if (known) {
      if (props.mode === 'change') oldPassword.value = ''
      else password.value = ''
      cleared = firstInputRef.value
    }
  } finally {
    busy.value = false
  }
  if (!cleared) return
  await nextTick()
  cleared.focus()
}

async function skipFormer(): Promise<void> {
  await secure.dismissFormer(props.folderId)
  emit('close')
}

function onPanelKeydown(e: KeyboardEvent): void {
  keepTabInside(e, panelRef.value)
  if (e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}

const titleText = (): string => {
  if (props.mode === 'enable') return t('secureFolder.titleEnable')
  if (props.mode === 'unlock') return t('secureFolder.titleUnlock')
  if (props.mode === 'upgrade') return t('secureFolder.titleUpgrade')
  if (props.mode === 'former') return t('secureFolder.titleFormer')
  return t('secureFolder.titleChange')
}
</script>

<template>
  <Teleport to="body">
    <!-- Hộp xác nhận "bỏ phần này" nằm dưới lớp của hộp này → nhường chỗ cho nó. -->
    <div
      v-if="open && !skipAsked"
      class="secure-modal__backdrop bbqone-overlay"
      role="presentation"
      @mousedown.self.prevent
    >
      <div
        ref="panelRef"
        class="secure-modal"
        role="dialog"
        aria-modal="true"
        tabindex="-1"
        @keydown="onPanelKeydown"
      >
        <!-- U19: ✕ ở góc thay cho nút "Hủy". -->
        <header class="secure-modal__header">
          <p class="secure-modal__title">
            {{ titleText() }}
          </p>
          <IconButton variant="default" :label="t('common.close')" :disabled="busy" @click="emit('close')">
            <AppIcon name="close" :size="18" />
          </IconButton>
        </header>
        <p v-if="error" class="secure-modal__err" role="alert">
          {{ error }}
        </p>
        <!-- S9: khóa cũ bị quên vì đổi mật khẩu ở máy khác. -->
        <p v-if="mode === 'unlock' && secure.saltChangedIds.has(folderId)" class="secure-modal__note" role="note">
          {{ t('secureFolder.saltChanged') }}
        </p>
        <p v-if="mode === 'upgrade'" class="secure-modal__note">{{ t('secureFolder.upgradeDesc') }}</p>
        <p v-if="mode === 'former'" class="secure-modal__note" role="status">{{ t(moreLeft ? 'secureFolder.formerMore' : 'secureFolder.formerDesc', { folder: folderName() }) }}</p>
        <p v-if="mode === 'enable' || mode === 'change'" class="secure-modal__hint">{{ t('secureFolder.strengthHint') }}</p>

        <template v-if="mode === 'change'">
          <label class="secure-modal__label" for="secure-old">{{ t('secureFolder.current') }}</label>
          <RetroInput
            id="secure-old"
            ref="firstInputRef"
            v-model="oldPassword"
            type="password"
            autocomplete="off"
            :disabled="busy"
          />
        </template>

        <label class="secure-modal__label" for="secure-pw">{{
          mode === 'unlock'
            ? t('secureFolder.passphrase')
            : mode === 'change'
              ? t('secureFolder.new')
              : mode === 'former'
                ? t('secureFolder.formerPassphrase')
                : t('secureFolder.passphrase')
        }}</label>
        <RetroInput
          v-if="mode !== 'change'"
          id="secure-pw"
          ref="firstInputRef"
          v-model="password"
          type="password"
          autocomplete="off"
          :disabled="busy"
          @keydown.enter.prevent="submit"
        />
        <RetroInput
          v-else
          id="secure-pw"
          v-model="password"
          type="password"
          autocomplete="off"
          :disabled="busy"
        />

        <template v-if="mode === 'enable' || mode === 'change'">
          <label class="secure-modal__label" for="secure-confirm">{{ t('secureFolder.confirm') }}</label>
          <RetroInput
            id="secure-confirm"
            ref="confirmInputRef"
            v-model="confirmPassword"
            type="password"
            autocomplete="off"
            :disabled="busy"
            @keydown.enter.prevent="submit"
          />
        </template>

        <div class="secure-modal__actions">
          <RetroButton v-if="mode === 'former'" variant="sm" type="button" class="secure-modal__skip" :disabled="busy" @click="skipAsked = true">
            {{ t('secureFolder.formerSkip') }}
          </RetroButton>
          <RetroButton
            variant="sm"
            type="button"
            primary
            :disabled="busy"
            @click="submit"
          >
            {{ busy ? t('secureFolder.unlocking') : t('common.ok') }}
          </RetroButton>
        </div>
      </div>
    </div>
  </Teleport>
  <RetroConfirm
    v-if="mode === 'former'"
    v-model:open="skipAsked"
    variant="danger"
    icon="trash"
    :title="t('secureFolder.formerSkipTitle')"
    :message="t('secureFolder.formerSkipMessage')"
    :confirm-label="t('secureFolder.formerSkip')"
    @confirm="skipFormer"
  />
</template>

<style scoped>
.secure-modal__backdrop {
  position: fixed;
  inset: 0;
  z-index: 10001;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--overlay-scrim);
  padding: 16px;
}

.secure-modal {
  width: 100%;
  max-width: 360px;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background:
    radial-gradient(
      ellipse 110% 80% at 50% 0%,
      color-mix(in srgb, var(--accent) 5%, transparent) 0%,
      transparent 58%
    ),
    var(--bg-secondary);
  box-shadow: 0 18px 54px var(--panel-ring);
  padding: 12px;
  outline: none;
  overflow: hidden;
}

.secure-modal__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 12px;
}

.secure-modal__title {
  margin: 0;
  padding: 8px 10px;
  font-size: var(--font-size-base);
  font-weight: 700;
  color: var(--text-primary);
  letter-spacing: -0.012em;
  border: none;
  border-radius: 0;
  background: transparent;
}

.secure-modal__err {
  margin: 0 0 10px;
  padding: 7px 9px;
  font-size: var(--font-size-sm);
  color: var(--danger);
  border: 1px solid color-mix(in srgb, var(--danger) 34%, var(--border));
  border-radius: var(--radius-md);
  background: var(--surface-danger-muted);
}

.secure-modal__note {
  margin: 0 0 10px;
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  line-height: 1.4;
}

.secure-modal__hint {
  margin: 0 0 6px;
  font-size: 11px;
  color: var(--text-muted);
  line-height: 1.35;
}

.secure-modal__label {
  display: block;
  margin: 8px 0 4px;
  font-size: var(--font-size-sm);
  color: var(--text-muted);
  font-weight: 600;
  letter-spacing: -0.012em;
}

.secure-modal__actions {
  display: flex;
  gap: 10px;
  justify-content: flex-end;
  margin-top: 14px;
  padding: 10px 0 0;
  border: none;
  border-top: 1px solid var(--border);
  border-radius: 0;
  background: transparent;
}
</style>
