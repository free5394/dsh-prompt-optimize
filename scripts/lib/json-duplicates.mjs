/** 在合法 JSON 文本中找出同一对象内重复的键；JSON.parse 会静默保留后一个值。 */
export function findDuplicateKeys(source) {
  let index = 0
  let line = 1
  const duplicates = []

  const skipWhitespace = () => {
    while (index < source.length) {
      const char = source[index]
      if (char === '\n') {
        line += 1
        index += 1
      } else if (char === ' ' || char === '\t' || char === '\r') {
        index += 1
      } else {
        break
      }
    }
  }

  const readString = () => {
    const startLine = line
    const start = index
    index += 1
    while (index < source.length) {
      const char = source[index]
      if (char === '\\') {
        index += 2
        continue
      }
      if (char === '"') {
        index += 1
        break
      }
      if (char === '\n') line += 1
      index += 1
    }
    const raw = source.slice(start, index)
    let value
    try {
      value = JSON.parse(raw)
    } catch {
      value = raw.slice(1, -1)
    }
    return { value, line: startLine }
  }

  const parseValue = (prefix) => {
    skipWhitespace()
    const char = source[index]
    if (char === '{') return parseObject(prefix)
    if (char === '[') return parseArray(prefix)
    if (char === '"') {
      readString()
      return
    }
    while (index < source.length && !/[\s,\]}]/.test(source[index])) {
      if (source[index] === '\n') line += 1
      index += 1
    }
  }

  const parseObject = (prefix) => {
    index += 1
    skipWhitespace()
    const seen = new Map()
    if (source[index] === '}') {
      index += 1
      return
    }
    while (index < source.length) {
      skipWhitespace()
      if (source[index] !== '"') break
      const key = readString()
      const keyPath = prefix ? `${prefix}.${key.value}` : key.value
      if (seen.has(key.value)) {
        duplicates.push({ path: keyPath, line: key.line, firstLine: seen.get(key.value) })
      } else {
        seen.set(key.value, key.line)
      }
      skipWhitespace()
      if (source[index] === ':') index += 1
      parseValue(keyPath)
      skipWhitespace()
      if (source[index] === ',') {
        index += 1
        continue
      }
      if (source[index] === '}') index += 1
      break
    }
  }

  const parseArray = (prefix) => {
    index += 1
    skipWhitespace()
    if (source[index] === ']') {
      index += 1
      return
    }
    let item = 0
    while (index < source.length) {
      parseValue(`${prefix}[${item}]`)
      item += 1
      skipWhitespace()
      if (source[index] === ',') {
        index += 1
        continue
      }
      if (source[index] === ']') index += 1
      break
    }
  }

  parseValue('')
  return duplicates
}
