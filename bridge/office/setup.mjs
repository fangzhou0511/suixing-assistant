/** Optional interactive desktop setup. This is never invoked by the phone or on server startup. */
import { randomBytes, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { acceptCode, providers, forget } from './oauth.mjs';

async function setup(provider,command) {
  if (!Object.hasOwn(providers, provider) || ![undefined,'forget'].includes(command)) {
    throw new Error('用法 node bridge/office/setup.mjs google|microsoft [forget]');
  }
  if (command==='forget') {
    await forget(provider);
    console.log('已清除电脑中的授权文件。要撤销服务端授权，请在原平台账号设置中移除该应用。');
    return;
  }
  if(process.platform!=='win32') throw new Error('请在本人 Windows 电脑上设置');
  const google=provider==='google';
  const id=process.env[google?'ASSISTANT_GOOGLE_CLIENT_ID':'ASSISTANT_MICROSOFT_CLIENT_ID'];
  const secret=google ? process.env.ASSISTANT_GOOGLE_CLIENT_SECRET : undefined;
  if(!id || !/^[a-zA-Z0-9._-]{6,255}$/.test(id)) throw new Error('请先按 docs/办公模块.md 配置桌面客户端 ID。未连接任何账号。');
  const {auth,scope}=providers[provider];
  const state=randomBytes(32).toString('base64url');
  const verifier=randomBytes(48).toString('base64url');
  const challenge=createHash('sha256').update(verifier).digest('base64url');
  const srv=createServer({requestTimeout:5000,headersTimeout:5000,keepAliveTimeout:1000});
  srv.listen(0,'127.0.0.1');
  await once(srv,'listening');
  const host=(google?'127.0.0.1':'localhost')+':'+srv.address().port;
  const target=google?'/':'/office';
  const redirect='http://'+host+target;
  const url=new URL(auth);
  url.search = new URLSearchParams({
    response_type:'code',scope,redirect_uri:redirect,client_id:id,state,
    code_challenge:challenge,code_challenge_method:'S256',
    ...(google?{access_type:'offline',prompt:'consent'}:{prompt:'select_account',response_mode:'query'})
  });
  let timeout;
  try {
    const code=await new Promise((ok,fail)=>{
      let consumed=false;
      timeout=setTimeout(()=>fail(new Error('授权已超时，请重新运行')),180000);
      srv.on('request',(req,res)=>{
        res.setHeader('Content-Type','text/plain; charset=utf-8');
        res.setHeader('Cache-Control','no-store');
        res.setHeader('Referrer-Policy','no-referrer');
        let parsed;
        try {parsed=new URL(req.url,redirect);} catch {}
        if(consumed||req.method!=='GET'||req.headers.host!==host||!parsed||
            parsed.host!==host||parsed.pathname!==target||parsed.searchParams.get('state')!==state){
          res.writeHead(400).end('无效的本机授权回调');
          return;
        }
        consumed=true;
        const value=parsed.searchParams.get('code');
        if(parsed.searchParams.get('error')||!value){
          res.writeHead(400).end('未完成授权，请关闭此页');
          fail(new Error('用户拒绝授权或服务未返回授权码'));
          return;
        }
        res.end('已收到授权回调，请关闭此页并查看电脑端结果。');
        ok(value);
      });
      console.log('请在本机默认浏览器核对账号和只读权限，三分钟内有效。');
      const opener=spawn(join(process.env.SystemRoot,'System32','rundll32.exe'),['url.dll,FileProtocolHandler',url.href],{
        shell:false,windowsHide:true,stdio:'ignore'
      });
      opener.once('error',()=>fail(new Error('无法打开浏览器，请检查 Windows 默认浏览器')));
    });
    await acceptCode(provider,{id,secret},{code,redirect_uri:redirect,code_verifier:verifier});
    console.log('已保存本人 Windows 账户保护的只读授权。现在可在手机上刷新连接状态。');
  } finally {clearTimeout(timeout);srv.close();srv.closeAllConnections();}
}

setup(process.argv[2],process.argv[3]).catch(err=>{
  console.error(err.message.startsWith('用法')||/^[\u4e00-\u9fff]/.test(err.message) ? err.message : '授权配置未完成，请检查配置与本机运行环境');
  process.exitCode=1;
});
