/** Có hộp thoại đang mở (mọi hộp của app đều khai `aria-modal`) → phím tắt của trang bên dưới không được chạy. */
export function isDialogOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null
}
