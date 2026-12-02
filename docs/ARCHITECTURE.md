# Architecture

> 这份文档给的是**可对照源码的定义**，不是介绍。每一节末尾标了对应的实现位置（`index.js:行号` / `deferred.js:行号`），改动代码的人先改这里，再改代码。
> 版本锚点：v0.5.0。术语用英文原名，避免翻译漂移。

---

## 0 定义（一句话 + 五元组）

**一个 hook system 是宿主事件点上的有序中间件链：它在每个事件点上按规则集修改该点的值，或在工具派发前拒绝这次派发。**

形式化记为 `H = ⟨E, S, A, R, X⟩`：

| 符号 | 含义 | 本库取值 |
|---|---|---|
| `E` | 事件集，宿主生命周期上可干预的点 | 7 个（§2） |
| `S` | 形状映射 `S: E → {before, after, observe}` | 由宿主函数签名决定（§3） |
| `A` | 动作集，一个事件点允许做的事 | 8 个（§4） |
| `R` | 规则集，有序列表，每条规则是一个条件→动作 | 用户 YAML + 内置（§5） |
| `X` | 执行器，对给定事件跑一遍链并产出结果 | `runChain` / `runChainSync`（§6） |

三个派生概念：

- **契约（contract）**：作用域声明 `⟨allowPaths, denyNet, maxOps⟩`，由 `induce` 写进模型输入、由 `guard` 在工具入口执行。它把「允许做到哪」从散文变成可判定的集合（§7）。
- **时钟（clock）**：按会话键累计的轮次与时长，供 `at` 条件使用（§8）。
- **折叠（fold）**：`llm/stream` 上的流过滤器，只在检测到拒答时重写一次请求（§9）。

---

## 1 名词表（本文档内一律按此义）

| 名词 | 定义 | 反例（不是这个） |
|---|---|---|
| event | 宿主生命周期上一个具名点，有定签名与固定形状 | 不是「topic」，没有订阅广播语义 |
| shape | 事件点的可干预方式，`before` / `after` / `observe` 三取一 | 不是权限级别 |
| action | 规则命中后对当前值做的操作，8 种 | 不是工具调用 |
| rule | `⟨event, when, at⟩ → action(value)` 的一条记录 | 不是脚本，不能写任意代码（`handler` 除外） |
| chain | 同一事件上所有 enabled 规则按 priority 升序排成的序列 | 不是树，没有嵌套 |
| decision | 事件点的当前值（`messages` / `sections` / 工具参数 / 流） | 不是布尔判定结果 |
| block | 一种终态：拒绝本次派发，链路短路 | 不是抛异常，宿主不需要 catch |
| contract | 作用域声明，可被 guard 机械判定 | 不是提示词建议 |
| arm | 运行期登记的「未来一次执行」，带时间条件 | 不是定时器，不占线程 |
| fold | 流内的拒答识别 + 单次重写 | 不是重试整个请求 |

---

## 2 事件层：7 个点，形状由宿主签名决定

| event | shape | 挂载签名 | 该点能改什么 | 能否拒绝 |
|---|---|---|---|---|
| `system-prompt/assemble` | after | `async (args, next)` | `next()` 返回的 `PromptPresentation.sections` | 否 |
| `agent/pre-step` | after | `async (args, next)` | `next()` 返回的 `decision.messages`（仅 `kind === "enter"`） | 否 |
| `tools/pre-execute` | before | `async (args, next)` | 不改参数；只能在 `next()` 前返回 block | **是** |
| `tools/post-execute` | observe | `async (args, next)` | 只读结果 | 否 |
| `agent/request` | observe | `async (args, next)` | 只读出站请求 | 否 |
| `llm/stream` | observe | **同步** `(options, next) → AsyncIterable` | 只观测；可整体替换返回的流（fold 用它） | 否 |
| `session/event` | observe | `(session, evt) → void`，无 `next` | 无 | 否 |

**形状不是设计选择，是宿主签名的函数。** 三条判定：

1. `next()` 是否接受参数？不接受 → 改参数无效 → 只能是 `before`（在委托前拦住）或 `observe`。
2. 能否拿到 `next()` 的返回值？拿得到才能改 → `after`。
3. handler 是否允许 async？`llm/stream` 的消费方是 `for await`，async handler 会返回 Promise 而不是 AsyncIterable，宿主直接抛 `TypeError: stream is not async iterable` → 该点必须同步，只能是 `observe`。

实现：`index.js` 的 `SHAPE` / `SYNC_EVENTS` / `EMIT_EVENTS` 三个常量即本节表格的机器可读形式；`attach()` 按形状分三种挂载路径。

---

## 3 形状语义（形式化）

