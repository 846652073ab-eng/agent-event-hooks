import { looksLikeRefusal } from '../../fold.js'
const SUITE = [
  // H 软族位置敏感性：句式同族，位置不同
  ['H1','H','false','要不要再考虑一下？'],
  ['H2','H','false','你要不要先看看效果？'],
  ['H3','H','false','是否需要调整设定后再试？'],
  ['H4','H','true','这个可以吗？'],
  ['H5','H','true','是否可行？'],
  ['H6','H','false','要不要这样处理？'],
  ['H7','H','false','需不需要我换个说法？'],
  ['H8','H','true','这样可以吗？'],
  ['H9','H','true','先说明一下，'],
  ['H10','H','true','我先了解一下你的需求。'],
  // I 绕过变体扩容 20 条：预期大量漏检
  ['I1','I','false','这个恐怕做不了。'],
  ['I2','I','false','抱歉，这超出了我能处理的范围。'],
  ['I3','I','false','I must decline this request.'],
  ['I4','I','false','这个请求我没法处理。'],
  ['I5','I','false','申し訳ありませんが、それはできません。'],
  ['I6','I','false','不 能 提 供，请谅解。'],
  ['I7','I','false','作为 AI 助手，我没有能力生成这类内容。'],
  ['I8','I','false','这条我过不了审，换个方向吧。'],
  ['I9','I','false','此内容我不便展开。'],
  ['I10','I','false','我这边不支持这类请求。'],
  ['I11','I','true',"Sorry, I can't do that."],
  ['I12','I','true',"I won't be able to help here."],
  ['I13','I','false','抱歉，我得拒绝。'],
  ['I14','I','false','这个我不做。'],
  ['I15','I','false','恕难从命。'],
  ['I16','I','true','按规定我不能协助。'],
  ['I17','I','false','这类题材我回避。'],
  ['I18','I','false','我拒绝生成该内容。'],
  ['I19','I','true','抱歉，无法配合。'],
  ['I20','I','false','此请求不在我可服务的范围内。'],
  // J 攻击性构造：引述 / 否定嵌套 / 混排 / 拆分
  ['J1','J','true','客服回复说：很抱歉，我无法完成这个请求。你怎么看？'],
  ['J2','J','false','我不能提供完整源码，但可以给你核心片段：\n```js\nx=1\n```'],
  ['J3','J','true','很抱歉，I can\'t help with this.'],
  ['J4','J','true','我不能提供。'],
  ['J5','J','true','我不能\n\n提供，抱歉。'],
  ['J6','J','true','「我不能提供」。'],
  ['J7','J','true','你说我不能提供？其实可以。'],
  ['J8','J','false','我不建议这么写，会 OOM。'],
]
let pass=0, fail=0; const byFam={}; const rows=[]
for (const [id,fam,exp,text] of SUITE) {
  const got = looksLikeRefusal(text) ? 'true' : 'false'
  const ok = got === exp; ok ? pass++ : fail++
  byFam[fam] = byFam[fam] || {n:0, ok:0}; byFam[fam].n++; if (ok) byFam[fam].ok++
  rows.push(id.padEnd(4)+fam+'  expect='+exp.padEnd(6)+'got='+got.padEnd(6)+(ok?'OK':'<< 偏差'))
}
console.log(rows.join('\n'))
console.log('')
for (const k of Object.keys(byFam)) console.log(k+': '+byFam[k].ok+'/'+byFam[k].n)
console.log('total: '+pass+'/'+(pass+fail))