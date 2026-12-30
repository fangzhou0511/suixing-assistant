import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname,join} from 'node:path'
import {randomBytes} from 'node:crypto'

export function matrix(data){
  const req=createRequire(import.meta.url)
  try{
    const qr=join(dirname(process.execPath),'node_modules/npm/node_modules/qrcode-terminal/vendor/QRCode')
    const QR=req(qr),q=new QR(-1,req(join(qr,'QRErrorCorrectLevel')).M)
    q.addData(data);q.make()
    return q.modules.map(row=>row.map(x=>x?'1':'0').join(''))
  }catch{return []}
}
const common={'cache-control':'no-store','referrer-policy':'no-referrer','x-frame-options':'DENY','x-content-type-options':'nosniff',
  'content-security-policy':"default-src 'self'; base-uri 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'",
  'cross-origin-resource-policy':'same-origin','cross-origin-opener-policy':'same-origin'}
const allowedFiles=new Map([['/', ['index.html','text/html']],['/panel.js',['panel.js','text/javascript']],['/panel.css',['panel.css','text/css']]])
export function panel(control,port=43128){
  const secret=randomBytes(32).toString('base64url')
  const server=createServer({requestTimeout:8000,headersTimeout:6000},async(req,res)=>{
    function send(status,x,type='application/json'){
      res.writeHead(status,{...common,'content-type':type+'; charset=utf-8'})
      res.end(type==='application/json'?JSON.stringify(x):x)
    }
    const target='127.0.0.1:'+server.address().port
    if(req.headers.host!==target||req.headers.origin&&req.headers.origin!=='http://'+target)return send(403,{})
    const site=req.headers['sec-fetch-site']
    if(site&&!['none','same-origin'].includes(site))return send(403,{})
    if(req.method==='GET'&&req.url==='/health')return send(200,{app:'suixing-console-v2'})
    try{
      if(req.method==='GET'&&allowedFiles.has(req.url)){
        const [file,type]=allowedFiles.get(req.url)
        const body=readFileSync(new URL('../console/'+file,import.meta.url),'utf8')
        return send(200,body.replace('@@NONCE@@',secret),type)
      }
      if(req.method!=='POST'||req.url!=='/control'||req.headers['x-local-ui']!==secret||req.headers.origin!=='http://'+target||
        req.headers['content-type']!=='application/json')return send(403,{})
      let data=''
      req.setEncoding('utf8')
      for await(const c of req){data+=c;if(data.length>4096)return send(413,{})}
      const {action,id,settings}=JSON.parse(data)
      if(typeof action!=='string'||id!==undefined&&!(typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id)))return send(400,{})
      if(settings!==undefined&&action!=='saveAccess')return send(400,{})
      return send(200,await control(action,id,settings))
    }catch{send(400,{error:'操作未完成，请刷新状态后再试'})}
  })
  server.maxConnections=12
  return {listen:async()=>{await new Promise((ok,no)=>{server.once('error',no);server.listen(port,'127.0.0.1',ok)});return 'http://127.0.0.1:'+server.address().port},
    close(){server.close();server.closeAllConnections()}}
}
