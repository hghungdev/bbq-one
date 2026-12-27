<script setup lang="ts">
/**
 * A4: tạo mật khẩu ngẫu nhiên — mở chế độ là có sẵn, đổi thiết lập là tạo lại. Mọi thứ chỉ nằm trong bộ nhớ của
 * component — không lưu, không gửi, không ghi log; AesTool.vue mount bằng `v-if` nên rời chế độ là mật khẩu biến mất.
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import RetroButton from '@/components/ui/RetroButton.vue'
import { useLangStore } from '@/stores/uiLang'
import { copySecretToClipboard, guardSecretCopy } from '@/utils/clipboard'
import {
  RANDOM_PASSWORD_DEFAULTS,
  RANDOM_PASSWORD_LIMITS,
  RandomPasswordError,
  generateRandomPassword,
  randomPasswordBits,
  sanitizeExtraSymbols,
  type RandomPasswordErrorCode,
  type RandomPasswordOptions,
} from '@/utils/randomPassword'

/** `unknown`: lỗi ngoài thiết lập (trình duyệt không cấp được số ngẫu nhiên…). */
type PanelError = RandomPasswordErrorCode | 'unknown'

/** Đúng thứ tự vẽ (cột trái rồi cột phải) = thứ tự phím Tab. */
const TOGGLES = [
  { field: 'lower', id: 'lower', labelKey: 'randpw.set.lower' },
  { field: 'upper', id: 'upper', labelKey: 'randpw.set.upper' },
  { field: 'digits', id: 'digits', labelKey: 'randpw.set.digits' },
  { field: 'symbols', id: 'symbols', labelKey: 'randpw.set.symbols' },
  { field: 'excludeSimilar', id: 'similar', labelKey: 'randpw.similar' },
  { field: 'noDuplicates', id: 'unique', labelKey: 'randpw.unique' },
] as const
/** Chép bí mật: đủ lâu để đọc dòng "Clipboard tự xóa sau 60 giây". */
const SECRET_COPIED_MS = 4000
/** Y1 (B-5): đang gõ dở số độ dài ("3" rồi "32") — chờ một nhịp rồi mới báo lỗi độ dài. */
const BAD_LENGTH_DELAY_MS = 300
const FAIR_BITS = 50
const STRONG_BITS = 80
/** Dài hơn mức này thì thu nhỏ chữ để vẫn thấy trọn mật khẩu trong ô. */
const LONG_OUTPUT = 44

const { t } = useLangStore()

/** `v-model.number` trả `''` khi ô độ dài trống → `NaN` để module báo badLength. */
type Form = Omit<RandomPasswordOptions, 'length'> & { length: number | '' }
const form = reactive<Form>({ ...RANDOM_PASSWORD_DEFAULTS })

const password = ref('')
const bits = ref(0)
const error = ref<PanelError | null>(null)
const copyFailed = ref(false)
const copied = ref(false)
/** SEC-23: ẩn sẵn (người đứng cạnh, chia sẻ màn hình) — nút Sao chép vẫn chạy khi đang ẩn. */
const showPassword = ref(false)
const rootRef = ref<HTMLElement | null>(null)

let copiedTimer: ReturnType<typeof setTimeout> | undefined
let badLengthTimer: ReturnType<typeof setTimeout> | undefined
let unmounted = false

const strengthLevel = computed(() => {
  if (bits.value >= STRONG_BITS) return 'strong'
  return bits.value >= FAIR_BITS ? 'fair' : 'weak'
})
const errorText = computed(() => {
  if (error.value === 'unknown') return t('common.operationFailed')
  if (error.value) {
    return t(`randpw.error.${error.value}`, {
      min: RANDOM_PASSWORD_LIMITS.minLength,
      max: RANDOM_PASSWORD_LIMITS.maxLength,
    })
  }
  if (!copyFailed.value) return ''
  // Trình duyệt không cho Ctrl+C ở ô đang ẩn → phải nhắc hiện mật khẩu trước.
  return t(showPassword.value ? 'crypto.error.copy' : 'sitepw.error.copy')
})

function generate(): void {
  clearTimeout(copiedTimer)
  clearTimeout(badLengthTimer)
  copied.value = false
  copyFailed.value = false
  const options = { ...form, length: form.length === '' ? NaN : form.length }
  try {
    password.value = generateRandomPassword(options)
    bits.value = randomPasswordBits(options)
    error.value = null
  } catch (e) {
    const code = e instanceof RandomPasswordError ? e.code : 'unknown'
    if (code === 'badLength') {
      badLengthTimer = setTimeout(() => {
        if (unmounted) return
        password.value = ''
        error.value = 'badLength'
      }, BAD_LENGTH_DELAY_MS)
      return
    }
    password.value = ''
    error.value = code
  }
}

