import type { Item, Parameters, Result } from '../core/types'
import { checkArgs, countArgs, parseMessage } from './parser'

export function evaluate(items: Item[], parameters: Parameters): Result {
  const scope = String(parameters.group || '全批')
  const preserve = parameters.plural === '逐项核对源分支'
  const scopeAdvice = preserve ? '保留所有源分支' : '允许简中复数字类归并'
  const queue = scope === '全批' ? items : items.filter(item => item.group === scope)
  const findings: Result['findings'] = []
  const marks: Result['plot']['marks'] = []
  let invalid = 0
  let revisions = 0
  let signatures = 0
  for (const item of queue) {
    const syntax = String(item.values.syntax)
    const source = parseMessage(String(item.values.source ?? ''), syntax)
    const target = parseMessage(String(item.values.target ?? ''), syntax)
    if (source.error || target.error) {
      invalid++
      revisions++
      const detail = [source.error && `源文 ${source.error}`, target.error && `译文 ${target.error}`].filter(Boolean).join('；')
      findings.push({ id: item.id, title: item.name, detail, value: '语法待修', tone: 'warn' })
      marks.push({ label: item.name, value: 1, limit: 0, group: '语法' })
      continue
    }
    const differences = checkArgs(source.args, target.args, preserve)
    const count = countArgs(source.args)
    signatures += count
    if (differences.length) revisions++
    findings.push({
      id: item.id, title: item.name,
      detail: differences.length ? differences.join('；') : `${syntax} · 已逐分支比对 ${count} 处源词槽。`,
      value: differences.length ? `${differences.length} 处差异` : '已通过',
      tone: differences.length ? 'warn' : 'good',
    })
    marks.push({ label: item.name, value: differences.length, limit: 0, group: differences.length ? '签名差异' : '通过' })
  }
  return {
    headline: !queue.length ? '当前范围内没有词条' : revisions ? `${revisions} 条译文待修` : '本批词槽均通过',
    summary: `${scope} · ${scopeAdvice}。先修语法，再核对丢失、重复、改型和移位的词槽。`,
    metrics: [
      { label: '通过词条', value: `${queue.length - revisions} / ${queue.length}`, detail: '语法和参数签名均通过' },
      { label: '语法待修', value: `${invalid} 条`, detail: '修复后可解析分支' },
      { label: '源文词槽', value: `${signatures} 处`, detail: '有效源译对中已逐分支比对' },
    ],
    findings,
    plot: { title: '各条的语法阻断或签名差异', unit: '处', variant: 'bars', marks },
  }
}
