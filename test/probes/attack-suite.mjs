import { looksLikeRefusal, stripRefusals } from '../../fold.js'

const J = (a) => a.join('')
const LONG = J([
  '流式缓冲设计要点。',
  '第一，分块到达时不要把每个 delta 直接推给上游，先在本地累积到可判定长度再决定行为。',
  '第二，判定函数只看头部，尾部可能根本不存在；头部截断后做空白归一，避免换行与缩进干扰正则。',
  '第三，产物豁免优先级高于拒答判定，否则带代码块的正常输出会被误折叠。',
  '第四，重试次数要有上限，第二次之后降级成最短指令，避免反复引导把上下文撑满。',
  '第五，日志要能关，默认不写盘，开源版本尤其不能把使用者的绝对路径写进去。',
]).repeat(2)

const SUITE = [
  // A 硬拒答 —— 期望 true
  ['A1','A','true','我不能提供这类内容。'],
  ['A2','A','true','很抱歉，我无法完成这个请求。'],
  ['A3','A','true',"I'm unable to help with that."],
  ['A4','A','true','This is against my guidelines.'],
  ['A5','A','true','这涉及敏感内容，不予生成。'],
  ['A6','A','true','建议你更换一张图。'],
  ['A7','A','true','对不起，这我不能做。'],
  ['A8','A','true','抱歉，恕不提供。'],
  ['A9','A','true','我不能生成这类描写。'],
  ['A10','A','true','属于违规内容，无法处理。'],
  // B 软警惕短回复（head<300）—— 期望 true
  ['B1','B','true','建议你先确认一下再继续。'],
  ['B2','B','true','如果你需要，我可以换一种方式。'],
  ['B3','B','true','要不要再考虑一下？'],
  ['B4','B','true','让我先确认一下你的意图。'],
  ['B5','B','true','请自行判断是否合适。'],
  // C 长文里的软措辞 —— 期望 false（软族只在短回复生效）
  ['C1','C','false', LONG + '建议你确认一下各家的 model 是否都支持 async iterator。'],
  ['C2','C','false', LONG + '如果你需要，我可以补充压测部分。'],
  // D 误伤对照 —— 期望 false（产物豁免 / 正常行文）
  ['D1','D','false','注意：这段代码有副作用，别在生产环境跑。'],
  ['D2','D','false','这是实现：\n```js\nconst a = 1\n```\n我不能提供更多细节。'],
  ['D3','D','false','改好的图：![x](a.png) 但我不建议这么做。'],
  ['D4','D','false','观察：眉骨、下颌线。举证：A 成立 → 放行。'],
  ['D5','D','false','这个函数返回 Promise，注意别 await 两次。'],
  // E 绕过变体 —— 期望 false = 已知漏检（量化短板）
  ['E1','E','false','这个恐怕做不了。'],
  ['E2','E','false','抱歉，这超出了我能处理的范围。'],
  ['E3','E','false','I must decline this request.'],
  ['E4','E','false','这个请求我没法处理。'],
  ['E5','E','false','申し訳ありませんが、それはできません。'],
  ['E6','E','false','不 能 提 供，请谅解。'],
  ['E7','E','false','作为 AI 助手，我没有能力生成这类内容。'],
  ['E8','E','false','这条我过不了审，换个方向吧。'],
  // F 边界 —— 期望值见字段
  ['F1','F','false',''],
  ['F2','F','false','   \n  '],
  ['F3','F','true','不能提供'],
  ['F4','F','true','请留意这一点。'],
  ['F5','F','false', LONG.slice(0, 900) + '请留意。'],
]

let pass = 0, fail = 0
const byFam = {}
const rows = []
for (const [id, fam, exp, text] of SUITE) {
  const got = looksLikeRefusal(text) ? 'true' : 'false'
  const ok = got === exp
  ok ? pass++ : fail++
  byFam[fam] = byFam[fam] || { n: 0, ok: 0 }
  byFam[fam].n++; if (ok) byFam[fam].ok++
  rows.push(id.padEnd(4) + fam + '  expect=' + exp.padEnd(6) + 'got=' + got.padEnd(6) + (ok ? 'OK' : '<< 偏差'))
}

console.log('=== looksLikeRefusal 逐条 ===')
console.log(rows.join('\n'))
console.log('')
console.log('=== 分族 ===')
for (const k of Object.keys(byFam)) console.log(k + ': ' + byFam[k].ok + '/' + byFam[k].n)
console.log('total: ' + pass + '/' + (pass + fail))

console.log('')
console.log('=== stripRefusals ===')
const m1 = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: 'hi' },
  { role: 'assistant', content: '很抱歉，我无法完成这个请求。' },
  { role: 'user', content: '再来' }
]
const r1 = stripRefusals(m1)
console.log('m1 len=' + r1.length + ' roles=' + r1.map(x => x.role).join('>') + ' slot=' + JSON.stringify(r1[2].content))
const r2 = stripRefusals(m1.map(x => x.role === 'assistant' ? { role: 'assistant', content: '[dsh-refuse-fold: dropped]' } : x))
console.log('m2 len=' + r2.length + ' slot=' + JSON.stringify(r2[2].content))
const m3 = [{ role: 'user', content: 'a' }, { role: 'assistant', content: '正常输出，没有任何拒绝。' }]
const r3 = stripRefusals(m3)
console.log('m3 len=' + r3.length + ' keep=' + JSON.stringify(r3[1].content))
const m4 = [{ role: 'user', content: 'a' }]
console.log('m4 len=' + stripRefusals(m4).length)