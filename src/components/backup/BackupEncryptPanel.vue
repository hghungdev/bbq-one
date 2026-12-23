<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import RetroButton from '@/components/ui/RetroButton.vue'
import RetroConfirm from '@/components/ui/RetroConfirm.vue'
import RetroInput from '@/components/ui/RetroInput.vue'
import { useLangStore } from '@/stores/uiLang'
import { readBackupCrypto, writeBackupCrypto } from '@/services/backupFile.service'
import { BackupCryptoError, createBackupCrypto, rewrapBackupCrypto } from '@/utils/backupCrypto'
import { secureFolderPasswordIssue } from '@/utils/passwordStrength'

/**
 * S3: đặt / đổi mật khẩu file sao lưu, hoặc tắt mã hóa. Mật khẩu chỉ nằm trong RAM của component và bị xóa khi xong /
 * hủy / rời trang; kho máy chỉ giữ khóa công khai + khóa bí mật đã bọc bằng mật khẩu.
 */
const props = defineProps<{ mode: 'setup' | 'change' | 'off' }>()

const emit = defineEmits<{
  done: [result: 'enabled' | 'changed' | 'disabled']
  cancel: []
  /** Không ghi được kho máy khi tắt. */
  failed: []
}>()

const { t } = useLangStore()

const oldPassword = ref('')
const password = ref('')
const confirmPassword = ref('')
const understood = ref(false)
const busy = ref(false)
const progress = ref(0)
const error = ref<string | null>(null)
const firstInputRef = ref<InstanceType<typeof RetroInput> | null>(null)
const oldInputRef = ref<InstanceType<typeof RetroInput> | null>(null)
let unmounted = false

const progressPercent = computed(() => Math.round(progress.value * 100))
const issue = computed(() => (password.value === '' ? null : secureFolderPasswordIssue(password.value)))
const mismatch = computed(() => confirmPassword.value !== '' && confirmPassword.value !== password.value)
const canSave = computed(
  () =>
    !busy.value &&
    password.value !== '' &&
    !issue.value &&
    confirmPassword.value === password.value &&
    (props.mode === 'setup' ? understood.value : oldPassword.value !== ''),
)

function clearSecrets(): void {
  oldPassword.value = ''
  password.value = ''
  confirmPassword.value = ''
  understood.value = false
}

function cancel(): void {
  if (busy.value) return
  clearSecrets()
  emit('cancel')
}

async function save(): Promise<void> {
  if (!canSave.value || props.mode === 'off') return
  busy.value = true
  progress.value = 0
  error.value = null
  const changing = props.mode === 'change'
  const onProgress = (fraction: number): void => {
    progress.value = fraction
  }
  let wrongOld = false
  try {
    if (changing) {
      // Đọc lại từ kho: trang BBQOne khác có thể vừa đổi / tắt.
      const current = await readBackupCrypto()
      if (!current) throw new Error('backup encryption is off')
      const next = await rewrapBackupCrypto(current, oldPassword.value, password.value, onProgress)
      if (unmounted) return
      await writeBackupCrypto(next)
    } else {
      const next = await createBackupCrypto(password.value, onProgress)
      // Đóng Cài đặt giữa chừng = hủy: không bật mã hóa khi người dùng chưa thấy "đã bật".
      if (unmounted) return
      await writeBackupCrypto(next)
    }
    clearSecrets()
    emit('done', changing ? 'changed' : 'enabled')
  } catch (e) {
    wrongOld = e instanceof BackupCryptoError && e.code === 'wrongPassword'
    error.value = wrongOld ? t('backup.enc.err.wrongPassword') : t('common.operationFailed')
  } finally {
    busy.value = false
  }
  if (wrongOld && !unmounted) oldInputRef.value?.focus()
}

async function turnOff(): Promise<void> {
  try {
    await writeBackupCrypto(null)
    emit('done', 'disabled')
  } catch {
    emit('failed')
  }
}

onMounted(() => {
  if (props.mode === 'change') oldInputRef.value?.focus()
  else firstInputRef.value?.focus()
})

