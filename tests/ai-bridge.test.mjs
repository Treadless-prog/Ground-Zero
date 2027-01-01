import {test} from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomUUID} from 'node:crypto';import {makeBridge} from '../lib/ai-bridge.mjs';import {openStore} from '../store.mjs';
test('AI is disabled by default, enforces token and permissions, and audits writes',t=>{const dir=mkdtempSync(join(tmpdir(),'gz-ai-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const s=openStore(':memory:');const b=makeBridge(s,join(dir,'config.json'));const job=(name,args={})=>({id:randomUUID(),name,args});assert.throws(()=>b.execute('bad',job('list_projects')),/disabled/);const settings=b.configure({enabled:true,mode:'read'});const auth='Bearer '+settings.token;assert.throws(()=>b.execute('bad',job('list_projects')),/pairing/);assert.deepEqual(b.execute(auth,job('list_projects')).data.items,[]);assert.throws(()=>b.execute(auth,job('create_project',{name:'Test'})),/read-only/);b.configure({enabled:true,mode:'write'});const project=b.execute(auth,job('create_project',{name:'Test'})).data;assert.equal(project.name,'Test');assert.equal(s.activity()[0].actor,'ai-relay');assert.throws(()=>b.execute(auth,job('update_project',{id:project.id,archived:true})),/archive/);assert.throws(()=>b.execute(auth,job('delete_project',{id:project.id})),/Invalid/);b.configure({enabled:false,mode:'read'});assert.throws(()=>b.status(auth),/disabled/);s.db.close()});

function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'gz-ai-'));const s=openStore(':memory:');t.after(()=>{s.db.close();rmSync(dir,{recursive:true,force:true})});
 const b=makeBridge(s,join(dir,'config.json')),auth='Bearer '+b.configure({enabled:true,mode:'write'}).token;
 const exec=(name,args={},id=randomUUID())=>b.execute(auth,{id,name,args}).data;
 return {s,b,auth,exec};
}
test('v2 bridge reads and mutates hierarchy and milestones, scopes search and preserves old list shape',t=>{
 const {s,b,auth,exec}=setup(t);
 assert.equal(b.status(auth).protocol,2);
 const a=exec('create_area',{name:'Systems'}),p=exec('create_project',{name:'Parent',area_id:a.id}),q=exec('create_project',{name:'Nested',parent_id:p.id});
 const task=exec('create_task',{project_id:q.id,title:'Network configuration',estimated_hours:1.5,tags:['network']});
 const milestone=exec('create_milestone',{project_id:q.id,title:'Launch'});
 exec('create_document',{project_id:q.id,title:'Setup',body:'Network configuration notes'});
 assert.equal(exec('get_area',{id:a.id}).name,'Systems');
 assert.equal(exec('list_projects',{area_id:a.id}).total,2);
 assert.equal(exec('list_tasks',{scope_project_id:p.id}).items[0].id,task.id);
 assert.equal(exec('list_milestones',{project_id:q.id}).items[0].id,milestone.id);
 assert.equal(exec('search_workspace',{q:'Network',scope:'project',scope_id:p.id}).items.length,2);
 assert.equal(exec('get_project_progress',{project_id:p.id}).total_tasks,1);
 assert.equal(exec('update_project',{id:q.id,parent_id:null,area_id:null}).id,q.id);
 assert.equal(exec('list_projects',{area_id:a.id}).total,1);
 assert.equal(exec('list_projects',{limit:1}).next_offset,1);
 assert.ok(s.activity().every(e=>e.actor==='ai-relay'));
 b.configure({enabled:true,mode:'read'});assert.equal(exec('list_areas').total,1);
 assert.throws(()=>exec('batch_mutate',{operations:[{name:'create_area',args:{name:'No'}}]}),/read-only/);
});
test('local approvals are mandatory for completion and dependency override, cannot be forged by relay',t=>{
 const {s,b,exec}=setup(t);
 const p=exec('create_project',{name:'Project'}),dep=exec('create_task',{project_id:p.id,title:'First'}),task=exec('create_task',{project_id:p.id,title:'Second',depends_on:[dep.id]});
 const plan=exec('update_task',{id:task.id,status:'in-progress',override_dependencies:true});
 assert.equal(plan.approval_required,true);assert.equal(s.get('tasks',task.id).status,'todo');assert.equal(b.pendingApprovals().length,1);
 assert.throws(()=>exec('approve_approval',{approval_id:plan.approval_id}),/Invalid/);
 assert.equal(exec('get_approval',{approval_id:plan.approval_id}).state,'pending');
 assert.equal(b.decideApproval(plan.approval_id,'approve').state,'applied');
 assert.equal(s.get('tasks',task.id).status,'in-progress');assert.ok(s.activity().some(a=>a.action==='dependency-override'&&a.actor==='ai-relay'));
 const finish=exec('update_project',{id:p.id,status:'complete'});
 assert.notEqual(s.get('projects',p.id).status,'complete');b.decideApproval(finish.approval_id,'decline');
 assert.equal(exec('get_approval',{approval_id:finish.approval_id}).state,'declined');
 assert.throws(()=>b.decideApproval(finish.approval_id,'approve'),/no longer pending/);
 const next=exec('update_project',{id:p.id,status:'complete'});b.decideApproval(next.approval_id,'approve');assert.equal(s.get('projects',p.id).status,'complete');
});
test('batches dry-run, atomically apply, reject invalid operations and stale previews, audit and deduplicate',t=>{
 const {s,b,exec}=setup(t);
 const p=exec('create_project',{name:'Project'}),before=s.snapshot();
 const good={name:'create_task',args:{project_id:p.id,title:'First'}};
 assert.throws(()=>exec('batch_mutate',{operations:[good,{name:'create_task',args:{project_id:p.id,title:''}}]}),/Invalid title/);
 assert.deepEqual(s.snapshot(),before);assert.equal(s.search({q:'First'}).items.length,0);
 assert.throws(()=>exec('batch_mutate',{operations:[good,{name:'update_project',args:{id:p.id,archived:true}}]}),/archive/);
 assert.deepEqual(s.snapshot(),before);
 const ops={operations:[good,{name:'create_log',args:{project_id:p.id,title:'New log'}}]},id=randomUUID();
 const pending=exec('batch_mutate',ops,id);assert.equal(pending.approval_required,true);assert.deepEqual(s.snapshot(),before);
 assert.deepEqual(exec('batch_mutate',ops,id),pending);
 assert.throws(()=>exec('batch_mutate',{operations:[good]},id),/already used/);
 b.decideApproval(pending.approval_id,'approve');assert.equal(s.list('tasks').length,1);assert.equal(s.list('logs').length,1);
 assert.equal(exec('get_approval',{approval_id:pending.approval_id}).results.length,2);assert.equal(s.search({q:'First'}).items.length,1);
 assert.throws(()=>b.decideApproval(pending.approval_id,'approve'),/no longer pending/);
 const stale=exec('batch_mutate',{operations:[good]});s.create('logs',{project_id:p.id,title:'Local change'});
 assert.throws(()=>b.decideApproval(stale.approval_id,'approve'),/Workspace changed/);assert.equal(s.list('tasks').length,1);
 const cancelled=exec('batch_mutate',{operations:[good]});b.configure({enabled:true,mode:'read'});assert.equal(b.pendingApprovals().length,0);
 assert.throws(()=>b.decideApproval(cancelled.approval_id,'approve'),/read-only/);
});
test('archived ancestors, references and archive fields cannot be used by AI',t=>{
 const {s,exec}=setup(t);
 const a=s.create('areas',{name:'Hidden'}),p=s.create('projects',{name:'Project',area_id:a.id});
 const task=s.create('tasks',{project_id:p.id,title:'Archived task'});s.update('tasks',task.id,{archived:true});
 assert.throws(()=>exec('get_task',{id:task.id}),/archived/);
 assert.throws(()=>exec('create_task',{project_id:p.id,title:'No',depends_on:[task.id]}),/archived/);
 assert.throws(()=>exec('search_workspace',{q:'Archived',include_archived:true}),/archive/);
 s.update('projects',p.id,{archived:true});s.update('areas',a.id,{archived:true});
 assert.equal(exec('list_projects').total,0);assert.equal(exec('list_areas').total,0);
 assert.throws(()=>exec('get_project_progress',{project_id:p.id}),/archived/);
 assert.throws(()=>exec('create_project',{name:'No',parent_id:p.id}),/archived/);
 assert.throws(()=>exec('create_project',{name:'No',area_id:a.id}),/archived/);
 assert.equal(exec('list_activity').length,0);
});
