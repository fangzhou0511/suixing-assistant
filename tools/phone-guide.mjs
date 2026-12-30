import {readFileSync,writeFileSync} from 'node:fs'
import {upgradeGuide,workflowGuide} from './phone-upgrade.mjs'
import {advanceGuide} from './phone-advance.mjs'
const uri=f=>new URL('../'+f,import.meta.url)
const img=(file,alt)=>'<img alt="'+alt+'" src="data:image/png;base64,'+readFileSync(uri(file)).toString('base64')+'">'
const pc=(file,alt)=>'<figure class="pc">'+img('evidence/panel/'+file+'.png',alt)+'<figcaption>'+alt+' · 控制台示意</figcaption></figure>'
const phone=(file,title,desc)=>'<article class="box example"><h3>'+title+'</h3><p>'+desc+'</p>'+img('tests/ui-shots/current/'+file+'.png',title)+'</article>'
let page=readFileSync(uri('docs/手机私网.html'),'utf8')
const chapters=[
 ['pc','检查电脑'],['get','安装 Tailscale'],['join','登录同一私网'],['pair','安装与配对'],
 ['check','测试手机流量'],['usage','出门后使用'],['upgrade','首页与听写'],['tasks','对话与排队'],
 ['files','文件和办公'],['security','安全与更新'],['drafts','草稿与朗读'],['workspace','选文件和续传'],
 ['editions','文档工具和版本'],['power','长任务与用量'],['display','首页与换机'],['assistant','邮件与定时'],['help','故障排查']
]
const contents='<div id="contents" class="box contents" role="navigation" aria-label="完整目录"><h3>按需要找步骤</h3>'+
 '<p class="muted">第一次安装请从第 01 步开始。已配对要更新，请看第 10 步。第 11 步起介绍新版常用操作。</p><div>'+
 chapters.map(([id,name],i)=>'<a href="#'+id+'"><span>'+String(i+1).padStart(2,'0')+'</span>'+name+'</a>').join('')+'</div></div>'
