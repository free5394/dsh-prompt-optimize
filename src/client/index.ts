import { Component, createElement as h, Fragment, type ComponentType, type ErrorInfo, type ReactNode } from 'react'
import { PANEL_ID } from '../shared/contract.ts'
import { en, NS, zh, type MessageKey, type Translate } from './locales.ts'

type Disposer = () => void

type ClientContext = {
  effect(callback: () => Disposer | void, label?: string): void
  locale: {
    register(namespace: string, dictionaries: { en: typeof en; zh: typeof zh }): Disposer
    bind(namespace: string): Translate
  }
  slots: {
    inject(name: string, factory: () => Disposer): Disposer
    register(options: Record<string, unknown>, component: ComponentType<never>): Disposer
  }
}

type SlotProps = { t?: Translate }
type IconProps = { size?: number; active?: boolean }

export const inject = ['slots', 'locale']

const STYLE_ID = 'prompt-studio-shell-style'

const styles = `
.po-root {
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  overflow: auto;
  padding: 32px clamp(20px, 5vw, 56px) 48px;
  color: var(--dsw-alias-label-primary);
  background:
    radial-gradient(ellipse 46% 42% at 14% 4%, color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent), transparent 72%),
    linear-gradient(180deg, var(--dsw-alias-bg-base) 0%, var(--dsw-alias-bg-layer-1) 100%);
  font-family: inherit;
}
.po-root *, .po-root *::before, .po-root *::after { box-sizing: border-box; }
.po-shell { width: min(100%, 1040px); margin: 0 auto; }
.po-masthead { display: flex; align-items: center; gap: 12px; margin-bottom: clamp(28px, 6vh, 64px); }
.po-brandmark {
  display: grid; place-items: center; width: 38px; height: 38px; border-radius: 12px;
  color: var(--dsw-alias-label-on-color); background: var(--dsw-alias-brand-primary);
}
.po-masthead-copy { display: flex; flex-direction: column; gap: 2px; }
.po-eyebrow { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 11px; font-weight: 650; letter-spacing: .12em; text-transform: uppercase; }
.po-wordmark { margin: 0; font-size: 14px; font-weight: 650; letter-spacing: .01em; }
.po-hero { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(240px, .85fr); align-items: center; gap: clamp(24px, 5vw, 64px); }
.po-hero h1 { margin: 0 0 18px; max-width: 15ch; font-size: clamp(30px, 4.2vw, 48px); line-height: 1.12; font-weight: 680; letter-spacing: -.035em; text-wrap: balance; }
.po-lede { margin: 0; max-width: 48ch; color: var(--dsw-alias-label-secondary); font-size: 15px; line-height: 1.75; }
.po-stage {
  position: relative; overflow: hidden; min-height: 232px; padding: 24px; border-radius: 24px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-card-fill);
  box-shadow: 0 24px 64px -40px var(--dsw-alias-border-l3);
}
.po-stage::after {
  content: ''; position: absolute; inset: auto -18% -44% auto; width: 220px; height: 220px; border-radius: 50%;
  background: var(--dsw-alias-brand-primary); opacity: .09; pointer-events: none;
}
.po-stage-top { display: flex; align-items: center; gap: 6px; margin-bottom: 22px; }
.po-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-border-l3); }
.po-dot:first-child { background: var(--dsw-alias-brand-primary); }
.po-sheet { position: relative; display: grid; gap: 10px; padding: 18px; border-radius: 16px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.po-line { height: 7px; border-radius: 99px; background: var(--dsw-alias-border-l1); }
.po-line.is-strong { width: 44%; background: var(--dsw-alias-label-tertiary); opacity: .6; }
.po-line.is-mid { width: 82%; }
.po-line.is-short { width: 58%; }
.po-spark-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 8px; }
.po-spark-chip { display: inline-flex; align-items: center; gap: 7px; padding: 7px 11px; border-radius: 99px; color: var(--dsw-alias-brand-text); background: var(--dsw-alias-bg-layer-2); font-size: 11px; font-weight: 650; }
.po-cursor { width: 2px; height: 15px; background: var(--dsw-alias-brand-primary); border-radius: 2px; animation: po-blink 1.8s ease-in-out infinite; }
.po-illustration { width: 132px; height: 92px; flex: none; }
.po-illustration .po-stroke { fill: none; stroke: var(--dsw-alias-brand-primary); stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.po-illustration .po-wash { fill: var(--dsw-alias-brand-primary); opacity: .1; }
.po-illustration .po-glint { fill: var(--dsw-alias-brand-primary); }
.po-illustration .po-soft { fill: var(--dsw-alias-bg-layer-2); stroke: var(--dsw-alias-border-l2); stroke-width: 1.5; }
.po-note {
  display: flex; align-items: flex-start; gap: 10px; margin-top: clamp(28px, 5vh, 48px); padding-top: 20px;
  border-top: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 1.6;
}
.po-note-dot { flex: none; width: 7px; height: 7px; margin-top: 5px; border-radius: 50%; background: var(--dsw-alias-state-success-primary); box-shadow: 0 0 0 4px var(--dsw-alias-state-success-tertiary); }
.po-error { display: grid; place-items: center; min-height: 100%; padding: 32px; text-align: center; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); }
.po-error-card { max-width: 420px; padding: 28px; border-radius: 20px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-card-fill); }
.po-error h2 { margin: 0 0 18px; font-size: 18px; line-height: 1.45; }
.po-error button { padding: 9px 16px; border: 0; border-radius: 10px; color: var(--dsw-alias-label-on-color); background: var(--dsw-alias-brand-primary); font: inherit; font-size: 13px; font-weight: 650; cursor: pointer; }
.po-error button:hover { background: var(--dsw-alias-button-primary-hover); }
.po-error button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 3px; }
@keyframes po-blink { 0%, 100% { opacity: 1; } 50% { opacity: .25; } }
@media (max-width: 680px) {
  .po-root { padding-top: 24px; }
  .po-masthead { margin-bottom: 32px; }
  .po-hero { grid-template-columns: 1fr; }
  .po-hero h1 { max-width: 12ch; }
  .po-stage { min-height: 200px; padding: 18px; }
}
@media (prefers-reduced-motion: reduce) {
  .po-cursor { animation: none; }
}
`

