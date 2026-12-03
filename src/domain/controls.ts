import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  { key: 'plural', label: '复数类处理', type: 'select', options: ['允许简中合并', '逐项核对源分支'] },
  { key: 'group', label: '检查范围', type: 'select', options: ['全批', '界面', '任务日志', '对白'] },
]

export const scenarios: Scenario[] = [
  { name: '简中候选档', description: '检查全批，源文的常见复数类可在目标 other 中找到同类参数。', values: { plural: '允许简中合并', group: '全批' } },
  { name: '源分支逐项对照', description: '保留源文全部选择键，定位中文包中被省略的复数分支。', values: { plural: '逐项核对源分支', group: '全批' } },
  { name: '游戏界面抽检', description: '只检查界面字符串，包括格式不正确或 printf 类型变化。', values: { plural: '允许简中合并', group: '界面' } },
]
