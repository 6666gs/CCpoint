# 桌面版实测结果

环境：桌面版 19.56994.1，内置 Claude Code 2.1.355，macOS。

## 第一段（2026-12-22，只在一个会话里加载）

| 常量 | 取值 | 依据 |
|---|---|---|
| `SAVE_MODE` | `immediate` | 拼音输入时 `onInput` 只收到选定后的完整中文，没有半截拼音；每输入一次就重绘的文本框也没有丢字 |
| `FILL_MODE` | `prompt` | `$.prompt.fill` 返回 `isFilled: true`。返回的 `text` 是空的（插件读不到输入框内容），不能靠它判断。`isFilled: false` 时仍改为复制 |
| `JUMP_MODE` | `process-open` | `open claude://claude.ai/epitaxy/<编号>` 退出码 0，之后当前会话失去并重新获得焦点 |
| `TITLE_SOURCE` | `mcp` | `$.mcp.call('ccd_session_mgmt', 'get_session', { session_id })` 返回 JSON 文本，含 `title`、`state`、`link` |
| `CHILD_SOURCE` | `mcp` | 同一个工具：由其他会话开出来的会话带 `parentSessionId`；列表里是 `startedBy` |
| `USER_ORIGINS` | `composer`、`bridge` | 亲手发消息是 `composer`；`bridge` 是手机远程发送（按类型文件，未实测）；后台任务通知是 `task-notification` |
| `HAS_SESSION_STATE` | `true` | 收到 `busy` 和 `idle`；`waiting` 未实测 |

其他：

- 面板以 `dock` 方式停在对话旁边。
- `ccd_window` 的 `open_session_in`（`split`）也能用，会并排打开。暂不采用，因为从总览跳转时更适合直接切过去。
- `turn.complete` 能拿到回复原文。

## 第二段（2026-12-22，临时装进用户的 Claude，测完已删除）

| 常量 | 取值 | 依据 |
|---|---|---|
| `RESTORE_OK` | `true` | 点开休眠的旧会话，不发消息，0.7 秒内 `session.start` 触发，面板 `isPlaced: true` |
| `HOST_ID_STABLE` | `true` | 旧会话建于 12-07，Claude 于 12-22 16:12 重新启动，编号不变；全部会话的编号都与文件名一致。因此没有再单独做重启测试 |
| `WORKS_BEFORE_FIRST_MESSAGE` | `false` | 新会话在发出第一条消息之前没有可画的界面（`no-surface`）；发出后约 0.2 秒面板出现。按设计接受 |

要点：`$.ui.open` 返回 `isPlaced: false` 时面板并没有丢，界面接上后会自动画出来，不需要重试。

## 第三段（2026-12-22，正式插件装上后的实测）

- 切到别的会话再切回来，正在编辑的文字还在。
- 更正 `WORKS_BEFORE_FIRST_MESSAGE`：用户在还没发消息的新会话里写成了思维链，所以那时面板是能用的。之前“发出后才出现”的结论不成立。
- 没发消息就离开的新会话会被 Claude 丢弃（日志：`prewarm … discarded`），编号随之失效。直接在里面发出第一条消息，编号则保持不变。

## 总控窗口开发时的实测（2026-12-22）

- 插件文件夹改动后，空闲的会话约一分钟内自动换上新版；正在运行的等这一轮结束。
- 从插件调用 `ccd_session_mgmt.list_sessions`：`limit: 50` 返回约 3.2 万字，正常；`limit: 500`（383 个会话，24 万字）被 Claude Code 拒绝，内容换成 `Error: result (…) exceeds maximum allowed tokens`，`isError` 仍是 `false`，并且**每次都在该会话的 `tool-results/` 里存一个全文文件**。类型文档写的是“长的也整份返回”，与实测不符；在隔离环境里用假服务器也不会触发。
- 重新打开一个中途断掉的会话时，Claude Code 会自己补一条 `No response requested.`，看起来和正常回答一样。
- `$.state`（不带 `lasts`）在插件热更新后保留，进程重启后清空，可以用来区分这两种情况。
