/**
 * QC1: phiên đăng nhập hết hạn / bị thu hồi giữa chừng (PostgREST PGRST301–303, 401 của GoTrue). Bản sửa vẫn là của người đó → giữ trên máy, đăng nhập
 * lại thì gửi. Phải nhập mã hai bước (CodeNeededError) cũng vậy.
 */
export function isSessionGoneError(error: unknown): boolean {
  const e = error as { code?: unknown; message?: unknown } | null
  return /^PGRST30[1-3]$/.test(String(e?.code ?? '')) || /jwt|not authenticated|2-step code needed/i.test(String(e?.message ?? ''))
}

/** Lỗi do mạng / timeout — dùng cho fallback lưu local & retry sync sau. */
export function isNetworkError(error: unknown): boolean {
  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : // postgrest-js trả lỗi mạng dạng object thường { message }, không phải Error.
          String((error as { message?: unknown } | null)?.message ?? error)
  const lower = raw.toLowerCase()
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('timed out') ||
    lower.includes('timeout')
  )
}
