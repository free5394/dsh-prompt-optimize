/** 真实宿主的传输探针：仅回显固定值，不含提示词业务或真实数据。 */
export const PROBE = Object.freeze({
  value: 'prompt-studio',
  rpcBase: '/po-probe-unary',
  rpcEndpoint: 'echo',
  routes: Object.freeze({
    rpc: '/po-probe-unary/echo',
    sse: '/api/po-probe-stream',
    raw: '/po-probe-raw-stream',
  }),
})

const probeValue = PROBE.value
const transports = new Set(['rpc', 'sse', 'raw'])

export function makeProbe(transport, report) {
  if (!transports.has(transport)) throw new TypeError(`未知传输探针：${String(transport)}`)
  return {
    name: 'prompt-optimize-transport-probe',
    inject: transport === 'raw' ? ['webServer'] : ['connection', 'webServer'],
    apply(ctx) {
      if (transport === 'rpc') {
        const unary = ctx.connection.rpc.handle(PROBE.rpcBase, async (endpoint, payload, _signal, peer) => {
          if (endpoint !== PROBE.rpcEndpoint || payload?.value !== probeValue || !peer) {
            return { ok: false, error: { code: 'probe/bad-request', message: 'Unexpected probe payload', details: {} } }
          }
          report?.({ registration: ['unary', 'echo'], transport: 'rpc.handle' })
          return { ok: true, value: { transport: 'rpc', endpoint } }
        })
        ctx.effect(() => unary, 'prompt-optimize-probe: rpc unary')
        return
      }
      if (transport === 'raw') {
        const route = ctx.webServer.register({
          kind: 'exact',
          path: PROBE.routes.raw,
          auth: 'required',
          handler(request, response, peer) {
            if (request.method !== 'POST') return void response.writeHead(405).end('method not allowed')
            let sameOrigin = false
            try {
              sameOrigin =
                Boolean(request.headers.origin) && new URL(request.headers.origin).host === request.headers.host
            } catch {
              sameOrigin = false
            }
            if (!sameOrigin) return void response.writeHead(403).end('foreign origin')
            if (!peer) return void response.writeHead(401).end('unauthenticated')
            if (!request.headers['content-type']?.startsWith('application/json'))
              return void response.writeHead(415).end('unsupported media type')
            let tooLarge = false
            const chunks = []
            request.on('data', (chunk) => {
              if (tooLarge) return
              if (chunks.reduce((total, item) => total + item.length, 0) + chunk.length > 65536) {
                tooLarge = true
                chunks.length = 0
                return
              }
              chunks.push(chunk)
            })
            request.on('end', () => {
              if (tooLarge) return void response.writeHead(413).end('payload too large')
              let body
              try {
                body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
              } catch {
                return void response.writeHead(400).end('invalid JSON')
              }
              if (body?.value !== probeValue) return void response.writeHead(400).end('invalid payload')
              report?.({ registration: ['stream', 'post'], transport: 'webServer.register' })
              response.writeHead(200, {
                'content-type': 'text/event-stream; charset=utf-8',
                'cache-control': 'no-store',
                'x-content-type-options': 'nosniff',
              })
              response.write(`id: 1\nevent: chunk\ndata: ${JSON.stringify({ text: probeValue })}\n\n`)
              response.end('event: done\ndata: [DONE]\n\n')
            })
            request.on('error', () => {
              if (!response.headersSent) response.writeHead(400)
              response.end()
            })
          },
        })
        ctx.effect(() => route, 'prompt-optimize-probe: raw Web SSE')
        return
      }
      if (transport !== 'sse') throw new TypeError(`未知传输探针：${String(transport)}`)
      const route = ctx.connection.fetch.register({
        path: PROBE.routes.sse,
        methods: ['POST'],
        requestBody: 'buffered',
        async fetch(request) {
          let body
          const text = await request.text()
          try {
            if (Buffer.byteLength(text, 'utf8') > 65536) return new Response('payload too large', { status: 413 })
            body = JSON.parse(text)
          } catch {
            return new Response('invalid JSON', { status: 400 })
          }
          if (body?.value !== probeValue) return new Response('invalid payload', { status: 400 })
          report?.({ registration: ['stream', 'post'], transport: 'connection.fetch.register' })
          const encoder = new TextEncoder()
          const bodyStream = new ReadableStream(
            {
              start(controller) {
                controller.enqueue(
                  encoder.encode(`id: 1\nevent: chunk\ndata: ${JSON.stringify({ text: probeValue })}\n\n`),
                )
              },
              pull(controller) {
                controller.enqueue(encoder.encode('event: done\ndata: [DONE]\n\n'))
                controller.close()
              },
            },
            { highWaterMark: 0 },
          )
          request.signal.addEventListener(
            'abort',
            () => {
              report?.({ aborted: true })
            },
            { once: true },
          )
          return new Response(bodyStream, {
            headers: {
              'content-type': 'text/event-stream; charset=utf-8',
              'cache-control': 'no-store',
              'x-content-type-options': 'nosniff',
            },
          })
        },
      })
      ctx.effect(() => route, 'prompt-optimize-probe: authenticated SSE')
    },
  }
}
