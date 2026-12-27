/** B11: bỏ dấu + chữ thường để so khi tìm ("pho bo" khớp "Phở bò"; đ = d). */
export function foldText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
}
