import type { Item, ReviewFingerprint, ReviewMode } from '../core/types'
import { parseMessage } from './parser'
import type { Argument } from './parser'

/**
 * 结构化词槽差异。
 *
 * 与 parser.checkArgs 的字符串结论同源，但每条差异带稳定的结构坐标：
 * 坐标只由源文/译文的参数名、类型和分支键决定，与占位符在文字中的先后顺序无关。
 * 因此译文调序后，同一差异仍能用 diffKey 唯一认回；只有嵌套同签名项过多或
 * 源文词槽结构本身变化时，豁免才会失效。
 */

export type DiffKind = 'count' | 'offset' | 'missing-branch' | 'extra-branch' | 'syntax'

export type DiffCandidate = { tokens: string[]; label: string; via: string }

export type Diff = {
  key: string
  itemId: string
  kind: DiffKind
  message: string
  pathLabel: string
  signatureKey: string
  choice?: string
  depth: number
  sourceCoord: string[]
  targetCoord?: string[]
  candidates: DiffCandidate[]
  fingerprint: ReviewFingerprint
}

type PairMapping = 'exact' | 'collapse'

type CollectContext = {
  itemId: string
  preserve: boolean
  mode: ReviewMode
  syntax: string
  rootSource: Argument[]
}

export function groupedKey(value: Argument): string {
  if (value.kind === 'plain') return value.name
  if (value.kind === 'pound') return '#' + value.name
  return `${value.name}(${value.kind})`
}

function grouped(values: Argument[], direct: boolean): Map<string, Argument[]> {
  const seen = new Map<string, Argument[]>()
  for (const value of values) {
    if (!direct && value.kind === 'pound') continue
    const key = groupedKey(value)
    const group = seen.get(key) ?? []
    group.push(value)
    seen.set(key, group)
  }
  return seen
}

/** 描述某个结构坐标在解析树中的节点签名；坐标无法解析时返回 missing。 */
export function describeCoord(args: Argument[], tokens: string[]): string {
  let body = args
  let index = 0
  while (index < tokens.length) {
    const token = tokens[index]
    const arg = body.find(candidate => groupedKey(candidate) === token)
    if (!arg) return 'missing'
    if (index === tokens.length - 1) return signatureOf(arg)
    const choiceToken = tokens[index + 1]
    if (choiceToken === undefined) return signatureOf(arg)
    const choiceBody = arg.choices?.get(choiceToken)
    if (!choiceBody) return 'missing'
    if (index + 1 === tokens.length - 1) {
      return `branch:${choiceToken}:body=${choiceBody.map(signatureOf).join('+') || 'empty'}`
    }
    body = choiceBody
    index += 2
  }
  return 'root'
}

function signatureOf(arg: Argument): string {
  const choices = arg.choices ? [...arg.choices.keys()].join(',') : ''
  return `arg:${arg.name}:${arg.kind}:offset=${arg.offset ?? 0}:choices=${choices}`
}

function diffKeyOf(itemId: string, kind: DiffKind, pathLabel: string, key: string, choice?: string): string {
  return [itemId, kind, pathLabel, key, choice ?? ''].join('|')
}

type RawDiff = Omit<Diff, 'fingerprint' | 'key'> & { keyParts: { kind: DiffKind; pathLabel: string; key: string; choice?: string }; correspondence: ReviewFingerprint['correspondence'] }

function makeDiff(ctx: CollectContext, raw: RawDiff): Diff {
  const key = diffKeyOf(ctx.itemId, raw.keyParts.kind, raw.keyParts.pathLabel, raw.keyParts.key, raw.keyParts.choice)
  const sourceSignature = describeCoord(ctx.rootSource, raw.sourceCoord)
  const fingerprint: ReviewFingerprint = {
    version: 1,
    diffKey: key,
    itemId: ctx.itemId,
    kind: raw.kind,
    message: raw.message,
    pathLabel: raw.pathLabel,
    signatureKey: raw.signatureKey,
    choice: raw.choice,
    mode: ctx.mode,
    syntax: ctx.syntax,
    sourceCoord: raw.sourceCoord,
    sourceSignature,
    targetCoord: raw.targetCoord,
    correspondence: raw.correspondence,
  }
  const { keyParts: _keyParts, correspondence: _correspondence, ...diffRest } = raw
  return { ...diffRest, key, fingerprint }
}

