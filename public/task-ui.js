/* UI helpers for task relationships and project progress. */
function taskPath(t){
 const parts=[t.title],seen=new Set([t.id]);let parent=t.parent_id;
 while(parent&&!seen.has(parent)){seen.add(parent);const p=state.tasks.find(x=>x.id===parent);if(!p)break;parts.unshift(p.title);parent=p.parent_id}
 return parts.join(' / ');
}
function taskParents(projectId,exclude){
 return all('tasks').filter(t=>{
  if(t.project_id!==projectId)return false;
  let p=t,seen=new Set();
  while(p&&!seen.has(p.id)){if(p.id===exclude)return false;seen.add(p.id);p=state.tasks.find(x=>x.id===p.parent_id)}
  return true;
 }).map(t=>[t.id,taskPath(t)]);
}
function taskDetails(t){
 const pieces=[];
 if(t.parent_id)pieces.push('Subtask');
 if(t.subtask_count)pieces.push(t.completed_subtasks+'/'+t.subtask_count+' subtasks');
 if(t.estimated_hours!=null)pieces.push(t.estimated_hours+'h est.');
 if(t.actual_hours!=null)pieces.push(t.actual_hours+'h actual');
 if(t.unmet_dependencies?.length)pieces.push(t.unmet_dependencies.length+' prerequisite(s) '+(t.override_dependencies?'overridden':'pending'));
 return pieces.join(' · ');
}
function taskStatus(t){return t.effective_status??t.status}
// A parent task with active subtasks is calculated, not independently toggled.
function taskCompletionState(t){
 if(t.subtask_count>0)return {managed:true,label:t.status==='done'?'Completed by subtasks':'Complete subtasks',hint:'Parent task completion is calculated from subtasks and prerequisites.'};
 return {managed:false,label:t.status==='done'?'Reopen':'Complete',hint:t.status==='done'?'Reopen this task':'Mark this task complete'};
}
function taskCompletionMarkup(t){
 const c=taskCompletionState(t);
 return c.managed?'<span class="task-managed" title="'+e(c.hint)+'">'+e(c.label)+'</span>':'<button type="button" class="task-completion '+(t.status==='done'?'task-completed':'')+'" data-action="toggle-task" data-id="'+e(t.id)+'" aria-label="'+e(c.hint+': '+t.title)+'" title="'+e(c.hint)+'"><span aria-hidden="true">'+(t.status==='done'?'↶':'✓')+'</span> '+e(c.label)+'</button>';
}
function taskCard(t){
 return '<article class="task-card" draggable="true" data-task="'+e(t.id)+'"><button type="button" class="task-card-open" data-action="edit" data-type="tasks" data-id="'+e(t.id)+'"><strong>'+e(taskPath(t))+'</strong>'+(taskDetails(t)?'<small class="task-detail">'+e(taskDetails(t))+'</small>':'')+(t.tags?.length?'<small class="task-detail">'+e(t.tags.join(' · '))+'</small>':'')+'</button><footer>'+pill(t.priority)+'<span>'+date(t.due)+'</span></footer><div class="task-card-actions">'+taskCompletionMarkup(t)+'</div></article>';
}
function editorCompletionState(row){
 if(!row?.id)return {visible:false,label:'',status:''};
 const c=taskCompletionState(row);
 return {visible:!c.managed,label:row.status==='done'?'Save & reopen':'Save & complete',status:row.status==='done'?'todo':'done'};
}

function taskGuard(t,status){
 if(!t.unmet_dependencies?.length||t.override_dependencies||!['in-progress','review','done'].includes(status))return {};
 return confirm('This task has '+t.unmet_dependencies.length+' unfinished prerequisite(s). Override the dependency warning? This will be recorded in activity.')?{override_dependencies:true}:null;
}
function progressMarkup(p){
 const v=state.progress[p.id],value=v?.display_progress;
 if(value==null)return '<div class="progress-label"><span>Progress not estimated</span></div>';
 return '<div class="progress-label"><span>'+e(v.completed_tasks)+' / '+e(v.total_tasks)+' tasks'+(v.manual_override!=null?' · Manual':v.method==='effort'?' · Effort':'')+'</span><span>'+e(value)+'%</span></div><div class="progress"><div style="width:'+Number(value)+'%"></div></div>';
}
function milestoneContent(ms){
 return ms.length?'<div class="panel">'+ms.map(m=>'<div class="list-row"><span class="project-icon" style="--c:#edbd78">⚑</span><button class="grow" style="text-align:left" data-action="edit" data-type="milestones" data-id="'+e(m.id)+'"><strong>'+e(m.title)+'</strong><small>'+date(m.due)+' · '+e(m.description)+'</small></button>'+pill(m.status)+'</div>').join('')+'</div>':empty('No milestones yet','Record major achievements independently from task progress.',act('create','data-type="milestones"','＋ Milestone','primary'));
}
function formatEditorBody(type,form){
 const body=Object.fromEntries(new FormData(form));
 if(type==='tasks'){
  if(Object.hasOwn(body,'parent_id'))body.parent_id=body.parent_id||null;
  for(const key of ['estimated_hours','actual_hours'])if(Object.hasOwn(body,key))body[key]=body[key]===''?null:Number(body[key]);
  if(form.elements.tags)body.tags=body.tags.split(',').map(s=>s.trim()).filter(Boolean);
  if(form.elements.depends_on)body.depends_on=new FormData(form).getAll('depends_on');
  if(form.elements.override_dependencies)body.override_dependencies=form.elements.override_dependencies.checked;
 }
 if(type==='projects'&&Object.hasOwn(body,'progress_override'))body.progress_override=body.progress_override===''?null:Number(body.progress_override);
 return body;
}
function taskFieldOptions(kind,row){
 if(kind==='parent-task')return [['','No parent task'],...taskParents(row.project_id,row.id)];
 if(kind==='dependencies')return all('tasks').filter(t=>t.id!==row.id).map(t=>[t.id,pName(t.project_id)+' / '+taskPath(t)]);
 return [];
}
function updateParentOptions(row){
 const select=$('#editorFields #parent_id'),project=$('#editorFields #project_id');
 if(!select||!project)return;
 const val=select.value;select.innerHTML=taskFieldOptions('parent-task',{...row,project_id:project.value}).map(([id,name])=>'<option value="'+e(id)+'" '+(id===val?'selected':'')+'>'+e(name)+'</option>').join('');
}
