<script setup lang="ts">
/**
 * A2 + A5: tạo mật khẩu từ mật khẩu gốc; tên trang / tài khoản / lần đổi là tùy chọn nâng cao (đóng sẵn). Mọi thứ chỉ
 * nằm trong bộ nhớ của component — không lưu, không gửi, không ghi log; AesTool.vue mount bằng `v-if` nên rời chế độ là
 * mật khẩu gốc biến mất.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import RetroButton from '@/components/ui/RetroButton.vue'
import { useLangStore } from '@/stores/uiLang'
import { copySecretToClipboard, guardSecretCopy } from '@/utils/clipboard'
import { secureFolderPasswordIssue } from '@/utils/passwordStrength'
import {
  SITE_PASSWORD_DEFAULTS,
  SITE_PASSWORD_LIMITS,
  SITE_PASSWORD_SETS,
  SitePasswordError,
  deriveSitePassword,
  normalizeAccount,
  normalizeSite,
  type SitePasswordErrorCode,
} from '@/utils/sitePassword'

/** `copy` / `unknown`: lỗi ngoài thuật toán (clipboard bị chặn, hết bộ nhớ…). */
type PanelError = SitePasswordErrorCode | 'copy' | 'unknown'

const SETS = ['lower', 'upper', 'digits', 'symbols'] as const
/** Chép bí mật: đủ lâu để đọc dòng "Clipboard tự xóa sau 60 giây". */
const SECRET_COPIED_MS = 4000
/** Ô cần focus theo lỗi. */
const ERROR_FIELD: Partial<Record<PanelError, string>> = {
  emptyMaster: 'sitepw-master',
  noCharset: 'sitepw-lower',
  badLength: 'sitepw-length',
  badCounter: 'sitepw-counter',
}

const { t } = useLangStore()

/** `v-model.number` trả `''` khi ô số trống → `deriveSitePassword` báo badLength / badCounter. */
interface Form {
  master: string
  site: string
  account: string
  length: number | ''
  counter: number | ''
  lower: boolean
  upper: boolean
  digits: boolean
  symbols: boolean
}
const emptyForm = (): Form => ({ master: '', site: '', account: '', ...SITE_PASSWORD_DEFAULTS })
const form = reactive<Form>(emptyForm())

const output = ref('')
const error = ref<PanelError | null>(null)
const showMaster = ref(false)
const showOutput = ref(false)
const advancedOpen = ref(false)
const busy = ref(false)
const progress = ref(0)
/** `master`: người dùng tự Ctrl+C mật khẩu gốc đang hiện — có dòng báo tự xóa, nút Sao chép của kết quả giữ nguyên chữ. */
const copied = ref<'output' | 'master' | null>(null)

const rootRef = ref<HTMLElement | null>(null)
const masterRef = ref<HTMLInputElement | null>(null)

let copiedTimer: ReturnType<typeof setTimeout> | undefined
let unmounted = false

const progressPercent = computed(() => Math.round(progress.value * 100))
const masterIssue = computed(() => (form.master === '' ? null : secureFolderPasswordIssue(form.master)))
/** Tên trang thật sự đem đi tính — chỉ nói khi khác chữ đang gõ. */
const normalizedSite = computed(() => {
  const site = normalizeSite(form.site)
  return site !== '' && site !== form.site.trim() ? site : ''
})
const hasSite = computed(() => normalizeSite(form.site) !== '')
const summary = computed(() => {
  const account = normalizeAccount(form.account)
  const settings = {
    // Tài khoản cũng làm đổi mật khẩu → phải ghi ra; bỏ trống thì không để lại dấu "·" thừa.
    account: account === '' ? '' : `${account} · `,
    length: form.length,
    sets: SETS.filter((name) => form[name])
      .map((name) => t(`sitepw.set.${name}`))
      .join(' '),
    counter: form.counter,
  }
  return hasSite.value
    ? t('sitepw.summary', { site: normalizeSite(form.site), ...settings })
    : t('sitepw.summaryNoSite', settings)
})
/** Khối nâng cao có giá trị đang ảnh hưởng tới mật khẩu — phải nói ra cả khi khối đóng. */
const advancedInUse = computed(
  () => hasSite.value || normalizeAccount(form.account) !== '' || form.counter !== SITE_PASSWORD_DEFAULTS.counter,
)
const isNonDefault = computed(
  () =>
    normalizeAccount(form.account) !== '' ||
    form.length !== SITE_PASSWORD_DEFAULTS.length ||
    form.counter !== SITE_PASSWORD_DEFAULTS.counter ||
    SETS.some((name) => form[name] !== SITE_PASSWORD_DEFAULTS[name]),
)
const errorText = computed(() => {
  switch (error.value) {
    case null:
      return ''
    case 'unknown':
      return t('common.operationFailed')
    case 'badLength':
      return t('sitepw.error.badLength', { min: SITE_PASSWORD_LIMITS.minLength, max: SITE_PASSWORD_LIMITS.maxLength })
    case 'badCounter':
      return t('sitepw.error.badCounter', { max: SITE_PASSWORD_LIMITS.maxCounter })
    default:
      return t(`sitepw.error.${error.value}`)
  }
})