function injectStyles(): string {
  if (typeof document === 'undefined') return styles
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = STYLE_ID
    document.head.append(style)
  }
  if (style.textContent !== styles) style.textContent = styles
  return styles
}

function fallbackTranslate(key: MessageKey): string {
  return en[key]
}

function Mark({ size = 21 }: { size?: number }): ReactNode {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
    h('path', {
      d: 'M18 5.5c.9 6.4 3.6 9.1 10 10-6.4.9-9.1 3.6-10 10-.9-6.4-3.6-9.1-10-10 6.4-.9 9.1-3.6 10-10Z',
      fill: 'currentColor',
    }),
    h('path', {
      d: 'M9 6.5v4M7 8.5h4',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      opacity: 0.7,
    }),
  )
}

/** Decorative prompt sheet: every color resolves through a host alias token. */
function PromptSketch(): ReactNode {
  return h(
    'svg',
    { className: 'po-illustration', viewBox: '0 0 132 92', fill: 'none', 'aria-hidden': true },
    h('rect', { className: 'po-soft', x: 8, y: 12, width: 108, height: 68, rx: 14 }),
    h('rect', { className: 'po-wash', x: 19, y: 24, width: 38, height: 7, rx: 3.5 }),
    h('rect', { className: 'po-wash', x: 19, y: 38, width: 68, height: 5, rx: 2.5 }),
    h('rect', { className: 'po-wash', x: 19, y: 49, width: 52, height: 5, rx: 2.5 }),
    h('rect', { className: 'po-wash', x: 19, y: 60, width: 61, height: 5, rx: 2.5 }),
    h('path', {
      className: 'po-stroke',
      d: 'M99 17c.9 5.2 3.1 7.4 8.3 8.3-5.2.9-7.4 3.1-8.3 8.3-.9-5.2-3.1-7.4-8.3-8.3 5.2-.9 7.4-3.1 8.3-8.3Z',
    }),
    h('circle', { className: 'po-glint', cx: 107, cy: 66, r: 3 }),
    h('circle', { className: 'po-glint', cx: 115, cy: 55, r: 1.6, opacity: 0.55 }),
  )
}

