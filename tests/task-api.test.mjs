import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
test('HTTP task, milestone and progress routes expose actual data and clear dependency errors',async()=>{
 const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,WORKSPACE_DB:':memory:',PORT:'0'}});
 try{
  const port=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',n=>reject(Error('Server exited '+n)));child.stdout.on('data',buf=>{const m=String(buf).match(/127\.0\.0\.1:(\d+)/);if(m)resolve(m[1])});setTimeout(()=>reject(Error('Startup timeout')),5000).unref()});
  const base='http://127.0.0.1:'+port;
  const request=async(path,method='GET',body,status=200)=>{const res=await fetch(base+'/api/'+path,{method,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});const result=await res.json();assert.equal(res.status,status,JSON.stringify(result));return result};
  const p=await request('projects','POST',{name:'Project'},201);
  const q=await request('tasks','POST',{project_id:p.id,title:'Prerequisite',estimated_hours:1},201);
  const r=await request('tasks','POST',{project_id:p.id,title:'Dependent',estimated_hours:3,depends_on:[q.id]},201);
  assert.equal(r.effective_status,'blocked');
  assert.match((await request('tasks/'+r.id,'PATCH',{status:'in-progress'},409)).error,/override/);
  await request('tasks/'+q.id,'PATCH',{status:'done'});
  assert.equal((await request('progress?project_id='+p.id)).computed_progress,25);
  assert.equal((await request('progress'))[p.id].computed_progress,25);
  await request('milestones','POST',{project_id:p.id,title:'Separate milestone'},201);
  assert.equal((await request('milestones?project_id='+p.id)).length,1);
  assert.equal((await request('progress?project_id='+p.id)).total_tasks,2);
  assert.ok((await request('search?q=Prereq')).items.some(x=>x.id===q.id));
  assert.ok((await request('search?q=Separate&scope=project&scope_id='+p.id+'&type=milestones')).items.length===1);
  assert.equal((await request('search?q=Prereq&scope=wrong','GET',undefined,400)).error,'Invalid search scope');
  for(const path of ['/task-ui.js','/hierarchy.js','/search-ui.js','/dashboard.js','/app.js'])assert.equal((await fetch(base+path)).status,200);
 }finally{child.kill()}
});
