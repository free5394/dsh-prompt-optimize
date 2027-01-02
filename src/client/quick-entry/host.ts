import { PANEL_ID } from '../../shared/contract.ts'
import type { QuickEntryHost } from '../workbench/controller.ts'

/** 与宿主会话控制器对齐的最小结构类型（不引入宿主包依赖，由真实服务满足）。 */
export type SessionListSummaryLike = {
  id?: string
  retainedBy?: Readonly<Partial<Record<string, number>>>
}

export type SessionListStateLike = {
  ids?: readonly string[]
  byId?: Readonly<Record<string, SessionListSummaryLike | undefined>>
}

export type SessionSessionsLike = {
  list: { getSnapshot(): SessionListStateLike }
  scope(sessionId: string): unknown
}

export type SessionInputLike = {
  state: { getSnapshot(): { draft: string } }
  setDraft(text: string): void
  notify(level: 'info' | 'error', text: string): void
}

export type SessionConversationLike = {
  input: { for(scope: never): SessionInputLike }
}

export type LayoutLike = {
  selectPanel(panelId: string | null): void
}

export type UiWorkspaceLike = {
  openSession(sessionId: string): void
}

export type QuickEntryContext = {
  sessions?: SessionSessionsLike
  conversation?: SessionConversationLike
  layout?: LayoutLike
  uiWorkspace?: UiWorkspaceLike
}

function resolveInput(
  sessions: SessionSessionsLike | undefined,
  conversation: SessionConversationLike | undefined,
  sessionId: string,
): SessionInputLike | undefined {
  if (!sessions || !conversation) return undefined
  const scope = sessions.scope(sessionId)
  if (scope === undefined) return undefined
  try {
    const input = conversation.input.for(scope as never)
    return input ?? undefined
  } catch {
    return undefined
  }
}

/** 把真实宿主服务适配成控制器需要的快捷入口能力；缺失的服务安全降级。 */
export function createQuickEntryHost(ctx: QuickEntryContext): QuickEntryHost {
  const sessions = ctx.sessions
  const conversation = ctx.conversation
  const layout = ctx.layout
  const workspace = ctx.uiWorkspace
  return {
    showWorkbench() {
      layout?.selectPanel(PANEL_ID)
    },
    hasSession(sessionId) {
      return sessions?.scope(sessionId) !== undefined
    },
    currentMainSessionId() {
      const list = sessions?.list.getSnapshot()
      if (!list?.byId) return undefined
      const ids = list.ids ?? Object.keys(list.byId)
      return ids.find((id) => (list.byId?.[id]?.retainedBy?.mainView ?? 0) > 0)
    },
    readDraft(sessionId) {
      const input = resolveInput(sessions, conversation, sessionId)
      if (!input) return undefined
      try {
        return input.state.getSnapshot().draft
      } catch {
        return undefined
      }
    },
    fillDraft(sessionId, text, notice) {
      const input = resolveInput(sessions, conversation, sessionId)
      if (!input || typeof input.setDraft !== 'function') return false
      try {
        workspace?.openSession(sessionId)
        input.setDraft(text)
        input.notify('info', notice)
        return true
      } catch {
        return false
      }
    },
  }
}
