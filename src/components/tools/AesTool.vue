<script setup lang="ts">
/**
 * A4 + A2 + A1: mật khẩu ngẫu nhiên (mặc định — RandomPasswordPanel), mật khẩu từ mật khẩu gốc (SitePasswordPanel), mã
 * hóa / giải mã văn bản. Mọi thứ chỉ nằm trong bộ nhớ của component — không lưu, không gửi, không ghi log; App.vue mount
 * bằng `v-if` nên rời tab là chữ + mật khẩu biến mất.
 */
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import RetroButton from '@/components/ui/RetroButton.vue'
import RandomPasswordPanel from '@/components/tools/RandomPasswordPanel.vue'
import SitePasswordPanel from '@/components/tools/SitePasswordPanel.vue'
import { useLangStore } from '@/stores/uiLang'
import { requestClipboardClearCancel } from '@/services/clipboardClear.service'
import { copySecretToClipboard, copyTextToClipboard, guardSecretCopy } from '@/utils/clipboard'
import { secureFolderPasswordIssue } from '@/utils/passwordStrength'
import {
  TEXT_CRYPTO_MAX_PAYLOAD_CHARS,
  TextCryptoError,
  decryptText,
  detectTextCryptoFormat,
  encryptText,
  generatePassword,
  type TextCryptoErrorCode,
  type TextCryptoFormat,
} from '@/utils/textCrypto'

type Mode = 'random' | 'site' | 'encrypt' | 'decrypt'
type PaneMode = Exclude<Mode, 'random' | 'site'>
/** `copy` / `copyPassword` / `unknown`: lỗi ngoài mật mã (clipboard bị chặn, hết bộ nhớ…). */
type ToolError = TextCryptoErrorCode | 'copy' | 'copyPassword' | 'unknown'

interface Pane {
  input: string
  output: string
  error: ToolError | null
  format: TextCryptoFormat | null
}

const MODES = ['random', 'site', 'encrypt', 'decrypt'] as const
const PANE_MODES = ['encrypt', 'decrypt'] as const
const COPIED_MS = 1500
/** Chép bí mật: đủ lâu để đọc dòng "Clipboard tự xóa sau 60 giây". */
const SECRET_COPIED_MS = 4000

const { t } = useLangStore()

const emptyPane = (): Pane => ({ input: '', output: '', error: null, format: null })
const panes = reactive<Record<PaneMode, Pane>>({ encrypt: emptyPane(), decrypt: emptyPane() })
const mode = ref<Mode>('random')
/** Ở chế độ `random` / `site` không vẽ ô AES nào; giá trị chỉ để kiểu dữ liệu trọn vẹn. */
const paneMode = computed<PaneMode>(() => (mode.value === 'decrypt' ? 'decrypt' : 'encrypt'))
const pane = computed(() => panes[paneMode.value])

const password = ref('')
const showPassword = ref(false)
/** P20: chữ đang hiện là do xúc xắc vừa tạo (không phải người dùng bấm 👁) → tự gõ mật khẩu khác thì ẩn lại. */
let shownByDice = false
const busy = ref(false)
const progress = ref(0)
const copied = ref<'output' | 'password' | null>(null)

const tabsRef = ref<HTMLElement | null>(null)
const inputRef = ref<HTMLTextAreaElement | null>(null)
const passwordRef = ref<HTMLInputElement | null>(null)
const actionsRef = ref<HTMLElement | null>(null)

let copiedTimer: ReturnType<typeof setTimeout> | undefined
let unmounted = false

const inputLabel = computed(() =>
  mode.value === 'encrypt' ? t('crypto.input.plaintext') : t('crypto.input.ciphertext'),
)
const outputLabel = computed(() =>
  mode.value === 'encrypt' ? t('crypto.output.encrypted') : t('crypto.output.decrypted'),
)
const progressPercent = computed(() => Math.round(progress.value * 100))
const passwordIssue = computed(() =>
  mode.value === 'encrypt' && password.value !== '' ? secureFolderPasswordIssue(password.value) : null,
)
const errorText = computed(() => {
  switch (pane.value.error) {
    case null:
      return ''
    case 'unknown':
      return t('common.operationFailed')
    case 'emptyText':
      return t(mode.value === 'decrypt' ? 'crypto.error.emptyCipher' : 'crypto.error.emptyText')
    case 'copyPassword':
      // Trình duyệt không cho Ctrl+C ở ô đang ẩn → phải nhắc hiện mật khẩu trước.
      return t(showPassword.value ? 'crypto.error.copy' : 'sitepw.error.copy')
    default:
      return t(`crypto.error.${pane.value.error}`)
  }
})
/** Dán nhầm chuỗi đã mã hóa vào ô Mã hóa. */
const looksEncrypted = computed(
  () => mode.value === 'encrypt' && detectTextCryptoFormat(panes.encrypt.input) === 'bbq1',
)