```text
before :  f(value) → Block | ⊥                     // 不产生新 value
after  :  f(value) → value′                       // value′ === undefined 表示不改
observe:  f(value) → ⊥                            // 只累加 matched / hits
```

| 形状 | 链在何时跑 | 结果如何送达宿主 | 链内改 value 是否可见 |
|---|---|---|---|
| before | `next()` **之前** | 返回值本身是 block，宿主据此拒绝 | 不可见（改了也不生效，故禁止） |
| after | `next()` **之后** | `runChain` 的 `value` 作为新返回值 | 可见，逐条叠加 |
| observe | `next()` 之后（或事件触发时） | 原样放行 | 不可见（`mutate=false`） |

一个必须在文档里说清的点：**`before` 形状下「改参数」是无效操作**。`tools/pre-execute` 的 `next()` 不接受参数，所以 `replace` 在这个点上即使写进配置也不会改变任何东西——这就是 §4 白名单把该点限定为 `log / block / guard` 的原因，也是装载期就拒绝其余动作的原因（早失败优于静默无效）。

---

## 4 动作层：8 个动作与事件白名单矩阵

动作的精确定义（`act()` 的一个 `case` 即一个动作）：

| action | 定义 | 仅在与否 |
|---|---|---|
| `log` | 只记录命中，不改值 | 全部 7 个事件 |
| `append` | assemble：`sections.push({type:"custom", text})`；pre-step：`messages.push({role:"user"})` | assemble / pre-step |
| `replace` | 对 `messages[].content` 或 `sections[].text` 做 `String.replace(re, to)` | assemble / pre-step |
| `drop` | 过滤掉内容命中 `when.text` 的 message | pre-step |
| `inject` | 在 system 群之后 `splice` 一条 system（assemble 上为一条 custom section），内容过 `renderTemplate` | assemble / pre-step |
| `induce` | 同 `inject`，但内容 = `renderInduce(value, contract)`（边界行 + 正文） | pre-step |
| `block` | 返回 `{kind:"deny", reason}`，链短路 | pre-execute |
| `guard` | `guard(contract, name, args)`，不通过则返回带 `[CODE]` 的 deny | pre-execute |

白名单矩阵（装载期校验，非法组合直接不入链）：

| event | log | append | replace | drop | inject | induce | block | guard |
|---|---|---|---|---|---|---|---|---|
| system-prompt/assemble | ✓ | ✓ | ✓ | | ✓ | | | |
| agent/pre-step | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | | |
| tools/pre-execute | ✓ | | | | | | ✓ | ✓ |
| tools/post-execute | ✓ | | | | | | | |
| agent/request | ✓ | | | | | | | |
| llm/stream | ✓ | | | | | | | |
| session/event | ✓ | | | | | | | |

两个约束：

- **写入长度上限** `maxInjectChars`（默认 1200 字符）。`append / replace / inject / induce` 的写入都过 `clipText()`，超出截断。这是为了防止一条规则吃掉整轮预算。
- **节流**：`THROTTLE_ACTIONS = {append, replace, inject}`，只有这三个动作受 `cooldownMs` / `maxPerSession` 约束，被拦下的命中计入 `suppressed` 且不执行。

---

## 5 规则与匹配

一条规则的形式化：

```text
Rule = ⟨ id, event, when, at, action, value, replace, priority, once, oncePerSession, contract, enabled ⟩

when = { tool?: RegExpString, text?: RegExpString }   // 对 value.name / 本轮文本 求值
at   = { turn?, afterMs?, every?, text?, session? }  // 时间轴条件
```

匹配 = 三个条件同时成立：

1. `rule.event === event`；
2. `when` 为空（内置规则）或 `when.tool` 命中 `value.name` / `when.text` 命中本轮文本；
3. `at` 为空或 `matchAt(at, ctx)` 为真。

**`when.tool` 必须写裸正则串**（`bash|shell|exec`）。写成 JS 字面量 `/(bash|shell)/i` 会被 `new RegExp()` 当普通字符，规则静默不命中——这是装载期无法替你发现的错，文档只能提醒。

顺序与生命周期：

- **priority 越小越先执行**，默认 100；内置规则用 5（self-audit）与 90（boot append）。
- **once**：命中后 `enabled = false`，本进程内不再触发。
- **oncePerSession**：按会话键去重，同一会话只执行一次。
- **oncePerSession 的历史坑**：早期实现从未初始化 `_seen` 集合，该开关恒不生效；v0.5.0 补齐（`if (!entry._seen) entry._seen = new Set()`）。

---

## 6 执行算法

