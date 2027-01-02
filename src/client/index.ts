import {
  Component,
  createElement as h,
  useCallback,
  useSyncExternalStore,
  type ComponentType,
  type ErrorInfo,
  type FunctionComponent,
  type ReactNode,
} from 'react'
import { PANEL_ID } from '../shared/contract.ts'
import type { LocaleSnapshotLike, LocaleSource, RpcConnection } from './api.ts'
import { en, interpolate, NS, zh, type MessageKey, type MessageParams, type Translate } from './locales.ts'
import { ErrorCard } from './primitives/index.ts'
import { createQuickEntryButton } from './quick-entry/QuickEntryButton.ts'
import { createQuickEntryHost, type QuickEntryContext } from './quick-entry/host.ts'
import { styles } from './styles.ts'
import { Workbench } from './workbench/Workbench.ts'
import { PromptStudioController } from './workbench/controller.ts'

type Disposer = () => void

export type ClientContext = {
  effect(callback: () => Disposer | void, label?: string): void
  locale: {
    register(namespace: string, dictionaries: { en: typeof en; zh: typeof zh }): Disposer
    bind(namespace: string): Translate
    getLocale?(): LocaleSnapshotLike | undefined
    getSnapshot?(): LocaleSnapshotLike | undefined
    subscribe?(listener: () => void): Disposer
  }
  connection?: RpcConnection
  /** 会话控制器（ctx.sessions）：主会话保留信息与会话作用域。 */
  sessions?: QuickEntryContext['sessions']
  /** 会话输入服务（ctx.conversation）：读写会话草稿与弹出宿主通知。 */
  conversation?: QuickEntryContext['conversation']
  /** 布局服务（ctx.layout）：切换主区域面板。 */
  layout?: QuickEntryContext['layout']
  /** 工作区导航（ctx.uiWorkspace）：切回原会话并显示对话。 */
  uiWorkspace?: QuickEntryContext['uiWorkspace']
  slots: {
    inject(name: string, factory: () => Disposer): Disposer
    register<P>(options: Record<string, unknown>, component: ComponentType<P>): Disposer
  }
}

type SlotProps = { t?: Translate }
type IconProps = { size?: number; active?: boolean }

export const inject = ['slots', 'locale', 'connection', 'sessions', 'conversation', 'layout', 'uiWorkspace']

const STYLE_ID = 'prompt-studio-shell-style'

function injectStyles(): Disposer {
  if (typeof document === 'undefined') return () => {}
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  const fresh = style === null
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.append(style)
  }
  if (style.textContent !== styles) style.textContent = styles
  const installed = style
  return () => {
    if (fresh) installed.remove()
  }
}

function fallbackTranslate(key: MessageKey, params?: MessageParams): string {
  return interpolate(en[key] ?? key, params)
}

function readLanguage(source: LocaleSource | undefined, fallback: 'zh' | 'en' = 'zh'): 'zh' | 'en' {
  const snapshot = source?.getSnapshot?.() ?? source?.getLocale?.()
  const active = snapshot?.active
  if (typeof active !== 'string') return fallback
  if (active.startsWith('en')) return 'en'
  if (active.startsWith('zh')) return 'zh'
  return fallback
}

function useLanguage(source: LocaleSource | undefined, fallback: 'zh' | 'en'): 'zh' | 'en' {
  const subscribe = useCallback(
    (listener: () => void): (() => void) => source?.subscribe?.(listener) ?? (() => {}),
    [source],
  )
  const getSnapshot = useCallback((): 'zh' | 'en' => readLanguage(source, fallback), [source, fallback])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

type BoundaryProps = { t: Translate; children?: ReactNode }
type BoundaryState = { failed: boolean }

/** 把渲染失败留在工作台内部；重试只复位边界状态，不刷新整个宿主页面。 */
export class StudioErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }

  static getDerivedStateFromError(_error: unknown): BoundaryState {
    return { failed: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // 兜底界面已是可见报告，宿主控制台不再额外输出边界噪音。
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return h(
      'main',
      { className: 'po-root' },
      h(
        'div',
        { className: 'po-pageinner' },
        h(ErrorCard, {
          title: this.props.t('errorTitle'),
          retryLabel: this.props.t('retry'),
          onRetry: () => this.setState({ failed: false }),
        }),
      ),
    )
  }
}

