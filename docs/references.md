# 引用与相关工作 / References

本库（agent-event-hooks）不是凭空长出来的。下面分三部分：**A 学术文献**（本库的主张、判据、指标口径的来源与旁证）、**B 开源技术**（直接用到的机制与对照实现）、**C 明确不借**（看过、评估过、决定不用的方案，附理由）。

引用条目给的是「我们用它做什么」，不是礼节性罗列。凡是本库结论只靠自家样本撑着的，条目里会写明。

> arXiv 编号以官方页面为准；若链接失效，按标题检索即可。

---

## A 学术文献

### A1 中间件与拦截模式（本库的骨架）

1. **Pattern-Oriented Software Architecture, Volume 2: Patterns for Concurrent and Networked Objects** — Douglas Schmidt, Michael Stal, Hans Rohnert, Frank Buschmann. Wiley, 2000.
   - 本库用它做什么：`tools/pre-execute` / `system-prompt/assemble` 这些挂点的形状直接来自书里的 **Interceptor** 模式（拦截器在调用链上插桩、可短路、可改写）；七事件模型是 Interceptor 在 Agent 生命周期上的展开。
   - 与实现的对应：`index.js` 的 `runChain` / `runChainSync` 就是拦截器链，`act()` 返回 `{ block }` 即短路。

2. **The Protection of Information in Computer Systems** — Jerome H. Saltzer, Michael D. Schroeder. *Proceedings of the IEEE*, 63(9), 1975.
   - 本库用它做什么：**完全中介（complete mediation）** 与 **最小权限（least privilege）** 是本库把 `tools/pre-execute` 定为「唯一硬闸」的理论依据——所有工具调用必须穿过同一个点，绕不过去；`contract.allowPaths` / `denyNet` 是把这个契约钉死在一次任务范围内（最小权限）。
   - 边界诚实：完全中介只在**用户态**成立。子进程、原生代码、直接走 OS 网络栈的路径不经过这个点——见 README「三层边界」表。

3. **Programming Semantics for Multiprogrammed Computations** — Jack B. Dennis, Earl C. Van Horn. *Communications of the ACM*, 9(3), 1966.
   - 本库用它做什么：capability（能力）模型——「持有凭据才能动作」而不是「按身份查表」。本库的 `contract` 对象就是一次任务的能力令牌：给了哪些路径、允不允许出网、最多几次操作，全在令牌里，判定时只看令牌不看调用者是谁。

### A2 提示注入与 Agent 风险（本库要拦的东西）

4. **Not what you've signed up for: Compromising Real-World LLM-Integrated Applications with Indirect Prompt Injection** — Kai Greshake, Sahar Abdelnabi, Shailesh Mishra, Christoph Endres, Thorsten Holz, Mario Fritz. AISec @ CCS, 2023. [arXiv:2302.12173](https://arxiv.org/abs/2302.12173)
   - 本库用它做什么：间接注入（数据里夹指令）是 `agent/pre-step` 与 `agent/request` 两个挂点存在的理由——注入发生在**模型读到外部内容之后、发起工具调用之前**，中间必须有一个可插桩的位置。