function collectPair(
  source: Argument[],
  target: Argument[],
  ctx: CollectContext,
  pathLabel: string,
  tokens: string[],
  direct: boolean,
  depth: number,
  mapping: PairMapping,
  out: Diff[],
) {
  const a = grouped(source, direct)
  const b = grouped(target, direct)
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const before = a.get(key) ?? []
    const after = b.get(key) ?? []
    const coord = [...tokens, key]
    if (before.length !== after.length) {
      out.push(makeDiff(ctx, {
        itemId: ctx.itemId,
        kind: 'count',
        message: `${pathLabel} · ${key} 源 ${before.length} 次，译 ${after.length} 次`,
        pathLabel,
        signatureKey: key,
        depth,
        sourceCoord: coord,
        targetCoord: after.length ? coord : undefined,
        candidates: after.map((_, occurrence) => ({ tokens: [...coord, `#${occurrence}`], label: `${pathLabel} · ${key}#${occurrence + 1}`, via: mapping })),
        correspondence: after.length ? 'index' : 'none',
        keyParts: { kind: 'count', pathLabel, key },
      }))
    }
    for (let index = 0; index < Math.min(before.length, after.length); index++) {
      const first = before[index]
      const second = after[index]
      if (!first.choices || !second.choices) continue
      if (first.offset !== second.offset) {
        out.push(makeDiff(ctx, {
          itemId: ctx.itemId,
          kind: 'offset',
          message: `${pathLabel} · ${key} 的复数偏移量变化`,
          pathLabel,
          signatureKey: key,
          depth,
          sourceCoord: coord,
          targetCoord: coord,
          candidates: [{ tokens: coord, label: `${pathLabel} · ${key}`, via: 'index' }],
          correspondence: 'index',
          keyParts: { kind: 'offset', pathLabel, key },
        }))
      }
      const collapsible = (choice: string) => !ctx.preserve && first.kind !== 'select' && choice !== 'other' && !choice.startsWith('=')
      for (const [choice, body] of first.choices) {
        const exact = second.choices.get(choice)
        const comparable = exact ?? (collapsible(choice) ? second.choices.get('other') : undefined)
        const childTokens = [...tokens, key, choice]
        const childLabel = `${pathLabel}/${key}:${choice}`
        if (comparable) {
          collectPair(body, comparable, ctx, childLabel, childTokens, second.choices.has(choice), depth + 1, exact ? 'exact' : 'collapse', out)
        } else {
          out.push(makeDiff(ctx, {
            itemId: ctx.itemId,
            kind: 'missing-branch',
            message: `${pathLabel} · ${key} 缺少分支 ${choice}`,
            pathLabel: childLabel,
            signatureKey: key,
            choice,
            depth: depth + 1,
            sourceCoord: childTokens,
            candidates: [...(second.choices?.keys() ?? [])].map(branch => ({ tokens: [...tokens, key, branch], label: `${childLabel}（译文分支 ${branch}）`, via: 'branch' })),
            correspondence: 'none',
            keyParts: { kind: 'missing-branch', pathLabel: childLabel, key, choice },
          }))
        }
      }
      for (const [choice, body] of second.choices) {
        if (first.choices.has(choice)) continue
        const comparable = collapsible(choice) ? first.choices.get('other') : undefined
        const childTokens = [...tokens, key, choice]
        const childLabel = `${pathLabel}/${key}:${choice}`
        if (comparable) {
          collectPair(comparable, body, ctx, childLabel, childTokens, false, depth + 1, 'collapse', out)
        } else {
          out.push(makeDiff(ctx, {
            itemId: ctx.itemId,
            kind: 'extra-branch',
            message: `${pathLabel} · ${key} 新增分支 ${choice}`,
            pathLabel: childLabel,
            signatureKey: key,
            choice,
            depth: depth + 1,
            sourceCoord: [...tokens, key],
            targetCoord: childTokens,
            candidates: [{ tokens: childTokens, label: childLabel, via: 'branch' }],
            correspondence: 'none',
            keyParts: { kind: 'extra-branch', pathLabel: childLabel, key, choice },
          }))
        }
      }
    }
  }
}

/** 计算单条词条在指定复数核对模式下的全部结构化词槽差异（不含语法阻断）。 */
export function collectItemDiffs(item: Item, preserve: boolean): Diff[] {
  const syntax = String(item.values.syntax ?? '')
  const source = parseMessage(String(item.values.source ?? ''), syntax)
  const target = parseMessage(String(item.values.target ?? ''), syntax)
  if (source.error || target.error) return []
  const ctx: CollectContext = {
    itemId: item.id,
    preserve,
    mode: preserve ? 'preserve' : 'merge',
    syntax,
    rootSource: source.args,
  }
  const out: Diff[] = []
  collectPair(source.args, target.args, ctx, '正文', [], true, 0, 'exact', out)
  return out
}

/** 语法阻断也表示为一条不可豁免的差异行，便于复核页统一展示。 */
export function collectSyntaxDiff(item: Item): Diff | undefined {
  const syntax = String(item.values.syntax ?? '')
  const source = parseMessage(String(item.values.source ?? ''), syntax)
  const target = parseMessage(String(item.values.target ?? ''), syntax)
  if (!source.error && !target.error) return undefined
  const detail = [source.error && `源文 ${source.error}`, target.error && `译文 ${target.error}`].filter(Boolean).join('；')
  const ctx: CollectContext = { itemId: item.id, preserve: false, mode: 'merge', syntax, rootSource: [] }
  return makeDiff(ctx, {
    itemId: item.id,
    kind: 'syntax',
    message: detail,
    pathLabel: '正文',
    signatureKey: 'syntax',
    depth: 0,
    sourceCoord: [],
    candidates: [],
    correspondence: 'none',
    keyParts: { kind: 'syntax', pathLabel: '正文', key: 'syntax' },
  })
}