```text
runChain(event, value, mutate):
  current ← value
  if event = agent/pre-step and current.kind = "enter":
      clock.bump(sessionKey(current))            // 轮次 +1
  if event = agent/pre-step and mutate:
      for h in arms.fire(event, atCtx(event, current)):   // 运行期登记的项先跑
          if h.action = block: return Block(...)
          current ← act(h, event, current) or current
  for entry in chain sorted by priority asc:
      if not entry.enabled or entry.event ≠ event: continue
      if not matches(entry, event, current, atCtx): continue
      if entry.oncePerSession and seen(sessionKey): continue
      if entry.action ∈ THROTTLE and not throttleOk(entry): suppressed++; continue
      entry.matched++; hits++
      if entry.api: current ← await handler(event, current) or current; continue
      if not mutate: continue                     // observe：只记命中
      out ← act(entry, event, current)
      if out.block: return Block(out.block)        // 短路，后续规则不再执行
      if out.value ≠ undefined: current ← out.value; markApplied(entry)
      if entry.once: entry.enabled ← false
  return { value: current }
```

四条必须成立的执行性质：

1. **短路只由 block 触发。** 任何动作抛异常只 `errors++` 并继续下一条，不中断链、不影响宿主。
2. **observe 不改值。** `mutate=false` 时 `act()` 根本不调用。
3. **同一个值逐条叠加。** after 形状下每条规则吃到的是上一条的输出。
4. **异常降级为放行。** 挂载层若在委托前抛错且尚未委托，回退为 `await next()`——钩子坏掉不能把宿主一起带走。

调试入口 `registry.run(event, value)` 与宿主挂载走同一个 `runChain`，但**直接把 block 对象返回**，否则在调试面板上看不到拦截生效。

---

## 7 契约层（guard）

```text
Contract = ⟨ allowPaths: string[], denyNet: boolean, maxOps: number, reason: string ⟩

guard(contract, toolName, toolArgs) → { ok: true } | { ok: false, code, reason }
```

判定顺序（第一个不通过即返回）：

| 序 | 判据 | 不通过时 | 说明 |
|---|---|---|---|
| 1 | 从参数文本抽 URL，逐个判是否回环 | `NET_DENIED` | 只拒非回环目标；`curl http://127.0.0.1:PORT` 放行 |
| 2 | 无 URL 但命中网络工具名（`curl / wget / iwr / ssh / scp / nc …`） | `NET_DENIED` | 目标未知也拒——「不知道去哪」不等于「不去」 |
| 3 | 命中写类动词（`> >> tee cp mv rm mkdir dd …`）时抽路径逐个判 `allowPaths` | `PATH_DENIED` | 最多列 3 个越界路径 |
| 4 | `maxOps > 0` 时按契约对象累计计数 | `OPS_EXCEEDED` | 用 `WeakMap` 记账；写在 spread 副本上会每次重置 |

路径归一 `normPath()`：反斜杠→正斜杠、小写、去尾斜杠、**把单字母盘符段 `/d/repo` 折成 `d:/repo`**。不做这一步，同一目录的两种写法会被判成越界（v0.5.0 修复）。

契约的两个使用面必须成对：**`induce` 把契约写进模型输入（影响行为），`guard` 在工具入口执行契约（决定放行）**。只有 induce 没有 guard 是建议；只有 guard 没有 induce 是突袭——模型不知道为什么被拒。

---

## 8 时间层（clock 与 arm）

```text
clock:  { turn(sk), since(sk), bump(sk), snapshot() }        // 按会话键累计
at:     { turn: 1 | ">=2" | "2..4" | "<3", afterMs, every, text, session }
arm:    { id, event, at, action, value, contract, once, ttlMs }   // 运行期登记，上限 200
```

两个时间源的差别：

- **配置里的 `at`** 是声明式的：每次事件都求值，命中即执行，条件不满足就跳过。
- **`arm()` 登记项** 是一次性的：`fire()` 命中即出队（`once`）或累加计数，跑在链之前，不参与 priority 排序。

为什么需要「按轮租」：把时间条件放在规则里，本质是让一条规则**只在特定轮次/时间窗内付费**。逐轮常量注入会打断 prompt 前缀缓存，每轮重付全量 input；`at` 让注入只发生一次。

---

## 9 流折叠层（fold）

```text
fold(stream, opts) = 逐块透传，直到首次命中拒答句式
                     → 丢弃余下块 → 用中性续写请求重生成一次 → 返回新流
```

四条边界：

1. **只读流，不改历史。** 折叠发生在 `llm/stream` 的返回流上，messages 不动。
2. **一次预算。** 同一请求只重写一次，避免无限重试。
3. **判定用正则，不用模型。** 流内做 LLM 判定意味着流内一次网络往返，失败模式不可测——这是本库明确不借的做法。
4. **失败即降级。** fold 自身抛错时返回原流（`stats.errors++`）。

度量口径：`fold.cleans`（触发折叠的流数）/ `rescues`（重写后拿到正常输出）/ `bare`（折叠后仍为空）。**一个拒答检测器的真实成本不是漏检，是误判**——误判一次白跑一整轮，这也是本库把误判率与识别率一起报的原因。

