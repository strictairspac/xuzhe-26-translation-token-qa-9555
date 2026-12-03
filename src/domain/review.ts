import type {
  HandoffExemption,
  Item,
  ReviewOpinion,
  ReviewVerdict,
  Snapshot,
} from '../core/types'
import { collectItemDiffs, describeCoord } from './diffs'
import type { Diff } from './diffs'
import { parseMessage } from './parser'

/**
 * 复核豁免生命周期：
 *
 * 1. 每条差异有由源文结构坐标决定的稳定 diffKey，译文调序（只改文字顺序）不改变它。
 * 2. 重跑后用登记时的结构指纹认回当前差异：
 *    - 源文词槽规则（语法/参数/分支/偏移）变化并波及锚点        -> changed，旧豁免失效；
 *    - 同一签名在嵌套分支里能匹配到多个可能对应项              -> ambiguous，旧豁免失效；
 *    - 恰好唯一认回                                          -> active，豁免沿用；
 *    - 差异已不存在（译文修复等）                            -> gone，不再收纳。
 * 3. 同一 diffKey 上同时存在 exempt/fix 且无复核员裁定        -> conflict，禁止签发。
 * 4. 签发时只把 active 且最终意见为豁免的差异冻结进凭证。
 */

export type Validity = 'active' | 'ambiguous' | 'changed' | 'gone'

export type Recognition = {
  status: Validity
  reason: string
  matches: Diff[]
}

export type OpinionGroup = {
  diffKey: string
  itemId: string
  opinions: ReviewOpinion[]
  verdicts: ReviewVerdict[]
  latestVerdict?: ReviewVerdict
  hasExempt: boolean
  hasFix: boolean
  /** 存在相反意见且尚无复核员裁定 */
  conflict: boolean
  /** 裁定或一致意见后的最终结论；冲突未裁定时为 undefined */
  effective?: 'exempt' | 'fix'
  authoritative?: ReviewOpinion
  recognition: Recognition
}

export type ReviewRow = { diff: Diff; group?: OpinionGroup }

export type ReviewBoard = {
  rows: ReviewRow[]
  groups: Map<string, OpinionGroup>
  orphans: OpinionGroup[]
  conflicts: OpinionGroup[]
}

export function preserveModeOf(run: Snapshot): boolean {
  return String(run.parameters.plural ?? '') === '逐项核对源分支'
}

/** 按某次演算快照的范围与方案，重算该次演算所见的结构化差异。 */
export function buildRunDiffs(items: Item[], run: Snapshot): Diff[] {
  const preserve = preserveModeOf(run)
  const scopeIds = new Set(run.result.findings.map(finding => finding.id))
  const byId = new Map(items.map(item => [item.id, item]))
  const diffs: Diff[] = []
  for (const id of scopeIds) {
    const item = byId.get(id)
    if (!item) continue
    diffs.push(...collectItemDiffs(item, preserve))
  }
  return diffs
}

/** 用登记时的指纹在当前差异目录中认回旧差异。 */
export function recognizeExemption(opinion: ReviewOpinion, diffs: Diff[], item: Item | undefined): Recognition {
  const fp = opinion.fingerprint
  if (!item) {
    return { status: 'changed', reason: '词条已被删除，源文词槽规则不复存在。', matches: [] }
  }
  if (fp.syntax !== String(item.values.syntax ?? '')) {
    return { status: 'changed', reason: '源文插值语法已切换，词槽规则变化波及该差异。', matches: [] }
  }
  const source = parseMessage(String(item.values.source ?? ''), fp.syntax)
  const currentSignature = source.error ? 'parse-error' : describeCoord(source.args, fp.sourceCoord)
  if (currentSignature === 'missing' || currentSignature !== fp.sourceSignature) {
    return { status: 'changed', reason: '源文词槽结构已变化（参数、分支键或偏移）并波及该差异，旧豁免失效。', matches: [] }
  }

  const sameKey = diffs.filter(diff => diff.key === fp.diffKey)
  const coarse = diffs.filter(diff =>
    diff.itemId === fp.itemId
    && diff.kind === fp.kind
    && diff.signatureKey === fp.signatureKey
    && (diff.choice ?? '') === (fp.choice ?? ''),
  )

  if (sameKey.length === 1 && coarse.length === 1) {
    return { status: 'active', reason: '译文调序后仍按源文结构坐标唯一认回，豁免沿用。', matches: sameKey }
  }
  if (coarse.length > 1) {
    return {
      status: 'ambiguous',
      reason: `嵌套分支中存在 ${coarse.length} 个同签名可能对应项，无法唯一认回，旧豁免失效。`,
      matches: coarse,
    }
  }
  if (sameKey.length > 1) {
    return { status: 'ambiguous', reason: '同一差异在重跑结果中出现多个对应项，旧豁免失效。', matches: sameKey }
  }
  if (coarse.length === 1) {
    return { status: 'active', reason: '按词槽签名唯一认回，豁免沿用。', matches: coarse }
  }
  return { status: 'gone', reason: '该差异在本次重跑中已不存在（译文已修复或规则不再报告）。', matches: [] }
}

