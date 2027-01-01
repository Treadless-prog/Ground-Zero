/** Local stdio MCP client. All commands use the running app's permission and approval boundary. */
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { entities } from './store.mjs';
const schemas={};for(const [type,spec] of Object.entries(entities)){schemas[type]=Object.fromEntries(Object.entries(spec.fields).filter(([k])=>k!=='archived').map(([k,v])=>[k,{...(Array.isArray(v)?{type:'string',enum:v}:v==='bool'?{type:'boolean'}:v==='nullable-id'?{type:['string','null']}:['percent','estimate','hours'].includes(v)?{type:['number','null']}:['tags','ids'].includes(v)?{type:'array',items:{type:'string'}}:{type:'string'}),description:k.replaceAll('_',' ')}]));}
const entityNames={areas:'area',projects:'project',tasks:'task',milestones:'milestone',documents:'document',logs:'log'};
const tools=[];
function add(name,description,properties,required,readOnly=false){tools.push({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint:readOnly,destructiveHint:false,openWorldHint:false}});}
const string={type:'string'},integer={type:'integer'};
for(const type of Object.keys(entities)){const singular=entityNames[type];add('list_'+type,'List visible Ground Zero '+type+'; use returned IDs for subsequent changes.',{...(['areas','projects'].includes(type)?{}:{project_id:string}),...(type==='areas'?{}:{area_id:string,scope_project_id:string}),offset:integer,limit:integer},[],true);add('get_'+singular,'Read one visible Ground Zero '+singular+' by exact ID.',{id:string},['id'],true);add('create_'+singular,'Create only on explicit user request. High-impact operations require local approval.',schemas[type],entities[type].required);add('update_'+singular,'Update supplied fields only on explicit user request. No archive or deletion. High-impact operations require local approval.',{id:string,...schemas[type]},['id']);}
add('search_workspace','Search visible workspace titles and contents with optional hierarchy scope and filters.',{q:string,scope:{type:'string',enum:['workspace','area','project','uncategorized']},scope_id:string,type:string,status:string,priority:string,tag:string,limit:integer},['q'],true);
add('get_project_progress','Read calculated and manual progress for a visible project.',{project_id:string},['project_id'],true);
add('list_activity','Read recent visible activity in Ground Zero.',{project_id:string},[],true);
add('batch_mutate','Preview 1–25 create/update operations. The owner must approve in Ground Zero Settings; all changes apply together or none.',{operations:{type:'array',minItems:1,maxItems:25,items:{type:'object',properties:{name:{type:'string',enum:tools.filter(t=>/^(create|update)_/.test(t.name)).map(t=>t.name)},args:{type:'object'}},required:['name','args'],additionalProperties:false}}},['operations']);
add('get_approval','Check a local approval request. This cannot approve it.',{approval_id:string},['approval_id'],true);
async function command(name,args){
 if(!tools.some(t=>t.name===name))throw Error('Unknown tool');
 let cfg;try{cfg=JSON.parse(readFileSync(process.env.GROUND_ZERO_AI_CONFIG??resolve('data/ai-bridge.json'),'utf8'))}catch{throw Error('Start Ground Zero and enable AI access in Settings.')}
 if(!cfg.enabled||!cfg.token)throw Error('AI access is disabled');
 const port=Number(process.env.PORT||8787);if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid Ground Zero port');
 const r=await fetch('http://127.0.0.1:'+port+'/api/ai/execute',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+cfg.token},body:JSON.stringify({id:randomUUID(),name,args}),signal:AbortSignal.timeout(30000)});
 const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error??'Ground Zero command failed');return data.data;
}
const send=o=>process.stdout.write(JSON.stringify(o)+'\n');
const rl=createInterface({input:process.stdin,crlfDelay:Infinity});
rl.on('line',async line=>{let req;try{req=JSON.parse(line)}catch{return}if(!Object.hasOwn(req,'id'))return;const {id,method,params={}}=req;try{let result;if(method==='initialize')result={protocolVersion:params.protocolVersion==='2025-03-26'?'2025-03-26':'2025-11-25',capabilities:{tools:{listChanged:false}},serverInfo:{name:'ground-zero',version:'0.4.0-dev'}};else if(method==='ping')result={};else if(method==='tools/list')result={tools};else if(method==='tools/call'){try{const data=await command(params.name,params.arguments??{});result={content:[{type:'text',text:JSON.stringify(data)}],isError:false}}catch(err){result={content:[{type:'text',text:err.message}],isError:true}}}else{return send({jsonrpc:'2.0',id,error:{code:-32601,message:'Method not found'}})}send({jsonrpc:'2.0',id,result})}catch(err){send({jsonrpc:'2.0',id,error:{code:-32603,message:err.message}})}});
