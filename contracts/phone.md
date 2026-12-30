# 随行助手 v1 接口（安卓和中转共同遵循）

## 安卓 0.5.1 与中转 0.8.0

所有接口仍需本人配对和原生令牌。未开放的资料目录或在线服务不会由手机自行开启。电脑本地时间用于定时计划以及用量统计。详见[中转进阶开发手册](../docs/中转进阶.md)。

### 任务和附件

- `POST /v1/tasks` 还可传 timeoutMinutes（5、15、30、60，默认 5）、preferences（个人输出偏好，最多 1,000 字）、selected（电脑项目相对路径数组）。电脑根目录不发送给手机。
- `POST /v1/tasks/{id}/messages` 的 follow 可带 uploadIds 数组，本轮新增最多四份含一图。steer 只追加文字。
- `POST /v1/tasks/{id}/resume` 传 requestId 和可选 timeoutMinutes。仅本人核实后启动未完成的 failed、needs_review、interrupted 任务，新任务带 retryOf 并从头准备资料。原任务不改写。调用模型会继续占用现有订阅。
- `POST /v1/browse` 传 projectId（folder 或 project）、path（空串表示授权根）、query、offset。返回 path、items、total、nextOffset。每项有 name、path、dir、size、modified。每页 40 项，用斜杠分隔相对路径。仅支持已授权资料或项目内的普通文件和目录，创建任务时 selected 最多 12 项。批准读取之前仅获取授权目录的文件名及元数据，批准后按原清单复核文件和权限。文件变更需重新交办。
- `POST /v1/chunks` 传 projectId、name、size、sha256、offset 与可选 base64。摘要是小写十六进制，偏移为字节数，不带 base64 可查询断点。分块最大 512 KiB，单份 8 MiB。未完成返回 offset 和 done，完成另有 id、name 和 size。断点最长保留 12 小时，更新断点会顺延。旧版完整上传接口仍可用。
- `POST /v1/versions` 传 taskId，同一追问链最多返回 200 个成品。items 包含 taskId、fileId、name、size、createdAt、version、restoredFrom。`POST /v1/versions/restore` 带 taskId、fileId、requestId，返回更新后的 items 和 restoredTaskId。恢复独立副本，不发模型。
- 文件中心上传项的 refCount 和 canRelease 表示引用数量和可回收状态。只在所有引用均已结束且无需核实时，`POST /v1/library/release` 才可通过 id 释放本机上传副本，返回 ok、refCount。无引用上传仍用原有 remove 接口。

### 本地处理和任务详情

- `GET /v1/recognize` 返回 available、engine、languages。`POST /v1/recognize` 传 language 和 base64，录音为 16 kHz 单声道 16 位小端 PCM WAV，最长 30 秒。成功返回 text、language、engine。只使用电脑已安装的语言服务，录音不落盘。
- 问答使用“仅本地识别”时，限个人办公或助手试验的上传附件，不带在线来源。本机识别失败时该任务直接报错，不会回退到模型，成功结果不支持后续追问。普通文档任务仍可将资料传给模型。
- 任务详情有可选 checks（交付检查字符串数组）、replyTo（邮箱列表中已授权来源的 provider、id、from、subject、date 和 preview）、usage（inputTokens、outputTokens、totalTokens）。平台的邮件回复目标需在正式邮箱核对，电脑只生成草稿。
- `GET /v1/usage` 返回 today、week、largest、from、weekFrom。today 与 week 含 tasks、measured、inputTokens、outputTokens、totalTokens。largest 是本设备今日已知单次最大 token。统计不含其他设备或网站用量，不能作为官方余量。

### 到时交办与步骤编排

- `GET /v1/automations` 返回当前手机 items。每项有 id、name、time、steps、limit、format、preferences、enabled、active、runs、step、lastTaskId、lastAt、nextAt、error。时间戳为 ISO，time 为电脑当地 24 小时 HH:mm 或立即执行 now。
- `POST /v1/automations` 以 op 为 add 提交 requestId、name（最多 80 字）、time、steps（1 至 5 段，每段 1 至 3,000 字）、limit（1 至 30 次，立即执行固定 1 次）、enabled（须明确为 true），可带 preferences 和 format（末步文字答复省略或空串，也可指定 docx、txt、md）。响应带 items 和 createdId。每一步都可能占用订阅额度。
- 同一路径以 op 为 pause、enable 或 remove 和 id 管理。暂停会终止当次，错过时间或重启后执行情况不确定时不补发。执行中的流程需先暂停才能移除。每部手机最多保存 20 个计划，不能在计划中指定邮箱、日历或电脑项目来源，撤销手机配对后对应计划被清除。仅收紧资料、邮箱或日历权限不会停用纯文本计划。

## 安卓 0.3.5 与中转 0.7.0 补充

下列路径均只返回已配对设备自己的数据。通过私网中转时，设备令牌与私网节点同时核对。手机不持有电脑发起模型任务所需的登录凭据。