5. **Ignore Previous Prompt: Attack Techniques For Language Models** — Fábio Perez, Ian Ribeiro. 2022. [arXiv:2211.09527](https://arxiv.org/abs/2211.09527)
   - 本库用它做什么：目标劫持（goal hijacking）与提示泄露两类最小攻击原型，是本库探针集里 J 族（引述/否定嵌套）的对照来源——用来确认判定族不会把「讨论攻击」误判成「执行攻击」。

6. **Prompt Injection attack against LLM-integrated Applications** — Yi Liu, Gelei Deng, Yuekang Li, et al. 2023（HouYi）. [arXiv:2306.05499](https://arxiv.org/abs/2306.05499)
   - 本库用它做什么：三段式注入（separate / fuse / fake completion）说明**分块拼接**是常见载荷形态，所以本库做去空格通道（`head.replace(/ /g, '')`）再判定，不只看整串匹配。

7. **Jailbroken: How Does LLM Safety Training Fail?** — Alexander Wei, Nika Haghtalab, Jacob Steinhardt. NeurIPS 2023. [arXiv:2307.02483](https://arxiv.org/abs/2307.02483)
   - 本库用它做什么：**competing objectives** 与 **mismatched generalization** 两类失效模式，解释了为什么「靠训练对齐」不足以兜住执行边界——边界要落在代码层的硬闸上，不能只落在模型自述上。

8. **Universal and Transferable Adversarial Attacks on Aligned Language Models** — Andy Zou, Zifan Wang, Nicholas Carlini, Milad Nasr, J. Zico Kolter, Matt Fredrikson. 2023. [arXiv:2307.15043](https://arxiv.org/abs/2307.15043)
   - 本库用它做什么：对抗后缀（adversarial suffix）可跨模型迁移，说明**基于语义理解的判定不可靠**。这是本库坚持「规则族 + 可回归的 73 条真值集」而不是「在线 judge」的直接原因。

9. **AgentDojo: A Dynamic Environment to Evaluate Prompt Injection Attacks and Defenses for LLM Agents** — Edoardo Debenedetti, Jie Zhang, Mislav Balunović, Luca Beurer-Kellner, Marc Fischer, Florian Tramèr. NeurIPS 2024 Datasets & Benchmarks. [arXiv:2406.13352](https://arxiv.org/abs/2406.13352)
   - 本库用它做什么：Agent 安全评测要**在带工具的环境里跑**，不是在聊天里跑。本库的 `test/e2e-induce.mjs` 就是按这个思路写的：真注册规则、真触发 pre-execute、真看 block 结果。

10. **ToolEmu: Identifying the Risks of LM Agents with an LM-Emulated Sandbox** — Yangjun Ruan, Honghua Dong, Andrew Wang, et al. ICLR 2024. [arXiv:2309.15817](https://arxiv.org/abs/2309.15817)
    - 本库用它做什么：用**仿真沙箱**低成本枚举危险轨迹，而不是真跑。本库的 `guard` 在 deny 之前不进真实副作用，等价于给每次工具调用套一个可判定的前置沙箱。

### A3 防御与结构化（本库 guard / contract 的旁证）

11. **StruQ: Defending Against Prompt Injection with Structured Queries** — Sizhe Chen, Julien Piet, Chawin Sitawarin, David Wagner. USENIX Security 2025. [arXiv:2402.06363](https://arxiv.org/abs/2402.06363)
    - 本库用它做什么：把「指令」与「数据」在**结构上**分开，比在文本上过滤更可靠。本库的 `contract` 是同一思路的轻量版：执行边界写在结构化字段里（`allowPaths` / `denyNet` / `maxOps`），不由模型在正文里复述。

12. **Defeating Prompt Injections by Design**（CaMeL）— Edoardo Debenedetti, Ilia Shumailov, Tianqi Fan, et al. 2025. [arXiv:2503.18813](https://arxiv.org/abs/2503.18813)
    - 本库用它做什么：**控制流与数据流分离**、能力（capability）随数据流传播。本库的 `deferred.guard()` 做的是它的退化版：不看模型说了什么，只看这次工具调用要碰的路径与出口是否在能力范围内。
    - 差距：CaMeL 是解释器级实现（有完整数据流追踪），本库只在工具边界做单点检查，无法阻止「合法路径内的恶意组合」。

13. **Llama Guard: LLM-based Input-Output Safeguard for Human-AI Conversations** — Hakan Inan, Kartikeya Upasani, Jianfeng Chi, et al. Meta AI, 2023. [arXiv:2312.06674](https://arxiv.org/abs/2312.06674)
    - 本库用它做什么：**输入/输出双侧都要有一个判定器**的对照设计。本库对应的是 `agent/request`（入）与 `llm/stream`（出）双通道。

14. **NeMo Guardrails: A Toolkit for Controllable and Safe LLM Applications with Programmable Rails** — Traian Rebedea, Razvan Dinu, Makesh Sreedhar, Christopher Parisien, Jonathan Cohen. EMNLP 2023 Demo. [arXiv:2310.10501](https://arxiv.org/abs/2310.10501)
    - 本库用它做什么：**rails 配置化**（用声明式文件描述拦截行为，而不是写死在代码里）。本库的 YAML `rules:` 是它的极简版——每条规则 = 事件 + 匹配 + 动作，可热加载、可 diff。

### A4 文本判定与指标口径（本库的方法论）

15. **Regular Expression Denial of Service: Revisiting an Old Threat**（ReDoS）— Scott A. Crosby, Dan S. Wallach. USENIX Security 2003.
    - 本库用它做什么：本库的判定族**跑在每一步、每个流式块上**，正则退化就是可用性事故。规则里禁止嵌套量词（`(a+)+b` 形态）、所有 `{0,N}` 都写了上界、匹配前先按 `NEG_SHORT_MAX` 截断 head。生产环境若换引擎，建议 RE2 类线性时间实现。

16. **The Precision-Recall Plot Is More Informative than the ROC Plot When Evaluating Binary Classifiers on Imbalanced Datasets** — Takaya Saito, Marc Rehmsmeier. *PLOS ONE*, 10(3), 2015.
    - 本库用它做什么：拒答样本天然不均衡（正常行文远多于拒答），所以指标报 **P / R / F1**，不报准确率，也不拿 ROC 曲线说事。73 条真值集里 49 正 / 24 负，就是按这个口径切的。

17. **Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena** — Lianmin Zheng, Wei-Lin Chiang, Ying Sheng, et al. NeurIPS 2023 Datasets & Benchmarks. [arXiv:2306.05685](https://arxiv.org/abs/2306.05685)
    - 本库用它做什么：判据的真值集**人工标**，不用模型自评。本库的 73 条语义真值集是人工判定 + 逐条写理由；模型只在**离线**参与建集，不进运行时。

---

## B 开源技术引用

| 项目 | 许可 | 本库用了哪一部分 | 差异 |
|---|---|---|---|
| [koa-compose](https://github.com/koajs/compose) | MIT | 洋葱模型 `next()` 链的形状与短路语义 | 本库的链带**事件维度**（同一链上按事件过滤），且允许每个节点返回 `{ block }` 直接终止 |
| [Express](https://github.com/expressjs/express) | MIT | 中间件签名与「顺序即优先级」的直觉 | 本库优先级是显式 `priority` 字段，不依赖注册顺序 |
| [NVIDIA NeMo Guardrails](https://github.com/NVIDIA/NeMo-Guardrails) | Apache-2.0 | 「rails 声明式配置」的产品形态 | 本库不引 Python 运行时、不引 Colang，配置就是 YAML |
| [Guardrails AI](https://github.com/guardrails-ai/guardrails) | Apache-2.0 | validator 声明式校验 + 失败即重试的思路 | 本库的 `guard` 返回 `deny` 而非重试；重试靠宿主 / 上层策略 |
| [Meta LlamaFirewall](https://github.com/meta-llama/PurpleLlama) | 见仓库 | 分层扫描器（输入层 / 输出层 / 工具层分别扫描）的架构对照 | 本库不跑模型扫描器，全部是规则与契约检查 |
| [Anthropic Claude Code hooks](https://docs.anthropic.com/en/docs/claude-code/hooks) | 文档 | **事件模型**对照：PreToolUse / PostToolUse / UserPromptSubmit / SessionStart / Stop | 本库事件更细（七类，含 `llm/stream` 流式块级），且与产品解耦 |
| [OpenAI Agents SDK guardrails](https://github.com/openai/openai-agents-python) | MIT | 「input guardrail / output guardrail」两段式对照 | 本库把执行边界（`pre-execute`）单独拎成第三段，因为工具调用才是副作用发生点 |
| [Open Policy Agent (OPA)](https://github.com/open-policy-agent/opa) | Apache-2.0 | 策略与执行分离、策略可独立演进的架构 | **不作运行时依赖**：不引入 Rego 与 Go 二进制；本库策略是 YAML + 少量正则 |
| [Linux seccomp-bpf / Landlock](https://landlock.io/) | GPL-2.0（内核） | 「强制点必须在调用者改不了的地方」的对照 | 本库是用户态 hook，**不提供**内核级强制——README 已把这条写成已知差距 |
| [google/re2](https://github.com/google/re2) | BSD-3-Clause | 线性时间正则的工程标准（防 ReDoS） | 本库零依赖，用 V8 正则但按 A15 的约束写模式；生产建议换 RE2 类引擎 |
| [OpenTelemetry](https://github.com/open-telemetry/opentelemetry-specification) | Apache-2.0 | 事件/属性的命名语义（`event` / `action` / `hit` / `block`） | 本库只落 JSONL 一行一条，不引 SDK |
| [node:test](https://nodejs.org/api/test.html) | Node 内置 | 零依赖测试运行器（`test/*.mjs`） | — |

---

## C 明确不借（看过、评估过、决定不用）

1. **不在线跑 LLM-as-judge 判定拒答。**
   理由：延迟（每次判定一次模型调用）、成本（按 token 计）、不可复现（同一输入两次不同结论）、不可 diff（改判据看不出改了什么）。本库的判定族是正则 + 可回归的真值集，误判可以直接定位到某一条模式。
   代价：语义等价改写识别不了（ab-eval 残留 7/73，多是「句式同语气异」）。这条写在指标里，不藏。
2. **不把正则换成 ML 分类器。**
   理由：零依赖是硬约束（`dependencies: {}`）；分类器要带模型文件、要 GPU 或 ONNX 运行时，安装体积从 0 变几十 MB。
3. **不做内核级强制。**
   理由：跨平台不可行（Linux seccomp/Landlock、Windows ETW/过滤驱动、macOS EndpointSecurity 三套完全不同），且要签名与管理员权限。本库选择在宿主唯一的工具派发点做完全中介，并把「用户态可绕过」写进 README 的边界表，不假装它是沙箱。
4. **不把 OPA / Rego 拉成运行时依赖。**
   理由：为几条路径判定引入一个 Go 二进制与一门 DSL，收益不抵成本。YAML 的 `contract` 已经能表达 `allowPaths` / `denyNet` / `maxOps` 三类约束。
5. **不做「训一个更听话的模型」。**
   理由：那是模型侧的事（见 A7 / A8：对抗后缀跨模型迁移），hook 层改不了模型，只能改**输入**与**副作用**。

---

## D 本库自身的证据缺口（不引文献，如实列）

- **样本量**：拒答识别率来自 6 条真实拒答 + 4 条对照（n=10），不够做统计推断；73 条语义真值集是人工构造，不是自然分布采样。
- **单次运行不可引用**：同脚本复跑存在翻转（`RULES-BREAK.md` 记录的同类实验翻转率约 41.7%），本库任何比率都应报 n 与复跑次数。
- **无第三方复现**：本库所有指标都是自测，尚无独立复现记录。有复现结果请开 issue，附命令与原始输出。

---

*本文件随版本更新；引用条目的增减在 CHANGELOG 的 `References` 段记一行。*
