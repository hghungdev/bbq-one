/** X2: khi nào hiện màn chào lần đầu. Module thuần. */
export interface WelcomeState {
  seen: boolean
  signedIn: boolean
  folderCount: number
  noteCount: number
  eventCount: number
}

/** Chỉ người vừa cài, chưa đăng nhập, chưa có gì mới thấy màn chào. */
export function shouldShowWelcome(s: WelcomeState): boolean {
  return !s.seen && !s.signedIn && s.folderCount === 0 && s.noteCount === 0 && s.eventCount === 0
}
