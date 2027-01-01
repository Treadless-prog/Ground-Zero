import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore} from '../store.mjs';

test('areas, arbitrary depth, moves and descendant scope preserve identities and history',()=>{
 const s=openStore(':memory:');
 const a=s.create('areas',{name:'Work'}), b=s.create('areas',{name:'Personal'});
 const p=s.create('projects',{name:'Root',area_id:a.id});
 const child=s.create('projects',{name:'Child',parent_id:p.id});
 const deep=s.create('projects',{name:'Deep',parent_id:child.id});
 const unassigned=s.create('projects',{name:'Unassigned'});
 const t=s.create('tasks',{project_id:deep.id,title:'Original task'});
 const d=s.create('documents',{project_id:child.id,title:'Doc',body:'Original body'});
 const l=s.create('logs',{project_id:p.id,title:'Log'});
 assert.deepEqual(new Set(s.list('projects',{area_id:a.id}).map(x=>x.id)),new Set([p.id,child.id,deep.id]));
 assert.equal(s.list('projects',{scope_project_id:child.id}).length,2);
 assert.equal(s.list('tasks',{scope_project_id:p.id})[0].id,t.id);
 assert.equal(s.list('documents',{area_id:a.id})[0].id,d.id);
 assert.equal(s.list('logs',{area_id:a.id})[0].id,l.id);
 s.update('projects',p.id,{area_id:b.id});
 assert.equal(s.list('projects',{area_id:a.id}).length,0);
 assert.equal(s.list('projects',{area_id:b.id}).length,3);
 assert.equal(s.get('tasks',t.id).project_id,deep.id);
 assert.equal(s.activity(deep.id).some(x=>x.entity_id===t.id),true);
 s.update('projects',p.id,{parent_id:unassigned.id});
 assert.equal(s.get('projects',p.id).area_id,null);
 assert.equal(s.list('projects',{scope_project_id:unassigned.id}).length,4);
 s.update('projects',child.id,{parent_id:null,area_id:a.id});
 assert.equal(s.list('projects',{area_id:a.id}).length,2);
 assert.equal(s.get('documents',d.id).project_id,child.id);
 assert.equal(s.snapshot().areas.length,2);
 s.db.close();
});

test('hierarchy rejects cycles, invalid parents, ambiguous areas and orphaning active descendants',()=>{
 const s=openStore(':memory:');
 const a=s.create('areas',{name:'Work'});
 const p=s.create('projects',{name:'Root',area_id:a.id});
 const q=s.create('projects',{name:'Child',parent_id:p.id});
 const r=s.create('projects',{name:'Grandchild',parent_id:q.id});
 assert.throws(()=>s.update('projects',p.id,{parent_id:r.id}),/cycle/);
 assert.throws(()=>s.update('projects',q.id,{parent_id:q.id}),/cycle/);
 assert.throws(()=>s.create('projects',{name:'Bad',parent_id:'missing'}),/not found/i);
 assert.throws(()=>s.create('projects',{name:'Bad',parent_id:q.id,area_id:a.id}),/inherits/);
 assert.throws(()=>s.update('areas',a.id,{archived:true}),/active projects/);
 assert.throws(()=>s.update('projects',p.id,{archived:true}),/active subprojects/);
 assert.equal(s.get('projects',p.id).parent_id,null);
 assert.equal(s.get('projects',p.id).area_id,a.id);
 // Simulate an older app archiving an ancestor after code rollback.
 s.db.prepare('UPDATE projects SET archived=1 WHERE id=?').run(p.id);
 assert.equal(s.list('projects').length,0);
 assert.equal(s.list('projects',{archived:true}).length,3);
 assert.throws(()=>s.create('tasks',{project_id:r.id,title:'Hidden'}),/archived/);
 s.update('projects',p.id,{archived:false});
 assert.equal(s.list('projects').length,3);
 s.db.close();
});

test('v0.3 data migrates idempotently and old explicit-column writes remain compatible',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gz-migration-'));const path=join(dir,'workspace.sqlite');
 try {
  let db=new DatabaseSync(path);
  db.exec(`CREATE TABLE projects(id TEXT PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,color TEXT NOT NULL,due TEXT NOT NULL,archived INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE TABLE tasks(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),title TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL,priority TEXT NOT NULL,due TEXT NOT NULL,archived INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
  INSERT INTO projects VALUES('old-project','Original','Original description','active','#818cf8','',0,'2026-12-31','2026-12-31');
  INSERT INTO tasks VALUES('old-task','old-project','Original task','','done','normal','',0,'2026-12-31','2026-12-31');`);
  db.close();
  let s=openStore(path);
  assert.equal(s.get('projects','old-project').area_id,null);
  assert.equal(s.get('tasks','old-task').status,'done');
  const a=s.create('areas',{name:'Area'});
  s.update('projects','old-project',{area_id:a.id});
  s.db.close();
  // Same INSERT pattern as the v0.3 store after an application rollback.
  db=new DatabaseSync(path);
  db.prepare('INSERT INTO projects(id,name,description,status,color,due,archived,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run('rollback-project','Rollback','','planned','#818cf8','',0,'2026-12-31','2026-12-31');
  db.close();
  s=openStore(path);
  assert.equal(s.get('projects','old-project').area_id,a.id);
  assert.equal(s.get('projects','rollback-project').parent_id,null);
  assert.equal(s.get('tasks','old-task').status,'done');
  assert.equal(s.db.prepare('PRAGMA foreign_key_check').all().length,0);
  s.db.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});
