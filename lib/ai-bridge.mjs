import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { ApiError, entities } from '../store.mjs';
export const RELAY_ORIGIN='https://ground-zero-relay.blithebud2048.chatgpt.site';
const names={project:'projects',task:'tasks',document:'documents',log:'logs'};
const allowedActions=new Set(['list_projects','list_tasks','list_documents','list_logs','list_activity',...Object.keys(names).flatMap(x=>['get_'+x,'create_'+x,'update_'+x])]);
export function makeBridge(store,path=resolve('data/ai-bridge.json')){
 let cfg={enabled:false,mode:'read',token:''};
 if(existsSync(path)){try{cfg={...cfg,...JSON.parse(readFileSync(path,'utf8'))}}catch{throw new Error('AI bridge settings could not be read; repair or remove the local ai-bridge.json file.')}}
 const save=()=>{mkdirSync(dirname(path),{recursive:true});const temp=path+'.tmp';writeFileSync(temp,JSON.stringify(cfg),{mode:0o600});renameSync(temp,path)};
 const settings=()=>({enabled:cfg.enabled,mode:cfg.mode,token:cfg.enabled?cfg.token:'',relay:RELAY_ORIGIN});
 function configure(body){
  if(typeof body.enabled!=='boolean'||!['read','write'].includes(body.mode))throw new ApiError(400,'Invalid AI access settings');
  const old=cfg.enabled;cfg.enabled=body.enabled;cfg.mode=body.mode;
  if(cfg.enabled&&(!old||!cfg.token||body.rotate===true))cfg.token=randomBytes(32).toString('hex');
  if(!cfg.enabled)cfg.token='';
  save();return settings();
 }
 function authorize(header){if(!cfg.enabled||!cfg.token)throw new ApiError(403,'AI access is disabled');const input=String(header??'');const expected='Bearer '+cfg.token;const a=Buffer.from(input),b=Buffer.from(expected);if(a.length!==b.length||!timingSafeEqual(a,b))throw new ApiError(401,'Invalid pairing code');}
 function status(header){authorize(header);return {enabled:true,mode:cfg.mode};}
 function execute(header,job){
  authorize(header);
  if(!job||typeof job.id!=='string'||!/^[-a-f0-9]{36}$/.test(job.id)||!allowedActions.has(job.name)||!job.args||typeof job.args!=='object'||Array.isArray(job.args))throw new ApiError(400,'Invalid command');
  const {name,args}=job;
  if(/^(create|update)_/.test(name)&&cfg.mode!=='write')throw new ApiError(403,'AI is in read-only mode');
  // No archive, delete, export, shell, or generic API tools.
  if(Object.hasOwn(args,'archived')||Object.hasOwn(args,'include_archived'))throw new ApiError(403,'AI cannot access or archive archived records');
  const [verb,noun]=name.split('_');const type=names[noun]??noun;
  if(name==='list_activity')return {ok:true,data:store.activity(args.project_id)};
  if(!Object.hasOwn(entities,type))throw new ApiError(400,'Unknown resource');
  function readable(row){if(row.archived)throw new ApiError(404,'Record is archived');if((type==='projects'||row.project_id)&&!store.projectVisible(type==='projects'?row.id:row.project_id))throw new ApiError(404,'Project or ancestor is archived');return row}
  if(verb==='list'){const rows=store.list(type,{project_id:args.project_id});const filtered=rows.filter(r=>!r.project_id||!store.get('projects',r.project_id).archived);return {ok:true,data:{items:filtered.slice(0,200).map(({body,description,...r})=>({...r,...(description!==undefined?{descriptionPreview:description.slice(0,200)}:{})})),total:filtered.length,truncated:filtered.length>200}}}
  if(verb==='get')return {ok:true,data:readable(store.get(type,args.id))};
  if(verb==='create')return {ok:true,data:store.create(type,args,'ai-relay')};
  if(verb==='update'){const {id,...fields}=args;readable(store.get(type,id));return {ok:true,data:store.update(type,id,fields,'ai-relay')}}
  throw new ApiError(400,'Unknown command');
 }
 return {settings,configure,status,execute};
}
