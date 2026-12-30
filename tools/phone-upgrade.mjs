import {readFileSync} from 'node:fs'

// Bundle local UI examples so the tutorial also works offline on a phone.
function card(id,title,copy,alt,position='bottom'){
  const shot=readFileSync(new URL('../tests/ui-shots/r20/'+id+'.png',import.meta.url)).toString('base64')
  return `<article class="ug-panel"><h3>${title}</h3><p>${copy}</p>
    <details><summary><img src="data:image/png;base64,${shot}" alt="${alt}" width="390" height="810" class="ug-${position}">
    <span class="ug-open">看完整画面</span><span class="ug-close">收起画面</span></summary></details></article>`
}

export function upgradeGuide(){
  return `<section id="upgrade" aria-labelledby="ug-title">
  <style>
  #upgrade{color:var(--ink,#141b2c);scroll-margin-top:78px}
  #upgrade .ug-grid,#upgrade .ug-options{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:16px}
  #upgrade .ug-panel,#upgrade .ug-watch{background:white;border:1px solid var(--line,#dfe5ef);border-radius:22px;padding:19px;box-shadow:var(--shadow,0 5px 18px #263e6408);min-width:0}
  #upgrade .ug-panel{display:flex;flex-direction:column}
  #upgrade h3{font-size:19px;line-height:1.4}
  #upgrade p{line-height:1.72;margin:10px 0 15px}
  #upgrade .ug-panel p,#upgrade .ug-options{font-size:15px}
  #upgrade .ug-panel details{margin:auto 0 0;padding:0;border:0;background:none;box-shadow:none}
  #upgrade .ug-panel summary{display:block;list-style:none;padding:0;cursor:pointer;border:none;text-align:center;color:var(--blue,#005fcc);font-size:14px}
  #upgrade .ug-panel summary::after,#upgrade .ug-panel summary::-webkit-details-marker,#upgrade details:not([open]) .ug-close,#upgrade details[open] .ug-open{display:none}
  #upgrade .ug-panel summary span{display:block;padding:12px 0 8px}
  #upgrade .ug-panel img{display:block;background:#edf2fc;border:1px solid #dce4f0;width:100%;max-width:270px;margin:auto;height:auto;aspect-ratio:1/1;object-fit:cover;object-position:bottom;border-radius:15px}
  #upgrade .ug-panel .ug-top{object-position:top}
  #upgrade .ug-panel .ug-middle{object-position:50% 61%}
  #upgrade .ug-panel .ug-form{aspect-ratio:390/625}
  #upgrade .ug-panel details[open] img{aspect-ratio:auto;object-fit:contain}
  #upgrade .ug-info{background:#eaf2ff;color:#203f66;padding:15px 18px;border-radius:18px;font-size:15px}
  #upgrade .ug-watch{margin-top:17px}
  #upgrade .ug-options{gap:10px}
  #upgrade .ug-options div{background:#f3f6fb;border-radius:15px;padding:14px}
  #upgrade .ug-options div:nth-child(2){background:#e6f5ef;color:#155444}
  #upgrade .ug-options b{display:block;margin-bottom:4px}
  #upgrade .ug-watch p:last-child{font-size:14px;margin:14px 0 0;color:var(--muted,#53617a)}
  @media(max-width:880px){#upgrade .ug-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
  @media(max-width:645px){#upgrade .ug-grid,#upgrade .ug-options{grid-template-columns:minmax(0,1fr)}#upgrade .ug-panel,#upgrade .ug-watch{padding:16px}}
  @media print{#upgrade .ug-panel,#upgrade .ug-watch{break-inside:avoid}#upgrade .ug-panel summary img{aspect-ratio:390/810!important}#upgrade .ug-panel summary span{display:none}}
  </style>
  <h2 id="ug-title">07　把首页和听写调顺手</h2>
  <p>首次正式配对后，首页默认选<b>个人办公</b>。已有草稿时，先核对右上角的项目。点图可展开，再点可收起。图里用示例数据演示，按钮位置会随首页布局变化。</p>
  <div class="ug-grid">
  ${card('day','先说一句，看看建议','点<b>说一句</b>，或直接输入「请帮我做一份 6 页的中文演示文稿」。点输入框下的建议，核对项目和任务类型，确认格式为 PPT，再选<b>应用到草稿</b>。补好附件后点向上箭头发送。','首页个人办公项目、说一句和连续听写按钮','top')}
  ${card('dictation','分几段说完要求','点<b>连续 → 开始听写</b>。小屏只显示波形图标。首次弹窗选择使用应用时允许录音。点<b>暂停</b>可改字，点<b>继续</b>接着说。最后点<b>结束 → 加入草稿</b>，核对数字和人名。','连续听写暂停后编辑文字并选择继续或结束','form')}
  ${card('terms','把听错的词存下来','打开<b>设备 → 语音输入 → 个人词库 → 添加词条</b>。在「常被听成」填「扣代克斯」，在「替换为」填 Codex，点<b>保存词条</b>。再次听写可对照原话和纠正候选，留意数字、日期和人名。','个人词库中将扣代克斯替换为 Codex 的示例')}
  </div>
  <p class="ug-info"><b>听写不可用时</b>，点「改用单句听写」，若手机也没有单句服务就用键盘。曾拒绝授权，可在安卓设置中打开「应用 → 随行助手 → 权限 → 麦克风」。连续听写每次最多 3 分钟，切到后台即停止收音。已识别的分段文字随草稿加密暂存。再次打开「连续」可继续说、加入草稿或丢弃暂存文字。助手不保存录音，系统识别服务可能联网。在「设备 → 听写偏好」勾选「优先使用离线识别」，实际取决于手机支持情况。敏感内容建议打字。</p>
  <div class="ug-grid">
  ${card('command','一句口令填好常用要求','进<b>设备 → 语音输入 → 快捷指令 → 添加指令</b>。口令填「检查作业」，内容填「比照评分标准，列出遗漏和修改建议」。项目选<b>个人办公</b>，任务选做文档，保存。回首页说「麻烦你检查作业」，点建议核对，再添加作业和评分标准。','快捷指令的口令、正文、工作项目和文档格式。图中课程资料是示例项目','form')}
  ${card('arrange','把常用入口移到前面','点首页<b>快捷任务 → 编辑</b>。勾选想显示的入口，用上下箭头排好顺序，点<b>保存布局</b>。若已全部隐藏，从<b>设备 → 外观与首页 → 首页快捷任务</b>进入，点「还原默认」再保存。','调整首页快捷任务的显示和顺序','form')}
  ${card('night','随时回来看进度','首页会把<b>等你确认</b>放在进行中任务前面。点<b>核对</b>看清请求，再决定是否同意。到<b>设备 → 外观与首页 → 外观</b>选深色、浅色或跟随系统。切换页面和完成任务时有轻动画，触感和减少动态效果取决于系统设置。','深色首页中的待确认任务和核对入口','middle')}
  </div>
  <div class="ug-watch"><h3>离开应用后，多久看一次进度？</h3>
  <p>在<b>设备 → 任务通知</b>点当前模式。选择智能或实时后允许通知，保持手机私网连接。点手机通知可回到任务查看详情。</p>
  <div class="ug-options">
    <div><b>极致省电</b>只在打开应用时查看，适合不着急的任务。</div>
    <div><b>智能跟进 · 默认</b>通常每 12 至 45 秒检查一次。任务进度暂时不变、低电量或使用手机流量时会拉长间隔。</div>
    <div><b>实时跟进</b>约每 4 秒检查一次，适合短时等确认，耗电和流量相对更多。</div>
  </div>
  <p>后台只查状态，锁屏不显示正文。任务结束即停止跟进，每次最长一小时。点通知上的「停止跟进」只停止手机查询，电脑任务照常执行。网络和系统省电可能让通知延后。没收到通知时，打开「任务」查看。</p></div>
  </section>`
}

