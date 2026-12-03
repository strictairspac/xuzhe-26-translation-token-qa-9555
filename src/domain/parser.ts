type Kind = 'plural' | 'selectordinal' | 'select'
type Format = 'plain' | 'number' | 'date' | 'time' | 'string' | 'int' | 'float' | 'pound' | Kind
export type Argument = { name: string; kind: Format; choices?: Map<string, Argument[]>; offset?: number }
type Parsed = { args: Argument[]; error?: string }

class MessageReader {
  index = 0

  constructor(private readonly input: string) {}

  private char() { return this.input[this.index] }

  private error(reason: string): never {
    throw new Error(`第 ${this.index + 1} 字符 · ${reason}`)
  }

  private token(pattern: RegExp, failure: string) {
    this.space()
    const value = this.input.slice(this.index).match(pattern)?.[0]
    if (!value) this.error(failure)
    this.index += value.length
    this.space()
    return value
  }

  private space() {
    while (this.char() && /\s/.test(this.char())) this.index++
  }

  private expect(value: string) {
    if (this.char() !== value) this.error(`应为 ${value}`)
    this.index++
  }

  private quote(plural: string | undefined) {
    this.index++
    if (this.char() === "'") {
      this.index++
      return
    }
    if (!['{', '}', ...(plural ? ['#'] : [])].includes(this.char())) return
    // ICU treats an apostrophe beside syntax as a literal-text delimiter.
    while (this.index < this.input.length) {
      if (this.char() !== "'") {
        this.index++
      } else {
        this.index++
        if (this.char() !== "'") return
        this.index++
      }
    }
  }

  message(depth = 0, plural?: string): Argument[] {
    if (depth > 12) this.error('选择层级超过 12 层')
    const values: Argument[] = []
    while (this.index < this.input.length) {
      const char = this.char()
      if (char === "'") this.quote(plural)
      else if (char === '{') values.push(this.argument(depth))
      else if (char === '#' && plural) {
        values.push({ name: plural, kind: 'pound' })
        this.index++
      } else if (char === '}' && depth) return values
      else if (char === '}') this.error('多余的收括号')
      else this.index++
    }
    return values
  }

  private argument(depth: number): Argument {
    this.expect('{')
    const name = this.token(/^(?:[\p{L}_][\p{L}\p{N}_.-]*|0|[1-9]\d*)/u, '缺少参数名')
    if (this.char() === '}') {
      this.index++
      return { name, kind: 'plain' }
    }
    this.expect(',')
    const kind = this.token(/^[a-z]+/, '缺少参数类型')
    if (kind === 'number' || kind === 'date' || kind === 'time') {
      if (this.char() === ',') {
        this.index++
        while (this.index < this.input.length && !['{', '}'].includes(this.char())) this.index++
      }
      this.expect('}')
      return { name, kind }
    }
    if (kind !== 'plural' && kind !== 'select' && kind !== 'selectordinal') this.error(`未支持的参数类型 ${kind}`)
    this.expect(',')
    this.space()
    let offset = 0
    if (kind !== 'select' && this.input.startsWith('offset:', this.index)) {
      this.index += 7
      offset = Number(this.token(/^\d+/, '缺少复数偏移量'))
      if (!Number.isSafeInteger(offset)) this.error('复数偏移量过大')
    }
    const choices = new Map<string, Argument[]>()
    while (this.char() !== '}') {
      const choice = this.token(kind === 'select' ? /^[\p{L}\p{N}_.-]+/u : /^(?:=-?\d+(?:\.\d+)?|zero|one|two|few|many|other)/, '缺少选择分支')
      if (choices.has(choice)) this.error(`分支 ${choice} 重复`)
      this.expect('{')
      const content = this.message(depth + 1, kind === 'select' ? undefined : name)
      this.expect('}')
      this.space()
      choices.set(choice, content)
    }
    if (!choices.has('other')) this.error('缺少兜底分支 other')
    this.expect('}')
    return { name, kind, choices, offset }
  }
}