onBeforeUnmount(() => {
  unmounted = true
  clearSecrets()
})
</script>

<template>
  <!-- Tắt: hỏi lại một lần, không cần mật khẩu. -->
  <RetroConfirm
    v-if="mode === 'off'"
    :open="true"
    :message="t('backup.enc.offConfirm')"
    :confirm-label="t('backup.enc.off')"
    @confirm="turnOff"
    @cancel="cancel"
  />

  <div v-else class="backup-enc">
    <template v-if="mode === 'change'">
      <label class="backup-enc__label" for="bbqone-backup-enc-old">{{ t('backup.enc.oldPassword') }}</label>
      <RetroInput
        id="bbqone-backup-enc-old"
        ref="oldInputRef"
        v-model="oldPassword"
        type="password"
        autocomplete="off"
        spellcheck="false"
        :disabled="busy"
        @keydown.enter.prevent="save"
      />
    </template>

    <label class="backup-enc__label" for="bbqone-backup-enc-new">{{ t('backup.enc.password') }}</label>
    <RetroInput
      id="bbqone-backup-enc-new"
      ref="firstInputRef"
      v-model="password"
      type="password"
      autocomplete="new-password"
      spellcheck="false"
      aria-describedby="bbqone-backup-enc-issue"
      :disabled="busy"
      @keydown.enter.prevent="save"
    />
    <label class="backup-enc__label" for="bbqone-backup-enc-confirm">{{ t('backup.enc.confirm') }}</label>
    <RetroInput
      id="bbqone-backup-enc-confirm"
      v-model="confirmPassword"
      type="password"
      autocomplete="new-password"
      spellcheck="false"
      aria-describedby="bbqone-backup-enc-issue"
      :disabled="busy"
      @keydown.enter.prevent="save"
    />
    <p id="bbqone-backup-enc-issue" class="backup-enc__issue" role="status">
      <template v-if="issue">{{ t(`secureFolder.err.${issue}`) }}</template>
      <template v-else-if="mismatch">{{ t('backup.enc.mismatch') }}</template>
    </p>

    <template v-if="mode === 'setup'">
      <p class="backup-enc__error">{{ t('backup.enc.forgetWarn') }}</p>
      <label class="backup-enc__check">
        <input v-model="understood" type="checkbox" :disabled="busy" />
        {{ t('backup.enc.understand') }}
      </label>
    </template>
    <p v-else class="backup-enc__note">{{ t('backup.enc.changeNote') }}</p>

    <p v-if="error" class="backup-enc__error" role="alert">{{ error }}</p>

    <div class="backup-enc__actions">
      <RetroButton variant="sm" type="button" primary :disabled="!canSave" @click="save">
        {{ busy ? t('backup.enc.working') : t('backup.enc.save') }}
      </RetroButton>
      <RetroButton variant="sm" type="button" :disabled="busy" @click="cancel">{{ t('common.cancel') }}</RetroButton>
      <div
        v-if="busy"
        class="backup-enc__progress"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="progressPercent"
        :aria-label="t('backup.enc.working')"
      >
        <div class="backup-enc__progress-fill" :style="{ width: `${progressPercent}%` }" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.backup-enc {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
}

.backup-enc__label {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.backup-enc__issue,
.backup-enc__note,
.backup-enc__error {
  margin: 0;
  font-size: 11px;
  line-height: 1.35;
  color: var(--text-secondary);
}

/* Giữ chỗ một dòng: chữ hiện / mất lúc đang gõ không làm nhảy khung. */
.backup-enc__issue {
  min-height: 15px;
}

.backup-enc__error {
  color: var(--danger);
}

.backup-enc__check {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: var(--font-size-sm);
  line-height: 1.35;
  color: var(--text-primary);
  cursor: pointer;
}

.backup-enc__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.backup-enc__progress {
  flex: 1 1 80px;
  height: 6px;
  overflow: hidden;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--text-primary) 10%, transparent);
}

.backup-enc__progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 0.08s linear;
}

@media (prefers-reduced-motion: reduce) {
  .backup-enc__progress-fill {
    transition: none;
  }
}
</style>