type BoundaryProps = { t: Translate; children?: ReactNode }
type BoundaryState = { failed: boolean }

/** Keeps a rendering failure inside the workspace instead of taking down the host shell. */
export class StudioErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false }

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // The fallback is the visible report; the host console remains free of boundary noise.
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return h(
      'section',
      { className: 'po-error', role: 'alert' },
      h(
        'div',
        { className: 'po-error-card' },
        h('h2', null, this.props.t('errorTitle')),
        h('button', { type: 'button', onClick: () => window.location.reload() }, this.props.t('retry')),
      ),
    )
  }
}

function Workspace({ t }: { t: Translate }): ReactNode {
  return h(
    'main',
    { className: 'po-root' },
    h(
      'div',
      { className: 'po-shell' },
      h(
        'header',
        { className: 'po-masthead' },
        h('span', { className: 'po-brandmark' }, h(Mark)),
        h(
          'div',
          { className: 'po-masthead-copy' },
          h('p', { className: 'po-eyebrow' }, t('eyebrow')),
          h('p', { className: 'po-wordmark' }, t('workspaceTitle')),
        ),
      ),
      h(
        'section',
        { className: 'po-hero', 'aria-labelledby': 'po-title' },
        h('div', null, h('h1', { id: 'po-title' }, t('emptyTitle')), h('p', { className: 'po-lede' }, t('emptyBody'))),
        h(
          'div',
          { className: 'po-stage', 'aria-hidden': true },
          h(
            'div',
            { className: 'po-stage-top' },
            h('span', { className: 'po-dot' }),
            h('span', { className: 'po-dot' }),
            h('span', { className: 'po-dot' }),
          ),
          h(
            'div',
            { className: 'po-sheet' },
            h('div', { className: 'po-line is-strong' }),
            h('div', { className: 'po-line is-mid' }),
            h('div', { className: 'po-line is-short' }),
            h(
              'div',
              { className: 'po-spark-row' },
              h('span', { className: 'po-spark-chip' }, h(Mark, { size: 13 }), h('span', { className: 'po-cursor' })),
              h(PromptSketch),
            ),
          ),
        ),
      ),
      h(
        'footer',
        { className: 'po-note' },
        h('span', { className: 'po-note-dot', 'aria-hidden': true }),
        h('span', null, t('privacyNote')),
      ),
    ),
  )
}

export function PromptStudioPage({ t = fallbackTranslate }: SlotProps): ReactNode {
  return h(StudioErrorBoundary, { t }, h(Workspace, { t }))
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

/** Browser entry: registers live bilingual dictionaries, the keyed main view, and its sidebar row. */
/** Read the host-owned style text for contrast checks without duplicating it. */
export function shellStyles(): string {
  return styles
}

export function apply(ctx: ClientContext): void {
  injectStyles()
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'prompt-studio: dictionaries')
  const t = ctx.locale.bind(NS)
  ctx.effect(
    () =>
      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, PromptStudioPage as ComponentType<never>),
      ),
    'prompt-studio: main view',
  )
  ctx.effect(
    () =>
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          { name: 'sidebar.panellist', id: PANEL_ID, order: 20, locale: NS, label: () => t('panelTitle') },
          PromptStudioIcon as ComponentType<never>,
        ),
      ),
    'prompt-studio: sidebar entry',
  )
}

export { Fragment }
