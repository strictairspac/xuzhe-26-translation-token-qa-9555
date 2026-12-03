import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { exportHandoff } from '../core/exports'
import { meta, rowTime } from '../core/workspace'
import { useWorkspace, workspace } from '../store'
import { Button, StatusPill } from '../library'
import ResultPanel from '../components/ResultPanel'
import SectionHead from '../components/SectionHead'
import { blockingConflicts, buildReviewBoard, buildRunDiffs, buildVoucherExemptions } from '../domain/review'

export default function Handoff() {
  const { runs, role, handoffs, items, opinions, verdicts } = useWorkspace()
  const [selected, setSelected] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const run = runs.find(row => row.id === selected) ?? runs[0]
  const signed = handoffs.find(handoff => handoff.runId === run?.id)

  const scopeIds = useMemo(() => new Set(run?.result.findings.map(finding => finding.id) ?? []), [run])
  const board = useMemo(
    () => (run ? buildReviewBoard(buildRunDiffs(items, run), opinions, verdicts, items) : undefined),
    [run, items, opinions, verdicts],
  )
  const blocking = board ? blockingConflicts(board, scopeIds) : []
  const previewExemptions = useMemo(
    () => (board && run ? buildVoucherExemptions(board, scopeIds, items, new Date().toISOString()) : []),
    [board, run, scopeIds, items],
  )
  const signBlocked = role !== 'reviewer' || blocking.length > 0

  return <main>
    <SectionHead title={meta.modules[3]} hint="检查输入快照和演算结论，核对豁免与冲突，签发并导出交接凭证。" />
    {run ? <div className="work-grid">
      <div className="result-stack">
        <section className="panel"><h2>演算历史</h2><div className="run-list">{runs.map(row => <button key={row.id}
          className="run-choice" aria-pressed={run.id === row.id} onClick={() => { setSelected(row.id); setNote(''); setError('') }}>
          <strong>{row.scenario}</strong><small>{rowTime(row.at)} · {row.inputs.length} 条输入</small>
        </button>)}</div></section>
        <section className="panel review-gate-panel" data-testid="voucher-preview">
          <div className="actions"><h2>签发内容核对</h2>
            <StatusPill tone={blocking.length ? 'warn' : 'good'}>{blocking.length ? `${blocking.length} 组冲突待裁定` : `${previewExemptions.length} 条有效豁免将入凭证`}</StatusPill>
          </div>
          {blocking.length > 0 ? <ul className="gate-conflicts" data-testid="gate-conflicts">
            {blocking.map(group => {
              const message = group.recognition.matches[0]?.message ?? group.opinions.at(-1)?.fingerprint.message ?? group.diffKey
              return <li key={group.diffKey}><strong>{message}</strong><p>同一差异存在豁免与必修两种相反意见。<Link className="app-link" to="/workbench">回到词槽复核裁定 →</Link></p></li>
            })}
          </ul> : previewExemptions.length > 0 ? <ul className="voucher-preview-list" data-testid="voucher-preview-list">
            {previewExemptions.map(entry => <li key={entry.diffKey + entry.opinionId}>
              <StatusPill tone="good">签发时有效</StatusPill>
              <div><strong>{entry.itemName}</strong><p>{entry.message}</p><small>{entry.pathLabel}</small></div>
            </li>)}
          </ul> : <p className="muted">本次签发没有仍有效的豁免；凭证将只包含演算结论与交接说明。</p>}
        </section>
        <section className="panel">
          <div className="actions"><h2>交接凭证</h2><StatusPill tone={signed ? 'good' : 'neutral'}>{signed ? '已签发' : '待签发'}</StatusPill></div>
          {signed ? <div className="signed-note">{signed.note}<br /><small>{rowTime(signed.at)}</small></div> :
            <label className="field"><span>交接说明</span><textarea rows={3} disabled={role !== 'reviewer'} value={note} onChange={event => setNote(event.target.value)} /></label>}
          {signed && <div className="voucher-exemptions" data-testid="voucher-exemptions">
            <h3>凭证冻结的豁免（{signed.exemptions?.length ?? 0} 条）</h3>
            {signed.exemptions && signed.exemptions.length > 0
              ? <ul className="voucher-exemption-list">{signed.exemptions.map(entry => <li key={entry.diffKey + entry.opinionId} data-testid="voucher-exemption-item">
                  <strong>{entry.itemName}</strong> · {entry.message}
                  {entry.verdictId && <StatusPill tone="good">已经复核员裁定</StatusPill>}
                  <small>冻结于 {rowTime(entry.at)}</small>
                </li>)}</ul>
              : <p className="muted">本凭证签发时没有收录有效豁免。</p>}
            <p className="muted voucher-freeze-hint">豁免清单在签发时冻结；此后豁免失效、改判或重跑都不会改变本凭证，导出按签发原样输出。</p>
          </div>}
          <div className="actions action-row">
            {!signed && <Button primary data-testid="sign-button" disabled={signBlocked} onClick={() => setError(workspace.sign(run.id, note))}>{meta.handoff}</Button>}
            <Button data-testid="export-button" onClick={() => exportHandoff(run, signed)} disabled={!signed || role === 'reader'}>导出凭证</Button>
          </div>
          {error && <p className="feedback" role="alert">{error}</p>}
          {!signed && role !== 'reviewer' && <p>请切换到复核员签发。</p>}
          {!signed && role === 'reviewer' && blocking.length > 0 && <p className="feedback">存在未裁定的相反意见，需裁定后才能签发。</p>}
        </section>
      </div>
      <ResultPanel result={run.result} />
    </div> : <section className="empty">暂无结果。<Link className="app-link" to="/workbench">前往{meta.modules[2]}</Link></section>}
  </main>
}
