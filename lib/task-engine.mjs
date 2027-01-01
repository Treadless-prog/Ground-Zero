// Pure task graph and work accounting. All writes are validated by the store.
export class TaskRuleError extends Error {
 constructor(message){super(message);this.status=409}
}
export function taskGraph(rows){
 const byId=new Map(rows.map(t=>[t.id,t])),children=new Map(),edges=new Map(),dependents=new Map();
 for(const t of rows){
  if(t.parent_id){
   const p=byId.get(t.parent_id);
   if(!p||p.project_id!==t.project_id)throw new TaskRuleError('A subtask must share its parent project');
   if(!children.has(p.id))children.set(p.id,[]);
   children.get(p.id).push(t.id);
  }
 }
 for(const t of rows){
  const prerequisites=[...new Set([...(t.depends_on??[]),...(children.get(t.id)??[])])];
  for(const id of prerequisites){
   if(!byId.has(id))throw new TaskRuleError('Dependency or subtask does not exist');
   if(!dependents.has(id))dependents.set(id,[]);
   dependents.get(id).push(t.id);
  }
  edges.set(t.id,prerequisites.length);
 }
 const queue=rows.filter(t=>edges.get(t.id)===0).map(t=>t.id),order=[];
 for(let i=0;i<queue.length;i++){
  const id=queue[i];order.push(id);
  for(const other of dependents.get(id)??[]){const n=edges.get(other)-1;edges.set(other,n);if(n===0)queue.push(other)}
 }
 if(order.length!==rows.length)throw new TaskRuleError('Task dependencies and subtask relationships cannot contain a cycle');
 return {byId,children,order};
}
export function evaluateTasks(rows,{visible=()=>true}={}){
 const graph=taskGraph(rows),result=new Map();
 for(const id of graph.order){
  const task=graph.byId.get(id),kids=(graph.children.get(id)??[]).filter(x=>!graph.byId.get(x).archived);
  const unmet=(task.depends_on??[]).filter(x=>{const dep=graph.byId.get(x);return dep.archived||!visible(dep)||result.get(x)?.status!=='done'});
  const allChildrenDone=kids.length>0&&kids.every(x=>result.get(x)?.status==='done');
  let status=task.status;
  if(kids.length){
   if(allChildrenDone&&(unmet.length===0||task.override_dependencies||status==='done'))status='done';
   else if(status==='done')status='in-progress';
  }
  const effective_status=status!=='done'&&unmet.length&&!task.override_dependencies?'blocked':status;
  result.set(id,{...task,status,effective_status,unmet_dependencies:unmet,subtask_count:kids.length,completed_subtasks:kids.filter(x=>result.get(x)?.status==='done').length});
 }
 return result;
}
export function summarizeWork(tasks,projectIds,override=null){
 const included=tasks.filter(t=>!t.archived&&projectIds.has(t.project_id));
 const parents=new Set(included.map(t=>t.parent_id).filter(Boolean));
 const leaves=included.filter(t=>!parents.has(t.id));
 const done=leaves.filter(t=>t.status==='done'),weighted=leaves.length>0&&leaves.every(t=>Number.isFinite(t.estimated_hours)&&t.estimated_hours>0);
 const totalWeight=weighted?leaves.reduce((sum,t)=>sum+t.estimated_hours,0):leaves.length;
 const completedWeight=weighted?done.reduce((sum,t)=>sum+t.estimated_hours,0):done.length;
 const computed=totalWeight?Math.round(completedWeight/totalWeight*1000)/10:null;
 return {computed_progress:computed,display_progress:override??computed,manual_override:override,method:totalWeight?(weighted?'effort':'equal'):'unestimated',total_tasks:leaves.length,completed_tasks:done.length,estimated_hours:leaves.reduce((sum,t)=>sum+(t.estimated_hours??0),0),actual_hours:leaves.reduce((sum,t)=>sum+(t.actual_hours??0),0)};
}
