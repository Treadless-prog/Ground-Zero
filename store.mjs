import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import {taskGraph,evaluateTasks,summarizeWork} from './lib/task-engine.mjs';
import {initSearchIndex,parseSearch,searchableTypes} from './lib/search-index.mjs';
export const defaultDb = process.env.WORKSPACE_DB === ':memory:' ? ':memory:' : resolve(process.env.WORKSPACE_DB || 'data/workspace.sqlite');
export const entities = {
 areas:{fields:{name:'text',description:'string',color:'color',archived:'bool'},defaults:{description:'',color:'#818cf8',archived:0},required:['name']},
 projects:{fields:{area_id:'nullable-id',parent_id:'nullable-id',progress_override:'percent',name:'text',description:'string',status:['planned','active','on-hold','complete'],color:'color',due:'date',archived:'bool'}, defaults:{area_id:null,parent_id:null,progress_override:null,description:'',status:'planned',color:'#818cf8',due:'',archived:0},required:['name']},
 tasks:{fields:{project_id:'id',parent_id:'nullable-id',title:'text',description:'string',status:['backlog','todo','in-progress','blocked','review','done'],priority:['low','normal','high','urgent'],start:'date',due:'date',estimated_hours:'estimate',actual_hours:'hours',assignee:'string',tags:'tags',depends_on:'ids',override_dependencies:'bool',archived:'bool'},defaults:{parent_id:null,description:'',status:'todo',priority:'normal',start:'',due:'',estimated_hours:null,actual_hours:null,assignee:'',tags:[],depends_on:[],override_dependencies:0,archived:0},required:['project_id','title']},
 milestones:{fields:{project_id:'id',title:'text',description:'string',status:['planned','achieved'],due:'date',archived:'bool'},defaults:{description:'',status:'planned',due:'',archived:0},required:['project_id','title']},
 documents:{fields:{project_id:'id',title:'text',body:'long',archived:'bool'},defaults:{body:'',archived:0},required:['project_id','title']},
 logs:{fields:{project_id:'id',title:'text',body:'long',kind:['note','decision','milestone','issue'],archived:'bool'},defaults:{body:'',kind:'note',archived:0},required:['project_id','title']}
};
export class ApiError extends Error { constructor(status,message){super(message);this.status=status;} }
export function openStore(path=defaultDb,{forceSearchFallback=false}={}){
 if(path!==':memory:')mkdirSync(dirname(path),{recursive:true});
 const db=new DatabaseSync(path); db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,color TEXT NOT NULL,due TEXT NOT NULL,archived INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,priority TEXT NOT NULL,due TEXT NOT NULL,archived INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,body TEXT NOT NULL,archived INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS logs(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,body TEXT NOT NULL,kind TEXT NOT NULL,archived INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS activity(id TEXT PRIMARY KEY,entity TEXT NOT NULL,entity_id TEXT NOT NULL,project_id TEXT NOT NULL,action TEXT NOT NULL,actor TEXT NOT NULL,title TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS tasks_project_idx ON tasks(project_id); CREATE INDEX IF NOT EXISTS docs_project_idx ON documents(project_id); CREATE INDEX IF NOT EXISTS logs_project_idx ON logs(project_id);`);
 // Additive, idempotent migration. v0.3 inserts name columns explicitly, so these nullable links survive code rollback.
 db.exec('BEGIN IMMEDIATE');
 try {
  db.exec('CREATE TABLE IF NOT EXISTS areas(id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL,color TEXT NOT NULL,archived INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL)');
  const columns=new Set(db.prepare('PRAGMA table_info(projects)').all().map(c=>c.name));
  if(!columns.has('area_id'))db.exec('ALTER TABLE projects ADD COLUMN area_id TEXT REFERENCES areas(id)');
  if(!columns.has('parent_id'))db.exec('ALTER TABLE projects ADD COLUMN parent_id TEXT REFERENCES projects(id)');
  if(!columns.has('progress_override'))db.exec('ALTER TABLE projects ADD COLUMN progress_override REAL');
  const taskColumns=new Set(db.prepare('PRAGMA table_info(tasks)').all().map(c=>c.name));
  const addTask=(key,definition)=>{if(!taskColumns.has(key))db.exec('ALTER TABLE tasks ADD COLUMN '+key+' '+definition)};
  addTask('parent_id','TEXT REFERENCES tasks(id)');
  addTask('start',"TEXT NOT NULL DEFAULT ''");
  addTask('estimated_hours','REAL');
  addTask('actual_hours','REAL');
  addTask('assignee',"TEXT NOT NULL DEFAULT ''");
  addTask('tags',"TEXT NOT NULL DEFAULT '[]'");
  addTask('override_dependencies','INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS task_dependencies(task_id TEXT NOT NULL REFERENCES tasks(id),dependency_id TEXT NOT NULL REFERENCES tasks(id),PRIMARY KEY(task_id,dependency_id));
   CREATE INDEX IF NOT EXISTS task_dependency_reverse_idx ON task_dependencies(dependency_id);
   CREATE INDEX IF NOT EXISTS tasks_parent_idx ON tasks(parent_id);
   CREATE TABLE IF NOT EXISTS milestones(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,due TEXT NOT NULL,archived INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS milestones_project_idx ON milestones(project_id);`);
  db.exec('CREATE INDEX IF NOT EXISTS projects_area_idx ON projects(area_id); CREATE INDEX IF NOT EXISTS projects_parent_idx ON projects(parent_id);');
  db.exec('COMMIT');
 } catch(e){db.exec('ROLLBACK');db.close();throw e}
 let searchIndex;try{searchIndex=initSearchIndex(db,{forceFallback:forceSearchFallback})}catch(e){db.close();throw e}
 const spec=type=>{if(!Object.hasOwn(entities,type))throw new ApiError(404,'Unknown resource');return entities[type]};
 function rawGet(type,id){spec(type);const r=db.prepare(`SELECT * FROM ${type} WHERE id=?`).get(id);if(!r)throw new ApiError(404,'Record not found');return r;}
 function taskRows(){
  const links=new Map();for(const {task_id,dependency_id} of db.prepare('SELECT * FROM task_dependencies ORDER BY dependency_id').all()){if(!links.has(task_id))links.set(task_id,[]);links.get(task_id).push(dependency_id)}
  return db.prepare('SELECT * FROM tasks').all().map(t=>({...t,tags:JSON.parse(t.tags),depends_on:links.get(t.id)??[]}));
 }
 function taskView(rows=taskRows()){return evaluateTasks(rows,{visible:t=>projectVisible(t.project_id)})}
 function get(type,id){const r=rawGet(type,id);return type==='tasks'?taskView().get(id):r}
 function validate(type,body,existing){const s=spec(type);if(!body||typeof body!=='object'||Array.isArray(body))throw new ApiError(400,'Expected an object');const out={};for(const [k,v] of Object.entries(body)){if(!Object.hasOwn(s.fields,k))throw new ApiError(400,`Unknown field: ${k}`);const rule=s.fields[k];let ok;if(Array.isArray(rule))ok=rule.includes(v);else if(rule==='bool')ok=[0,1,true,false].includes(v);else if(rule==='text')ok=typeof v==='string'&&v.trim().length>0&&v.length<=250;else if(rule==='string')ok=typeof v==='string'&&v.length<=10000;else if(rule==='long')ok=typeof v==='string'&&v.length<=250000;else if(rule==='date')ok=typeof v==='string'&&(v===''||/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);else if(rule==='color')ok=typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);else if(rule==='id')ok=typeof v==='string'&&v.length<=100;else if(rule==='nullable-id')ok=v===null||(typeof v==='string'&&v.length>0&&v.length<=100);else if(rule==='percent')ok=v===null||typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100;else if(rule==='estimate'||rule==='hours')ok=v===null||typeof v==='number'&&Number.isFinite(v)&&v<1000000&&(rule==='estimate'?v>0:v>=0);else if(rule==='tags')ok=Array.isArray(v)&&v.length<=100&&v.every(x=>typeof x==='string'&&x.trim().length>0&&x.length<=80);else if(rule==='ids')ok=Array.isArray(v)&&v.length<=500&&v.every(x=>typeof x==='string'&&x.length>0&&x.length<=100);if(!ok)throw new ApiError(400,`Invalid ${k}`);out[k]=rule==='bool'?Number(v):rule==='text'?v.trim():v;}
 if(Object.hasOwn(out,'tags'))out.tags=[...new Set(out.tags.map(x=>x.trim()))];
 if(Object.hasOwn(out,'depends_on'))out.depends_on=[...new Set(out.depends_on)].sort();
 if(!existing){Object.assign(out,{...s.defaults,...out});for(const k of s.required)if(!out[k])throw new ApiError(400,`${k} is required`);}
 if(type==='areas'){
  if(out.archived===1&&existing&&db.prepare('SELECT id FROM projects WHERE area_id=? AND archived=0 LIMIT 1').get(existing.id))throw new ApiError(409,'Move or archive active projects before archiving this area');
 }else if(type==='projects'){
  const parent=Object.hasOwn(out,'parent_id')?out.parent_id:existing?.parent_id??null;
  // An area belongs to a root. Descendants inherit it from their root.
  if(parent&&Object.hasOwn(out,'parent_id')&&!Object.hasOwn(body,'area_id'))out.area_id=null;
  const area=Object.hasOwn(out,'area_id')?out.area_id:existing?.area_id??null;
  if(parent&&area)throw new ApiError(400,'A subproject inherits its area; set area_id only on root projects');
  if(parent){
   const visited=new Set(existing?[existing.id]:[]);
   let node=parent;
   while(node){if(visited.has(node))throw new ApiError(409,'Project hierarchy cannot contain a cycle');visited.add(node);const p=get('projects',node);if(p.archived)throw new ApiError(409,'Parent project is archived');if(p.area_id&&get('areas',p.area_id).archived)throw new ApiError(409,'Parent area is archived');node=p.parent_id;}
  }
  if(area&&get('areas',area).archived)throw new ApiError(409,'Area is archived');
  if(out.archived===1&&existing&&db.prepare('SELECT id FROM projects WHERE parent_id=? AND archived=0 LIMIT 1').get(existing.id))throw new ApiError(409,'Move or archive active subprojects before archiving this project');
 }else{const p=get('projects',out.project_id??existing?.project_id);if(!projectVisible(p.id))throw new ApiError(409,'Project or an ancestor is archived');}return out;}
 function record(type,row,action,actor){db.prepare('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),type,row.id,type==='projects'?row.id:type==='areas'?'':row.project_id,action,actor,row.name??row.title,new Date().toISOString());}
 let transactionDepth=0;
 function transaction(fn,{preview=false}={}){
  const nested=transactionDepth>0,point='gz_tx_'+transactionDepth;
  db.exec(nested?'SAVEPOINT '+point:'BEGIN IMMEDIATE');transactionDepth++;
  const rollback=()=>{if(nested)db.exec('ROLLBACK TO '+point+'; RELEASE '+point);else db.exec('ROLLBACK')};
  try{const r=fn();if(preview)rollback();else db.exec(nested?'RELEASE '+point:'COMMIT');return r}catch(e){rollback();throw e}finally{transactionDepth--}
 }
 function insertRow(type,row){const keys=Object.keys(row);db.prepare(`INSERT INTO ${type} (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`).run(...Object.values(row));}
 function updateRow(type,id,data){db.prepare(`UPDATE ${type} SET ${Object.keys(data).map(k=>`${k}=?`).join(',')} WHERE id=?`).run(...Object.values(data),id);}
 function taskMutation(id,body,actor){
  const rows=taskRows(),orig=id?rows.find(t=>t.id===id):null;
  if(id&&!orig)throw new ApiError(404,'Record not found');
  const data=validate('tasks',body,orig);if(id&&!Object.keys(data).length)return get('tasks',id);
  const now=new Date().toISOString(),task={...orig,...data,id:id??randomUUID(),created_at:orig?.created_at??now,updated_at:now};
  if(orig&&Object.hasOwn(data,'depends_on')&&!Object.hasOwn(body,'override_dependencies')&&JSON.stringify(task.depends_on)!==JSON.stringify(orig.depends_on))task.override_dependencies=0;
  const staged=[...rows.filter(t=>t.id!==task.id),task];
  const graph=taskGraph(staged);
  if(task.parent_id){const p=graph.byId.get(task.parent_id);if(p.archived)throw new ApiError(409,'Parent task is archived')}
  const kids=(graph.children.get(task.id)??[]).filter(x=>!graph.byId.get(x).archived);
  if(task.archived&&kids.length)throw new ApiError(409,'Move or archive active subtasks before archiving this task');
  if(task.start&&task.due&&task.start>task.due)throw new ApiError(400,'Start date cannot be after due date');
  let views=taskView(staged),view=views.get(task.id);
  // An acknowledged override applies until it is reset or dependencies change.
  const starts=['in-progress','review','done'].includes(task.status);
  const changedStatus=!orig||Object.hasOwn(body,'status')&&orig.status!==task.status;
  const changedDeps=orig&&JSON.stringify(orig.depends_on)!==JSON.stringify(task.depends_on);
  const explicitOverride=body.override_dependencies===true||body.override_dependencies===1;
  if(starts&&(changedStatus||changedDeps)&&view.unmet_dependencies.length&&!explicitOverride&&!task.override_dependencies)throw new ApiError(409,'Unfinished prerequisites; explicitly override dependency warning to proceed');
  if(body.status==='done'&&kids.length&&view.status!=='done')throw new ApiError(409,'Complete all subtasks before completing their parent');
  const {depends_on,tags,...storage}=task;storage.tags=JSON.stringify(tags);
  if(id)updateRow('tasks',id,storage);else insertRow('tasks',storage);
  db.prepare('DELETE FROM task_dependencies WHERE task_id=?').run(task.id);
  for(const dep of depends_on)db.prepare('INSERT INTO task_dependencies VALUES(?,?)').run(task.id,dep);
  record('tasks',task,id?(data.archived===1?'archived':data.archived===0&&orig.archived?'restored':'updated'):'created',actor);
  if(explicitOverride&&view.unmet_dependencies.length&&(!orig?.override_dependencies||changedStatus||changedDeps))record('tasks',task,'dependency-override',actor);
  // Automatically synchronize parent task statuses, including reopening after a child is reopened.
  for(const t of staged){const derived=views.get(t.id);if(!t.archived&&t.status!==derived.status){updateRow('tasks',t.id,{status:derived.status,updated_at:now});record('tasks',derived,derived.status==='done'?'auto-completed':'auto-reopened',actor);}}
  return get('tasks',task.id);
 }
 function create(type,body,actor='local'){return transaction(()=>{if(type==='tasks')return taskMutation(null,body,actor);const data=validate(type,body);const now=new Date().toISOString();const row={id:randomUUID(),...data,created_at:now,updated_at:now};insertRow(type,row);record(type,row,'created',actor);return get(type,row.id);});}
 function update(type,id,body,actor='local'){return transaction(()=>{if(type==='tasks')return taskMutation(id,body,actor);const orig=get(type,id);const data=validate(type,body,orig);if(!Object.keys(data).length)return orig;data.updated_at=new Date().toISOString();updateRow(type,id,data);const row=get(type,id);record(type,row,data.archived===1?'archived':data.archived===0&&orig.archived?'restored':'updated',actor);return row;});}
 function projectVisible(id){
  const seen=new Set();let node=id;
  while(node){if(seen.has(node))return false;seen.add(node);const p=get('projects',node);if(p.archived||p.area_id&&get('areas',p.area_id).archived)return false;node=p.parent_id;}
  return true;
 }
 function scopeProjects({area_id,scope_project_id,archived=false}={}){
  if(area_id&&scope_project_id)throw new ApiError(400,'Choose one project scope');
  const projects=db.prepare('SELECT * FROM projects').all();
  const byParent=new Map();for(const p of projects){if(!byParent.has(p.parent_id))byParent.set(p.parent_id,[]);byParent.get(p.parent_id).push(p);}
  let pending;
  if(scope_project_id)pending=[get('projects',scope_project_id)];
  else if(area_id){get('areas',area_id);pending=projects.filter(p=>p.area_id===area_id&&!p.parent_id);}
  else pending=projects.filter(p=>!p.parent_id);
  const found=new Set(),visited=new Set();
  while(pending.length){const p=pending.pop();if(visited.has(p.id))continue;visited.add(p.id);if(!archived&&!projectVisible(p.id))continue;found.add(p.id);for(const child of byParent.get(p.id)??[])pending.push(child);}
  return found;
 }
 function list(type,{project_id,area_id,scope_project_id,archived=false}={}){
  spec(type);const where=[],args=[];
  if(!archived)where.push('archived=0');
  if(project_id&&['tasks','documents','logs','milestones'].includes(type)){where.push('project_id=?');args.push(project_id);}
  if((area_id||scope_project_id)&&type==='areas')throw new ApiError(400,'Project scopes do not apply to areas');
  const rows=db.prepare(`SELECT * FROM ${type}${where.length?' WHERE '+where.join(' AND '):''} ORDER BY updated_at DESC`).all(...args);
  const scope=area_id||scope_project_id?scopeProjects({area_id,scope_project_id,archived}):null;
  const views=type==='tasks'?taskView():null;
  return rows.filter(r=>{
   const project=type==='projects'?r.id:r.project_id;
   if(!project)return true;
   return (!scope||scope.has(project))&&(archived||projectVisible(project));
  }).map(r=>views?views.get(r.id):r);
 }
 function search({q='',scope='workspace',scope_id='',type='',status='',priority='',tag='',include_archived=false,limit=50}={}){
  if(!['workspace','area','project','uncategorized'].includes(scope))throw new ApiError(400,'Invalid search scope');
  if(type&&!searchableTypes.includes(type))throw new ApiError(400,'Invalid record type');
  if(typeof status!=='string'||typeof priority!=='string'||typeof tag!=='string'||tag.length>80)throw new ApiError(400,'Invalid search filters');
  if(typeof include_archived!=='boolean'||!Number.isInteger(limit)||limit<1||limit>100)throw new ApiError(400,'Invalid search options');
  const parsed=parseSearch(q);
  const projectMap=new Map(db.prepare('SELECT * FROM projects').all().map(r=>[r.id,r]));
  const areaMap=new Map(db.prepare('SELECT * FROM areas').all().map(r=>[r.id,r]));
  let scopeIds=null;
  if(scope==='project'||scope==='area'){
   if(!scope_id)throw new ApiError(400,'Search scope requires an ID');
   scopeIds=scopeProjects({[scope==='area'?'area_id':'scope_project_id']:scope_id,archived:include_archived});
  }else if(scope==='uncategorized'){
   scopeIds=new Set();for(const p of projectMap.values())if(!p.parent_id&&!p.area_id)for(const id of scopeProjects({scope_project_id:p.id,archived:include_archived}))scopeIds.add(id);
  }
  const items=[];let more=false,views;
  const lineage=id=>{const path=[],seen=new Set();while(id&&projectMap.has(id)&&!seen.has(id)){seen.add(id);const p=projectMap.get(id);path.unshift(p);id=p.parent_id}return path};
  for(const candidate of searchIndex.candidates(parsed)){
   const kind=candidate.kind;if(type&&kind!==type)continue;
   const raw=rawGet(kind,candidate.record_id),projectId=kind==='projects'?raw.id:raw.project_id;
   if(scopeIds&&(kind==='areas'?scope!=='area'||raw.id!==scope_id:!scopeIds.has(projectId)))continue;
   const path=lineage(projectId),area=areaMap.get(path[0]?.area_id);
   const archived=!!raw.archived||path.some(x=>x.archived)||!!area?.archived;
   if(archived&&!include_archived)continue;
   let row=raw;
   if(kind==='tasks'){views??=taskView();row=views.get(raw.id)}
   if(status&&(row.effective_status??row.status)!==status)continue;
   if(priority&&row.priority!==priority)continue;
   if(tag&&!(row.tags??[]).some(t=>t.toLowerCase()===tag.trim().toLowerCase()))continue;
   if(items.length===limit){more=true;break}
   items.push({type:kind,id:raw.id,title:candidate.title,title_segments:candidate.title_segments,snippet_segments:candidate.snippet_segments,tag_segments:candidate.tag_segments,project_id:projectId??null,path:kind==='areas'?['Workspace',raw.name]:['Workspace',area?.name??'Uncategorized',...path.map(p=>p.name)],archived,status:row.effective_status??row.status??null,priority:row.priority??null,tags:row.tags??[]});
  }
  return {items,more,engine:searchIndex.engine};
 }
 function progress(project_id){
  const project=get('projects',project_id),ids=scopeProjects({scope_project_id:project_id});
  return summarizeWork([...taskView().values()],ids,project.progress_override);
 }
 function allProgress(){
  const rows=[...taskView().values()];
  return Object.fromEntries(list('projects').map(p=>[p.id,summarizeWork(rows,scopeProjects({scope_project_id:p.id}),p.progress_override)]));
 }
 function activity(project_id){return project_id?db.prepare('SELECT * FROM activity WHERE project_id=? ORDER BY created_at DESC LIMIT 100').all(project_id):db.prepare('SELECT * FROM activity ORDER BY created_at DESC LIMIT 100').all();}
 function snapshot(){return Object.fromEntries([...Object.keys(entities).map(t=>[t,list(t,{archived:true})]),['activity',db.prepare('SELECT * FROM activity ORDER BY created_at DESC').all()]]);}
 return {db,get,create,update,list,activity,snapshot,projectVisible,scopeProjects,progress,allProgress,search,transaction};
}