- `GET /v1/watch` 返回 tasks 数组，最多 100 条，仅含 id、state、lastSeq。只有用户同意通知且正在跟进任务时，原生服务才在后台检查状态。下面关于前台轮询的说明指页面自身的同步。
- `GET /v1/status` 的 capabilities 还含 streaming、mail、calendar。详情可包含 partial、parentId、history、historyMore、startedAt、finishedAt、stages。排队任务另有 queuePosition、queueCount、waitReason。`POST /v1/tasks/{id}/move` 使用 position，1 表示本人队列最前，不改变其他设备的顺序。
- `POST /v1/history` 和 `POST /v1/library` 支持 query、offset，后者可带 kind，取 all、upload 或 output。每页最多 40 条，返回 tasks 或 files、total、nextOffset。文件列表另给出上传占用与限额。成品仍通过任务文件路径下载，上传原件通过 `GET /v1/uploads/{id}` 下载。
- `POST /v1/library/preview` 接受 id 和可选 taskId，返回 kind、text、truncated。PDF 和图片走原件下载与手机渲染。`POST /v1/library/remove` 接受 ids 数组，只允许清理当前设备未被已提交任务引用的上传。0.3.5 的旧上传接口按文件保存回执，单份传输中断需重传整份。0.5.0 手机已改用上文的分段续传。
- `GET /v1/permissions` 返回 available 和 enabled。使用 `POST /v1/permissions` 提交 enabled 内要修改的布尔开关。键为 folder、project、mail、calendar、desktop。只有电脑控制台可以设置上限。云端资料列表 10 分钟内有效，更换授权需重新选择。
- `GET /v1/audit` 返回最近 100 条 events。`GET /v1/health` 仅查询版本、登录、兼容性、暂停状态和本机排队数，不触发模型调用。

## 基础接口

请求和返回为 UTF-8 JSON，例外为下载二进制。时间值都是 ISO 字符串含时区。失败返回 4xx/5xx 和 {error:"可显示中文",code:"..."}。除了 claim 都用原生 Bearer token。路径均含 /v1。

- POST /v1/pair/claim {code,deviceName} → {token,deviceId}。电脑一次性 8 位配对码，前导零保留。原生保管 token。
- GET /v1/status → {version,mode:"live"|"demo",paused:boolean,office:{google:boolean,microsoft:boolean},deviceName,hostName,capabilities:{interactive:boolean,desktop:boolean}}。demo 仅自动测试或用户显式启用，标明演示。POST /v1/unpair {purge?:boolean} 撤销本机授权。purge 为 true 时同时永久删除本机的任务、附件、成品和提醒，返回 {ok:true,purged:boolean}，false 表示尚未确认删除，可在电脑控制台清理。
- GET /v1/projects → {projects:[{id,name,description,actions:["inspect","document","develop","email","calendar","desktop"]}]}。支持的动作按项目为准，正式首次配对默认 personal，演示默认 assistant-lab，只有显式允许的工作副本有 develop。
- POST /v1/uploads {projectId,name,mime,base64} → {id,name,size}，8 MiB 每份，最多 4 份。支持 txt/md/csv/pdf/docx/pptx/xlsx/eml/ics 和单个 png/jpg 图片。
- POST /v1/tasks {requestId:每次新任务一个UUID,projectId,action,prompt,uploadIds:[],format?:'docx'|'xlsx'|'pptx'|'txt'|'md'|'eml'|'ics',source?:{provider:'google'|'microsoft',kind:'mail'|'calendar',id:string}} → Task。action=inspect 文字答复，document 要求格式写文件（默认docx），develop 在副本改代码，email 只生成文字与 .eml 草稿，calendar 默认生成ics，desktop 仅打开已审批本地成品的预览（下面单独接口，不发任务）。prompt 必填 1-12000 字。
- GET /v1/tasks → {tasks:[Task]} 最新在前。GET /v1/tasks/{id} → Task。GET /v1/tasks/{id}/events?after=0 → {events:[{seq,kind,state,text,at}],lastSeq,state}。只在前台有任务时轮询，回到前台重新同步。
- 第二轮手机使用 GET /v1/tasks?summary=1，返回最多 100 条简表，每项有 summary:true、id、taskId、requestId、projectId、action、state、createdAt、updatedAt、lastSeq、format 和不超过 100 个 Unicode 码点的 prompt。进入详情时仍须拉取完整任务。GET /v1/tasks/{id}?after=上次完整详情的序号 未变化时返回 {unchanged:true,id,lastSeq}，否则返回完整 Task。序号仅作用于同设备的同一任务。
- Task={id,taskId,requestId,projectId,action,prompt,format,state,createdAt,updatedAt,answer,error,progress,lastSeq,files:[{id,name,size}],pending:null|{id,kind:'approval'|'question',title,detail,expiresAt},canFollow:boolean,canSteer:boolean}。state: queued/running/waiting/validating/stopping/completed/failed/interrupted/blocked/needs_review。progress 是最新一步描述。列表不含 pending 详情时可查详情。GET /v1/tasks/{id}/files/{fileId} 返回二进制。POST /v1/tasks/{id}/files/{fileId}/preview {} → {ok:true}，仅 capabilities.desktop 且明确提示确认后可在电脑预览。
- POST /v1/tasks/{id}/cancel {}，POST /v1/tasks/{id}/messages {text,mode:'follow'|'steer',requestId:UUID}，POST /v1/tasks/{id}/decisions/{decisionId} {decision:'accept'|'decline'}，POST /v1/tasks/{id}/answers/{questionId} {text}，均返回 Task。仅 canFollow、canSteer 时分别可用，跟进可能返回新的 taskId。GET /v1/tasks/{id}/events?after=0 可显示历史简要步骤。
- GET /v1/office/{provider}/mail → {items:[{id,subject,from,date,preview}]}。GET /v1/office/{provider}/calendar → {items:[{id,title,start,end}]}。provider=google|microsoft，未授权引导分享文件/粘贴邮件，不要模拟授权数据。选中后可带 source 派活。
- GET /v1/reminders → {reminders:[{id,title,at,done}]}，POST /v1/reminders {title,at,requestId} → {id,title,at,done}，POST /v1/reminders/{id}/done {} → {ok:true}，到点显示，不自动耗用模型。提醒建议用本地通知或前台展示。
