/**
 * T1: các hàng đang nằm trong RAM của một store là của ai. Tên chủ được đọc CÙNG LƯỢT với hàng nên luôn đúng, kể cả khi người khác đăng nhập ở cửa sổ khác.
 * `disk` = storeOwner(…). Chốt cuối: dù nơi nào đó quên chờ settleDataOwner, hàng của người này cũng không vào màn hình hay kho của người kia.
 */
export function trackRowsOwner() {
  let owner: string | null = null
  return {
    /** Kho trên máy (`disk` = tên chủ vừa đọc) không phải của người đang đăng nhập, hoặc không phải của người có hàng trong RAM? */
    foreign: (disk: unknown, signedInAs?: string | null): boolean =>
      typeof disk === 'string' && ((!!owner && disk !== owner) || (!!signedInAs && disk !== '' && disk !== signedInAs)),
    took: (disk: unknown): void => {
      if (typeof disk === 'string') owner = disk
    },
    name: (): string | null => owner,
    forget: (): void => {
      owner = null
    },
  }
}
