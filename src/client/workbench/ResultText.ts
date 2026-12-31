import {
  createElement as h,
  useLayoutEffect,
  useReducer,
  useRef,
  type ClipboardEvent,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
} from 'react'
import { effectiveContent, isEdited, type VersionNode } from '../../core/state/versions.ts'
import type { Translate } from '../locales.ts'

export type ResultTextProps = {
  t: Translate
  version: VersionNode
  onSaveEdit: (versionId: string, text: string) => void
}

/** 微调改动分片：编辑相对生成原文的公共前后缀与中间改动段，全部是纯文本数据。 */
export type EditSegments = {
  prefix: string
  changed: string
  suffix: string
}

/**
 * 取公共前后缀，把中间改动段切成纯数据分片（与原型 highlightEdits 的切分口径一致）。
 * 只返回文本，不生成任何 HTML 字符串；完全相同时返回 null。
 */
export function splitEdits(base: string, edited: string): EditSegments | null {
  let prefixLength = 0
  const maxPrefix = Math.min(base.length, edited.length)
  while (prefixLength < maxPrefix && base.charAt(prefixLength) === edited.charAt(prefixLength)) prefixLength += 1
  let suffixLength = 0
  const maxSuffix = Math.min(base.length - prefixLength, edited.length - prefixLength)
  while (
    suffixLength < maxSuffix &&
    base.charAt(base.length - 1 - suffixLength) === edited.charAt(edited.length - 1 - suffixLength)
  ) {
    suffixLength += 1
  }
  const changed = edited.slice(prefixLength, edited.length - suffixLength)
  if (changed.length === 0) return null
  return {
    prefix: edited.slice(0, prefixLength),
    changed,
    suffix: edited.slice(edited.length - suffixLength),
  }
}

/** 在光标处插入纯文本节点（用于拦截富文本粘贴）；不解析、不写入任何标记。 */
function insertPlainText(el: HTMLElement, text: string): void {
  const selection = typeof window === 'undefined' ? null : window.getSelection()
  const selected =
    selection && selection.rangeCount > 0 && el.contains(selection.getRangeAt(0).commonAncestorContainer)
      ? selection.getRangeAt(0)
      : null
  const range = selected ?? document.createRange()
  if (!selected) {
    range.selectNodeContents(el)
    range.collapse(false)
  }
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  range.setStartAfter(node)
  range.collapse(true)
  if (selection) {
    selection.removeAllRanges()
    selection.addRange(range)
  }
}

/**
 * 可内联微调的版本正文。React 不渲染该节点的任何子内容，正文与 .po-rtedit 高亮
 * 全部通过 DOM API 在失焦态构建；聚焦期间用户改动由浏览器维护，React 不触碰 DOM，
 * 因此不会出现 contentEditable 与 React 子节点对不齐导致的 removeChild 异常。
 * 全程不产生任何 HTML 字符串，粘贴只接受 text/plain。
 */
export function ResultText({ t, version, onSaveEdit }: ResultTextProps): ReactNode {
  const textRef = useRef<HTMLDivElement | null>(null)
  const focusedRef = useRef(false)
  const composingRef = useRef(false)
  const [tick, forceRender] = useReducer((value: number) => value + 1, 0)

  const content = effectiveContent(version)
  const edited = isEdited(version)
  const segments = edited ? splitEdits(version.generatedContent, content) : null

  // 失焦态由 React 逻辑驱动同步重建文本节点，避免首帧出现空白 div.po-resulttext；聚焦态跳过以免打断光标与输入法组合。
  useLayoutEffect(() => {
    const el = textRef.current
    if (!el || focusedRef.current) return
    if (segments) {
      el.replaceChildren(
        document.createTextNode(segments.prefix),
        Object.assign(document.createElement('span'), { className: 'po-rtedit', textContent: segments.changed }),
        document.createTextNode(segments.suffix),
      )
    } else {
      el.replaceChildren(document.createTextNode(content))
    }
  }, [content, edited, tick])

  // 每次输入即写入当前版本；空白文本不保存（失焦后回落到上一份有效内容）。
  const commit = (raw: string): void => {
    const text = raw.replace(/\r\n/g, '\n')
    if (text.trim().length === 0) return
    if (text === content) return
    onSaveEdit(version.id, text)
  }

  const handleFocus = (): void => {
    focusedRef.current = true
    composingRef.current = false
  }

  const handleInput = (event: FormEvent<HTMLDivElement>): void => {
    if (composingRef.current || (event.nativeEvent as InputEvent | undefined)?.isComposing) return
    commit(event.currentTarget.innerText ?? '')
  }

  const handleCompositionStart = (): void => {
    composingRef.current = true
  }

  const handleCompositionEnd = (event: { currentTarget: HTMLDivElement }): void => {
    composingRef.current = false
    commit(event.currentTarget.innerText ?? '')
  }

  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    composingRef.current = false
    commit(event.currentTarget.innerText ?? '')
    focusedRef.current = false
    // 即使文本没有变化，也重建一次，把上次聚焦期间的任意残留还原成声明式视图。
    forceRender()
  }

  // 富文本粘贴一律拦截：只取出 text/plain，在光标处插入纯文本节点后同步状态。
  const handlePaste = (event: ClipboardEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const text = (event.clipboardData?.getData('text/plain') ?? '').replace(/\r\n/g, '\n')
    if (text.length === 0) return
    const el = event.currentTarget
    insertPlainText(el, text)
    commit(el.innerText ?? '')
  }

  return h('div', {
    ref: textRef,
    className: 'po-resulttext',
    role: 'textbox',
    'aria-multiline': true,
    'aria-label': t('resultAria'),
    'aria-readonly': false,
    contentEditable: true,
    spellCheck: false,
    suppressContentEditableWarning: true,
    onFocus: handleFocus,
    onBlur: handleBlur,
    onInput: handleInput,
    onCompositionStart: handleCompositionStart,
    onCompositionEnd: handleCompositionEnd,
    onPaste: handlePaste,
  })
}