// Đổi bất kỳ thiết lập nào → tạo lại ngay, không cần bấm.
watch(form, generate)

function onSlide(e: Event): void {
  form.length = Number((e.target as HTMLInputElement).value)
}

/** Ký tự không hợp lệ bị bỏ ngay khi gõ, con trỏ giữ nguyên chỗ; đợi bộ gõ chốt chữ rồi mới lọc. */
function onExtra(e: Event): void {
  if (e instanceof InputEvent && e.isComposing) return
  const input = e.target as HTMLInputElement
  const clean = sanitizeExtraSymbols(input.value)
  if (input.value !== clean) {
    const caret = sanitizeExtraSymbols(input.value.slice(0, input.selectionStart ?? undefined)).length
    input.value = clean
    input.setSelectionRange(caret, caret)
  }
  form.extra = clean
}

/** Enter ở ô nào cũng tạo lại; nút giữ Enter / Space của nó; bỏ qua Enter chốt chữ của bộ gõ. */
function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.isComposing || !(e.target instanceof HTMLInputElement)) return
  e.preventDefault()
  generate()
}

async function copy(): Promise<void> {
  const text = password.value
  if (!text) return
  const ok = await copySecretToClipboard(text)
  // Trong lúc chờ đã tạo mật khẩu khác → "Đã chép" sẽ nói sai về chuỗi đang hiện.
  if (unmounted || text !== password.value) return
  if (ok) return markCopied()
  clearTimeout(copiedTimer)
  copied.value = false
  copyFailed.value = true
}

function markCopied(): void {
  clearTimeout(copiedTimer)
  copied.value = true
  copyFailed.value = false
  copiedTimer = setTimeout(() => {
    copied.value = false
  }, SECRET_COPIED_MS)
}

/** Ctrl+C / menu chuột phải: hẹn xóa clipboard như nút Sao chép. */
function onManualCopy(e: ClipboardEvent): void {
  if (guardSecretCopy(e)) markCopied()
}

onMounted(() => {
  generate()
  rootRef.value?.querySelector<HTMLElement>('#randpw-run')?.focus()
})

onBeforeUnmount(() => {
  unmounted = true
  clearTimeout(copiedTimer)
  clearTimeout(badLengthTimer)
  password.value = ''
})
</script>

<template>
  <div ref="rootRef" class="randpw" @keydown="onKeydown">
    <div class="randpw__result">
      <div class="randpw__result-head">
        <label class="ds-label" for="randpw-output">{{ t('randpw.output') }}</label>
        <p class="randpw__clears" role="status">
          <template v-if="copied">{{ t('crypto.clipboardClears') }}</template>
        </p>
      </div>
      <div class="randpw__box randpw__box--output">
        <input
          id="randpw-output"
          class="randpw__input randpw__input--output"
          :class="{ 'randpw__input--long': password.length > LONG_OUTPUT }"
          :type="showPassword ? 'text' : 'password'"
          spellcheck="false"
          autocomplete="off"
          readonly
          aria-describedby="randpw-status"
          :value="password"
          @copy="onManualCopy"
        />
        <button
          type="button"
          class="ds-icon-action"
          :aria-label="showPassword ? t('crypto.password.hide') : t('crypto.password.show')"
          :title="showPassword ? t('crypto.password.hide') : t('crypto.password.show')"
          @click="showPassword = !showPassword"
        >
          <AppIcon :name="showPassword ? 'eye-off' : 'eye'" />
        </button>
        <button id="randpw-copy" type="button" class="ds-text-action" :disabled="!password" @click="copy">
          <AppIcon :name="copied ? 'check' : 'copy'" :size="14" />
          {{ copied ? t('randpw.copied') : t('randpw.copy') }}
        </button>
      </div>
      <div class="randpw__status">
        <div id="randpw-status" class="randpw__status-text">
          <p v-if="errorText" class="randpw__error" role="alert">{{ errorText }}</p>
          <p v-else-if="password" class="randpw__strength" :class="`randpw__strength--${strengthLevel}`">
            {{ t('randpw.strength', { label: t(`randpw.strength.${strengthLevel}`), bits }) }}
          </p>
        </div>
        <RetroButton id="randpw-run" primary title="Enter" @click="generate">{{ t('randpw.run') }}</RetroButton>
      </div>
    </div>

    <div class="randpw__row">
      <label class="ds-label" for="randpw-length">{{ t('randpw.length') }}</label>
      <input
        id="randpw-length"
        v-model.number="form.length"
        class="randpw__number"
        type="number"
        step="1"
        :min="RANDOM_PASSWORD_LIMITS.minLength"
        :max="RANDOM_PASSWORD_LIMITS.maxLength"
        spellcheck="false"
        autocomplete="off"
        :aria-invalid="error === 'badLength'"
      />
      <input
        class="randpw__slider"
        type="range"
        step="1"
        :min="RANDOM_PASSWORD_LIMITS.minLength"
        :max="RANDOM_PASSWORD_LIMITS.maxLength"
        :aria-label="t('randpw.length')"
        :value="form.length === '' ? RANDOM_PASSWORD_LIMITS.minLength : form.length"
        @input="onSlide"
      />
    </div>

    <div class="randpw__toggles">
      <label v-for="item in TOGGLES" :key="item.id" class="randpw__toggle">
        <input :id="`randpw-${item.id}`" v-model="form[item.field]" type="checkbox" />
        {{ t(item.labelKey) }}
      </label>
    </div>

    <div class="randpw__row">
      <label class="ds-label" for="randpw-extra">{{ t('randpw.extra') }}</label>
      <div class="randpw__box randpw__box--extra">
        <input
          id="randpw-extra"
          class="randpw__input"
          type="text"
          :maxlength="RANDOM_PASSWORD_LIMITS.maxExtra"
          placeholder="~`[];?,"
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
          :value="form.extra"
          @input="onExtra"
          @compositionend="onExtra"
        />
      </div>
    </div>

    <p class="randpw__note">{{ t('randpw.note') }}</p>
  </div>