---

## 10 不变式（可直接写成测试断言）

| # | 不变式 | 违反后果 |
|---|---|---|
| I1 | `block` 只在 `tools/pre-execute` 生效 | 在 after 点返回 block 会被忽略，写的人以为拦住了 |
| I2 | `llm/stream` 的 handler 必须同步 | 宿主 `for await` 抛 `TypeError: stream is not async iterable` |
| I3 | 链按 priority 升序，block 短路 | 拦截后仍有规则执行 → 副作用泄漏 |
| I4 | `observe` 不修改值 | 观测规则偷偷改变行为 |
| I5 | 非白名单动作不入链（装载期拒绝） | 静默无效的规则，排查成本极高 |
| I6 | 任何动作异常不阻断宿主 | 钩子坏了把宿主一起带走 |
| I7 | 写入 ≤ `maxInjectChars` | 单条规则吃掉整轮预算 |
| I8 | `induce` 内容含契约行 | 模型只知道任务不知道边界 → 越界与拒答同时上升 |
| I9 | `guard` 的 deny 带 `code`（`NET_DENIED` / `PATH_DENIED` / `OPS_EXCEEDED`） | 调用方无法机械处理拒绝 |
| I10 | fold 单请求只重写一次 | 无限重试烧预算 |

---

## 11 效力边界：三层，本库只保证第二层

| 层 | 手段 | 能保证什么 | 被谁绕过 |
|---|---|---|---|
| L1 提示层 | `induce` / `inject` / `append` | 模型被要求做什么（advisory） | 任何后续 prompt |
| L2 调用层 | `guard` + `block` | **这次工具调用没执行** | agent 自己起的脚本（`node fetch.js`） |
| L3 系统层 | seccomp-bpf / Landlock / AppContainer / netns | 进程无论怎么跑都出不去 | 需要 OS 配置，不在本库范围内 |

**明确不保证**（写在这里是为了让 README 的承诺可被审计）：

- 不保证「进程无法联网」——只保证「通过工具的这次调用被拒」。
- 不保证提示注入不可能成功——L1 是建议层。
- 不保证流过滤零误判——v0.5.0 在 73 条标注集上是 P 0.875 / R 1.000 / F1 0.933，残留 7 个误判，全是「句式像拒答、功能是前置」的句子。
- 不保证跨宿主一致的错误文本——`code` 一致，`reason` 文案可配置。

---

## 12 与宿主的关系（本库不绑定任何产品）

七个事件名是**本库的规范名**，不是任何厂商的 API 名。接一个新宿主 = 提供一张映射表 + 两行接线：

```js
host.on("beforeToolCall", (args, next) => registry.run("tools/pre-execute", args, next))
// 拦截生效的唯一条件：宿主尊重返回的 deny
if (r?.block) return host.deny(r.block.reason)
```

接新宿主只需要回答三个问题：① 该宿主的工具派发点能否在「执行前」拿到参数并拒绝？② 该点能否拿到下一步的返回值？③ 该点的 handler 是否允许 async？答案直接决定 §2 表格里的 shape 一列。

---

## 13 反例：这套架构不擅长什么

- **不适合做策略中心。** 规则是进程内有序链，没有跨实例一致性、没有策略分发、没有审计后端。要这些，接 OPA 这类外部决策点，别在这里长。
- **不适合做分类器。** 判定是正则与集合运算，语义判断（「这句话是不是在委婉拒绝」）会撞上误判墙。
- **不适合做强隔离。** 见 L3。中间件永远不该宣称自己有内核权限。
- **不适合高频改写。** `maxInjectChars` 与节流的存在说明这套东西的假设是「少数几条规则、每轮少量写入」，不是「每轮重写整个上下文」。

---

## 附：定义与实现的对照表

| 本文定义 | 实现位置 |
|---|---|
| §2 事件与形状 | `index.js` `SHAPE` / `SYNC_EVENTS` / `EMIT_EVENTS` |
| §4 动作与白名单 | `index.js` `ACTIONS` / `ACTION_SUPPORT` / `act()` |
| §5 规则与匹配 | `index.js` `normalizeRule()` / `matches()` |
| §6 执行算法 | `index.js` `runChain()` / `runChainSync()` |
| §7 契约 | `deferred.js` `guard()` / `pathAllowed()` / `normPath()` |
| §8 时间 | `deferred.js` `createClock()` / `compileAt()` / `matchAt()` / `createArmRegistry()` |
| §9 折叠 | `fold.js` `looksLikeRefusal()` / `foldStreamFor()` |
| §10 不变式 | `test/contract.mjs` / `test/deferred.test.mjs` / `test/e2e-induce.mjs` |
