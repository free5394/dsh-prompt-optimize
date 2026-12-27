import messages from './messages.json' with { type: 'json' }
import { LOCALE_NAMESPACE } from '../shared/contract.ts'

export const NS = LOCALE_NAMESPACE
export const en = messages.en
export const zh = messages.zh
export type MessageKey = keyof typeof en
export type Translate = (key: MessageKey) => string
