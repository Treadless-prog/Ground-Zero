import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { openStore, ApiError } from './store.mjs';
import { current, config, check, previous, getState, setState } from './updater.mjs';
const store=openStore();const host='127.0.0.1';const port=Number(process.env.PORT||8787);const assets={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
const json=(res,code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
async function readBody(req){if(!String(req.headers['content-type']).startsWith('application/json'))throw new ApiError(415,'Use application/json');let body='';for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>1000000)throw new ApiError(413,'Request too large')}try{return JSON.parse(body)}catch{throw new ApiError(400,'Invalid JSON')}}
let updateCache=null,updateBusy=false;
function updateStatus(){const state=getState();return {current:current(),available:updateCache?.available??null,configured:!!config(),repo:config()?.repo??null,previous:previous()?.version??null,declined:state.declined??null,lastChecked:state.lastChecked??null,message:state.message??null,supervised:typeof process.send==='function'}}
async function updateRoute(req,res,url){
 if(url.pathname==='/api/updates/status'&&req.method==='GET')return json(res,200,updateStatus());
 if(req.method!=='POST')throw new ApiError(405,'Method not allowed');
 const body=await readBody(req);
 if(url.pathname==='/api/updates/check'){try{updateCache=await check();return json(res,200,updateStatus())}catch(e){throw new ApiError(502,e.message)}}
 if(url.pathname==='/api/updates/decline'){if(!updateCache?.available||body.version!==updateCache.available.version)throw new ApiError(409,'Release is no longer available');setState({declined:body.version});return json(res,200,updateStatus())}
 if(['/api/updates/install','/api/updates/rollback'].includes(url.pathname)){
  if(typeof process.send!=='function')throw new ApiError(409,'Restart Ground Zero using its launcher to enable updates');
  if(updateBusy)throw new ApiError(409,'An update is already in progress');
  const action=url.pathname.endsWith('install')?'install':'rollback';
  if(action==='install'&&(!updateCache?.available||body.version!==updateCache.available.version))throw new ApiError(409,'Check for updates again first');
  if(action==='rollback'&&!previous())throw new ApiError(409,'No previous release available');
  updateBusy=true;json(res,202,{accepted:true});setTimeout(()=>process.send({action,version:body.version}),250);return;
 }
 throw new ApiError(404,'Unknown update action');
}
const server=createServer(async(req,res)=>{try{const url=new URL(req.url,'http://localhost');if(!['127.0.0.1:'+server.address().port,'localhost:'+server.address().port].includes(req.headers.host))throw new ApiError(403,'Invalid host');const origin=req.headers.origin;if(origin&&origin!==`http://${req.headers.host}`)throw new ApiError(403,'Cross-origin requests disabled');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");if(req.method==='GET'&&url.pathname==='/api/health')return json(res,200,{version:current(),ok:true});if(url.pathname.startsWith('/api/updates/'))return await updateRoute(req,res,url);if(req.method==='GET'&&assets[url.pathname]){const [file,mime]=assets[url.pathname];res.writeHead(200,{'Content-Type':mime});return res.end(await readFile(fileURLToPath(new URL(`./public/${file}`,import.meta.url))))}if(req.method==='GET'&&url.pathname==='/api/activity')return json(res,200,store.activity(url.searchParams.get('project_id')));if(req.method==='GET'&&url.pathname==='/api/export'){res.setHeader('Content-Disposition','attachment; filename="workspace-export.json"');return json(res,200,store.snapshot())}const m=url.pathname.match(/^\/api\/(projects|tasks|documents|logs)(?:\/([a-zA-Z0-9-]+))?$/);if(!m)throw new ApiError(404,'Not found');const [,type,id]=m;if(req.method==='GET')return json(res,200,id?store.get(type,id):store.list(type,{project_id:url.searchParams.get('project_id'),archived:url.searchParams.get('archived')==='true'}));if(req.method==='POST'&&!id)return json(res,201,store.create(type,await readBody(req)));if(req.method==='PATCH'&&id)return json(res,200,store.update(type,id,await readBody(req)));throw new ApiError(405,'Method not allowed')}catch(e){json(res,e.status||500,{error:e.status?e.message:'Internal server error'});if(!e.status)console.error(e)}});server.listen(port,host,()=>console.log(`Workspace running at http://${host}:${server.address().port}`));

process.on('message',message=>{if(message?.action==='stop-for-update'){server.close(()=>{store.db.close();process.exit(0)});server.closeAllConnections();}});