const contentsStyle=`
 figure.pc{display:block;padding:0;background:none}h2,h3{text-wrap:balance}p,li{line-break:strict;text-wrap:pretty}
 .contents{margin:14px 0;padding:20px;scroll-margin-top:78px}.contents>div{display:grid;gap:7px;grid-template-columns:repeat(4,minmax(0,1fr))}
 .contents a{display:flex;align-items:center;gap:9px;color:var(--ink);font-size:15px;border-radius:13px;min-height:44px;background:var(--pale);padding:7px 10px}
 .contents a{min-width:0;line-height:1.4}.contents a:last-child{grid-column:1/-1;justify-content:center;color:var(--blue)}.contents a:hover{background:#e4efff}.contents span{font-size:13px;color:var(--blue);font-variant-numeric:tabular-nums}
 @media(max-width:850px){.contents>div{grid-template-columns:repeat(3,minmax(0,1fr))}}
 @media(max-width:650px){.contents>div{grid-template-columns:repeat(2,minmax(0,1fr))}.contents{padding:14px}.contents a{font-size:14px;padding:6px;gap:5px}}
 @media(max-width:560px){.bar nav a:first-child{display:inline}}
 @media(max-width:390px){.bar nav a:nth-child(3){display:none}.contents a{font-size:13px;padding:7px 5px;gap:5px}.contents{padding:12px}}
 @media print{.contents{display:none}}
`
const style='img{width:100%;display:block;border-radius:18px}figure.pc{margin:22px auto;text-align:center;max-width:840px}figure.pc img,.example img{border:1px solid var(--line);box-shadow:var(--shadow)}figcaption{font-size:13px;color:var(--muted);margin-top:12px}.example{display:flex;flex-direction:column;padding:22px;min-width:0}.example img{max-width:269px;align-self:center;margin-top:auto}.example p{margin:12px 0 20px}.steps .example h3{font-size:19px}li+li{margin-top:10px}ol{padding-left:1.5em}.pcsteps{margin-top:15px;padding:22px}.pcsteps a{overflow-wrap:anywhere}#pair .note{margin:22px auto}code{overflow-wrap:anywhere}@media(max-width:460px){.pcsteps,.example{padding:17px}.bar nav{gap:11px}.brand{white-space:nowrap}}'
const start='<section id="pc"><h2>01　先看电脑是否已就绪</h2><div class="box pcsteps"><b>已显示「私网已就绪」和「ChatGPT」？直接看第 02 步。</b><p>电脑设置只需完成一次。首次绑定真机时把电脑控制台留在屏幕上，等到第 04 步再生成配对码，以免过期。</p><ol>'+
 '<li>在家中 Windows 电脑双击 <b>启动随行助手.cmd</b>，等待浏览器打开电脑控制台。如果使用压缩包，先解压整个文件夹。手机配对时请使用控制台专门生成的私网地址。</li>'+
 '<li>检查右下方 <b>Codex 登录</b> 是 ChatGPT，点击上方蓝色 <b>连接私网</b>，在 Tailscale 官方页面用个人账号登录，批准加入名为 <b>suixing-home</b> 的设备。若有同名设备，实际名称可能带后缀。登录页过期可回到控制台点“重新连接”。</li>'+
 '<li>若提示 <b>开启私网 HTTPS</b>，点击“打开 DNS 设置”，确认 MagicDNS 已开启，在 HTTPS Certificates 下选择 Enable HTTPS。签发后设备完整域名会进入公开证书透明度日志。建议先确认名称没有个人敏感信息。若提示设备审批，需由该私网管理员批准。</li>'+
 '<li>回到控制台，等待显示 <b>私网已就绪</b>。确认电脑接电、联网并保持 Windows 登录。可以锁屏，不能关机。重启后登录 Windows，若中转没有自动启动，请重新双击启动。关闭浏览器标签页不会停止中转。</li></ol></div>'+
 '<details><summary>首次使用或重新登录时查看电脑画面</summary>'+pc('login','仅当电脑提示连接私网时，点蓝色「连接私网」按钮')+'</details>'+
 '<details><summary>电脑显示“开启私网 HTTPS”时看这里</summary>'+pc('dns','点击「打开 DNS 设置」前往 Tailscale 官方账号页面')+'<p>若证书仍在签发中，可稍候片刻。助手会重试。不要忽略证书错误，也不要将电脑端口映射到公网。</p></details></section>'
const pairing='<section id="pair"><h2>04　安装随行助手并配对</h2>'+
 '<p>手机先打开 Tailscale 并保持连接。电脑浏览器回到随行助手控制台，找到 <b>手机接入</b>。图中私网地址仅为示例，使用自己电脑显示的完整地址。</p>'+
 pc('ready','左下先点「安装码」，装好应用后再点「生成配对码」')+
 '<div class="box pcsteps"><h3>第一次先安装，再配对</h3><p><b>安装码</b>用系统相机扫，只负责下载。<b>配对码</b>用随行助手扫，只负责授权。两步都支持手动输入。</p><ol>'+
 '<li><b>手机相机扫安装码。</b> 用系统相机或浏览器扫描电脑上的“安装码”，核对目标是刚批准的私网主机，以 <code>/install</code> 结尾。如扫码不便，在浏览器输入二维码下方完整地址。下载 <b>Suixing.apk</b>，打开后安装。来源提示仅为本次浏览器或文件管理器允许安装，完成后可关回去。不要用第三方扫码服务转发二维码。已安装 0.5.1 可跳过这一步。旧版已配对时先看<a href="#security">覆盖安装</a>。</li>'+
 '<li><b>随行助手扫配对码。</b> 电脑点击“生成配对码”，保持该标签页在前台。手机进入随行助手，点“扫描电脑配对码”，允许相机并对准电脑上的新二维码。确认域名无误再点“连接电脑”。电脑配对码 90 秒一次有效，重新生成或关闭配对框后旧码作废。</li>'+
 '<li><b>不用相机也可操作。</b> 按电脑配对框显示填写完整 HTTPS 根地址和 8 位短码，根地址不带 <code>/install</code>。如设备仍绑定旧调试地址，先下载旧成品并在旧模式的设备页解除配对。新私网配对不会自动迁移旧历史。</li></ol></div>'+
 '<div class="steps">'+phone('pair','① 打开手机配对页','点“扫描电脑配对码”，别扫刚才的安装码。若未发现 VPN，先点网络状态检查。')+
 phone('pair-filled','② 确认电脑地址','核对填入的域名。点击右侧眼睛可临时查看数字，确认无误再点“连接电脑”。')+
 phone('home','③ 检查首页','顶部应显示“电脑已连接”。图中是演示设备。正式使用时应显示“个人办公”，且无“演示模式”提示。已绑定手机通常无需重扫。')+
 '</div><p class="muted">本教程使用新版实际界面搭配示例数据。截图里的账号、主机名、移动数据状态与任务仅供识别按钮。不要照抄页面中的 example 地址。</p></section>'