function parsePrintf(text: string): Parsed {
  const args: Argument[] = []
  let hasPosition = false
  let hasImplicit = false
  for (let index = 0; index < text.length; index++) {
    if (text[index] !== '%') continue
    if (text[index + 1] === '%') { index++; continue }
    const match = /^%(?:([1-9]\d*)\$)?[-+0# ']*\d*(?:\.\d*)?([sdif])/.exec(text.slice(index))
    if (!match) return { args: [], error: `第 ${index + 1} 字符 · 不支持的 printf 词槽，字面百分号请写 %%` }
    if (match[1]) hasPosition = true
    else hasImplicit = true
    if (hasPosition && hasImplicit) return { args: [], error: `第 ${index + 1} 字符 · 请统一使用位置编号或顺序编号` }
    const kind = match[2] === 's' ? 'string' : match[2] === 'f' ? 'float' : 'int'
    args.push({ name: match[1] ?? String(args.length + 1), kind })
    index += match[0].length - 1
  }
  return { args }
}

export function parseMessage(text: string, syntax: string): Parsed {
  if (!text.trim()) return { args: [], error: '缺少词条文本' }
  if (text.length > 10000) return { args: [], error: '词条超过 10000 字符' }
  if (syntax === 'printf') return parsePrintf(text)
  if (syntax !== 'ICU MessageFormat') return { args: [], error: '未选择支持的语法' }
  try { return { args: new MessageReader(text).message() } }
  catch (failure) { return { args: [], error: failure instanceof Error ? failure.message : '词条语法解析失败' } }
}

function grouped(values: Argument[], direct: boolean) {
  const seen = new Map<string, Argument[]>()
  for (const value of values) {
    if (!direct && value.kind === 'pound') continue
    const key = value.kind === 'plain' ? value.name : value.kind === 'pound' ? '#' + value.name : `${value.name}(${value.kind})`
    const group = seen.get(key) ?? []
    group.push(value)
    seen.set(key, group)
  }
  return seen
}

export function checkArgs(source: Argument[], target: Argument[], preservePlural: boolean, path = '正文', direct = true): string[] {
  const a = grouped(source, direct)
  const b = grouped(target, direct)
  const issues: string[] = []
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const before = a.get(key) ?? []
    const after = b.get(key) ?? []
    if (before.length !== after.length) issues.push(`${path} · ${key} 源 ${before.length} 次，译 ${after.length} 次`)
    for (let index = 0; index < Math.min(before.length, after.length); index++) {
      const first = before[index]
      const second = after[index]
      if (!first.choices || !second.choices) continue
      if (first.offset !== second.offset) issues.push(`${path} · ${key} 的复数偏移量变化`)
      const collapsible = (choice: string) => !preservePlural && first.kind !== 'select' && choice !== 'other' && !choice.startsWith('=')
      for (const [choice, body] of first.choices) {
        const comparable = second.choices.get(choice) ?? (collapsible(choice) ? second.choices.get('other') : undefined)
        if (comparable) issues.push(...checkArgs(body, comparable, preservePlural, `${path}/${key}:${choice}`, second.choices.has(choice)))
        else issues.push(`${path} · ${key} 缺少分支 ${choice}`)
      }
      for (const [choice, body] of second.choices) {
        if (first.choices.has(choice)) continue
        const comparable = collapsible(choice) ? first.choices.get('other') : undefined
        if (comparable) issues.push(...checkArgs(comparable, body, preservePlural, `${path}/${key}:${choice}`, false))
        else issues.push(`${path} · ${key} 新增分支 ${choice}`)
      }
    }
  }
  return issues
}

export function countArgs(args: Argument[]): number {
  return args.reduce((sum, arg) => sum + 1 + [...(arg.choices?.values() ?? [])].reduce((children, group) => children + countArgs(group), 0), 0)
}