function resetResult(): void {
  output.value = ''
  error.value = null
  showOutput.value = false
  copied.value = null
}

// Đổi bất kỳ ô nào → kết quả cũ không còn đúng. `sync`: xóa ngay, không có khung hình nào còn mật khẩu cũ.
watch(form, resetResult, { flush: 'sync' })

function focusField(id: string): void {
  rootRef.value?.querySelector<HTMLElement>(`#${id}`)?.focus()
}

/** Khối nâng cao đang đóng thì ô tên trang chưa focus được → mở rồi đợi vẽ xong. */
async function openSiteField(): Promise<void> {
  advancedOpen.value = true
  await nextTick()
  focusField('sitepw-site')
}

async function run(): Promise<void> {
  if (busy.value) return
  const fromButton = document.activeElement?.id === 'sitepw-run'
  resetResult()
  progress.value = 0
  busy.value = true
  try {
    const password = await deriveSitePassword(
      // Ô số trống (`''`) → NaN để module tự báo lỗi đúng ô.
      { ...form, length: form.length === '' ? NaN : form.length, counter: form.counter === '' ? NaN : form.counter },
      (fraction) => {
        progress.value = fraction
      },
    )
    if (!unmounted) output.value = password
  } catch (e) {
    error.value = e instanceof SitePasswordError ? e.code : 'unknown'
  } finally {
    busy.value = false
  }
  if (unmounted) return
  // Ô lỗi nằm trong khối đang đóng thì không focus được → mở khối trước.
  if (error.value === 'badCounter') advancedOpen.value = true
  await nextTick()
  const field = error.value ? ERROR_FIELD[error.value] : undefined
  if (field) focusField(field)
  // Nút chính bị khóa lúc chạy nên mất focus — trả lại cho người dùng bàn phím.
  else if (fromButton) focusField('sitepw-run')
}

/** Enter (kể cả Ctrl / ⌘ + Enter) ở ô nhập nào cũng chạy; nút giữ Enter / Space của nó; bỏ qua Enter chốt chữ của bộ gõ. */
function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Enter' || e.isComposing) return
  if (!(e.target instanceof HTMLInputElement) || e.target.id === 'sitepw-output') return
  e.preventDefault()
  if (!e.repeat) void run()
}

function clearAll(): void {
  if (busy.value) return
  Object.assign(form, emptyForm())
  resetResult()
  showMaster.value = false
  advancedOpen.value = false
  masterRef.value?.focus()
}

async function copy(): Promise<void> {
  if (!output.value) return
  const ok = await copySecretToClipboard(output.value)
  if (unmounted) return
  if (ok) return markCopied('output')
  clearTimeout(copiedTimer)
  copied.value = null
  error.value = 'copy'
}

function markCopied(what: 'output' | 'master'): void {
  clearTimeout(copiedTimer)
  copied.value = what
  if (error.value === 'copy') error.value = null
  copiedTimer = setTimeout(() => {
    copied.value = null
  }, SECRET_COPIED_MS)
}

/** Ctrl+C / Ctrl+X / menu chuột phải: hẹn xóa clipboard như nút Sao chép. */
function onManualCopy(what: 'output' | 'master', e: ClipboardEvent): void {
  if (guardSecretCopy(e)) markCopied(what)
}

onMounted(() => masterRef.value?.focus())

