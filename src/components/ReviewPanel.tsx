import { useState } from 'react'
import { Link } from 'react-router-dom'
import { rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { buildReviewBoard, buildRunDiffs } from '../domain/review'
import type { OpinionGroup } from '../domain/review'
import { collectSyntaxDiff } from '../domain/diffs'
import type { Diff } from '../domain/diffs'
import type { Role, ReviewDecision, Snapshot } from '../core/types'
import { Button, StatusPill } from '../library'

const DECISION_LABEL: Record<ReviewDecision, string> = { exempt: '豁免保留', fix: '要求修复' }

function ValidityBadge({ group }: { group: OpinionGroup }) {
  const recognition = group.recognition
  if (group.conflict) {
    return <StatusPill tone="warn" data-testid="exemption-status" data-state="conflict">意见相反 · 待复核员裁定</StatusPill>
  }
  if (group.latestVerdict) {
    if (group.latestVerdict.decision === 'fix') {
      return <StatusPill tone="warn" data-testid="exemption-status" data-state="verdict-fix">复核员裁定：必修</StatusPill>
    }
    if (recognition.status === 'active') {
      return <StatusPill tone="good" data-testid="exemption-status" data-state="verdict-exempt-active">复核员裁定：豁免 · 沿用</StatusPill>
    }
    if (recognition.status === 'ambiguous') {
      return <StatusPill tone="warn" data-testid="exemption-status" data-state="invalid-ambiguous">裁定豁免已失效 · 多个对应项</StatusPill>
    }
    if (recognition.status === 'changed') {
      return <StatusPill tone="warn" data-testid="exemption-status" data-state="invalid-changed">裁定豁免已失效 · 源文规则变化</StatusPill>
    }
    return <StatusPill tone="neutral" data-testid="exemption-status" data-state="gone">裁定豁免对应差异已消解</StatusPill>
  }
  if (group.effective === 'fix') {
    return <StatusPill tone="warn" data-testid="exemption-status" data-state="fix">已标记必修</StatusPill>
  }
  if (recognition.status === 'active') {
    return <StatusPill tone="good" data-testid="exemption-status" data-state="active">豁免有效 · 唯一认回沿用</StatusPill>
  }
  if (recognition.status === 'ambiguous') {
    return <StatusPill tone="warn" data-testid="exemption-status" data-state="invalid-ambiguous">豁免失效 · 嵌套分支多个对应项</StatusPill>
  }
  if (recognition.status === 'changed') {
    return <StatusPill tone="warn" data-testid="exemption-status" data-state="invalid-changed">豁免失效 · 源文词槽规则变化</StatusPill>
  }
  return <StatusPill tone="neutral" data-testid="exemption-status" data-state="gone">豁免对应差异已消解</StatusPill>
}

function OpinionLog({ group }: { group?: OpinionGroup }) {
  if (!group || !group.opinions.length) return <p className="review-empty-note">尚未记录复核意见。</p>
  return <ul className="opinion-log" data-testid="opinion-log">
    {group.opinions.map(opinion => <li key={opinion.id} className={'opinion-entry decision-' + opinion.decision} data-testid="opinion-entry">
      <span className="opinion-meta">
        <strong>{opinion.authorLabel}</strong> · {DECISION_LABEL[opinion.decision]} · {rowTime(opinion.at)}
      </span>
      {opinion.note && <p className="opinion-note">{opinion.note}</p>}
    </li>)}
    {group.verdicts.map(verdict => <li key={verdict.id} className="opinion-entry verdict" data-testid="verdict-entry">
      <span className="opinion-meta"><strong>复核员裁定</strong> · {DECISION_LABEL[verdict.decision]} · {rowTime(verdict.at)}</span>
      {verdict.note && <p className="opinion-note">{verdict.note}</p>}
    </li>)}
  </ul>
}

function ReviewCard({ diff, group, role }: { diff?: Diff; group?: OpinionGroup; role: Role }) {
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const canReview = role === 'operator' || role === 'reviewer'
  const canAdjudicate = role === 'reviewer'
  const message = diff?.message ?? group?.opinions.at(-1)?.fingerprint.message ?? group?.diffKey ?? ''
  const pathLabel = diff?.pathLabel ?? group?.opinions.at(-1)?.fingerprint.pathLabel ?? ''
  const itemId = diff?.itemId ?? group?.itemId ?? ''
  const diffKey = diff?.key ?? group?.diffKey ?? ''
  const isSyntax = diff?.kind === 'syntax'

  function submit(decision: ReviewDecision) {
    if (!diff) return
    const result = workspace.submitOpinion({ itemId: diff.itemId, diff, decision, note })
    if (result) { setError(result); return }
    setNote('')
    setError('')
  }
  function adjudicate(decision: ReviewDecision) {
    if (!group) return
    const result = workspace.adjudicate({ itemId: group.itemId, diffKey: group.diffKey, decision, note })
    if (result) { setError(result); return }
    setNote('')
    setError('')
  }

  return <li className="review-card" data-testid="review-diff-card" data-diff-key={diffKey} data-item-id={itemId}
    data-state={group ? (group.conflict ? 'conflict' : group.recognition.status) : 'unreviewed'}>
    <div className="review-card-body">
      <div className="review-card-title-row">
        <h4 className="review-diff-message">{message}</h4>
        {group && <ValidityBadge group={group} />}
      </div>
      <p className="review-anchor">结构定位：{pathLabel || '正文'}{diff?.signatureKey && diff.signatureKey !== 'syntax' ? ` · 词槽签名 ${diff.signatureKey}` : ''}</p>
      {group && group.recognition.status !== 'active' && group.opinions.length > 0 && (
        <p className={'review-reason reason-' + group.recognition.status} role="status">{group.recognition.reason}</p>
      )}
      <OpinionLog group={group} />
    </div>
    <div className="review-card-actions">
      {isSyntax
        ? <p className="review-locked">语法阻断：请先在源译对照表修复格式，重跑后再登记豁免。</p>
        : !canReview
          ? <p className="review-locked">访客身份为只读，不能提交复核意见。</p>
          : !diff
            ? <p className="review-locked">该旧差异未在本次重跑中认回，不能沿旧坐标重复登记；请调整源文/译文或核对方案后重新扫描。</p>
            : <>
              <label className="field review-note-field"><span>复核备注（可选）</span>
                <input type="text" value={note} data-testid="opinion-note" placeholder="例如：简中已确认归并 one 类，保留现状"
                  onChange={event => setNote(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submit('exempt') } }} />
              </label>
              <div className="actions action-row review-button-row">
                <Button primary data-testid="opinion-exempt" aria-label={'对差异记为豁免：' + message} onClick={() => submit('exempt')}>记为豁免</Button>
                <Button data-testid="opinion-fix" aria-label={'标记该差异必修：' + message} onClick={() => submit('fix')}>标记必修</Button>
              </div>
            </>}
      {group?.conflict && (
        <div className="adjudicate-box" data-testid="adjudicate-box">
          <p className="adjudicate-title">同一差异存在相反意见，签发前需复核员裁定。</p>
          {canAdjudicate
            ? <div className="actions action-row">
              <Button primary data-testid="verdict-exempt" onClick={() => adjudicate('exempt')}>裁定：豁免保留</Button>
              <Button data-testid="verdict-fix" onClick={() => adjudicate('fix')}>裁定：要求修复</Button>
            </div>
            : <p className="review-locked">请在右上角切换为「复核员」后裁定。</p>}
        </div>
      )}
      {error && <p className="feedback" role="alert">{error}</p>}
    </div>
  </li>
}

