import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
export const defaultDb = process.env.WORKSPACE_DB === ':memory:' ? ':memory:' : resolve(process.env.WORKSPACE_DB || 'data/workspace.sqlite');
export const entities = {
 areas:{fields:{name:'text',description:'string',color:'color',archived:'bool'},defaults:{description:'',color:'#818cf8',archived:0},required:['name']},
 projects:{fields:{area_id:'nullable-id',parent_id:'nullable-id',name:'text',description:'string',status:['planned','active','on-hold','complete'],color:'color',due:'date',archived:'bool'}, defaults:{area_id:null,parent_id:null,description:'',status:'planned',color:'#818cf8',due:'',archived:0},required:['name']},
 tasks:{fields:{project_id:'id',title:'text',description:'string',status:['todo','in-progress','review','done'],priority:['low','normal','high','urgent'],due:'date',archived:'bool'},defaults:{description:'',status:'todo',priority:'normal',due:'',archived:0},required:['project_id','title']},
 documents:{fields:{project_id:'id',title:'text',body:'long',archived:'bool'},defaults:{body:'',archived:0},required:['project_id','title']},
 logs:{fields:{project_id:'id',title:'text',body:'long',kind:['note','decision','milestone','issue'],archived:'bool'},defaults:{body:'',kind:'note',archived:0},required:['project_id','title']}
};
export class ApiError extends Error { constructor(status,message){super(message);this.status=status;} }
export function openStore(path=defaultDb){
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
  db.exec('CREATE INDEX IF NOT EXISTS projects_area_idx ON projects(area_id); CREATE INDEX IF NOT EXISTS projects_parent_idx ON projects(parent_id);');
  db.exec('COMMIT');
 } catch(e){db.exec('ROLLBACK');db.close();throw e}
 const spec=type=>{if(!Object.hasOwn(entities,type))throw new ApiError(404,'Unknown resource');return entities[type]};
 function get(type,id){spec(type);const r=db.prepare(`SELECT * FROM ${type} WHERE id=?`).get(id);if(!r)throw new ApiError(404,'Record not found');return r;}
 function validate(type,body,existing){const s=spec(type);if(!body||typeof body!=='object'||Array.isArray(body))throw new ApiError(400,'Expected an object');const out={};for(const [k,v] of Object.entries(body)){if(!Object.hasOwn(s.fields,k))throw new ApiError(400,`Unknown field: ${k}`);const rule=s.fields[k];let ok;if(Array.isArray(rule))ok=rule.includes(v);else if(rule==='bool')ok=[0,1,true,false].includes(v);else if(rule==='text')ok=typeof v==='string'&&v.trim().length>0&&v.length<=250;else if(rule==='string')ok=typeof v==='string'&&v.length<=10000;else if(rule==='long')ok=typeof v==='string'&&v.length<=250000;else if(rule==='date')ok=typeof v==='string'&&(v===''||/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);else if(rule==='color')ok=typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);else if(rule==='id')ok=typeof v==='string'&&v.length<=100;else if(rule==='nullable-id')ok=v===null||(typeof v==='string'&&v.length>0&&v.length<=100);if(!ok)throw new ApiError(400,`Invalid ${k}`);out[k]=rule==='bool'?Number(v):rule==='text'?v.trim():v;}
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
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
 function create(type,body,actor='local'){return transaction(()=>{const data=validate(type,body);const now=new Date().toISOString();const row={id:randomUUID(),...data,created_at:now,updated_at:now};const keys=Object.keys(row);db.prepare(`INSERT INTO ${type} (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`).run(...Object.values(row));record(type,row,'created',actor);return get(type,row.id);});}
 function update(type,id,body,actor='local'){return transaction(()=>{const orig=get(type,id);const data=validate(type,body,orig);if(!Object.keys(data).length)return orig;data.updated_at=new Date().toISOString();db.prepare(`UPDATE ${type} SET ${Object.keys(data).map(k=>`${k}=?`).join(',')} WHERE id=?`).run(...Object.values(data),id);const row=get(type,id);record(type,row,data.archived===1?'archived':data.archived===0&&orig.archived?'restored':'updated',actor);return row;});}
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
  if(project_id&&['tasks','documents','logs'].includes(type)){where.push('project_id=?');args.push(project_id);}
  if((area_id||scope_project_id)&&type==='areas')throw new ApiError(400,'Project scopes do not apply to areas');
  const rows=db.prepare(`SELECT * FROM ${type}${where.length?' WHERE '+where.join(' AND '):''} ORDER BY updated_at DESC`).all(...args);
  const scope=area_id||scope_project_id?scopeProjects({area_id,scope_project_id,archived}):null;
  return rows.filter(r=>{
   const project=type==='projects'?r.id:r.project_id;
   if(!project)return true;
   return (!scope||scope.has(project))&&(archived||projectVisible(project));
  });
 }
 function activity(project_id){return project_id?db.prepare('SELECT * FROM activity WHERE project_id=? ORDER BY created_at DESC LIMIT 100').all(project_id):db.prepare('SELECT * FROM activity ORDER BY created_at DESC LIMIT 100').all();}
 function snapshot(){return Object.fromEntries([...Object.keys(entities).map(t=>[t,list(t,{archived:true})]),['activity',db.prepare('SELECT * FROM activity ORDER BY created_at DESC').all()]]);}
 return {db,get,create,update,list,activity,snapshot,projectVisible,scopeProjects};
}