onBeforeUnmount(() => {
  unmounted = true
  clearTimeout(copiedTimer)
  Object.assign(form, emptyForm())
  resetResult()
})
</script>

<template>
  <div ref="rootRef" class="sitepw" @keydown="onKeydown">
    <div class="sitepw__fields">
      <label class="ds-label" for="sitepw-master">{{ t('sitepw.master') }}</label>
      <div class="sitepw__box">
        <input
          id="sitepw-master"
          ref="masterRef"
          v-model="form.master"
          class="sitepw__input sitepw__input--mono"
          :type="showMaster ? 'text' : 'password'"
          spellcheck="false"
          autocomplete="off"
          autocapitalize="off"
          aria-describedby="sitepw-master-issue"
          :aria-invalid="error === 'emptyMaster'"
          :readonly="busy"
          @copy="onManualCopy('master', $event)"
          @cut="onManualCopy('master', $event)"
        />
        <button
          type="button"
          class="ds-icon-action"
          :aria-label="showMaster ? t('sitepw.master.hide') : t('sitepw.master.show')"
          :title="showMaster ? t('sitepw.master.hide') : t('sitepw.master.show')"
          @click="showMaster = !showMaster"
        >
          <AppIcon :name="showMaster ? 'eye-off' : 'eye'" />
        </button>
      </div>
      <p id="sitepw-master-issue" class="sitepw__side" role="status">
        <template v-if="masterIssue">
          <AppIcon name="alert" :size="14" class="sitepw__alert-icon" />
          <span>{{ t(`sitepw.weak.${masterIssue}`) }}</span>
        </template>
      </p>
    </div>

    <div class="sitepw__options">
      <label class="ds-label" for="sitepw-length">{{ t('sitepw.length') }}</label>
      <input
        id="sitepw-length"
        v-model.number="form.length"
        class="sitepw__number"
        type="number"
        step="1"
        :min="SITE_PASSWORD_LIMITS.minLength"
        :max="SITE_PASSWORD_LIMITS.maxLength"
        spellcheck="false"
        autocomplete="off"
        :aria-invalid="error === 'badLength'"
        :readonly="busy"
      />
      <div class="sitepw__sets">
        <label v-for="name in SETS" :key="name" class="sitepw__set" :title="SITE_PASSWORD_SETS[name]">
          <input :id="`sitepw-${name}`" v-model="form[name]" type="checkbox" :disabled="busy" />
          {{ t(`sitepw.set.${name}`) }}
        </label>
      </div>
    </div>

    <div class="sitepw__advanced">
      <button
        id="sitepw-advanced"
        type="button"
        class="ds-text-action sitepw__toggle"
        :aria-expanded="advancedOpen"
        aria-controls="sitepw-advanced-panel"
        @click="advancedOpen = !advancedOpen"
      >
        <AppIcon name="chevron-right" :size="14" class="sitepw__chevron" />
        {{ t('sitepw.advanced') }}
        <span v-if="!advancedOpen && advancedInUse" class="sitepw__in-use">{{ t('sitepw.advancedOn') }}</span>
      </button>
      <!-- v-show: đóng khối không làm mất giá trị đã gõ. -->
      <div v-show="advancedOpen" id="sitepw-advanced-panel" class="sitepw__fields sitepw__fields--advanced">
        <label class="ds-label" for="sitepw-site">{{ t('sitepw.site') }}</label>
        <div class="sitepw__box">
          <input
            id="sitepw-site"
            v-model="form.site"
            class="sitepw__input"
            type="text"
            placeholder="facebook.com"
            spellcheck="false"
            autocomplete="off"
            autocapitalize="off"
            aria-describedby="sitepw-site-normalized"
            :readonly="busy"
          />
        </div>
        <p id="sitepw-site-normalized" class="sitepw__side" role="status">
          <span v-if="normalizedSite" class="sitepw__ellipsis" :title="normalizedSite">
            {{ t('sitepw.siteNormalized', { site: normalizedSite }) }}
          </span>
          <template v-else-if="!hasSite">
            <AppIcon name="alert" :size="14" class="sitepw__alert-icon" />
            <span>{{ t('sitepw.noSiteShort') }}</span>
          </template>
        </p>

        <label class="ds-label" for="sitepw-account">{{ t('sitepw.account') }}</label>
        <div class="sitepw__box">
          <input
            id="sitepw-account"
            v-model="form.account"
            class="sitepw__input"
            type="text"
            :placeholder="t('sitepw.accountPlaceholder')"
            spellcheck="false"
            autocomplete="off"
            autocapitalize="off"
            :readonly="busy"
          />
        </div>
        <!-- Giữ đủ 3 cột của lưới. -->
        <span aria-hidden="true" />

        <label class="ds-label" for="sitepw-counter">{{ t('sitepw.counter') }}</label>
        <div class="sitepw__counter">
          <input
            id="sitepw-counter"
            v-model.number="form.counter"
            class="sitepw__number"
            type="number"
            step="1"
            min="1"
            :max="SITE_PASSWORD_LIMITS.maxCounter"
            spellcheck="false"
            autocomplete="off"
            aria-describedby="sitepw-counter-hint"
            :aria-invalid="error === 'badCounter'"
            :readonly="busy"
          />
          <p id="sitepw-counter-hint" class="sitepw__side">{{ t('sitepw.counterHint') }}</p>
        </div>
      </div>
    </div>

    <!--
      SEC-20: nói TRƯỚC khi tạo, không đợi có kết quả. Khối nâng cao đang mở thì lời nhắc nằm ngay cạnh ô Trang web (chỗ đã
      chừa sẵn): gõ tên trang không làm nút "Tạo mật khẩu" nhảy chỗ (P20).
    -->
    <div v-if="!hasSite && !advancedOpen" id="sitepw-no-site" class="sitepw__no-site" role="note">
      <AppIcon name="alert" :size="14" class="sitepw__alert-icon" />
      <p class="sitepw__no-site-text">{{ t('sitepw.noSiteHint') }}</p>
      <button id="sitepw-add-site" type="button" class="ds-text-action" @click="openSiteField">
        {{ t('sitepw.addSite') }}
      </button>
    </div>

    <div class="sitepw__actions">
      <RetroButton id="sitepw-run" primary :disabled="busy" title="Enter" @click="run">
        {{ t('sitepw.run') }}
      </RetroButton>
      <RetroButton :disabled="busy" @click="clearAll">{{ t('sitepw.clear') }}</RetroButton>
      <div
        v-if="busy"
        class="sitepw__progress"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="progressPercent"
        :aria-label="t('crypto.progress')"
      >
        <div class="sitepw__progress-fill" :style="{ width: `${progressPercent}%` }" />
      </div>
      <p v-else-if="error" class="sitepw__error" role="alert">{{ errorText }}</p>
    </div>

    <div class="sitepw__result">
      <div class="sitepw__result-head">
        <label class="ds-label" for="sitepw-output">{{ t('sitepw.output') }}</label>
        <p class="sitepw__clears" role="status">
          <template v-if="copied">{{ t('crypto.clipboardClears') }}</template>
        </p>
      </div>
      <div class="sitepw__box sitepw__box--output">
        <input
          id="sitepw-output"
          class="sitepw__input sitepw__input--mono"
          :type="showOutput ? 'text' : 'password'"
          spellcheck="false"
          autocomplete="off"
          readonly
          aria-describedby="sitepw-summary"
          :value="output"
          @copy="onManualCopy('output', $event)"
        />
        <button
          type="button"
          class="ds-icon-action"
          :aria-label="showOutput ? t('sitepw.output.hide') : t('sitepw.output.show')"
          :title="showOutput ? t('sitepw.output.hide') : t('sitepw.output.show')"
          :disabled="!output"
          @click="showOutput = !showOutput"
        >
          <AppIcon :name="showOutput ? 'eye-off' : 'eye'" />
        </button>
        <button type="button" class="ds-text-action" :disabled="!output" @click="copy">
          <AppIcon :name="copied === 'output' ? 'check' : 'copy'" :size="14" />
          {{ copied === 'output' ? t('sitepw.copied') : t('sitepw.copy') }}
        </button>
      </div>
      <p id="sitepw-summary" class="sitepw__summary" role="status">
        <template v-if="output">
          {{ summary }}
          <span v-if="isNonDefault" class="sitepw__non-default">{{ t('sitepw.nonDefault') }}</span>
        </template>
      </p>
    </div>

    <p class="sitepw__note">{{ t('sitepw.note') }}</p>
  </div>