export type PromptStudioPageProps = {
  t?: Translate
  localeSource?: LocaleSource
  connection?: RpcConnection
  initialLanguage?: 'zh' | 'en'
  /** 插件级长驻控制器；直接渲染页面不传时由 Workbench 自建随挂载期存活的实例。 */
  controller?: PromptStudioController
}

export const PromptStudioPage: FunctionComponent<PromptStudioPageProps> = (props) => {
  const t = props.t ?? fallbackTranslate
  const language = useLanguage(props.localeSource, props.initialLanguage ?? 'zh')
  return h(
    StudioErrorBoundary,
    { t },
    h(Workbench, { t, language, connection: props.connection, controller: props.controller }),
  )
}

export function PromptStudioIcon({ size = 20 }: IconProps): ReactNode {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true, focusable: false },
    h('rect', {
      x: 4.5,
      y: 4.5,
      width: 27,
      height: 27,
      rx: 8.5,
      stroke: 'currentColor',
      strokeWidth: 2.1,
      opacity: 0.38,
    }),
    h('path', {
      d: 'M17.5 8.5c.9 6 3.2 8.3 9.2 9.2-6 .9-8.3 3.2-9.2 9.2-.9-6-3.2-8.3-9.2-9.2 6-.9 8.3-3.2 9.2-9.2Z',
      fill: 'currentColor',
    }),
    h('path', {
      d: 'M25.2 23.8v3.4M23.5 25.5h3.4',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      opacity: 0.75,
    }),
  )
}

/** 读取宿主拥有的样式文本，供对比度检查使用，避免重复维护。 */
export function shellStyles(): string {
  return styles
}

function createStudioPage(bindings: {
  boundT: Translate
  localeSource?: LocaleSource
  connection?: RpcConnection
  initialLanguage?: 'zh' | 'en'
  controller?: PromptStudioController
}): ComponentType<SlotProps> {
  return function BoundPromptStudioPage(props: SlotProps): ReactNode {
    return h(PromptStudioPage, {
      ...props,
      t: props.t ?? bindings.boundT,
      localeSource: bindings.localeSource,
      connection: bindings.connection,
      initialLanguage: bindings.initialLanguage,
      controller: bindings.controller,
    })
  }
}

/** 浏览器入口：注册实时双语字典、按 key 绑定的主视图及其侧栏入口。 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => injectStyles(), 'prompt-studio: styles')
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'prompt-studio: dictionaries')
  const t = ctx.locale.bind(NS)
  const host = createQuickEntryHost(ctx)
  const controller = new PromptStudioController({
    connection: ctx.connection,
    language: readLanguage(ctx.locale),
    translate: t,
    host,
  })
  ctx.effect(() => {
    controller.start()
    return () => controller.dispose()
  }, 'prompt-studio: controller')
  const bindings = {
    boundT: t,
    localeSource: ctx.locale,
    connection: ctx.connection,
    initialLanguage: readLanguage(ctx.locale),
    controller,
  }
  ctx.effect(
    () =>
      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, createStudioPage(bindings)),
      ),
    'prompt-studio: main view',
  )
  const QuickEntryButton = createQuickEntryButton(controller, host)
  ctx.effect(
    () =>
      ctx.slots.inject('conversation.input.left', () =>
        ctx.slots.register(
          { name: 'conversation.input.left', id: 'prompt-studio-quick-entry', order: 10, locale: NS },
          QuickEntryButton,
        ),
      ),
    'prompt-studio: quick entry',
  )
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          { name: 'sidebar.panellist', id: PANEL_ID, order: 20, locale: NS, label: () => t('panelTitle') },
          PromptStudioIcon,
        ),
      ),
    'prompt-studio: sidebar entry',
  )
}
