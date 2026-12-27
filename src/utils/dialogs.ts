/** Có hộp thoại đang mở (mọi hộp của app đều khai `aria-modal`) → phím tắt của trang bên dưới không được chạy. */
export function isDialogOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null
}

/** B7: Tab / Shift+Tab đi vòng trong hộp thoại, không ra trang bên dưới. */
export function keepTabInside(e: KeyboardEvent, panel: HTMLElement | null): void {
  if (e.key !== 'Tab' || !panel) return
  const items = [...panel.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex="0"]')]
    .filter((el) => !el.matches(':disabled') && el.offsetParent !== null)
  const edge = e.shiftKey ? items[0] : items[items.length - 1]
  const at = document.activeElement
  if (at !== edge && at !== panel) return
  if (at === panel && !e.shiftKey) return
  e.preventDefault()
  ;(e.shiftKey ? items[items.length - 1] : items[0])?.focus()
}
