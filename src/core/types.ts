export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }

/** 复核意见：exempt = 认定该词槽差异故意保留（记豁免）；fix = 要求更正、不予豁免 */
export type ReviewDecision = 'exempt' | 'fix'
export type ReviewMode = 'merge' | 'preserve'

/** 差异在登记豁免时的结构指纹：不依赖译文文字顺序，只依赖源文结构坐标与差异类型 */
export type ReviewFingerprint = {
  version: 1
  diffKey: string
  itemId: string
  kind: string
  message: string
  pathLabel: string
  signatureKey: string
  choice?: string
  mode: ReviewMode
  syntax: string
  /** 源文树中的稳定坐标，例如 ['正文','receiver(plain)'] 或 ['正文','tools(plural)','one'] */
  sourceCoord: string[]
  /** 源文锚点节点的结构签名（名称/类型/分支键/偏移），用于检测源文词槽规则变化 */
  sourceSignature: string
  targetCoord?: string[]
  correspondence: 'exact' | 'collapse' | 'index' | 'none'
}

export type ReviewOpinion = {
  id: string
  itemId: string
  diffKey: string
  decision: ReviewDecision
  note: string
  authorRole: Role
  authorLabel: string
  at: string
  fingerprint: ReviewFingerprint
}

/** 复核员对同一差异上相反意见的裁定 */
export type ReviewVerdict = {
  id: string
  itemId: string
  diffKey: string
  decision: ReviewDecision
  note: string
  by: 'reviewer'
  at: string
}

/** 签发时冻结进交接凭证的有效豁免（之后任何失效/改判都不影响已签发凭证） */
export type HandoffExemption = {
  diffKey: string
  itemId: string
  itemName: string
  message: string
  pathLabel: string
  decision: 'exempt'
  opinionId: string
  verdictId?: string
  at: string
  fingerprint: ReviewFingerprint
}

export type Handoff = {
  runId: string
  at: string
  note: string
  /** 签发时刻仍有效的豁免快照；旧凭证没有该字段时按原样导出 */
  exemptions?: HandoffExemption[]
  reviewSummary?: { opinions: number; verdicts: number; exemptions: number; conflicts: number }
}
export type State = {
  items: Item[]
  runs: Snapshot[]
  handoffs: Handoff[]
  role: Role
  opinions: ReviewOpinion[]
  verdicts: ReviewVerdict[]
}