</template>

<style scoped>
/* Khoảng cách vừa đủ để khối nâng cao MỞ + cảnh báo chưa có tên trang + tóm tắt 2 dòng vẫn không cuộn trong 744 × 541. */
.sitepw {
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex: 1 0 auto;
  min-width: 0;
}

/* Cột phải là chỗ của cảnh báo / "Sẽ dùng": hiện / mất không làm nhảy khung lúc đang gõ. */
.sitepw__fields {
  display: grid;
  grid-template-columns: max-content minmax(0, 340px) minmax(0, 1fr);
  align-items: center;
  gap: 10px 12px;
  padding: 2px 0 0 4px;
}

.sitepw__advanced {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.sitepw__toggle {
  margin-left: -4px;
}

.sitepw__chevron {
  transition: transform 0.12s linear;
}

.sitepw__toggle[aria-expanded='true'] .sitepw__chevron {
  transform: rotate(90deg);
}

.sitepw__in-use {
  padding: 1px 8px;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  font-size: 11px;
}

.sitepw__counter {
  display: flex;
  align-items: center;
  gap: 12px;
  grid-column: 2 / -1;
  min-width: 0;
}

.sitepw__fields--advanced {
  align-self: stretch;
  row-gap: 4px;
  padding-top: 0;
}

.sitepw__box {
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

.sitepw__box--output {
  background: var(--bg-panel);
}

.sitepw__box:has(.sitepw__input:focus-visible) {
  outline: 2px solid var(--focus-ring);
  outline-offset: -1px;
}

.sitepw__input {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding: 6px 8px 6px 14px;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  caret-color: var(--accent);
  font: inherit;
  font-size: var(--font-size-base);
}

.sitepw__input--mono {
  font-family: var(--font-mono);
}

.sitepw__input::placeholder {
  color: var(--text-muted);
}

.sitepw__side {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.35;
}

.sitepw__alert-icon {
  color: var(--calendar-banner-today-icon);
}

.sitepw__ellipsis {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sitepw__options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding-left: 4px;
}

.sitepw__number {
  width: 76px;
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

.sitepw__number:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -1px;
}

.sitepw__sets {
  display: flex;
  align-items: center;
  gap: 14px;
  margin-left: 8px;
}

.sitepw__set {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-primary);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}

.sitepw__set input {
  margin: 0;
  accent-color: var(--accent);
}

.sitepw__set input:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.sitepw__no-site {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 4px 3px 10px;
  border-radius: var(--radius-md);
  background: var(--calendar-banner-today-bg);
}

.sitepw__no-site-text {
  flex: 1 1 0;
  min-width: 0;
  margin: 0;
  color: var(--calendar-banner-today-text);
  font-size: 12px;
  line-height: 1.35;
}

.sitepw__no-site > .app-icon,
.sitepw__no-site > .ds-text-action {
  flex: 0 0 auto;
}

.sitepw__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
}

