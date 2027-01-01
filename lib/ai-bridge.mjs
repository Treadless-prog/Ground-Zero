import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { ApiError, entities } from '../store.mjs';
export const RELAY_ORIGIN='https://ground-zero-relay.blithebud2048.chatgpt.site';
export const names={area:'areas',project:'projects',task:'tasks',milestone:'milestones',document:'documents',log:'logs'};
export const readActions=['list_activity','search_workspace','get_project_progress','get_approval',...Object.entries(names).flatMap(([singular,plural])=>['list_'+plural,'get_'+singular])];
export const writeActions=Object.keys(names).flatMap(x=>['create_'+x,'update_'+x]);
const allowedActions=new Set([...readActions,...writeActions,'batch_mutate']);
const writeSet=new Set(writeActions);
const validObject=x=>x&&typeof x==='object'&&!Array.isArray(x);
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const forbiddenKeys=new Set(['archived','include_archived','__proto__','constructor','prototype']);
const hasForbidden=x=>validObject(x)&&Object.keys(x).some(k=>forbiddenKeys.has(k));
const only=(args,keys)=>{if(Object.keys(args).some(k=>!keys.includes(k)))throw new ApiError(400,'Unknown command argument')};
const requireId=id=>{if(typeof id!=='string'||!idPattern.test(id))throw new ApiError(400,'A record ID is required');return id};
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const TTL=10*60*1000;
export function makeBridge(store,path=resolve('data/ai-bridge.json')){
 let cfg={enabled:false,mode:'read',token:''};
 if(existsSync(path)){try{cfg={...cfg,...JSON.parse(readFileSync(path,'utf8'))}}catch{throw new Error('AI bridge settings could not be read; repair or remove the local ai-bridge.json file.')}}
 const approvals=new Map(), receipts=new Map();
 const prune=()=>{const now=Date.now();for(const [id,a] of approvals)if(a.expiresAt<=now)approvals.delete(id);for(const [id,r] of receipts)if(r.expiresAt<=now)receipts.delete(id)};
 const save=()=>{mkdirSync(dirname(path),{recursive:true});const temp=path+'.tmp';writeFileSync(temp,JSON.stringify(cfg),{mode:0o600});renameSync(temp,path)};
 const settings=()=>({enabled:cfg.enabled,mode:cfg.mode,token:cfg.enabled?cfg.token:'',relay:RELAY_ORIGIN});
 function configure(body){
  if(typeof body.enabled!=='boolean'||!['read','write'].includes(body.mode))throw new ApiError(400,'Invalid AI access settings');
  const old=cfg.enabled,oldMode=cfg.mode;cfg.enabled=body.enabled;cfg.mode=body.mode;
  if(cfg.enabled&&(!old||!cfg.token||body.rotate===true))cfg.token=randomBytes(32).toString('hex');
  if(!cfg.enabled)cfg.token='';
  if(old!==cfg.enabled||oldMode!==cfg.mode||body.rotate===true){approvals.clear();receipts.clear()}
  save();return settings();
 }
 function authorize(header){if(!cfg.enabled||!cfg.token)throw new ApiError(403,'AI access is disabled');const input=String(header??'');const expected='Bearer '+cfg.token;const a=Buffer.from(input),b=Buffer.from(expected);if(a.length!==b.length||!timingSafeEqual(a,b))throw new ApiError(401,'Invalid pairing code');}
 function status(header){authorize(header);return {enabled:true,mode:cfg.mode,protocol:2,capabilities:[...allowedActions],approval:'local-confirmation'};}
 function requireWrite(){if(cfg.mode!=='write'||!cfg.enabled)throw new ApiError(403,'AI is in read-only mode or disabled')}
 function readable(type,row){if(row.archived)throw new ApiError(404,'Record is archived');if((type==='projects'||row.project_id)&&!store.projectVisible(type==='projects'?row.id:row.project_id))throw new ApiError(404,'Project or ancestor is archived');return row}
 const visible=(type,id)=>readable(type,store.get(type,requireId(id)));
 function mutation({name,args}){
  if(!writeSet.has(name)||!validObject(args))throw new ApiError(400,'Invalid mutation');
  if(hasForbidden(args))throw new ApiError(403,'AI cannot access or archive archived records');
  const [verb,noun]=name.split('_'),type=names[noun];
  const {id,...fields}=args;
  if(verb==='create'&&Object.hasOwn(args,'id'))throw new ApiError(400,'Create does not accept an ID');
  if(verb==='update')visible(type,id);
  for(const k of ['area_id','project_id','parent_id'])if(fields[k]!=null)visible(k==='area_id'?'areas':k==='project_id'||type==='projects'?'projects':'tasks',fields[k]);
  if(type==='tasks'&&Array.isArray(fields.depends_on))for(const dep of fields.depends_on)visible('tasks',dep);
  return verb==='create'?store.create(type,fields,'ai-relay'):store.update(type,id,fields,'ai-relay');
 }
 function needsApproval(op){
  return /^(create|update)_project$/.test(op.name)&&op.args.status==='complete'||/^(create|update)_task$/.test(op.name)&&[true,1].includes(op.args.override_dependencies);
 }
 const summary=a=>({approval_id:a.id,state:a.state,expires_at:new Date(a.expiresAt).toISOString(),operation_count:a.operations.length});
 function pendingApprovals(){prune();return [...approvals.values()].filter(a=>a.state==='pending').map(a=>({...summary(a),operations:a.operations,changes:a.changes}));}
 function changeSet(before,after){
  const changes=[];
  for(const type of Object.keys(entities)){
   const previous=new Map(before[type].map(r=>[r.id,r]));
   for(const row of after[type]){
    const old=previous.get(row.id);
    if(!old){changes.push({type,record:row.name??row.title,created:true,after:row});continue}
    const fields={};for(const k of Object.keys(row))if(!['updated_at','created_at'].includes(k)&&JSON.stringify(old[k])!==JSON.stringify(row[k]))fields[k]={before:old[k],after:row[k]};
    if(Object.keys(fields).length)changes.push({type,record:row.name??row.title,id:row.id,fields});
   }
  }
  return changes;
 }
 function prepareApproval(id,operations){
  if(approvals.size>=30)throw new ApiError(429,'Too many approval requests; resolve pending requests first');
  const {baseline,changes}=store.transaction(()=>{const before=store.snapshot();operations.forEach(mutation);return {baseline:digest(before),changes:changeSet(before,store.snapshot())}},{preview:true});
  const a={id,state:'pending',operations:structuredClone(operations),baseline,changes,expiresAt:Date.now()+TTL};approvals.set(id,a);
  return {approval_required:true,...summary(a),message:'Review and approve in Ground Zero Settings → AI approvals. No changes have been applied.'};
 }
 function decideApproval(id,decision){
  requireWrite();prune();const a=approvals.get(requireId(id));if(!a||a.state!=='pending')throw new ApiError(409,'Approval is no longer pending');
  if(decision==='decline'){a.state='declined';return summary(a)}
  if(decision!=='approve')throw new ApiError(400,'Invalid approval decision');
  try{
   store.transaction(()=>{if(digest(store.snapshot())!==a.baseline)throw new ApiError(409,'Workspace changed since preview; request a fresh approval');a.result=a.operations.map(mutation)});
   a.state='applied';return summary(a);
  }catch(err){a.state='failed';a.error=err.message;throw err}
 }
 function execute(header,job){
  authorize(header);prune();
  if(!validObject(job)||typeof job.id!=='string'||!idPattern.test(job.id)||!allowedActions.has(job.name)||!validObject(job.args))throw new ApiError(400,'Invalid command');
  const {name,args,id}=job;
  if(hasForbidden(args))throw new ApiError(403,'AI cannot access or archive archived records');
  if(writeSet.has(name)||name==='batch_mutate'){
   requireWrite();
   const sig=digest({name,args}),prior=receipts.get(id);if(prior){if(prior.sig!==sig)throw new ApiError(409,'Command ID already used for another request');return prior.response}
   let operations=[{name,args}];
   if(name==='batch_mutate'){
    only(args,['operations']);operations=args.operations;
    if(!Array.isArray(operations)||operations.length<1||operations.length>25||operations.some(op=>!validObject(op)||!writeSet.has(op.name)||!validObject(op.args)||Object.keys(op).some(k=>!['name','args'].includes(k))))throw new ApiError(400,'Batch requires 1–25 create/update operations');
   }
   const data=name==='batch_mutate'||operations.some(needsApproval)?prepareApproval(id,operations):mutation(operations[0]);
   const response={ok:true,data};receipts.set(id,{sig,response,expiresAt:Date.now()+TTL});if(receipts.size>500)receipts.delete(receipts.keys().next().value);return response;
  }
  if(name==='get_approval'){only(args,['approval_id']);const a=approvals.get(requireId(args.approval_id));if(!a)throw new ApiError(404,'Approval expired or not found');return {ok:true,data:{...summary(a),...(a.state==='applied'?{results:a.result}:{}),...(a.error?{error:a.error}:{})}}}
  if(name==='search_workspace'){only(args,['q','scope','scope_id','type','status','priority','tag','limit']);return {ok:true,data:store.search(args)}}
  if(name==='get_project_progress'){only(args,['project_id']);visible('projects',args.project_id);return {ok:true,data:store.progress(args.project_id)}}
  if(name==='list_activity'){
   only(args,['project_id']);if(args.project_id)visible('projects',args.project_id);
   return {ok:true,data:store.activity(args.project_id).filter(a=>{try{visible(a.entity,a.entity_id);return true}catch{return false}})};
  }
  const [verb,noun]=name.split('_'),type=names[noun]??noun;
  if(!Object.hasOwn(entities,type))throw new ApiError(400,'Unknown resource');
  if(verb==='get'){only(args,['id']);return {ok:true,data:visible(type,args.id)}}
  if(verb==='list'){
   only(args,['project_id','area_id','scope_project_id','offset','limit']);const {project_id,area_id,scope_project_id,offset=0,limit=200}=args;
   if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>200)throw new ApiError(400,'Invalid pagination');
   if(project_id)visible('projects',project_id);if(area_id)visible('areas',area_id);if(scope_project_id)visible('projects',scope_project_id);
   if(project_id&&(!['tasks','documents','logs','milestones'].includes(type)||area_id||scope_project_id))throw new ApiError(400,'Invalid project scope');
   const rows=store.list(type,{project_id,area_id,scope_project_id});
   return {ok:true,data:{items:rows.slice(offset,offset+limit).map(({body,description,...r})=>({...r,...(description!==undefined?{descriptionPreview:description.slice(0,200)}:{})})),total:rows.length,truncated:offset+limit<rows.length,...(offset+limit<rows.length?{next_offset:offset+limit}:{})}};
  }
  throw new ApiError(400,'Unknown command');
 }
 return {settings,configure,status,execute,pendingApprovals,decideApproval};
}
