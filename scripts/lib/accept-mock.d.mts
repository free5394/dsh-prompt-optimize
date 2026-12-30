import type { Server } from 'node:http'

export declare function extractEvidence(userText: string): unknown

export declare function startAcceptMock(options?: {
  repliesPath?: string
  logFile?: string
  port?: number
  host?: string
}): Promise<{ server: Server; port: number; url: string; replies: number; close: () => Promise<void> }>