// Đổi chế độ thì "Đã chép" / dòng tự xóa clipboard của chế độ trước không còn đúng; mật khẩu trở lại ẩn.
watch(mode, () => {
  copied.value = null
  hidePassword()
})

function resetResult(m: PaneMode): void {
  panes[m].output = ''
  panes[m].error = null
  panes[m].format = null
}

function onInput(e: Event): void {
  pane.value.input = (e.target as HTMLTextAreaElement).value
  resetResult(paneMode.value)
}

/** Mật khẩu dùng chung hai chế độ → kết quả của CẢ HAI đều cũ (tránh chép chuỗi kèm nhầm mật khẩu mới). */
function setPassword(value: string): void {
  password.value = value
  // SEC20c: clipboard đang giữ mật khẩu cũ → dấu "Đã chép" không còn đúng.
  clearTimeout(copiedTimer)
  copied.value = null
  PANE_MODES.forEach(resetResult)
}

function hidePassword(): void {
  showPassword.value = false
  shownByDice = false
}

function togglePassword(): void {
  showPassword.value = !showPassword.value
  shownByDice = false
}

function onPasswordInput(e: Event): void {
  setPassword((e.target as HTMLInputElement).value)
  // Bộ gõ đang ghép chữ mà đổi kiểu ô thì chữ bị ngắt → đợi `compositionend`.
  if (shownByDice && !(e as InputEvent).isComposing) hidePassword()
}

function onGenerate(): void {
  setPassword(generatePassword())
  showPassword.value = true
  shownByDice = true
}

function setMode(next: Mode): void {
  if (!busy.value) mode.value = next
}

function onModeKeydown(e: KeyboardEvent): void {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
  e.preventDefault()
  const step = e.key === 'ArrowRight' ? 1 : MODES.length - 1
  setMode(MODES[(MODES.indexOf(mode.value) + step) % MODES.length])
  void nextTick(() => tabsRef.value?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus())
}

function switchToDecrypt(): void {
  if (busy.value) return
  panes.decrypt.input = panes.encrypt.input
  resetResult('decrypt')
  panes.encrypt.input = ''
  resetResult('encrypt')
  mode.value = 'decrypt'
  passwordRef.value?.focus()
}

async function run(): Promise<void> {
  if (busy.value || mode.value === 'random' || mode.value === 'site') return
  const m = mode.value
  const target = panes[m]
  const fromButton = actionsRef.value?.contains(document.activeElement) ?? false
  resetResult(m)
  progress.value = 0
  busy.value = true
  const onProgress = (fraction: number): void => {
    progress.value = fraction
  }
  try {
    if (m === 'encrypt') {
      const output = await encryptText(target.input, password.value, onProgress)
      if (!unmounted) target.output = output
    } else {
      const { text, format } = await decryptText(target.input, password.value, onProgress)
      if (!unmounted) {
        target.output = text
        target.format = format
      }
    }
  } catch (e) {
    target.error = e instanceof TextCryptoError ? e.code : 'unknown'
  } finally {
    busy.value = false
  }
  if (unmounted) return
  await nextTick()
  if (target.error === 'emptyPassword' || target.error === 'auth') {
    passwordRef.value?.focus()
    // Bôi đen mật khẩu sai: gõ lại là thay hẳn, không nối vào đuôi chữ đang ẩn.
    if (target.error === 'auth') passwordRef.value?.select()
  }
  else if (target.error) inputRef.value?.focus()
  // Nút chính bị khóa lúc chạy nên mất focus — trả lại cho người dùng bàn phím.
  else if (fromButton) actionsRef.value?.querySelector('button')?.focus()
}

/**
 * Ô mật khẩu: Enter là chạy. Ô văn bản: Enter xuống dòng, Ctrl / ⌘ + Enter mới chạy. Nút giữ Enter / Space của nó; bỏ qua
 * Enter chốt chữ của bộ gõ và Enter bị giữ (chạy xong lại chạy tiếp). Chế độ `random` / `site` tự xử lý phím.
 */
function onKeydown(e: KeyboardEvent): void {
  if (mode.value === 'random' || mode.value === 'site') return
  if (e.key !== 'Enter' || e.isComposing) return
  const withCtrl = e.ctrlKey || e.metaKey
  if (e.target !== passwordRef.value && !(withCtrl && e.target instanceof HTMLTextAreaElement)) return
  e.preventDefault()
  if (!e.repeat) void run()
}

