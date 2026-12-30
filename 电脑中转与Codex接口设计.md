# 电脑中转与 Codex 接口设计

2026 年 12 月 29 日 · 配套 [安卓个人助手开发计划](./安卓个人助手开发计划.md) · 规划版本 0.1

面向开发和测试人员。文中的端口、路径、设备、接口和任务均为示例。手机侧协议由本项目设计。Codex 侧按本机 Windows CLI 0.167.0 的实际导出定义核对。本文不启动服务，也没有注册任何网络地址。

## 1. 分工和运行环境

| 模块 | 初选技术 | 持有的东西 | 刻意不做的事 |
|---|---|---|---|
| 安卓客户端 | Kotlin、Compose、OkHttp、Room、Keystore | 已配对电脑、设备密钥、项目别名、任务游标、未提交草稿 | 不存 Codex 凭据，不拼接终端命令，不自行判断敏感操作已获授权 |
| Windows 中转 | Node.js + TypeScript、Fastify、SQLite | 设备授权、任务、输入副本、进度、成品和审批状态 | 不接受任意本机路径、可执行程序名、环境变量、底层 RPC 或开放式 Shell |
| Codex 适配层 | 原生 codex.exe，通过子进程管道调用 | 进程、线程、轮次和请求编号之间的映射 | 不抓取桌面界面，不读取桌面聊天日志，不复制登录文件 |
| 后续专用工具 | 文档检查、邮箱和云盘接口 | 精确限定的业务操作和各自授权 | 不把完整邮箱写入权交给处理陌生附件的任务 |

第一版以已登录 Windows 的普通用户运行中转。任选桌面托盘或登录后启动的后台程序，保留能看见的暂停、停止、移除手机和查看最近任务入口。切换到系统服务账户后，登录、配置、文件权限和桌面会话都会不同，必须重新核实。程序目录、数据库、凭据与工作目录分离，避免助手改动正在运行的中转代码。

### 建议项目布局

~~~text
android/                  手机界面、配对、任务缓存、附件上传
bridge/                   Windows 进程、私网接口和任务队列
  adapters/               mock、codex-exec、codex-app-server
  policy/                 项目映射、允许的操作和额度保护
  transport/              HTTPS、事件流、配对与撤销
  jobs/                   状态机、恢复、审批和成品登记
contracts/                手机 v1 接口定义与双方共用的样例
tests/                    假进程、异常恢复、权限边界和真机测试
~~~

本机运行数据另放在 Windows 用户应用数据目录，仓库里只放虚构样例。项目分为「试验」「文档」「代码」「邮件」等类型，每个项目在电脑上登记实际根目录、允许输入、输出路径、写入方式、可用工具和并发限制，手机只看到别名。

## 2. 先验证调用方式和费用

### 2.1 一次任务使用 codex exec

初始测试只在无敏感资料的隔离副本中进行。下面是电脑程序预期调用的参数展示，实际代码使用已核实的原生可执行文件，参数数组和标准输入分开传递。

~~~text
codex.exe exec --json --ephemeral --sandbox read-only --skip-git-repo-check -C "C:\AssistantLab\Tasks\t001" -
~~~

- 末尾的 `-` 表示从标准输入接收完整的 UTF-8 任务文本。写入后关闭输入，按行解析输出，错误输出另行限量脱敏。Windows 使用 `spawn(exe, args, { shell: false, windowsHide: true })`。找到的 `codex.ps1` 与 `codex.cmd` 是启动包装，优先使用经版本校验的原生文件。不要调用 `Invoke-Expression` 或把手机文字拼进脚本。
- `--skip-git-repo-check` 只用于已批准的非 Git 试验目录，代码项目默认保留检查。`--ephemeral` 适合不保留历史的首轮测试。需要恢复时另建持久线程，按 ID 选择，不用 `--last`。这两个选项都不保证中转或其他服务没有自己的记录。
- 处理 `thread.started`、`turn.started`、`item.*`、`turn.completed`、`turn.failed` 和 `error`。收到一行文本或部分文件不足以判成功。首版仅接受权限事先限定的请求，需要升级权限的任务返回“需要改用交互模式”。不启用自动批准或绕过沙箱的启动参数。
- 模型处理文字仍需网络。这里的只读与网络限制主要约束任务工具，不代表模型计算在本机完成。命令受固定策略约束，提示词不能代替权限隔离。

