/**
 * U40: hàng đợi lưu cho NoteEditor (nội dung từng phần, tên từng ghi chú).
 * - Cùng một `id` chỉ có một lượt ghi tại một thời điểm; ghi xong mà đã có bản mới hơn thì ghi tiếp bản mới nhất.
 * - Bản chưa lưu xong (đang ghi, đang chờ, ghi lỗi) luôn đọc lại được bằng `unsaved` → mở lại ghi chú không thấy chữ cũ.
 */
export interface SaveQueue {
  save(id: string, value: string): Promise<void>
  unsaved(id: string): string | undefined
  hasUnsaved(): boolean
  unsavedIds(): string[]
  /** Thử ghi lại mọi bản còn treo (lượt trước lỗi). */
  retry(): Promise<void>
  /** Quên bản còn treo (thư mục vừa khóa: không giữ bản rõ trong bộ nhớ). */
  forget(match: (id: string) => boolean): void
}

export function createSaveQueue(options: {
  write: (id: string, value: string) => Promise<void>
  /** Gọi sau mỗi lượt ghi xong. */
  onSaved: (id: string) => void
  /** Trả false = bỏ bản này, đừng giữ để thử lại. */
  onError: (error: unknown) => boolean
}): SaveQueue {
  const waiting = new Map<string, string>()
  const running = new Map<string, Promise<void>>()

  async function run(id: string): Promise<void> {
    try {
      let value = waiting.get(id)
      while (value !== undefined) {
        try {
          await options.write(id, value)
        } catch (e) {
          if (!options.onError(e) && waiting.get(id) === value) waiting.delete(id)
          return
        }
        if (waiting.get(id) === value) waiting.delete(id)
        options.onSaved(id)
        value = waiting.get(id)
      }
    } finally {
      // Gỡ ngay trong lượt này (không đợi .finally ở ngoài): `save` gọi vào đúng khe đó sẽ tưởng còn đang ghi và bị bỏ quên.
      running.delete(id)
    }
  }

  function start(id: string): Promise<void> {
    const current = running.get(id)
    if (current) return current
    if (!waiting.has(id)) return Promise.resolve()
    const task = run(id)
    running.set(id, task)
    return task
  }

  return {
    save(id, value) {
      waiting.set(id, value)
      return start(id)
    },
    unsaved: (id) => waiting.get(id),
    hasUnsaved: () => waiting.size > 0,
    unsavedIds: () => [...waiting.keys()],
    async retry() {
      await Promise.all([...waiting.keys()].map(start))
    },
    forget(match) {
      for (const id of [...waiting.keys()]) if (match(id)) waiting.delete(id)
    },
  }
}
