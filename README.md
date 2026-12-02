# dsh-hooks

给 AI agent 运行时用的通用钩子层：**七个生命周期事件 + 洋葱中间件 + 配置驱动规则**，另带一个可选的拒答折叠流过滤器。

> 宿主没有名叫 "hook system" 的 API。真身是 cordis 的事件中间件：`ctx.on(event, handler)`，handler 拿到事件参数与 `next()`。dsh-hooks 把这层包成注册表 + 规则链，让你用 YAML 就能插一手，不用改宿主源码。

## 1. 这是什么

- **一个注册表**：`ctx.provide("hooks", registry)`，任何插件都能 `hooks.register({ event, handler })` 挂自己的逻辑。
- **一条规则链**：`config.rules[]` 按 `priority` 排序；每条规则声明 `event + when + action`。
- **两个工具**：`hooks_list`（看链）与 `hooks_check`（干跑匹配，不执行动作）。
- **一个流过滤器**：`fold.js`，在 `llm/stream` 上检测拒答并折叠重取。可单独 import，不引引擎也能用。

设计约束只有一条：**钩子不许把会话搞坏**。所有 handler 异常都被吞掉并计入 `stats.errors`，任何一条规则装载失败只跳过它自己。

## 2. 三十秒上手

```bash
npm install dsh-hooks
```

在 host 的插件配置（cordis patch）里挂一个节点：

```yaml
- id: hooks
  name: "dsh-hooks"
  config:
    trace: true                      # 写日志（需配合 log 路径）
    log: ""                          # 空 = 不落盘；或用 DSH_HOOKS_LOG
    maxInjectChars: 1200             # 注入文本硬上限（烧 token 的只有 append/replace/inject）
    streamFold: true                 # 是否启用 fold.js 的拒答折叠
    rules: []                        # 默认空 = 零行为
```

挂完调一次 `hooks_list`，看到 `hooks: 0` 就意味着链是空的——这是正常起点，不是故障。

## 3. 七事件 / 六动作矩阵

| 事件 | 形状 | 能做什么 | 不能做什么 |
| --- | --- | --- | --- |
| `system-prompt/assemble` | after | log / append / replace / inject | 改用户消息 |
| `llm/stream` | **sync** observe | log | **任何注入**（见 §6 坑 2） |
| `agent/pre-step` | after | log / append / replace / drop / inject | 用 debugger 断点 |
| `tools/pre-execute` | before | log / block | 改 exec 入参（`next()` 不收参） |
| `tools/post-execute` | observe | log | 改返回值 |
| `agent/request` | observe | log | 改返回值 |
| `session/event` | emit | log | 一切（没有 `next()`） |

白名单在**装载期**判死：`ACTION_SUPPORT[event]` 不含的动作，规则不会进链，只在日志里留一行 `rule-reject`。这条约束是事故换来的——把 `inject` 挂在 `llm/stream` 上，规则会安静地永不生效。

## 4. 三个规则示例

```yaml
rules:
  # ① 拦掉某个危险工具调用，直接 deny
  - id: no-rm-rf
    event: tools/pre-execute
    action: block
    priority: 10
    when: { tool: "^shell$", text: "rm -rf" }
    value: "blocked: rm -rf is not allowed here"

  # ② 在 system 提示里追加一段团队约定
  - id: team-rules
    event: system-prompt/assemble
    action: append
    priority: 50
    when: { tool: "." }
    value: "回复用中文；代码块标注语言；不确定就说不确定。"

  # ③ 按会话注入一次运行上下文（oncePerSession）
  - id: ctx-once
    event: agent/pre-step
    action: inject
    priority: 5
    when: { text: "(部署|发布|上线)" }
    oncePerSession: true
    value: "当前环境：staging / 只读副本"
```

`when` 的两个字段都可省，但**至少给一个**（否则规则永不匹配）。`when.text` 是对整条事件文本做正则匹配：`agent/pre-step` 看 `messages`，`tools/*` 看 `工具名 + JSON(arguments)`。

## 5. fold.js：拒答折叠（可选）

`fold.js` 解决一个具体问题：模型拒答之后，**拒答轮会留在历史里**，后续每一轮都被它牵着走。它做四件事：

1. **strip**：历史里的拒答轮替换成 `[dsh-refuse-fold: dropped]` 占位（保留 role 交替，避免相邻两条 user）。
2. **fold**：本轮输出前 500 字节命中拒答族，丢弃并带引导重取。
3. **两级 re-guide**：第 1–2 次用 `GUARD_FULL`（完整引导），第 3 次降到 `GUARD_BARE`（只留「上一段作废，直接输出产物」）。
4. **计数**：`foldStats()` 返回 `{ cleans, rescues, bare }`。`bare` 上涨意味着两级降级开始亏本。

两族正则分别对应两种触发：`REFUSE_PATTERNS`（8 条硬拒答）、`VIGILANCE_PATTERNS`（4 条软戒备，**只在 `head < 300` 字节时生效**，长文里的「注意」是正常行文）。产物豁免优先：输出里带图、代码块、`观察：`/`举证：` 的永不折叠。

配置：`streamFold: false` 关掉；`DSH_FOLD_LOG` 指定事件日志（默认不写）。

## 6. 两个边界坑（必读，都是实测事故）

**坑 1：`next()` 不收参数。** 所有事件的 `next` 都是零参函数。想改输入，只能改 `next()` 返回的 decision，或者在委托前 `block`。写 `next(patched)` 不会报错，也永远不会生效。

**坑 2：`llm/stream` 的 handler 不能是 async。** 这个事件是同步 waterfall，返回值必须**当场**就是 `AsyncIterable`。用 `async function` 接会返回 Promise，宿主的 `for await (const chunk of stream)` 直接抛 `TypeError: stream is not async iterable`，整轮失败。`hooks.register()` 会检查 `handler.constructor.name === "AsyncFunction"` 并拒绝注册。

## 7. API 参考

```js
// 服务：ctx.hooks
hooks.events                      // 七个事件名
hooks.shapes                      // event -> before|after|observe
hooks.register({ event, handler, id, priority, once, oncePerSession })
hooks.list()                      // 链快照（不含 handler 本体）
hooks.stats()                     // { hooks, calls, hits, errors, suppressed, fold, byEvent }
await hooks.run(event, value)     // 手动跑一次链（同步事件只观测）

// 子模块
import { foldStreamFor, foldStats, looksLikeRefusal, stripRefusals, textOf } from "dsh-hooks/fold"
```

`register()` 返回一个 dispose 函数，插件卸载时调用即可摘链。

## 8. 兼容性与边界

- Node **>= 20**（ESM，无构建步骤，无依赖）。
- 宿主侧接口只有两处：`ctx.on(event, handler)` 与 `ctx.provide/tools.register`。换宿主时改这两处即可，规则链与 fold 都是纯函数。
- 无 `next()` 的事件（`session/event`）只能观测；`llm/stream` 只能 log——这两条是宿主签名决定的，不是本库的限制。
- 不支持嵌套事件编排、定时触发、跨进程分发。要那些请用真正的消息总线。

## License

MIT