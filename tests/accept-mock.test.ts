import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { startAcceptMock } from '../scripts/lib/accept-mock.mjs'

async function post(url: string, body: unknown): Promise<Response> {
  return fetch(`${url}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('mock LLM 按序号回放回复：流式与非流式、超界停放在末条、日志带 evidence', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'po-mock-'))
  const repliesPath = path.join(dir, 'replies.json')
  const logFile = path.join(dir, 'requests.jsonl')
  await writeFile(
    repliesPath,
    JSON.stringify({
      replies: [
        { text: '第一版', reasoning: '先想一下', usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } },
        { text: '第二版', usage: { prompt_tokens: 20, completion_tokens: 3, total_tokens: 23 } },
      ],
    }),
  )
  const mock = await startAcceptMock({ repliesPath, logFile })
  try {
    assert.equal(mock.replies, 2)
    const evidence = { input: '原始需求', feedback: '更简洁' }
    const streamed = await post(mock.url, {
      model: 'mock-chat',
      stream: true,
      messages: [{ role: 'user', content: `<evidence>\n${JSON.stringify(evidence)}\n</evidence>\n请优化。` }],
    })
    assert.equal(streamed.status, 200)
    assert.match(streamed.headers.get('content-type') ?? '', /text\/event-stream/)
    const sse = await streamed.text()
    assert.ok(sse.includes('"reasoning_content":"先想一下"'))
    assert.ok(sse.includes('"content":"第一版"'))
    assert.ok(sse.includes('"finish_reason":"stop"'))
    assert.ok(sse.includes('"total_tokens":12'))
    assert.ok(sse.trimEnd().endsWith('data: [DONE]'))

    const plain = await post(mock.url, {
      model: 'mock-chat',
      stream: false,
      messages: [{ role: 'user', content: '再来' }],
    })
    const body = (await plain.json()) as { choices: { message: { content: string } }[] }
    assert.equal(body.choices[0]?.message.content, '第二版')

    const beyond = await post(mock.url, {
      model: 'mock-chat',
      stream: false,
      messages: [{ role: 'user', content: '第三条' }],
    })
    const beyondBody = (await beyond.json()) as { choices: { message: { content: string } }[] }
    assert.equal(beyondBody.choices[0]?.message.content, '第二版')

    const lines = (await readFile(logFile, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { index: number; stream: boolean; evidence?: unknown; userText: string })
    assert.equal(lines.length, 3)
    assert.deepEqual(lines[0]?.evidence, evidence)
    assert.equal(lines[0]?.index, 0)
    assert.equal(lines[0]?.stream, true)
    assert.equal(lines[1]?.evidence, undefined)
    assert.equal(lines[2]?.index, 2)
  } finally {
    await mock.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('mock LLM 只接受 /v1/chat/completions 的 JSON POST', async () => {
  const mock = await startAcceptMock({ port: 0 })
  try {
    const missing = await fetch(`${mock.url}/models`)
    assert.equal(missing.status, 404)
    const bad = await fetch(`${mock.url}/chat/completions`, { method: 'POST', body: '{' })
    assert.equal(bad.status, 400)
  } finally {
    await mock.close()
  }
})
