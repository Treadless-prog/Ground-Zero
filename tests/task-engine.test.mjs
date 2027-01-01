import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../store.mjs';
function fixture(){const s=openStore(':memory:');const a=s.create('projects',{name:'A'}),b=s.create('projects',{name:'B',parent_id:a.id});return {s,a,b}}
test('nested task progress, auto completion and reopening, no double-counting',()=>{
 const {s,a,b}=fixture();
 try{
 const parent=s.create('tasks',{project_id:a.id,title:'Parent',estimated_hours:100});
 const mid=s.create('tasks',{project_id:a.id,parent_id:parent.id,title:'Sub parent'});
 const q=s.create('tasks',{project_id:a.id,parent_id:mid.id,title:'Leaf 1',estimated_hours:1.5,actual_hours:1.25});
 const r=s.create('tasks',{project_id:b.id,title:'Leaf 2',estimated_hours:4.5});
 assert.throws(()=>s.update('tasks',parent.id,{status:'done'}),/subtasks/);
 s.update('tasks',q.id,{status:'done'});
 assert.equal(s.get('tasks',mid.id).status,'done');
 assert.equal(s.get('tasks',parent.id).status,'done');
 let v=s.progress(a.id);assert.equal(v.total_tasks,2);assert.equal(v.completed_tasks,1);assert.equal(v.computed_progress,25);assert.equal(v.method,'effort');assert.equal(v.actual_hours,1.25);
 s.update('tasks',r.id,{estimated_hours:null});
 v=s.progress(a.id);assert.equal(v.computed_progress,50);assert.equal(v.method,'equal');
 s.update('projects',a.id,{progress_override:80});v=s.progress(a.id);assert.equal(v.display_progress,80);assert.equal(v.computed_progress,50);assert.equal(v.completed_tasks,1);
 s.update('tasks',q.id,{status:'todo'});
 assert.equal(s.get('tasks',mid.id).status,'in-progress');assert.equal(s.get('tasks',parent.id).status,'in-progress');
 assert.ok(s.activity(a.id).some(x=>x.action==='auto-completed'));assert.ok(s.activity(a.id).some(x=>x.action==='auto-reopened'));
 }finally{s.db.close()}
});
test('dependencies across projects gate start, override is audited, and cycles are rejected transactionally',()=>{
 const {s,a,b}=fixture();
 try{
 const p=s.create('tasks',{project_id:a.id,title:'Prerequisite'});
 const t=s.create('tasks',{project_id:b.id,title:'Blocked',depends_on:[p.id,p.id],tags:[' software ','software','urgent']});
 assert.deepEqual(t.depends_on,[p.id]);assert.deepEqual(t.tags,['software','urgent']);
 assert.equal(t.effective_status,'blocked');
 assert.throws(()=>s.update('tasks',t.id,{status:'in-progress'}),/override/);
 assert.throws(()=>s.update('tasks',p.id,{depends_on:[t.id]}),/cycle/);
 assert.deepEqual(s.get('tasks',p.id).depends_on,[]);
 const started=s.update('tasks',t.id,{status:'in-progress',override_dependencies:true});
 assert.equal(started.effective_status,'in-progress');assert.deepEqual(started.unmet_dependencies,[p.id]);assert.ok(s.activity(b.id).some(x=>x.action==='dependency-override'));
 s.update('tasks',t.id,{override_dependencies:false});assert.equal(s.get('tasks',t.id).effective_status,'blocked');
 s.update('tasks',p.id,{status:'done'});assert.equal(s.get('tasks',t.id).effective_status,'in-progress');
 const another=s.create('tasks',{project_id:a.id,title:'Another'});
 assert.throws(()=>s.update('tasks',t.id,{depends_on:[another.id]}),/override/);
 s.update('tasks',t.id,{depends_on:[another.id],override_dependencies:true});
 assert.equal(s.get('tasks',t.id).override_dependencies,1);
 s.update('tasks',t.id,{depends_on:[]});assert.equal(s.get('tasks',t.id).override_dependencies,0);
 }finally{s.db.close()}
});
test('subtask cycles, cross-project parents, dates, invalid hours and archive protection',()=>{
 const {s,a,b}=fixture();
 try{
 const parent=s.create('tasks',{project_id:a.id,title:'Parent',start:'2027-01-02',due:'2027-01-03'});
 const child=s.create('tasks',{project_id:a.id,parent_id:parent.id,title:'Child'});
 assert.throws(()=>s.update('tasks',child.id,{project_id:b.id}),/parent project/);
 assert.throws(()=>s.update('tasks',parent.id,{parent_id:child.id}),/cycle/);
 // Dependency cycle via implicit child completion edges.
 assert.throws(()=>s.update('tasks',child.id,{depends_on:[parent.id]}),/cycle/);
 assert.throws(()=>s.update('tasks',parent.id,{archived:true}),/active subtasks/);
 assert.throws(()=>s.update('tasks',parent.id,{estimated_hours:0}),/Invalid/);
 assert.throws(()=>s.update('tasks',parent.id,{actual_hours:-1}),/Invalid/);
 assert.throws(()=>s.update('tasks',parent.id,{start:'2027-01-04'}),/Start date/);
 assert.throws(()=>s.update('projects',a.id,{progress_override:101}),/Invalid/);
 }finally{s.db.close()}
});
test('milestones do not contribute to task progress, empty projects are unestimated',()=>{
 const {s,a}=fixture();
 try{
 const m=s.create('milestones',{project_id:a.id,title:'Release candidate',due:'2027-01-10'});
 assert.equal(s.progress(a.id).computed_progress,null);
 s.update('milestones',m.id,{status:'achieved'});
 assert.equal(s.progress(a.id).method,'unestimated');
 assert.equal(s.progress(a.id).total_tasks,0);
 assert.equal(s.list('milestones',{scope_project_id:a.id})[0].status,'achieved');
 assert.equal(s.snapshot().milestones.length,1);
 }finally{s.db.close()}
});
