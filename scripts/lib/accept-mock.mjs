// 人工验收用 mock LLM：兼容 OpenAI Chat Completions 的流式与非流式响应，按请求序号依次回放 replies。
// 单独运行：node scripts/lib/accept-mock.mjs --port 0 --replies scripts/lib/accept-replies.json --log <jsonl> --port-file <json>
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const defaultReplies = join(dirname(fileURLToPath(import.meta.url)), 'accept-replies.json')
const defaultUsage = { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 }

function messageText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map((part) => (part?.type === 'text' && typeof part.text === 'string' ? part.text : '')).join('')
  }
  return ''
}

function lastUserText(messages) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') return messageText(messages[index].content)
  }
  return ''
}

// 插件在请求里附带 <evidence>…</evidence>；解析成对象记进日志，便于核对请求对应哪一版。
export function extractEvidence(userText) {
  const match = userText.match(/<evidence>\s*([\s\S]*?)\s*<\/evidence>/)
  if (!match) return undefined
  try {
    return JSON.parse(match[1])
  } catch {
    return undefined
  }
}

export async function startAcceptMock({ repliesPath = defaultReplies, logFile, port = 0, host = '127.0.0.1' } = {}) {
  const { replies } = JSON.parse(readFileSync(repliesPath, 'utf8'))
  if (!Array.isArray(replies) || replies.length === 0) throw new Error('mock replies 必须是非空数组')
  let index = 0
  const server = createServer((req, res) => {
    const sendJson = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(body))
    }
    if (req.method !== 'POST' || req.url?.split('?')[0] !== '/v1/chat/completions') {
      sendJson(404, { error: { message: 'not found' } })
      return
    }
    let body = ''
    req.setEncoding('utf8')
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      let payload
      try {
        payload = JSON.parse(body)
      } catch {
        sendJson(400, { error: { message: 'invalid json' } })
        return
      }
      const userText = lastUserText(payload.messages ?? [])
      const current = index
      index += 1
      // 回复用完后就停放在最后一条：旧人工验收就是按这个顺序回放，别改回取模。
      const reply = replies[Math.min(current, replies.length - 1)]
      const model = payload.model ?? 'mock-chat'
      const usage = reply.usage ?? defaultUsage
      if (logFile) {
        appendFileSync(
          logFile,
          `${JSON.stringify({
            index: current,
            at: new Date().toISOString(),
            model,
            stream: Boolean(payload.stream),
            userText,
            evidence: extractEvidence(userText),
          })}\n`,
          'utf8',
        )
      }
      const id = `chatcmpl-mock-${current}`
      const created = Math.floor(Date.now() / 1000)
      if (payload.stream) {
        res.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache',
          connection: 'keep-alive',
        })
        const chunk = (delta, finish = null, extra = {}) =>
          `data: ${JSON.stringify({
            id,
            object: 'chat.completion.chunk',
            created,
            model,
            choices: [{ index: 0, delta, finish_reason: finish }],
            ...extra,
          })}\n\n`
        res.write(chunk({ role: 'assistant' }))
        if (reply.reasoning) res.write(chunk({ reasoning_content: reply.reasoning }))
        res.write(chunk({ content: reply.text ?? '' }))
        res.write(chunk({}, 'stop', { usage }))
        res.end('data: [DONE]\n\n')
        return
      }
      sendJson(200, {
        id,
        object: 'chat.completion',
        created,
        model,
        choices: [
          {
            index: 0,
            message: {
              role: 'assistant',
              content: reply.text ?? '',
              ...(reply.reasoning ? { reasoning_content: reply.reasoning } : {}),
            },
            finish_reason: 'stop',
          },
        ],
        usage,
      })
    })
  })
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(port, host, resolveListen)
  })
  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : port
  return {
    server,
    port: actualPort,
    url: `http://${host}:${actualPort}/v1`,
    replies: replies.length,
    close: () => new Promise((resolveClose) => server.close(() => resolveClose())),
  }
}

function parseArgs(argv) {
  const options = { port: 0, host: '127.0.0.1', repliesPath: defaultReplies, logFile: undefined, portFile: undefined }
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index + 1]
    if (argv[index] === '--port') options.port = Number(value)
    else if (argv[index] === '--host') options.host = String(value)
    else if (argv[index] === '--replies') options.repliesPath = resolve(String(value))
    else if (argv[index] === '--log') options.logFile = resolve(String(value))
    else if (argv[index] === '--port-file') options.portFile = resolve(String(value))
    else continue
    index += 1
  }
  return options
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const options = parseArgs(process.argv.slice(2))
  const mock = await startAcceptMock(options)
  if (options.portFile) {
    writeFileSync(options.portFile, JSON.stringify({ port: mock.port, url: mock.url, replies: mock.replies }), 'utf8')
  }
  console.log(`[accept-mock] listening on http://${options.host}:${mock.port}/v1 (${mock.replies} replies)`)
  const shutdown = () => {
    void mock.close().then(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
