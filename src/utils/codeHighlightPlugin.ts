import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { highlightTokens } from '@/utils/highlight'

const KEY = new PluginKey<DecorationSet>('bbqoneCodeHighlight')
const REPAINT_MS = 250

/**
 * U42: tô màu cú pháp NGAY trong khối code của trình soạn (trước đây vẽ lại cả khối ở bảng "CODE BLOCKS" bên dưới).
 * Chỉ là decoration: không đổi nội dung ghi chú, không vào lịch sử hoàn tác. Không có khối code có ngôn ngữ → không nạp Shiki.
 */
export function codeHighlightPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: KEY,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, set) => (tr.getMeta(KEY) as DecorationSet | undefined) ?? set.map(tr.mapping, tr.doc),
    },
    props: {
      decorations: (state) => KEY.getState(state),
    },
    view: (view) => {
      let timer: ReturnType<typeof setTimeout> | null = null
      const schedule = (): void => {
        if (timer !== null) clearTimeout(timer)
        timer = setTimeout(() => {
          timer = null
          paint(view).catch((e: unknown) => console.warn('[BBQOne] Code highlight failed:', e))
        }, REPAINT_MS)
      }
      const theme = new MutationObserver(schedule)
      theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
      schedule()
      return {
        update: (v, prev) => {
          if (v.state.doc !== prev.doc) schedule()
        },
        destroy: () => {
          theme.disconnect()
          if (timer !== null) clearTimeout(timer)
        },
      }
    },
  })
}

async function paint(view: EditorView): Promise<void> {
  const doc = view.state.doc
  const blocks: { start: number; code: string; lang: string }[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') return true
    const lang = node.attrs.language as string | null
    if (lang) blocks.push({ start: pos + 1, code: node.textContent, lang })
    return false
  })
  if (blocks.length === 0 && KEY.getState(view.state) === DecorationSet.empty) return
  const marks: Decoration[] = []
  for (const b of blocks) {
    for (const t of await highlightTokens(b.code, b.lang)) {
      marks.push(Decoration.inline(b.start + t.from, b.start + t.to, { style: `color: ${t.color}` }))
    }
  }
  // Đã gõ tiếp / đổi ghi chú trong lúc chờ → bỏ, lần vẽ sau đã được hẹn.
  if (view.isDestroyed || view.state.doc !== doc) return
  view.dispatch(view.state.tr.setMeta(KEY, DecorationSet.create(doc, marks)).setMeta('addToHistory', false))
}