</template>

<style scoped>
.randpw {
  display: flex;
  flex-direction: column;
  gap: 20px;
  flex: 1 0 auto;
  min-width: 0;
}

.randpw__result {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 6px;
}

.randpw__result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 10px 0 4px;
}

/* Cao bằng nhãn bên trái: hiện / mất không làm nhảy khung. */
.randpw__clears {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1;
}

.randpw__box {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  min-height: 34px;
  padding: 2px 6px 2px 0;
  border: 1px solid var(--input-border);
  border-radius: var(--radius-pill);
  background: var(--bg-secondary);
}

.randpw__box--output {
  min-height: 48px;
  padding-right: 10px;
  background: var(--bg-panel);
}

.randpw__box--extra {
  flex: 0 1 340px;
}

.randpw__box:has(.randpw__input:focus-visible) {
  outline: 2px solid var(--focus-ring);
  outline-offset: -1px;
}

.randpw__input {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding: 6px 8px 6px 14px;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  caret-color: var(--accent);
  font-family: var(--font-mono);
  font-size: var(--font-size-base);
}

.randpw__input--output {
  padding-left: 18px;
  font-size: 18px;
}

.randpw__input--long {
  font-size: 13px;
}

.randpw__input::placeholder {
  color: var(--text-muted);
}

/* Lỗi / độ mạnh thay chỗ nhau trong cùng một dòng: đổi thiết lập không làm nhảy khung. */
.randpw__status {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 34px;
  margin-top: 4px;
}

.randpw__status-text {
  flex: 1 1 0;
  min-width: 0;
  padding-left: 4px;
  font-size: 12px;
  line-height: 1.4;
}

.randpw__error,
.randpw__strength {
  margin: 0;
}

.randpw__error,
.randpw__strength--weak {
  color: var(--danger);
}

.randpw__strength {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.randpw__strength--fair {
  color: var(--text-secondary);
}

.randpw__strength--strong {
  color: var(--text-primary);
}

.randpw__row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-left: 4px;
}

.randpw__number {
  width: 68px;
  margin: 0;
  padding: 6px 8px 6px 12px;
  border: 1px solid var(--input-border);
  border-radius: var(--radius-pill);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-base);
  font-variant-numeric: tabular-nums;
}

.randpw__number:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -1px;
}

.randpw__slider {
  flex: 1 1 0;
  min-width: 0;
  margin: 0 4px 0 8px;
  accent-color: var(--accent);
  cursor: pointer;
}

.randpw__slider:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 4px;
  border-radius: var(--radius-sm);
}

.randpw__toggles {
  display: grid;
  grid-template-rows: repeat(3, auto);
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-flow: column;
  gap: 12px 24px;
  padding-left: 4px;
}

.randpw__toggle {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  gap: 8px;
  color: var(--text-primary);
  font-size: var(--font-size-base);
  cursor: pointer;
}

.randpw__toggle input {
  flex: 0 0 auto;
  margin: 0;
  accent-color: var(--accent);
}

.randpw__toggle input:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.randpw__note {
  margin: auto 0 0;
  padding: 8px 4px 0;
  border-top: 1px solid var(--border);
  color: var(--text-muted);
  font-size: var(--font-size-sm);
  line-height: 1.45;
}
</style>