export default function ReviewPanel({ run }: { run: Snapshot }) {
  const { items, opinions, verdicts, role } = useWorkspace()
  const diffs = buildRunDiffs(items, run)
  const board = buildReviewBoard(diffs, opinions, verdicts, items)
  const scopeIds = new Set(run.result.findings.map(finding => finding.id))
  const itemById = new Map(items.map(item => [item.id, item]))

  const scopedGroups = [...board.groups.values()].filter(group => scopeIds.has(group.itemId))
  const activeExempt = scopedGroups.filter(group => group.effective === 'exempt' && group.recognition.status === 'active').length
  const conflictCount = board.conflicts.filter(group => scopeIds.has(group.itemId)).length
  const invalidCount = scopedGroups.filter(group => group.opinions.some(o => o.decision === 'exempt') && ['ambiguous', 'changed'].includes(group.recognition.status)).length

  const itemSections = run.result.findings
    .map(finding => {
      const item = itemById.get(finding.id)
      const rows = board.rows.filter(row => row.diff.itemId === finding.id)
      const syntax = item ? collectSyntaxDiff(item) : undefined
      if (!rows.length && !syntax) return null
      return { finding, item, rows, syntax }
    })
    .filter((section): section is NonNullable<typeof section> => Boolean(section))

  const orphanGroups = board.orphans.filter(group => scopeIds.has(group.itemId))

  return <section className="panel review-panel" data-testid="review-panel" aria-labelledby="review-panel-title">
    <header className="review-head">
      <div>
        <h2 id="review-panel-title">词槽差异复核与豁免</h2>
        <p>对每条差异记录「豁免保留」或「要求修复」。译文调序后重跑，能按源文结构唯一认回的差异自动沿用豁免；嵌套分支出现多个可能对应项，或源文词槽规则变化波及该差异时，旧豁免自动失效。同一差异意见相反时，需复核员裁定后才能签发交接凭证。</p>
      </div>
      <div className="review-summary" aria-label="复核状态汇总">
        <StatusPill tone="good" data-testid="review-summary-active">{activeExempt} 项豁免沿用</StatusPill>
        <StatusPill tone={conflictCount ? 'warn' : 'neutral'} data-testid="review-summary-conflict">{conflictCount} 项冲突待裁定</StatusPill>
        <StatusPill tone={invalidCount ? 'warn' : 'neutral'} data-testid="review-summary-invalid">{invalidCount} 项旧豁免失效</StatusPill>
      </div>
    </header>
    {conflictCount > 0 && <div className="conflict-banner" data-testid="conflict-banner" role="alert">
      有 {conflictCount} 组同一差异的相反意见尚未裁定，请先在下方完成复核员裁定，或前往
      <Link className="app-link" to="/handoff">文本批次交接</Link> 签发。
    </div>}
    {!itemSections.length && <div className="empty">本次演算没有可登记的词槽差异。</div>}
    <ul className="review-card-list">
      {itemSections.map(section => <li key={section.finding.id} className="review-item-section">
        <h3 className="review-item-heading">
          {section.finding.title}
          <small>{section.finding.id}{section.item ? ` · ${section.item.group}` : ''}</small>
        </h3>
        <ul className="review-card-list-inner">
          {section.syntax && <ReviewCard key={'syntax-' + section.syntax.key} diff={section.syntax} role={role} />}
          {section.rows.map(row => <ReviewCard key={row.diff.key} diff={row.diff} group={row.group} role={role} />)}
        </ul>
      </li>)}
    </ul>
    {orphanGroups.length > 0 && <div className="review-orphans" data-testid="review-orphans">
      <h3>本次重跑未按原坐标认回的历史意见</h3>
      <ul className="review-card-list-inner">
        {orphanGroups.map(group => <ReviewCard key={'orphan-' + group.diffKey} group={group} role={role} />)}
      </ul>
    </div>}
  </section>
}