function latestAt<T extends { at: string }>(records: T[]): T | undefined {
  return [...records].sort((a, b) => a.at.localeCompare(b.at))[records.length - 1]
}

/** 把意见与裁定按 diffKey 归组，并完成认回/冲突/最终结论判定。 */
export function buildReviewBoard(diffs: Diff[], opinions: ReviewOpinion[], verdicts: ReviewVerdict[], items: Item[]): ReviewBoard {
  const itemsById = new Map(items.map(item => [item.id, item]))
  const opinionGroups = new Map<string, ReviewOpinion[]>()
  for (const opinion of [...opinions].sort((a, b) => a.at.localeCompare(b.at))) {
    const list = opinionGroups.get(opinion.diffKey) ?? []
    list.push(opinion)
    opinionGroups.set(opinion.diffKey, list)
  }
  const verdictGroups = new Map<string, ReviewVerdict[]>()
  for (const verdict of [...verdicts].sort((a, b) => a.at.localeCompare(b.at))) {
    const list = verdictGroups.get(verdict.diffKey) ?? []
    list.push(verdict)
    verdictGroups.set(verdict.diffKey, list)
  }

  const groups = new Map<string, OpinionGroup>()
  for (const [diffKey, groupOpinions] of opinionGroups) {
    const groupVerdicts = verdictGroups.get(diffKey) ?? []
    const latestVerdict = latestAt(groupVerdicts)
    const hasExempt = groupOpinions.some(opinion => opinion.decision === 'exempt')
    const hasFix = groupOpinions.some(opinion => opinion.decision === 'fix')
    const conflict = hasExempt && hasFix && !latestVerdict
    const latestOpinion = groupOpinions[groupOpinions.length - 1]
    let effective: OpinionGroup['effective']
    let authoritative: ReviewOpinion | undefined
    if (latestVerdict) {
      effective = latestVerdict.decision
      authoritative = latestOpinion && latestOpinion.decision === latestVerdict.decision
        ? latestOpinion
        : [...groupOpinions].reverse().find(opinion => opinion.decision === latestVerdict!.decision)
    } else if (!hasExempt || !hasFix) {
      effective = hasExempt ? 'exempt' : 'fix'
      authoritative = latestOpinion
    }
    const recognition = recognizeExemption(latestOpinion, diffs, itemsById.get(latestOpinion.itemId))
    groups.set(diffKey, {
      diffKey,
      itemId: latestOpinion.itemId,
      opinions: groupOpinions,
      verdicts: groupVerdicts,
      latestVerdict,
      hasExempt,
      hasFix,
      conflict,
      effective,
      authoritative,
      recognition,
    })
  }

  const rows: ReviewRow[] = diffs.map(diff => ({ diff, group: groups.get(diff.key) }))
  const rowKeys = new Set(diffs.map(diff => diff.key))
  const orphans = [...groups.values()].filter(group => !rowKeys.has(group.diffKey))
  const conflicts = [...groups.values()].filter(group => group.conflict)
  return { rows, groups, orphans, conflicts }
}

/** 签发门禁：返回本次演算范围内尚未裁定的相反意见冲突。 */
export function blockingConflicts(board: ReviewBoard, scopeItemIds: Set<string>): OpinionGroup[] {
  return board.conflicts.filter(group => scopeItemIds.has(group.itemId))
}

/**
 * 组装签发凭证中冻结的豁免清单：
 * 仅收录范围内、最终结论为豁免、且签发时刻仍能唯一认回（active）的豁免。
 */
export function buildVoucherExemptions(board: ReviewBoard, scopeItemIds: Set<string>, items: Item[], now: string): HandoffExemption[] {
  const names = new Map(items.map(item => [item.id, item.name]))
  const result: HandoffExemption[] = []
  for (const group of board.groups.values()) {
    if (!scopeItemIds.has(group.itemId)) continue
    if (group.conflict || group.effective !== 'exempt') continue
    if (group.recognition.status !== 'active') continue
    const matched = group.recognition.matches[0]
    const opinion = group.authoritative ?? group.opinions.filter(item => item.decision === 'exempt').at(-1)
    if (!opinion) continue
    const verdict = group.latestVerdict?.decision === 'exempt' ? group.latestVerdict : undefined
    result.push({
      diffKey: group.diffKey,
      itemId: group.itemId,
      itemName: names.get(group.itemId) ?? group.itemId,
      message: matched?.message ?? opinion.fingerprint.pathLabel,
      pathLabel: matched?.pathLabel ?? opinion.fingerprint.pathLabel,
      decision: 'exempt',
      opinionId: opinion.id,
      verdictId: verdict?.id,
      at: now,
      fingerprint: matched?.fingerprint ?? opinion.fingerprint,
    })
  }
  return result
}
