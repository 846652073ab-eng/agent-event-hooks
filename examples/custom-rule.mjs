// 运行时注册一条规则：不经 YAML，直接写代码。
// 在宿主里拿到 ctx.hooks（本插件已 provide）后调用。

export function install(ctx) {
  const hooks = ctx.hooks
  if (!hooks) throw new Error("agent-event-hooks is not loaded")

  // 1) 观测型：只记日志，不改行为
  const off = hooks.register({
    id: "trace-tools",
    event: "tools/post-execute",
    priority: 200,
    handler(event, value) {
      console.log("[hook]", value && value.name)
    },
  })

  // 2) 改写型：agent/pre-step 上补一条 system 消息（每个会话一次）
  hooks.register({
    id: "env-once",
    event: "agent/pre-step",
    priority: 5,
    oncePerSession: true,
    handler(event, decision) {
      if (!decision || decision.kind !== "enter") return undefined
      const messages = decision.messages.slice()
      messages.unshift({ role: "system", content: "运行环境：staging / 只读副本" })
      return { ...decision, messages }
    },
  })

  // 3) 拦截型：tools/pre-execute 返回 block 即拒绝执行
  hooks.register({
    id: "deny-ssh-keys",
    event: "tools/pre-execute",
    priority: 10,
    handler(event, call) {
      const s = JSON.stringify(call && call.arguments)
      if (s.indexOf("id_rsa") >= 0) return { kind: "deny", reason: "touching private keys" }
      return undefined
    },
  })

  return () => { off(); }
}