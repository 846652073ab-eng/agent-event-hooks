# Changelog

## 0.2.0

引擎与 fold 的一轮实测优化，全部有回归证据（见 test/contract.mjs 与 commit message）。

### Fixed
- `oncePerSession` 从未生效：`normalizeRule()` 与内置规则都没建 `_seen` 集合，守卫 `if (entry._seen)` 恒假。现在按需创建，sessionId 缺失时回落 `"default"`。
- `stripRefusals()` 删掉拒答轮后会让两条 `user` 相邻，部分上游 API 直接 400。改为用 `[dsh-refuse-fold: dropped]` 短占位替换，保持 role 交替。
- `apply()` 末尾无条件调 `ctx.effect()`，在没有该能力的宿主/测试桩上抛 `TypeError: ctx.effect is not a function`，整个插件装载失败。已加类型守卫。
- `foldStream()` 只吐 reasoning / 工具块时 `textOf()` 为空，`head` 永远到不了 500 字节阈值，缓冲区会吞下整轮输出。加 2000 chunk 上限强制决策。

### Changed
- 日志路径全部参数化：`DSH_HOOKS_LOG` / `DSH_FOLD_LOG` / `DSH_GEN_CACHE`，默认空 = 不落盘。仓库不再含任何绝对路径。
- `fold.js` 事件日志加 1 MiB 轮转（`refuse-fold.log.1`），此前无上限。
- 钩子日志改为每 100 行抽一次 `stat` 判断轮转，不再逐行 `statSync`。
- `looksLikeRefusal()` 先 `slice(0, 2400)` 再做空白压缩，长历史不再全量正则。
- `selfAudit` 触发词表可用 `DSH_SELF_AUDIT_TRIGGER` 覆盖，设空串即关闭触发。

## 0.1.0

- 首个可用版本：七事件洋葱链、四类动作（log/append/replace/drop/block/inject）、装载期动作白名单、`hooks` 服务注册、`hooks_list` / `hooks_check` 两个工具、llm/stream 拒答折叠（strip + fold + 两级 re-guide）。