.sitepw__progress {
  flex: 1 1 auto;
  height: 6px;
  margin-left: 8px;
  overflow: hidden;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--text-primary) 10%, transparent);
}

.sitepw__progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 0.08s linear;
}

.sitepw__error {
  flex: 1 1 0;
  min-width: 0;
  margin: 0 0 0 6px;
  color: var(--danger);
  font-size: 12px;
  line-height: 1.4;
}

.sitepw__result {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sitepw__result-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 10px 0 4px;
}

/* Cao bằng nhãn bên trái: hiện / mất không làm nhảy khung. */
.sitepw__clears {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1;
}

/* Giữ sẵn 2 dòng: có kết quả thì ghi chú bên dưới không bị đẩy. */
.sitepw__summary {
  min-height: 34px;
  margin: 0;
  padding: 0 4px;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 17px;
  overflow-wrap: anywhere;
}

.sitepw__non-default {
  display: block;
  color: var(--text-primary);
}

.sitepw__note {
  margin: auto 0 0;
  padding: 8px 4px 0;
  border-top: 1px solid var(--border);
  color: var(--text-muted);
  font-size: var(--font-size-sm);
  line-height: 1.45;
}

@media (prefers-reduced-motion: reduce) {
  .sitepw__chevron,
  .sitepw__progress-fill {
    transition: none;
  }
}
</style>
