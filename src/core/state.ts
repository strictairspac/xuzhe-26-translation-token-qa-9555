import { roles } from './workspace'
import { readState, writeState, STORAGE_KEY } from './storage'
import { adoptRemote, mergeCommit } from './merge'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import {
  blockingConflicts,
  buildReviewBoard,
  buildRunDiffs,
  buildVoucherExemptions,
} from '../domain/review'
import type { Diff } from '../domain/diffs'
import type { Handoff, Item, Parameters, ReviewDecision, Role, Snapshot, State } from './types'

export function createWorkspace() {
  let current: State = readState() ?? {
    items: structuredClone(seedRecords),
    runs: [],
    handoffs: [],
    opinions: [],
    verdicts: [],
    role: 'operator',
  }
  const observers = new Set<() => void>()

  function commit(next: State) {
    // 先并盘上其他标签页刚写入的追加记录，避免整态覆盖丢掉另一页的复核意见。
    const disk = readState()
    const merged = disk ? mergeCommit(disk, next) : next
    const error = writeState(merged)
    if (!error) {
      current = merged
      for (const refresh of observers) refresh()
    }
    return error
  }

  // 其他标签页提交后，本页通过 storage 事件实时并入最新状态。
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', event => {
      if (event.key !== STORAGE_KEY || !event.newValue) return
      const remote = readState()
      if (!remote) return
      current = adoptRemote(remote)
      for (const refresh of observers) refresh()
    })
  }

  return {
    state: () => current,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) { return commit({ ...current, role }) },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const run: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [run, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    /** 在复核页对某条结构化差异提交复核意见（exempt=记豁免，fix=要求修复）。 */
    submitOpinion(input: { itemId: string; diff: Diff; decision: ReviewDecision; note?: string }) {
      if (current.role === 'reader') return '访客仅可查看复核结论。'
      if (input.decision !== 'exempt' && input.decision !== 'fix') return '请选择复核结论。'
      if (input.diff.kind === 'syntax') return '语法阻断需先修复，不能登记豁免。'
      if (!current.items.some(item => item.id === input.itemId)) return '词条已经不存在，请重新扫描后再登记。'
      const authorLabel = roles.find(role => role.value === current.role)?.label ?? current.role
      const opinion = {
        id: crypto.randomUUID(),
        itemId: input.itemId,
        diffKey: input.diff.key,
        decision: input.decision,
        note: (input.note ?? '').trim(),
        authorRole: current.role,
        authorLabel,
        at: new Date().toISOString(),
        fingerprint: structuredClone(input.diff.fingerprint),
      }
      return commit({ ...current, opinions: [...current.opinions, opinion] })
    },
    /** 复核员对同一差异上的相反意见作出裁定；追加新裁定即改判，以最新裁定为准。 */
    adjudicate(input: { itemId: string; diffKey: string; decision: ReviewDecision; note?: string }) {
      if (current.role !== 'reviewer') return '请切换到复核员后裁定。'
      if (input.decision !== 'exempt' && input.decision !== 'fix') return '请选择裁定结论。'
      const groupOpinions = current.opinions.filter(opinion => opinion.diffKey === input.diffKey)
      const hasExempt = groupOpinions.some(opinion => opinion.decision === 'exempt')
      const hasFix = groupOpinions.some(opinion => opinion.decision === 'fix')
      if (!hasExempt || !hasFix) return '该差异还没有相反的复核意见，无需裁定。'
      const verdict = {
        id: crypto.randomUUID(),
        itemId: input.itemId,
        diffKey: input.diffKey,
        decision: input.decision,
        note: (input.note ?? '').trim(),
        by: 'reviewer' as const,
        at: new Date().toISOString(),
      }
      return commit({ ...current, verdicts: [...current.verdicts, verdict] })
    },
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      if (!note.trim()) return '请填写交接说明。'
      const run = current.runs.find(row => row.id === runId)
      if (!run) return '这份演算记录已经不存在。'
      if (current.handoffs.some(handoff => handoff.runId === runId)) return '这份记录已签发。'

      // 以签发时刻的词条与方案重算差异，判定豁免是否仍有效、冲突是否已裁定。
      const diffs = buildRunDiffs(current.items, run)
      const board = buildReviewBoard(diffs, current.opinions, current.verdicts, current.items)
      const scopeItemIds = new Set(run.result.findings.map(finding => finding.id))
      const conflicts = blockingConflicts(board, scopeItemIds)
      if (conflicts.length) {
        const labels = conflicts.map(group => {
          const message = group.recognition.matches[0]?.message
            ?? group.opinions.at(-1)?.fingerprint.pathLabel
            ?? group.diffKey
          return `「${message}」`
        }).join('；')
        return `同一差异存在相反的复核意见，需复核员裁定后才能签发：${labels}`
      }
      const now = new Date().toISOString()
      const exemptions = buildVoucherExemptions(board, scopeItemIds, current.items, now)
      const handoff: Handoff = {
        runId,
        at: now,
        note: note.trim(),
        exemptions,
        reviewSummary: {
          opinions: current.opinions.length,
          verdicts: current.verdicts.length,
          exemptions: exemptions.length,
          conflicts: board.conflicts.filter(group => scopeItemIds.has(group.itemId)).length,
        },
      }
      return commit({ ...current, handoffs: [handoff, ...current.handoffs] })
    },
  }
}

export const workspace = createWorkspace()