function clearAll(): void {
  if (busy.value) return
  clearTimeout(copiedTimer)
  copied.value = null
  pane.value.input = ''
  resetResult(paneMode.value)
  password.value = ''
  hidePassword()
  inputRef.value?.focus()
}

async function copy(what: 'output' | 'password'): Promise<void> {
  const target = pane.value
  const text = what === 'output' ? target.output : password.value
  if (!text) return
  // Chuỗi ĐÃ mã hóa không phải bí mật → không hẹn xóa clipboard; mật khẩu và văn bản đã giải mã thì có (SEC-23).
  const isSecret = what === 'password' || mode.value === 'decrypt'
  const ok = await (isSecret ? copySecretToClipboard(text) : copyTextToClipboard(text))
  if (unmounted) return
  clearTimeout(copiedTimer)
  if (!ok) {
    copied.value = null
    target.error = what === 'password' ? 'copyPassword' : 'copy'
    return
  }
  markCopied(target, what, isSecret)
}

function markCopied(target: Pane, what: 'output' | 'password', isSecret: boolean): void {
  clearTimeout(copiedTimer)
  if (target.error === 'copy' || target.error === 'copyPassword') target.error = null
  copied.value = what
  copiedTimer = setTimeout(() => {
    copied.value = null
  }, isSecret ? SECRET_COPIED_MS : COPIED_MS)
}

/** Ctrl+C / Ctrl+X / menu chuột phải: mật khẩu và văn bản đã giải mã là bí mật; chuỗi đã mã hóa thì không. */
function onManualCopy(what: 'output' | 'password', e: ClipboardEvent): void {
  if (what === 'output' && mode.value !== 'decrypt') {
    void requestClipboardClearCancel() // như nút Sao chép: chuỗi đã mã hóa không phải bí mật
    return
  }
  if (guardSecretCopy(e)) markCopied(pane.value, what, true)
}

onBeforeUnmount(() => {
  unmounted = true
  clearTimeout(copiedTimer)
  Object.assign(panes.encrypt, emptyPane())
  Object.assign(panes.decrypt, emptyPane())
  password.value = ''
})
</script>

