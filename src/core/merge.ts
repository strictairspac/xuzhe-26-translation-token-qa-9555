import type { State } from './types'

/**
 * 跨标签页合并：意见、裁定、演算、凭证都是追加式记录，按业务主键取并集；
 * 同一主键出现多份时以 at 更新的一份为准。这样两个标签页分别提交
 * 不同差异的复核意见时，两笔都不会被整态覆盖丢掉。
 * 词条编辑/删除以本次提交的 next 为准（并发只发生在意见层）。
 */
function unionByKey<T>(a: T[], b: T[], keyOf: (record: T) => string, timeOf?: (record: T) => string): T[] {
  const map = new Map<string, T>()
  for (const record of a) map.set(keyOf(record), record)
  for (const record of b) {
    const key = keyOf(record)
    const existing = map.get(key)
    if (!existing) {
      map.set(key, record)
      continue
    }
    if (timeOf) {
      const oldTime = Date.parse(timeOf(existing))
      const newTime = Date.parse(timeOf(record))
      if (Number.isFinite(newTime) && (!Number.isFinite(oldTime) || newTime >= oldTime)) {
        map.set(key, record)
      }
    }
  }
  return [...map.values()]
}

const byAtDesc = <T extends { at: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => b.at.localeCompare(a.at))
const byAtAsc = <T extends { at: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => a.at.localeCompare(b.at))

/** 提交时把磁盘上其他标签页写入的追加记录并入本次状态。 */
export function mergeCommit(disk: State, next: State): State {
  return {
    ...next,
    runs: byAtDesc(unionByKey(disk.runs, next.runs, run => run.id, run => run.at)),
    handoffs: byAtDesc(unionByKey(disk.handoffs, next.handoffs, handoff => handoff.runId, handoff => handoff.at)),
    opinions: byAtAsc(unionByKey(disk.opinions, next.opinions, opinion => opinion.id, opinion => opinion.at)),
    verdicts: byAtAsc(unionByKey(disk.verdicts, next.verdicts, verdict => verdict.id, verdict => verdict.at)),
  }
}

/** 收到 storage 事件时以磁盘整态为准（写入方提交时已并入本页记录）。 */
export function adoptRemote(remote: State): State {
  return {
    ...remote,
    runs: byAtDesc(remote.runs),
    handoffs: byAtDesc(remote.handoffs),
    opinions: byAtAsc(remote.opinions),
    verdicts: byAtAsc(remote.verdicts),
  }
}
