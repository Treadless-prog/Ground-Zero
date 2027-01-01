import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
export const defaultDb = process.env.WORKSPACE_DB === ':memory:' ? ':memory:' : resolve(process.env.WORKSPACE_DB || 'data/workspace.sqlite');
export const entities = {
 projects:{fields:{name:'text',description:'string',status:['planned','active','on-hold','complete'],color:'color',due:'date',archived:'bool'}, defaults:{description:'',status:'planned',color:'#818cf8',due:'',archived:0},required:['name']},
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
 const spec=type=>{if(!Object.hasOwn(entities,type))throw new ApiError(404,'Unknown resource');return entities[type]};
 function get(type,id){spec(type);const r=db.prepare(`SELECT * FROM ${type} WHERE id=?`).get(id);if(!r)throw new ApiError(404,'Record not found');return r;}
 function validate(type,body,existing){const s=spec(type);if(!body||typeof body!=='object'||Array.isArray(body))throw new ApiError(400,'Expected an object');const out={};for(const [k,v] of Object.entries(body)){if(!Object.hasOwn(s.fields,k))throw new ApiError(400,`Unknown field: ${k}`);const rule=s.fields[k];let ok;if(Array.isArray(rule))ok=rule.includes(v);else if(rule==='bool')ok=[0,1,true,false].includes(v);else if(rule==='text')ok=typeof v==='string'&&v.trim().length>0&&v.length<=250;else if(rule==='string')ok=typeof v==='string'&&v.length<=10000;else if(rule==='long')ok=typeof v==='string'&&v.length<=250000;else if(rule==='date')ok=typeof v==='string'&&(v===''||/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v);else if(rule==='color')ok=typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);else if(rule==='id')ok=typeof v==='string'&&v.length<=100;if(!ok)throw new ApiError(400,`Invalid ${k}`);out[k]=rule==='bool'?Number(v):rule==='text'?v.trim():v;}
 if(!existing){Object.assign(out,{...s.defaults,...out});for(const k of s.required)if(!out[k])throw new ApiError(400,`${k} is required`);}
 if(type!=='projects'){const p=get('projects',out.project_id??existing?.project_id);if(p.archived)throw new ApiError(409,'Project is archived');}return out;}
 function record(type,row,action,actor){db.prepare('INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),type,row.id,type==='projects'?row.id:row.project_id,action,actor,row.name??row.title,new Date().toISOString());}
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
 function create(type,body,actor='local'){return transaction(()=>{const data=validate(type,body);const now=new Date().toISOString();const row={id:randomUUID(),...data,created_at:now,updated_at:now};const keys=Object.keys(row);db.prepare(`INSERT INTO ${type} (${keys.join(',')}) VALUES (${keys.map(()=>'?').join(',')})`).run(...Object.values(row));record(type,row,'created',actor);return get(type,row.id);});}
 function update(type,id,body,actor='local'){return transaction(()=>{const orig=get(type,id);const data=validate(type,body,orig);if(!Object.keys(data).length)return orig;data.updated_at=new Date().toISOString();db.prepare(`UPDATE ${type} SET ${Object.keys(data).map(k=>`${k}=?`).join(',')} WHERE id=?`).run(...Object.values(data),id);const row=get(type,id);record(type,row,data.archived===1?'archived':data.archived===0&&orig.archived?'restored':'updated',actor);return row;});}
 function list(type,{project_id,archived=false}={}){spec(type);const where=[],args=[];if(!archived)where.push('archived=0');if(project_id&&type!=='projects'){where.push('project_id=?');args.push(project_id);}return db.prepare(`SELECT * FROM ${type}${where.length?' WHERE '+where.join(' AND '):''} ORDER BY updated_at DESC`).all(...args);}
 function activity(project_id){return project_id?db.prepare('SELECT * FROM activity WHERE project_id=? ORDER BY created_at DESC LIMIT 100').all(project_id):db.prepare('SELECT * FROM activity ORDER BY created_at DESC LIMIT 100').all();}
 function snapshot(){return Object.fromEntries([...Object.keys(entities).map(t=>[t,list(t,{archived:true})]),['activity',db.prepare('SELECT * FROM activity ORDER BY created_at DESC').all()]]);}
 return {db,get,create,update,list,activity,snapshot};
}
