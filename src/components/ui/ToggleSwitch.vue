<script setup lang="ts">
/** Công tắc bật / tắt dùng chung (cùng dáng công tắc của mục Sao lưu). `labelledby` = id của chữ đứng cạnh. */
defineProps<{ modelValue: boolean; labelledby: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
</script>

<template>
  <button
    type="button"
    class="toggle-switch"
    :class="{ 'toggle-switch--on': modelValue }"
    role="switch"
    :aria-checked="modelValue"
    :aria-labelledby="labelledby"
    @click="emit('update:modelValue', !modelValue)"
  >
    <span class="toggle-switch__knob" aria-hidden="true" />
  </button>
</template>

<style scoped>
.toggle-switch {
  position: relative;
  flex: 0 0 auto;
  width: 36px;
  height: 20px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: color-mix(in srgb, var(--text-primary) 22%, transparent);
  cursor: pointer;
  transition: background 0.15s ease;
}

.toggle-switch--on {
  background: var(--accent);
}

.toggle-switch:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.toggle-switch__knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
  transition: transform 0.15s ease;
}

.toggle-switch--on .toggle-switch__knob {
  transform: translateX(16px);
}

@media (prefers-reduced-motion: reduce) {
  .toggle-switch,
  .toggle-switch__knob {
    transition: none;
  }
}
</style>