<template>
  <section class="aes" :aria-label="t('crypto.title')" @keydown="onKeydown">
    <header class="aes__head">
      <h2 class="aes__title ds-label">{{ t('crypto.title') }}</h2>
      <div
        ref="tabsRef"
        class="aes__modes"
        role="tablist"
        :aria-label="t('crypto.title')"
        @keydown="onModeKeydown"
      >
        <button
          v-for="m in MODES"
          :id="`aes-tab-${m}`"
          :key="m"
          type="button"
          role="tab"
          class="aes__mode"
          :class="{ 'aes__mode--on': mode === m }"
          :aria-selected="mode === m"
          aria-controls="aes-panel"
          :tabindex="mode === m ? 0 : -1"
          :disabled="busy"
          @click="setMode(m)"
        >
          {{ t(`crypto.mode.${m}`) }}
        </button>
      </div>
    </header>

    <div id="aes-panel" class="aes__panel" role="tabpanel" :aria-labelledby="`aes-tab-${mode}`">
      <!-- v-if: rời chế độ là mật khẩu vừa tạo / mật khẩu gốc biến khỏi trang. -->
      <RandomPasswordPanel v-if="mode === 'random'" />
      <SitePasswordPanel v-else-if="mode === 'site'" />
      <template v-else>
        <div class="aes__panes">
          <div class="aes__pane">
            <div class="aes__pane-head">
              <label class="ds-label" for="aes-input">{{ inputLabel }}</label>
            </div>
            <textarea
              id="aes-input"
              ref="inputRef"
              class="aes__text"
              :class="{ 'aes__text--mono': mode === 'decrypt' }"
              spellcheck="false"
              autocomplete="off"
              autocapitalize="off"
              :maxlength="TEXT_CRYPTO_MAX_PAYLOAD_CHARS"
              :value="pane.input"
              :readonly="busy"
              :aria-invalid="
                pane.error === 'format' ||
                pane.error === 'multiple' ||
                pane.error === 'tooLong' ||
                pane.error === 'emptyText'
              "
              @input="onInput"
            />
            <div class="aes__pane-foot">
              <p v-if="errorText" class="aes__error" role="alert">{{ errorText }}</p>
              <p v-else-if="looksEncrypted" class="aes__hint">
                {{ t('crypto.looksEncrypted') }}
                <button type="button" class="ds-text-action aes__switch" :disabled="busy" @click="switchToDecrypt">
                  {{ t('crypto.switchToDecrypt') }}
                </button>
              </p>
              <span class="aes__count">{{ t('crypto.charCount', { n: pane.input.length }) }}</span>
            </div>
          </div>

          <div class="aes__pane">
            <div class="aes__pane-head">
              <label class="ds-label" for="aes-output">{{ outputLabel }}</label>
              <p class="aes__clears" role="status">
                <template v-if="mode === 'decrypt' && copied === 'output'">{{ t('crypto.clipboardClears') }}</template>
              </p>
              <button
                type="button"
                class="ds-text-action"
                :disabled="!pane.output"
                @click="copy('output')"
              >
                <AppIcon :name="copied === 'output' ? 'check' : 'copy'" :size="14" />
                {{ copied === 'output' ? t('crypto.copied') : t('crypto.copy') }}
              </button>
            </div>
            <textarea
              id="aes-output"
              class="aes__text aes__text--output"
              :class="{ 'aes__text--mono': mode === 'encrypt' }"
              spellcheck="false"
              autocomplete="off"
              readonly
              :value="pane.output"
              @copy="onManualCopy('output', $event)"
            />
            <div class="aes__pane-foot">
              <p v-if="pane.format" class="aes__hint">{{ t(`crypto.format.${pane.format}`) }}</p>
            </div>
          </div>
        </div>

        <div class="aes__password-row">
          <label class="ds-label" for="aes-password">{{ t('crypto.password') }}</label>
          <div class="aes__password">
            <input
              id="aes-password"
              ref="passwordRef"
              class="aes__password-input"
              :type="showPassword ? 'text' : 'password'"
              spellcheck="false"
              autocomplete="off"
              autocapitalize="off"
              aria-describedby="aes-password-issue"
              :value="password"
              :readonly="busy"
              @input="onPasswordInput"
              @compositionend="onPasswordInput"
              @copy="onManualCopy('password', $event)"
              @cut="onManualCopy('password', $event)"
            />
            <button
              type="button"
              class="ds-icon-action"
              :aria-label="showPassword ? t('crypto.password.hide') : t('crypto.password.show')"
              :title="showPassword ? t('crypto.password.hide') : t('crypto.password.show')"
              @click="togglePassword"
            >
              <AppIcon :name="showPassword ? 'eye-off' : 'eye'" />
            </button>
            <button
              v-if="mode === 'encrypt'"
              type="button"
              class="ds-icon-action"
              :aria-label="t('crypto.password.generate')"
              :title="t('crypto.password.generate')"
              :disabled="busy"
              @click="onGenerate"
            >
              <AppIcon name="dice" />
            </button>
            <button
              type="button"
              class="ds-icon-action"
              :aria-label="copied === 'password' ? t('crypto.copied') : t('crypto.password.copy')"
              :title="copied === 'password' ? t('crypto.copied') : t('crypto.password.copy')"
              :disabled="!password"
              @click="copy('password')"
            >
              <AppIcon :name="copied === 'password' ? 'check' : 'copy'" />
            </button>
          </div>
          <p id="aes-password-issue" class="aes__weak" role="status">
            <template v-if="copied === 'password'">{{ t('crypto.clipboardClears') }}</template>
            <template v-else-if="passwordIssue">
              <AppIcon name="alert" :size="14" />
              <span>{{ t(`crypto.weak.${passwordIssue}`) }}</span>
            </template>
          </p>
        </div>

        <div ref="actionsRef" class="aes__actions">
          <RetroButton primary :disabled="busy" title="Ctrl / ⌘ + Enter" @click="run">
            {{ t(`crypto.run.${mode}`) }}
          </RetroButton>
          <RetroButton :disabled="busy" @click="clearAll">{{ t('crypto.clear') }}</RetroButton>
          <div
            v-if="busy"
            class="aes__progress"
            role="progressbar"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-valuenow="progressPercent"
            :aria-label="t('crypto.progress')"
          >
            <div class="aes__progress-fill" :style="{ width: `${progressPercent}%` }" />
          </div>
        </div>
      </template>
    </div>

    <p v-if="mode === 'encrypt' || mode === 'decrypt'" class="aes__note">{{ t('crypto.note') }}</p>
  </section>
</template>

<style scoped>
.aes {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  height: 100%;
  padding: 12px 16px;
  /* Hộp thấp (banner ngoại tuyến, cửa sổ nhỏ): cuộn dọc, không bao giờ cuộn ngang. */
  overflow: hidden auto;
  background: var(--bg-primary);
}

.aes__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex: 0 0 auto;
}

.aes__title {
  margin: 0;
}

