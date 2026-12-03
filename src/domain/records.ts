import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  { key: 'syntax', label: '插值语法', type: 'select', options: ['ICU MessageFormat', 'printf'] },
  { key: 'source', label: '源文', type: 'text' },
  { key: 'target', label: '译文', type: 'text' },
]

export const seedRecords: Item[] = [
  { id: 'E14-01', name: '仓门签到', group: '界面', values: { syntax: 'ICU MessageFormat', source: 'Gale berth confirms {pilot} at {time, time, short}.', target: '风口泊位已确认{pilot}于{time, time, short}签到。' }, note: '头像侧的时间格式沿用源键。' },
  { id: 'E14-02', name: '任务收件通知', group: '任务日志', values: { syntax: 'ICU MessageFormat', source: 'Carry letter {letter} to {receiver} at {pier}.', target: '把信件{letter}送到{pier}。' }, note: '交接人是独立变量，不能由地点替代。' },
  { id: 'E14-03', name: '甲板货箱清点', group: '任务日志', values: { syntax: 'ICU MessageFormat', source: '{count, plural, =0 {Nothing to hand in} one {One crate for {owner}} other {# crates for {owner}}}', target: '{count, plural, =0 {没有可交付的货箱} other {交付给{owner} #箱}}' }, note: '简中允许复数字类并入 other，保留精确零值。' },
  { id: 'E14-04', name: '技师对白分支', group: '对白', values: { syntax: 'ICU MessageFormat', source: '{role, select, engineer {{tools, plural, one {Tool {tool}} other {# tools beside {tool}}}} other {See {guide}.}}', target: '{role, select, engineer {{tools, plural, other {{tool}旁有#件工具}}} other {请见{guide}。}}' }, note: '技师分支内还需要核对工具计数。' },
  { id: 'E14-05', name: '回合通告', group: '界面', values: { syntax: 'printf', source: 'Round %1$d of %2$d. Wind %3$s.', target: '风向%3$s。第%1$d轮，共%2$s轮。' }, note: '译文需要保留第二个参数的整数类型。' },
  { id: 'E14-06', name: '舱壁文字样例', group: '对白', values: { syntax: 'ICU MessageFormat', source: 'Read the label \'{warehouse}\' before opening {crate}.', target: '打开{crate}前先读标签\'{warehouse}\'。' }, note: '标签中的英文花括号是显示文字。' },
  { id: 'E14-07', name: '资料面板开关', group: '界面', values: { syntax: 'ICU MessageFormat', source: '{state, select, open {View {entry}} other {Close {entry}}}', target: '{state, select, open {查阅 {entry}} other {关闭 {entry}}' }, note: '译文末尾应关闭最外层选择结构。' },
  { id: 'E14-08', name: '北堤航段比率', group: '界面', values: { syntax: 'printf', source: 'North dike %d%% surveyed', target: '北堤测绘完成%d%%' }, note: '双百分号表示字面百分号。' },
]