const using='<section id="usage"><h2>06　出门后怎么用</h2><div class="steps">'+
 phone('diagnosis','先看是否真的连通','手机进入“设备 → 连接诊断”，点“重新检查并连接”。确认最近同步时间有更新。检测到 VPN 不等于家里电脑可用。')+
 phone('voice','用语音交办','点“说一句”，例如“按附件整理一页 Word，保留表格中的数字”。检查候选、人名和时间后加入草稿，再主动发送。')+
 phone('device','保护设备内容','打开“屏幕保护”可限制截图、录屏与最近任务预览。若手机被盗，在电脑控制台与 Tailscale 设备列表分别撤销。')+
 '</div><div class="note"><b>任务和费用</b>需要模型的任务会使用电脑上已登录的 ChatGPT 订阅额度，提交的要求和资料会交给 Codex 处理。无需在安卓端登录 Codex、购买 API 或输入 API 密钥。出门前确认控制台仍在运行。日常关闭控制台页面不影响接单，点“停止并退出”会中断任务。开启“接电时保持唤醒”只在私网就绪且接单时抑制空闲睡眠，不影响系统主动睡眠、合盖或休眠。<a href="https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-setthreadexecutionstate">Windows 电源说明 ↗</a></div></section>'
page=page.replace("default-src 'none';","default-src 'none'; img-src data:;")
 .replace('</style>',style+contentsStyle+'</style>').replace('安卓手机 · 私网设置指南','随行助手 0.5.1　/　安卓免数据线连接')
 .replace('<title>用手机流量连接家里的电脑 · 随行助手</title>','<title>随行助手 0.5.1 · 安卓安装、交办与安全设置</title>')
 .replace(/<nav aria-label="页内目录">.*?<\/nav>/,'<nav aria-label="页内目录"><a href="#contents">目录</a><a href="#pair">配对</a><a href="#tasks">任务</a><a href="#help">排查</a></nav>')
 .replace('<section id="get"><h2>选择一种安装方式',contents+start+'<section id="get"><h2>02　手机安装 Tailscale')
 .replace('<h2>在安卓上加入私网','<h2>03　登录同一个 Tailscale 账号')
 .replace('<section id="check"><h2>关掉 Wi-Fi，做一次出门前检查',pairing+'<section id="check"><h2>05　关闭 Wi-Fi，验证移动数据')
 .replace('<section id="help">',()=>using+upgradeGuide()+workflowGuide()+advanceGuide()+'<section id="help">')
 .replace('<h2>卡在哪一步','<h2>17　卡在哪一步')
 .replace('<a href="../第一次使用.html">返回随行助手图文教程</a>','<a href="#contents">回到目录</a>')
 .replace('如果电脑刚重启，先双击「启动随行助手.cmd」。','电脑刚重启时，先登录 Windows。中转未启动再双击「启动随行助手.cmd」。')
 .replace('家里路由器地址或 <code>127.0.0.1</code>','家里路由器地址或电脑控制台地址')
for(const [id] of chapters)if(!page.includes('<section id="'+id+'"'))throw Error('教程章节缺失 '+id)
writeFileSync(uri('第一次使用.html'),page)