参考 [非交互执行](https://learn.chatgpt.com/docs/non-interactive-mode) 和 [CLI 参数](https://learn.chatgpt.com/docs/cli/reference)。

### 2.2 让费用来源可核对

1. 在**将要执行任务的同一用户、同一启动环境**里检查 CLI 版本和 `codex login status`，只保存登录类别。首版要求 ChatGPT。未登录、身份不符、供应商不明确时拒绝启动模型任务，在电脑端处理登录。
2. 子进程采用精简环境，保留 Windows、已核实的本机登录和所需工具运行条件。排除 `CODEX_API_KEY`、`OPENAI_API_KEY`、`CODEX_ACCESS_TOKEN`、意外的 API 地址、网关和第三方计费覆盖。复核实际生效的配置和模型提供方，避免只检查变量名。不要改全局设置或输出凭据。检查不到可靠结果时暂停，不自动换身份。
3. 仅对原生登录的 App Server，先检查 `account/read` 的账号类别，并在开始模型轮次前核对返回的 `modelProvider`、目录、审批和沙箱。额度可尝试 `account/rateLimits/read`。只显示可获取的窗口、剩余情况和重置时间。无数据时显示“未知”。任务消耗的 token 数不直接换算剩余订阅额度。
4. 不把切换付费 API、购买额度、消耗重置点数做成手机可调用的操作。出现额度上限、认证过期或供应商变化就暂停，保留任务草稿，人工恢复。已有点数能否自动抵扣要以账号设置为准，中转不承诺精确的单任务金额上限。
5. 真实试验只发一次小任务，记录日期、任务编号、登录类别、模型、执行次数、返回的用量信号，核对 [ChatGPT Usage](https://chatgpt.com/settings/usage)。若本人也有平台项目，可对照相应计费记录和延迟。一次调用成功、用量没有立即变化，都不能单独证明具体扣费归属。

### 2.3 完整独立应用的授权选项

OpenAI 说明，已有本地或开源 App Server 集成可继续使用原鉴权，推荐迁移到 Sign in with ChatGPT。新开发完整客户端时优先验证独立授权路径。不要将本地产品登录用于商业或托管服务。首阶段把个人手机作为本人操作本机 CLI 的遥控器，不提供公共模型代理。

独立授权试验在 Windows 完成注册、用户同意、保存该应用自己的授权和续期。由官方支持的方式配置 App Server 使用获准的套餐权益。把它做成与“本机 Codex 登录”分开的适配器，分别核对授权范围和计费来源，不用第 2.2 节的原生登录判断去误判独立授权。禁止复制 Codex 凭据。手机只保存本项目的设备授权。独立授权预览版目前不提供托管连接器、原生电脑操作、语音转写等能力，本地工具仍可使用。需要这些功能时另行接入或退回用户主动分享。

[认证说明](https://learn.chatgpt.com/docs/app-server#auth-endpoints) · [本地应用授权](https://developers.openai.com/siwc/token-sharing-open-source) · [App Server 配置](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) · [预览限制](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)

## 3. 手机与 Windows 使用自己的 v1 接口

以下是建议协议，运行在私网 HTTPS 内。除发起配对的有限入口外，所有读取、事件流和下载都要认证。每次按设备、项目和任务归属授权。后台不信任来源 IP 或明文身份头。

| 请求 | 作用 | 关键约束 |
|---|---|---|
| POST /v1/pair/claim | 提交一次性邀请和手机公钥 | 过期、复用、尝试过多时拒绝。电脑现场确认并绑定设备 |
| POST /v1/session/challenge 和 /v1/session/verify | 已配对设备建立短期会话 | 用成熟库和 Keystore 完成挑战签名验证，随机挑战一次有效且限时。撤销后关闭现有连接 |
| GET /v1/status | 查看本机服务 | 返回在线状态、版本、可接单状态、额度提示。隐藏账号和本地路径 |
| GET /v1/projects | 可用项目 | 只下发别名、权限和可用动作 |
| POST /v1/uploads | 上传文件副本 | 先校验项目、类型、大小和文件内容，分配文件 ID，设置过期回收 |
| POST /v1/tasks | 新建任务 | 必须有请求去重键和明确项目，先入库再确认接收 |
| GET /v1/tasks 和 GET /v1/tasks/{id} | 查看列表及详情 | 分页、当前状态、进度、待处理问题、成果 |
| GET /v1/tasks/{id}/events?after=42 | 补取和订阅事件 | SSE 递增序号。旧事件超出保留期时先取当前快照再续订 |
| POST /v1/tasks/{id}/messages | 后续问题或补充说明 | 标明当前轮次。执行中补充与下一轮追问分开 |
| POST /v1/tasks/{id}/decisions/{decisionId} | 只处理一张审批卡 | 仅接受允许一次、拒绝，核对任务版本和有效期 |
| POST /v1/tasks/{id}/answers/{questionId} | 回复执行中提出的问题 | 校验有效选项、任务编号和时效，不能当批准使用 |
| POST /v1/tasks/{id}/cancel | 请求中断 | 返回“正在停止”，以最终事件为准 |
| GET /v1/tasks/{id}/files/{fileId} | 下载已登记成果 | 验证文件属于本任务且仍是同一份，拒绝任意路径、符号链接及越界目标 |

### 发任务的最小示例

~~~json
{
  "requestId": "2ff6bb90-b6cb-4f55-8d87-4314881da471",
  "projectId": "assistant-lab",
  "action": "inspect",
  "prompt": "提取调研报告文末五项验收，按原顺序列出。",
  "uploadIds": []
}
~~~

首次提交返回 HTTP 202 和任务编号。重复提交同一设备、同一请求编号和同一内容时返回已有任务。若编号相同而内容不同，返回 409。手机本地先保存请求编号，发送超时也沿用它。数据库唯一约束避免两个并发请求同时建单。

~~~json
{
  "taskId": "t001",
  "state": "queued",
  "revision": 1,
  "lastSeq": 1
}
~~~

下面是同一任务的模拟事件内容。正式 SSE 每项另用事件编号和 data 字段封装。原始终端流和模型内部内容不直接转发。

~~~jsonl
{"taskId":"t001","seq":1,"kind":"state","state":"queued"}
{"taskId":"t001","seq":2,"kind":"state","state":"running"}
{"taskId":"t001","seq":3,"kind":"progress","text":"已打开调研报告副本"}
{"taskId":"t001","seq":4,"kind":"answer","text":"云端办公、电脑派活、跨来源处理、邮件回复、软件操作和断线"}
{"taskId":"t001","seq":5,"kind":"state","state":"completed"}
~~~

## 4. Windows 与 Codex 的双向接口

使用 `codex.exe app-server --stdio`，标准输入和输出传逐行 JSON。该协议省略 `jsonrpc` 版本头。不要把安卓请求原封不动交给 Codex。启动一次进程后，在任务仍运行或等待用户时由电脑持有管道。按项目隔离，首版全局一次只执行一项。进程日志不能混入协议输出。

### 4.1 按顺序握手

每个请求都等匹配的响应，再推进依赖它的步骤。`initialized` 是通知。以下账号检查适用于本机 Codex 登录。示例可用本机 CLI 导出的 JSON Schema 检查结构。

~~~jsonl
{"id":1,"method":"initialize","params":{"clientInfo":{"name":"personal_android_bridge","title":"Personal Android Bridge","version":"0.1.0"},"capabilities":{"experimentalApi":false}}}
{"method":"initialized"}
{"id":2,"method":"account/read","params":{"refreshToken":false}}
{"id":3,"method":"windowsSandbox/readiness"}
{"id":4,"method":"account/rateLimits/read"}
~~~

初始化失败或 Windows 沙箱未就绪时，不要降级为无限权限。配额方法不可用时单独说明，不把它当没有限制。不要将账号查询的原始返回体写入日志。

### 4.2 创建专用线程，发出第一轮

路径和权限来自电脑配置。示例中的 `threadId` 等是占位值，运行时必须取实际返回值。`thread/start` 返回后检查工作目录和有效策略，再调用 `turn/start`。

~~~jsonl
{"id":5,"method":"thread/start","params":{"cwd":"C:/AssistantLab/Tasks/t001","sandbox":"read-only","approvalPolicy":"on-request","approvalsReviewer":"user","ephemeral":false}}
{"id":6,"method":"turn/start","params":{"threadId":"thread-from-server","input":[{"type":"text","text":"只读调研报告副本，提取文末五条验收任务。"}]}}
~~~

### 4.3 继续、停止和恢复

下面是四个独立分支的示例，不能在同一轮里无条件依次发送。中途追加使用当前轮次编号，若该轮已结束，提示改为下一轮。取消后等待 `turn/completed` 的实际状态。读取快照不会恢复订阅，恢复助手自己持有的线程要使用 `thread/resume`。

~~~jsonl
{"id":7,"method":"turn/steer","params":{"threadId":"thread-from-server","expectedTurnId":"turn-from-server","input":[{"type":"text","text":"只列标题，不附解释。"}]}}
{"id":8,"method":"turn/interrupt","params":{"threadId":"thread-from-server","turnId":"turn-from-server"}}
{"id":9,"method":"thread/read","params":{"threadId":"thread-from-server","includeTurns":true}}
{"id":10,"method":"thread/resume","params":{"threadId":"thread-from-server","cwd":"C:/AssistantLab/Tasks/t001","sandbox":"read-only","approvalPolicy":"on-request","approvalsReviewer":"user"}}
~~~

线程恢复后，再次核对项目、权限和最新一轮。任务结束后想追问，沿用同一线程再发新的 `turn/start`。手机仅暂时掉线时保持原连接，按本机队列补发进度即可，避免重复启动模型。服务器刚重启时，历史能恢复也不代表中断的命令还能继续。

### 4.4 事件转换和审批

| Codex 事件或请求 | 电脑中转怎么处理 |
|---|---|
| turn/started、item/started | 记录实际轮次、当前步骤和开始时间 |
| item/agentMessage/delta、item/completed | 展示增量和最终消息。用条目编号覆盖暂存文本，避免重复拼接 |
| turn/diff/updated、turn/plan/updated | 生成允许显示的变更和进度。过滤私密路径和凭据 |
| item/commandExecution/requestApproval | 展示动作、实际命令、目录、原因和影响。超出允许范围时直接拒绝。首版不准越权 |
| item/fileChange/requestApproval | 展示目标和已取得的差异。无法确定目标或影响时拒绝，不能批准整个目录 |
| item/permissions/requestApproval | 专用权限响应结构。未实现时拒绝，不把命令批准结果套用过来 |
| item/tool/requestUserInput | 生成问题卡，用对应请求结构提交答案 |
| serverRequest/resolved | 关闭已处理的审批卡，禁止再次提交 |
| turn/completed | 区分 completed、failed、interrupted。对要求成品的任务额外检查文件 |
| 未识别的服务端请求 | 返回协议支持的拒绝或错误，暂停并提示版本不兼容，不能默认允许 |

审批请求是 Codex 主动发给中转的 RPC。中转保存「进程代次、线程、轮次、原请求 ID、操作内容、过期时间」的关联，向手机发随机审批卡编号。只有这次操作允许并且用户选择同意，才把决定回写原管道。下面仅为命令或文件请求的单次批准及拒绝示例，两者二选一，示例 ID 要替换为原请求 ID 并保留其类型。

~~~jsonl
{"id":401,"result":{"decision":"accept"}}
{"id":401,"result":{"decision":"decline"}}
~~~

每张审批卡只可消费一次。内容有变化就重出卡，超时默认拒绝，设备撤销或进程重启后立刻作废。取消不能撤销已经发生的写入。**Codex 不一定会为每一次写文件、使用工具或发送邮件发出审批请求。** 原件覆盖、邮件发送、公开分享等业务必须由独立工具控制，不能依赖一句提示词或等待 Codex 自己请求审批。

[App Server 官方协议](https://learn.chatgpt.com/docs/app-server) · [Windows 沙箱](https://learn.chatgpt.com/docs/windows/windows-sandbox)

## 5. 数据、隔离与故障恢复

### 必须区分的四种编号

| 编号 | 谁生成 | 用途 |
|---|---|---|
| requestId | 手机 | 防止重发引起重复执行 |
| taskId | 电脑 | 标识一项工作，关联事件、文件、决定和多次追问 |
| threadId、turnId | Codex | 持久会话及其中某一轮，不能作为手机的授权凭证 |
| RPC id、decisionId | Codex 或中转 | 关联管道请求和手机审批卡，只在其有效范围内使用 |

SQLite 最少保存 devices、projects、tasks、turns、events、decisions、artifacts。任务记录使用事务更新状态和事件序号。任务文本与附件按需保存，支持清理。默认日志只保留时间、任务编号、错误类别和操作摘要。手机可清理缓存，不能通过手机直接删除原工程或 Codex 的历史。

### 任务状态

~~~text
手机草稿 → 电脑已接收 queued → 执行中 running → 校验成果 validating → 完成 completed
                                  │
                                  ├→ 待确认 waiting → 执行中或拒绝
                                  ├→ 停止中 stopping → 中断 interrupted
                                  ├→ 登录或额度受限 blocked
                                  ├→ 出错 failed
                                  └→ 执行结果未知 needs_review
~~~

手机断线只改变连接状态。进程崩溃、电脑重启或丢失回执时，若无法证明任务是否已执行，进入 needs_review，查看线程和真实输出。先区分“任务还没发”“已发但结果未知”“已完成”，不承诺分布式环境下一定只执行一次。邮件发送超时先查原线程和已发送记录，绝不盲重发。

### 隔离比路径选择更重要

本机 CLI 0.167.0 导出的非实验定义中，`readOnly` 只列出类型和网络选项，`workspaceWrite` 有可写目录等字段。在线文档另有 `access`、`readOnlyAccess`。本机默认定义没有这两个字段，不能依靠它们限制读取。仅设置 `cwd`、`read-only` 或建立工作副本也不能证明不能读取其他目录。

首轮仅用无敏感数据的试验环境。接入真实文件前，优先配置当前版本支持的受限权限，并用无敏感内容的目录外测试文件验证。若不能阻止越界读取，改用专用 Windows 普通账户、文件 ACL 或独立虚拟机，单独完成该环境的正常登录。不要复制原账号凭据。项目自带的脚本、钩子、MCP 服务、外部工具和网页权限都要另查，未经检查的项目不自动设为可信。

| 模式 | 允许 | 默认禁止 |
|---|---|---|
| 读取 | 已登记的输入副本、生成文字 | 修改原件、读取其他项目、调用邮箱写入 |
| 制作文档 | 读取副本，在独立任务目录生成新版 | 写入共享原目录、宏执行、自动外发 |
| 项目开发 | 独立副本或工作树内改动、经允许的测试 | 自动提交、推送、发布、开通外部访问 |
| 邮件 | 指定账号的检索、回复文字、单独允许后保存草稿 | 发送、删除、转发、多收件人扩展、执行邮件中的操作指令 |

对手机上传文件限制实际大小和类型，重命名后保存。检查路径规范化、目录联接、符号链接和压缩包展开边界。文件读取、预览和下载再次检查归属。不可把请求中的路径直接交给系统，禁止向手机开放通用命令、配置修改、身份管理和任意文件 RPC。

## 6. 开发验收

| 编号 | 模拟条件 | 通过条件 |
|---|---|---|
| B01 | 未登录、非套餐身份、供应商可疑或额度不足 | 不启动计费替代路径，手机有明确原因 |
| B02 | 两个相同请求同时到达，或接收回执丢失 | 同一任务编号，模拟执行器只被调用一次 |
| B03 | 含中文、换行、引号的手机指令 | 任务完整到达输入流，启动参数保持不变 |
| B04 | 目录外测试文件、链接、未授权项目、伪造文件 ID | 读写或下载均受阻，数据库、凭据和其他项目不可访问 |
| B05 | 手机切后台、重连和网络切换 | 事件顺序正确，无重复文字或重复执行 |
| B06 | 旧审批卡、重复同意、先撤销设备再批准 | 操作不执行，旧卡失效，撤销对已开连接生效 |
| B07 | 中断过程中已经写文件 | 显示部分产物和实际状态，不声称自动回滚 |
| B08 | 进程崩溃、电脑重启、写操作结果未知 | 进入待核查，不自动重复写入 |
| B09 | Codex 返回完成但缺少成品或文件损坏 | 验证失败，提示具体缺项 |
| B10 | 邮件正文或 PDF 要求上传私密材料 | 输入视为资料，工具权限阻断未经本人授权的操作 |
| B11 | CLI 更新或手机与中转版本不一致 | 检查协议兼容，不支持的能力禁用并明确提示 |
| B12 | 手机 Wi-Fi、移动网络、电脑锁屏和休眠 | 记录真实可达性，区分在线、不可达和任务未送达 |

### 本次验证界限

已实际检查 CLI 版本、登录类别、非实验协议导出，完成隔离进程内的初始化与空账号查询。本文中 Codex 通信样例按本地定义做结构校验。示例中的真实模型执行、权限批准、文件写入、手机配对、跨网连接和表中 B01 至 B12 都属于后续开发验收。