/* Segmented control — cùng kiểu "Lặp lại" của hộp thoại sự kiện (U13). */
.aes__modes {
  display: grid;
  /* Rộng theo chữ: bốn nhãn dài ngắn khác nhau vẫn vừa một hàng ở cả hai ngôn ngữ. */
  grid-template-columns: repeat(4, minmax(84px, auto));
  gap: 2px;
  padding: 3px;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--text-primary) 6%, transparent);
}

.aes__mode {
  padding: 6px 14px;
  border: none;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background 0.12s linear,
    color 0.12s linear;
}

.aes__mode:hover:not(:disabled):not(.aes__mode--on) {
  color: var(--text-primary);
}

.aes__mode--on {
  background: var(--bg-panel);
  color: var(--accent);
  box-shadow: 0 1px 4px var(--panel-ring);
}

/* Xanh nhấn gốc trên nền này chỉ ~2,8 : 1 → pha sáng cho đủ 4,5 : 1 (P20). */
html[data-theme='dark'] .aes__mode--on {
  background: color-mix(in srgb, var(--text-primary) 14%, var(--bg-panel));
  color: color-mix(in srgb, var(--accent) 50%, var(--text-primary));
}

.aes__mode:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 1px;
}

.aes__mode:disabled {
  cursor: not-allowed;
}

.aes__panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1 0 auto;
  min-width: 0;
}

.aes__panes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: auto minmax(0, 1fr) auto;
  column-gap: 12px;
  flex: 1 1 auto;
  min-height: 200px;
}

/* Subgrid: hai ô luôn cao bằng nhau, kể cả khi dòng lỗi dưới một bên xuống 2 hàng. */
.aes__pane {
  display: grid;
  grid-row: span 3;
  grid-template-rows: subgrid;
  min-width: 0;
}

.aes__pane-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 30px;
  padding-left: 4px;
}

.aes__clears {
  flex: 1 1 0;
  min-width: 0;
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.2;
  text-align: right;
  text-wrap: balance;
}

.aes__text {
  width: 100%;
  height: 100%;
  min-height: 0;
  margin: 0;
  padding: 10px 12px;
  resize: none;
  border: 1px solid var(--input-border);
  border-radius: var(--radius-md);
  background: var(--bg-secondary);
  color: var(--text-primary);
  caret-color: var(--accent);
  font: inherit;
  font-size: var(--font-size-base);
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.aes__text--output {
  background: var(--bg-panel);
}

.aes__text--mono {
  font-family: var(--font-mono);
  font-size: 12px;
  /* Chuỗi `bbqaes:1:…` có dấu `-`: ngắt dòng ở đó trông như bị chèn dấu. */
  word-break: break-all;
}

.aes__text:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: -1px;
}

.aes__pane-foot {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-height: 24px;
  padding: 5px 4px 0;
  font-size: 12px;
  line-height: 1.4;
}

.aes__error,
.aes__hint {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
}

.aes__error {
  color: var(--danger);
}

.aes__hint {
  color: var(--text-secondary);
}

.aes__switch {
  padding: 0 4px;
}

.aes__count {
  flex: 0 0 auto;
  margin-left: auto;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.aes__password-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 0 0 auto;
  padding-left: 4px;
}

.aes__password-row > .ds-label {
  flex: 0 0 auto;
}

.aes__password {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 0 1 340px;
  min-width: 0;
  padding: 2px 6px 2px 0;
  border: 1px solid var(--input-border);
  border-radius: var(--radius-pill);
  background: var(--bg-secondary);
}

.aes__password:has(.aes__password-input:focus-visible) {
  outline: 2px solid var(--focus-ring);
  outline-offset: -1px;
}

.aes__password-input {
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

/* Cảnh báo nằm cạnh ô mật khẩu: hiện / mất không làm nhảy khung lúc đang gõ. */
.aes__weak {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 0;
  min-width: 0;
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.35;
}

.aes__weak .app-icon {
  color: var(--calendar-banner-today-icon);
}

.aes__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.aes__progress {
  flex: 1 1 auto;
  height: 6px;
  margin-left: 8px;
  overflow: hidden;
  border-radius: var(--radius-pill);
  background: color-mix(in srgb, var(--text-primary) 10%, transparent);
}

.aes__progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width 0.08s linear;
}

.aes__note {
  flex: 0 0 auto;
  margin: 0;
  padding: 8px 4px 0;
  border-top: 1px solid var(--border);
  color: var(--text-muted);
  font-size: var(--font-size-sm);
  line-height: 1.45;
}

@media (prefers-reduced-motion: reduce) {
  .aes__mode,
  .aes__progress-fill {
    transition: none;
  }
}
</style>
