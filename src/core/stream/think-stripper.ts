const OPEN_TAG = '<think>'
const CLOSE_TAG = '</think>'

function partialSuffixLength(text: string, tag: string): number {
  const max = Math.min(text.length, tag.length - 1)
  for (let length = max; length > 0; length -= 1) {
    if (text.endsWith(tag.slice(0, length))) return length
  }
  return 0
}

/** 把正文里混入的 `<think>…</think>` 与正文分离，兼容标签被分片切断的情况。 */
export class ThinkStripper {
  #inThink = false
  #pending = ''

  get inThink(): boolean {
    return this.#inThink
  }

  feed(chunk: string): { content: string; reasoning: string } {
    this.#pending += chunk
    let content = ''
    let reasoning = ''
    for (;;) {
      if (!this.#inThink) {
        const index = this.#pending.indexOf(OPEN_TAG)
        if (index !== -1) {
          content += this.#pending.slice(0, index)
          this.#pending = this.#pending.slice(index + OPEN_TAG.length)
          this.#inThink = true
          continue
        }
        const hold = partialSuffixLength(this.#pending, OPEN_TAG)
        content += this.#pending.slice(0, this.#pending.length - hold)
        this.#pending = this.#pending.slice(this.#pending.length - hold)
        break
      }
      const index = this.#pending.indexOf(CLOSE_TAG)
      if (index !== -1) {
        reasoning += this.#pending.slice(0, index)
        this.#pending = this.#pending.slice(index + CLOSE_TAG.length)
        this.#inThink = false
        continue
      }
      const hold = partialSuffixLength(this.#pending, CLOSE_TAG)
      reasoning += this.#pending.slice(0, this.#pending.length - hold)
      this.#pending = this.#pending.slice(this.#pending.length - hold)
      break
    }
    return { content, reasoning }
  }

  /** 流结束时冲刷残留：未闭合的 think 片段仍归入 reasoning，不混进正文。 */
  flush(): { content: string; reasoning: string } {
    const rest = this.#pending
    this.#pending = ''
    if (!rest) return { content: '', reasoning: '' }
    return this.#inThink ? { content: '', reasoning: rest } : { content: rest, reasoning: '' }
  }
}