export function example(name,alt,framing='bottom'){
  const file='tests/ui-shots/r20/'+name+'.png'
  const src=readFileSync(new URL('../'+file,import.meta.url)).toString('base64')
  return `<details class="wf-shot"><summary><img alt="${alt}" class="wf-${framing}" src="data:image/png;base64,${src}"><span>看完整画面</span><span>收起画面</span></summary></details>`
}

export function workflowGuide(){
  return `<section id="tasks" class="wf">
  <style>
  .wf .wf-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin:18px 0}
  .wf .wf-grid article{display:flex;flex-direction:column;min-width:0}
  .wf .wf-grid article,.wf .wf-list{padding:20px;background:white;border-radius:22px;border:1px solid var(--line);box-shadow:var(--shadow)}
  .wf h3{font-size:19px;line-height:1.4}
  .wf .wf-grid p,.wf li{font-size:15px;line-height:1.77}
  .wf .wf-grid p{margin:10px 0 16px}
  .wf .wf-list ol{margin-bottom:0}
  .wf .wf-list{margin:16px 0}
  .wf .wf-list li::marker{color:var(--blue);font-weight:650}
  .wf .wf-shot{margin:auto 0 0;border:none;padding:0;background:transparent}
  .wf .wf-shot summary{display:block;padding:0;border:none;text-align:center;color:var(--blue);font-size:14px;cursor:pointer}
  .wf .wf-shot summary:after,.wf .wf-shot:not([open]) span:last-child,.wf .wf-shot[open] span:first-of-type{display:none}
  .wf .wf-shot span{display:block;padding:12px 0 4px}
  .wf .wf-shot img{width:100%;height:auto;max-width:265px;display:block;margin:auto;aspect-ratio:390/530;object-fit:cover;object-position:bottom;border-radius:16px;border:1px solid #dee5f0}
  .wf .wf-shot img.wf-top{object-position:top}
  .wf .wf-shot img.wf-center{object-position:center}
  .wf .wf-shot img.wf-form{aspect-ratio:390/645}
  .wf .wf-shot img.wf-controls{aspect-ratio:390/775;object-position:center}
  .wf .wf-shot[open] img{aspect-ratio:auto}
  .wf .wf-scene{display:grid;gap:10px;background:linear-gradient(145deg,#ebf3ff,#f2f2fa);border-radius:17px;padding:16px;margin:2px 0 14px;font-size:14px}
  .wf .wf-scene small{color:#475773;font-size:13px}
  .wf .wf-scene>div{padding:13px;background:white;border-radius:15px;color:var(--ink);box-shadow:var(--shadow)}
  .wf .wf-scene b{display:block}
  .wf .wf-actions{display:flex;gap:6px;margin-top:10px}
  .wf .wf-actions span{flex:1;text-align:center;font-size:13px;background:#eaf3ff;color:#035bbf;border-radius:11px;padding:8px 4px}
  .wf .wf-actions span.wf-no{background:#fff0f1;color:#a52836}
  .wf .wf-more{font-size:15px;padding:14px 17px;background:#e8f2ff;color:#183968;border-radius:16px}
  .wf .wf-security{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  .wf .wf-security article{display:grid;gap:14px;grid-template-columns:1fr minmax(0,44%);align-items:center}
  .wf .wf-security article:has(details[open]){grid-template-columns:1fr}
  .wf .wf-security .wf-shot{margin:0}
  @media(max-width:950px){.wf .wf-security article{grid-template-columns:1fr}}
  @media(max-width:830px){.wf .wf-grid:not(.wf-security){grid-template-columns:1fr}.wf .wf-grid:not(.wf-security) article{display:grid;align-items:center;gap:12px;grid-template-columns:1fr minmax(210px,40%)}.wf .wf-shot{margin:0}}
  @media(max-width:605px){.wf .wf-grid,.wf .wf-grid:not(.wf-security) article{grid-template-columns:1fr}.wf .wf-grid article,.wf .wf-list{padding:16px}.wf .wf-grid article{gap:0}}
  @media print{.wf .wf-grid article,.wf .wf-list{break-inside:avoid}.wf .wf-shot img{aspect-ratio:auto}.wf .wf-shot summary span{display:none}}
  </style>
  <h2>08　接收通知、追问和调整队列</h2>
  <p>先到「设备 → 任务通知」选择<a href="#upgrade">智能跟进或实时跟进</a>，允许安卓发送通知。你也可以随时点底栏<b>任务</b>，选择「进行中」或「待确认」。</p>
  <div class="wf-grid">
    <article><div><h3>① 判断是否需要回复</h3>
    <p>收到「电脑已完成任务」就点进详情查看成品。收到「有任务等你确认」时，先读清任务要求、请求内容和截止时间。点通知只会打开详情。</p></div>
    <div><div class="wf-scene"><small>通知与确认示意</small>
      <div><b>有任务等你确认</b><small>请及时打开随行助手核对，超时不会批准</small></div>
      <div><b>读取所选邮件正文？</b><small>仅用于这次邮件草稿</small><div class="wf-actions"><span class="wf-no">拒绝</span><span>允许一次</span></div></div>
    </div><p>确实需要读取时，点<b>允许一次 → 确认允许</b>。看不懂或范围不对就拒绝。若显示输入框，填好补充信息后点<b>提交回答</b>。</p></div></article>
    <article><div><h3>② 在同一任务继续问</h3><p>问答或邮件支持逐步显示回复。看到<b>追加本轮要求</b>时，可补一句「控制在 200 字」。已完成时，在<b>继续追问</b>左边点回形针，补一份新资料，再输入「保留前面的计划，按新资料改第二天」并发送。每次追问最多加 4 个附件，其中最多 1 张图。正在运行时只可追加文字。</p></div>
    ${example('chat','任务详情中的表格、公式、代码、成品和底部带回形针的追问输入框','center')}</article>
    <article><div><h3>③ 调整还没开始的任务</h3><p>打开一条<b>排队中</b>的任务，看「我的队列」和等待原因。选择<b>移到最前</b>或<b>后移一位</b>。只会调整自己这台手机的排队顺序，已经开始的任务继续运行。</p></div>
    <div><div class="wf-scene"><small>队列操作示意</small>
      <div><b>我的队列 · 第 2 / 3 位</b><small>前面还有其他任务</small><div class="wf-actions"><span>移到最前</span><span>后移一位</span></div></div>
    </div><p>点<b>查看记录</b>核对阶段与耗时。开始处理前等待读取资料时，其他已就绪任务可以先运行。模型运行中的提问或成品审批仍可能阻塞队列。确定不需要时点<b>停止任务</b>并确认，已完成的操作仍保留。</p></div></article>
  </div>
  <p class="wf-more"><b>断线后别连续点发送。</b> 恢复网络，先到「任务」找原记录。首页若显示「上次提交未确认」，点<b>核对</b>。确认没收到结果且仍要交办，再点<b>原编号重试</b>。这会沿用上一次的编号。</p>
  <p class="muted">中图是示例对话。日常使用请确认设备页显示「本机 Codex」。系统通知样式会随手机变化。通知可能延迟，确认请以任务页为准。</p>
  </section>

  <section id="files" class="wf"><h2>09　文件中心和办公接入</h2>
  <p>试着交办第一份文档。首页选<b>个人办公 → 做文档 → Word</b>，点回形针选一份有文字层的 PDF，输入「整理成一页摘要，保留金额和日期」。检查附件后点发送。单个文件最大 8 MiB。</p>
  <div class="wf-grid">
    <article><div><h3>找回成品和附件</h3><p>点<b>办公 → 文件中心</b>，用文件名搜索，选「成品」或「上传」。点文件可保存到手机。上方用量只统计这台手机的上传。确实不用的副本标为「可清理」，点<b>清理这个上传副本 → 确认清理</b>。手机原件保留。</p></div>
    ${example('library','文件中心显示上传空间、分类和文件名搜索框')}</article>
    <article><div><h3>查看 PDF 或文档</h3><p>点文件 → <b>在手机预览</b>。也可点任务成品旁的眼睛。PDF 用翻页按钮切换，点画面放大。Office 文件显示正文摘录，核对排版请点<b>保存到手机</b>，再用办公软件打开。想提取扫描件文字，见<a href="#editions">第 13 步的「仅本地识别」</a>。</p></div>
    ${example('preview','两页 PDF 样例的第二页、放大与保存入口','center')}</article>
    <article><div><h3>选一封邮件或一项日程</h3><p>点<b>办公 → 已连接的服务</b>，选择邮箱或日历。打开后会读取列表。请在 10 分钟内选好资料、核对来源并提交要求，超时请重选。任务出现读取请求时再确认。邮件由你检查并发送，日程文件由你导入。</p></div>
    ${example('office','办公页的文件中心、已连接服务和权限管理','bottom')}</article>
  </div>
  <div class="wf-list"><h3>上传到一半断网了</h3><ol>
    <li>恢复 Tailscale 连接，回到原草稿和原项目。先检查「任务」，若任务已创建就直接打开。</li>
    <li>保留标为「已上传」的附件。看到「需重新选择」，点<b>重选</b>，核对文件名，或明确移除这份附件。</li>
    <li>核对完整后再发送。已收完整的文件会复用。同一原件可在<a href="#workspace">有效断点</a>处继续上传。若提示上次提交未确认，请按<a href="#tasks">第 08 步</a>核对。</li>
  </ol></div>
  <details><summary>办公页显示「未连接」「未开放」或没有电脑资料</summary>
    <p><b>先用手头的文件。</b> 从手机分享邮件文件（.eml）、日历文件（.ics），也可以直接把需要的文字贴进草稿。省去连接整个账号的步骤。</p>
    <p><b>想在手机选邮件和日程。</b> 在 Windows 电脑上按项目内的 <code>docs/办公模块.md</code>「连接本人账号」一节，为本人的 Google 或 Microsoft 账号完成只读授权。可能需要平台应用注册和单位批准。登录和密钥配置都在电脑完成。</p>
    <p>电脑控制台打开<b>手机接入 → 这台手机的权限</b>。只勾选需要的「收件箱列表和邮件摘要」或「日程列表」，点<b>保存权限</b>。回手机点「设备 → 权限管理 → 刷新权限」，确认本机开关已开，再回办公页。</p>
    <p><b>想用电脑资料。</b> 把待处理文件放进一个专用目录，在同一权限窗口填写「资料文件夹」或「代码文件夹」的完整本地路径并保存。建议只放本次需要的文件。回手机首页切换项目，按第 12 步浏览并勾选文件。交办时再核对清单，处理的是副本。</p>
  </details></section>

  <section id="security" class="wf"><h2>10　保护手机、核对权限和更新</h2>
  <p>以下四项都在<b>设备 → 安全与维护</b>。第一次出门前建议先设置应用锁，核对本机权限，再做一次健康检查。</p>
  <div class="wf-grid wf-security">
    <article><div><h3>开启应用锁</h3><p>先设置手机安全锁屏。点<b>应用锁 → 验证并开启应用锁</b>，按系统提示验证。切换应用后再回来试一次。开启后限制截屏，从选文件或听写返回也可能要验证。关闭也需系统验证。</p></div>
    ${example('lock','系统认证成功后的应用锁状态示例')}</article>
    <article><div><h3>只开放需要的资料</h3><p>点<b>权限管理</b>，逐项核对电脑资料、代码副本、邮箱、日历和电脑预览。点开关后再次确认。显示「电脑未开放」时，在电脑端按<a href="#files">第 09 步</a>授权。中转重启后需重新开放。</p></div>
    ${example('permissions','手机五类权限与电脑未开放的项目')}</article>
    <article><div><h3>核对本机操作</h3><p>点<b>操作记录 → 刷新</b>，按时间核对本机最近 100 条操作摘要。有右箭头的记录可进入对应任务。遇到陌生操作时，先在电脑撤销手机授权，再核对私网设备列表。<a href="#help">查看丢失手机处理办法</a>。</p></div>
    ${example('audit','按时间显示的操作记录和可进入任务的箭头')}</article>
    <article><div><h3>检查连接和安装包</h3><p>点<b>健康检查与更新 → 重新检查</b>。核对电脑是否接单、ChatGPT 是否已登录、交互协议是否匹配。这里不提交模型任务，也看不到剩余额度。图中旧手机发现新版，仅演示更新入口。</p></div>
    ${example('health','健康检查显示电脑中转、登录、协议和手机版本')}</article>
  </div>
  <div class="wf-list"><h3>从旧版升级到 0.5.1</h3><ol>
    <li>保留手机旧应用和配对信息。电脑先运行新版中转 0.8.0。手机保持私网连接，打开<b>健康检查与更新</b>。</li>
    <li>看到「发现新版本」时点<b>前往私网下载</b>。核对网址是已配对电脑的完整私网域名，路径为 <code>/install</code>，再点<b>打开浏览器</b>。旧版没有这个入口时，用手机相机扫<a href="#pair">电脑安装码</a>。</li>
    <li>下载后打开安装包，按安卓提示覆盖安装。若有签名冲突请停下核对来源，别卸载原应用。重新打开，在设备页核对版本为 0.5.1，并确认原任务可见。</li>
  </ol></div>
  <p class="wf-more">应用锁只限制这台手机的界面访问，电脑任务和已开启的后台跟进仍会继续。变更权限可能中断相关任务，已发送的内容无法撤回。电脑预览会在电脑屏幕上打开摘要，请留意周围的人。</p>
  <p class="muted">文件、账号、权限、版本差异和系统验证后的画面均用示例数据展示。真机可用的听写、验证方式、通知时效和后台耗电取决于系统与网络。能看到示例服务不代表个人邮箱或日历已经连接。</p>
  </section>`
}
