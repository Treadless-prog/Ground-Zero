/* Command Center: independent reorderable sections with local browser preferences. */
const dashboardSections=['metrics','projects','today','overdue','upcoming','blocked','activity'];
const dashboardLabels={metrics:'Metrics',projects:'Projects',today:"Today's tasks",overdue:'Overdue tasks',upcoming:'Upcoming deadlines',blocked:'Blocked work',activity:'Recent activity'};
const dashboardStorageKey='ground-zero.dashboard.v1';
function normalizeDashboardPrefs(value){
 const order=Array.isArray(value?.order)?[...new Set(value.order.filter(k=>dashboardSections.includes(k)))]:[];
 for(const k of dashboardSections)if(!order.includes(k))order.push(k);
 const collapsed=Array.isArray(value?.collapsed)?[...new Set(value.collapsed.filter(k=>dashboardSections.includes(k)))]:[];
 const scope=typeof value?.scope==='string'&&/^(workspace:|uncategorized:|(?:area|project):[a-zA-Z0-9-]+)$/.test(value.scope)?value.scope:'workspace:';
 return {order,collapsed,scope};
}
let dashboardPrefs=normalizeDashboardPrefs(null);
try{dashboardPrefs=normalizeDashboardPrefs(JSON.parse(localStorage.getItem(dashboardStorageKey)||'null'))}catch{}
let dashboardEditing=false,dashboardShowAll=false,dashboardDragged=null;
function saveDashboardPrefs(){try{localStorage.setItem(dashboardStorageKey,JSON.stringify(dashboardPrefs))}catch{}}
function localDay(date=new Date(),offset=0){
 const d=new Date(date.getFullYear(),date.getMonth(),date.getDate()+offset,12);
 return String(d.getFullYear()).padStart(4,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
const dashboardPriority={urgent:0,high:1,normal:2,low:3};
function dashboardTaskOrder(a,b){return (a.due||'9999-12-31').localeCompare(b.due||'9999-12-31')||(dashboardPriority[a.priority]??2)-(dashboardPriority[b.priority]??2)||a.title.localeCompare(b.title)}
function dashboardScopeOptions(){
 return [['workspace:','Entire workspace'],['uncategorized:','Uncategorized'],...all('areas').sort(treeSort).map(a=>['area:'+a.id,'Area · '+a.name]),...all('projects').sort((a,b)=>pathName(a.id).localeCompare(pathName(b.id))).map(p=>['project:'+p.id,'Project · '+(state.areas.find(a=>a.id===projectArea(p.id))?.name??'Uncategorized')+' / '+pathName(p.id)])];
}
function dashboardScope(){
 if(!dashboardScopeOptions().some(([key])=>key===dashboardPrefs.scope)){dashboardPrefs.scope='workspace:';saveDashboardPrefs()}
 const [kind,id]=dashboardPrefs.scope.split(':');
 const projects=all('projects').filter(p=>kind==='workspace'||kind==='uncategorized'&&!projectArea(p.id)||kind==='area'&&projectArea(p.id)===id||kind==='project'&&projectLineage(p.id).some(a=>a.id===id));
 return {kind,id,projects,ids:new Set(projects.map(p=>p.id))};
}
function dashboardData(now=new Date()){
 const scope=dashboardScope(),today=localDay(now),end=localDay(now,6),belongs=r=>scope.ids.has(r.project_id);
 const open=all('tasks').filter(t=>belongs(t)&&t.status!=='done').sort(dashboardTaskOrder);
 const milestones=all('milestones').filter(belongs),openMilestones=milestones.filter(m=>m.status!=='achieved');
 const activeProjects=scope.projects.filter(p=>p.status==='active');
 const openProjects=scope.projects.filter(p=>p.status!=='complete');
 const todayTasks=open.filter(t=>t.due===today||t.start===today);
 const overdue=open.filter(t=>t.due&&t.due<today);
 const blocked=open.filter(t=>taskStatus(t)==='blocked'||t.unmet_dependencies?.length).sort(dashboardTaskOrder);
 const deadlines=[
  ...open.map(t=>({...t,kind:'tasks'})),
  ...openProjects.map(p=>({...p,title:p.name,project_id:p.id,kind:'projects'})),
  ...openMilestones.map(m=>({...m,kind:'milestones'}))
 ].filter(x=>x.due&&x.due>=today&&x.due<=end).sort(dashboardTaskOrder);
 const activity=state.activity.filter(a=>scope.kind==='workspace'||scope.ids.has(a.project_id)||scope.kind==='area'&&a.entity==='areas'&&a.entity_id===scope.id);
 return {...scope,today,end,open,todayTasks,overdue,blocked,deadlines,milestones,activeProjects,openProjects,activity};
}
function dashReorder(key,offset,target){
 const order=dashboardPrefs.order,index=order.indexOf(key);
 if(index<0)return;
 const next=target!==undefined?order.indexOf(target):index+offset;if(next<0||next>=order.length||next===index)return;
 order.splice(index,1);order.splice(next,0,key);saveDashboardPrefs();render();
 $('#content [data-dashboard-section="'+key+'"] [data-action="dashboard-toggle"]')?.focus();
}
function dashboardSection(key,body,count=null){
 const collapsed=dashboardPrefs.collapsed.includes(key),index=dashboardPrefs.order.indexOf(key);
 const edit=dashboardEditing?'<button type="button" class="dash-move" data-action="dashboard-move" data-key="'+key+'" data-offset="-1" title="Move up" aria-label="Move '+dashboardLabels[key]+' up" '+(index===0?'disabled':'')+'>↑</button><button type="button" class="dash-move" data-action="dashboard-move" data-key="'+key+'" data-offset="1" title="Move down" aria-label="Move '+dashboardLabels[key]+' down" '+(index===dashboardSections.length-1?'disabled':'')+'>↓</button><span class="dash-drag" data-dashboard-drag="'+key+'" draggable="true" title="Drag to reorder" aria-label="Drag to reorder">⠿</span>':'';
 return '<section class="dashboard-section dash-'+key+(collapsed?' collapsed':'')+'" data-dashboard-section="'+key+'"><div class="dash-section-head"><h2>'+e(dashboardLabels[key])+'</h2>'+(count==null?'':'<small>'+e(count)+'</small>')+'<div class="dash-section-actions">'+edit+'<button type="button" class="dash-toggle" data-action="dashboard-toggle" data-key="'+key+'" aria-expanded="'+!collapsed+'" title="'+(collapsed?'Expand':'Collapse')+'" aria-label="'+(collapsed?'Expand ':'Collapse ')+e(dashboardLabels[key])+'">'+(collapsed?'▸':'▾')+'</button></div></div>'+(collapsed?'':'<div class="dash-section-body">'+body+'</div>')+'</section>';
}
function projectMilestoneMarkup(p){
 const ids=new Set(all('projects').filter(x=>projectLineage(x.id).some(a=>a.id===p.id)).map(x=>x.id));
 const ms=all('milestones').filter(m=>ids.has(m.project_id));
 if(!ms.length)return '';
 return '<div class="card-milestone">⚑ '+ms.filter(m=>m.status==='achieved').length+' / '+ms.length+' milestones</div>';
}
function dashboardDeadlineRow(x){
 const isProject=x.kind==='projects';
 return '<div class="dash-deadline"><button type="button" class="grow" data-action="'+(isProject?'project':'edit')+'" data-type="'+e(x.kind)+'" data-id="'+e(x.id)+'"><strong>'+e(x.title)+'</strong><small>'+e(isProject?'Project':x.kind==='milestones'?'Milestone':'Task')+' · '+e(pathName(x.project_id))+'</small></button><time datetime="'+e(x.due)+'">'+date(x.due)+'</time></div>';
}
function dashboardActivity(rows){
 return rows.length?rows.slice(0,10).map(a=>'<div class="list-row dash-activity-row"><span class="dash-actor '+(a.actor==='ai-relay'?'ai':'')+'">'+(a.actor==='ai-relay'?'AI':a.actor==='mcp'?'MCP':'↳')+'</span><div class="grow"><strong>'+e(a.title)+'</strong><small>'+e(human(a.action))+' · '+e(a.entity)+' · '+e(a.actor==='ai-relay'?'ChatGPT':a.actor)+'</small></div><small>'+date(a.created_at)+'</small></div>').join(''):'<p class="dash-empty">No recent activity in this scope.</p>';
}
function dashboardTaskList(ts,message){
 return ts.length?ts.map(taskRow).join(''):'<p class="dash-empty">'+e(message)+'</p>';
}
function dashboardPage(){
 const d=dashboardData(),roots=d.projects.filter(p=>!p.parent_id||!d.ids.has(p.parent_id)).sort((a,b)=>Number(b.status==='active')-Number(a.status==='active')||treeSort(a,b));
 const projects=dashboardShowAll?roots:roots.slice(0,6);
 const cards=projects.length?'<div class="project-grid dashboard-project-grid">'+projects.map(projectCard).join('')+'</div>'+ (roots.length>6?'<button class="ghost dash-more" data-action="dashboard-show-all">'+(dashboardShowAll?'Show fewer':'Show all '+roots.length+' projects')+'</button>':''):'<p class="dash-empty">No projects in this scope.</p>';
 const bodies={
  metrics:metrics([['Active projects',d.activeProjects.length,d.projects.length+' in scope'],['Open tasks',d.open.length,'Not completed'],['Overdue tasks',d.overdue.length,'Before today'],['Upcoming deadlines',d.deadlines.length,'Today + next 6 days']]),
  projects:cards,today:dashboardTaskList(d.todayTasks,'No tasks start or are due today.'),overdue:dashboardTaskList(d.overdue,'No overdue tasks.'),
  upcoming:d.deadlines.length?d.deadlines.map(dashboardDeadlineRow).join(''):'<p class="dash-empty">No deadlines in the next 7 days.</p>',
  blocked:dashboardTaskList(d.blocked,'No blocked tasks or unresolved prerequisites.'),activity:dashboardActivity(d.activity)
 };
 const counts={projects:roots.length,today:d.todayTasks.length,overdue:d.overdue.length,upcoming:d.deadlines.length,blocked:d.blocked.length};
 return '<div class="dashboard-heading"><div><h1>Command Center</h1><p>'+e(date(d.today))+'</p></div><div class="dashboard-controls"><label class="visually-hidden" for="dashboardScope">Dashboard scope</label><select id="dashboardScope">'+dashboardScopeOptions().map(([v,n])=>'<option value="'+e(v)+'" '+(v===dashboardPrefs.scope?'selected':'')+'>'+e(n)+'</option>').join('')+'</select><button class="secondary" data-action="dashboard-edit">'+(dashboardEditing?'Done':'Customize')+'</button><button class="ghost" data-action="dashboard-refresh" title="Refresh workspace">↻ Refresh</button></div></div>'+
 (dashboardEditing?'<div class="dashboard-edit-note">Drag section handles or use the arrows to reorder. <button class="ghost" data-action="dashboard-reset">Reset layout</button></div>':'')+
 '<div class="dashboard-grid">'+dashboardPrefs.order.map(k=>dashboardSection(k,bodies[k],counts[k])).join('')+'</div>';
}
function quickContext(){
 if(state.page==='project'&&state.project)return {project:state.project,location:'project:'+state.project};
 if(state.page==='area')return {project:all('projects').find(p=>(projectArea(p.id)??'none')===state.area)?.id,location:state.area==='none'?'root:':'area:'+state.area};
 if(state.page==='overview'){const d=dashboardScope();return {project:d.kind==='project'?d.id:d.projects[0]?.id,location:d.kind==='project'?'project:'+d.id:d.kind==='area'?'area:'+d.id:'root:'}}
 return {project:undefined,location:'root:'};
}
const quickTypes=[['areas','Area','▰'],['projects','Project','▱'],['tasks','Task','☑'],['documents','Document','▤'],['milestones','Milestone','⚑'],['logs','Log entry','◷']];
function openQuickMenu(){
 const menu=$('#quickMenu'),anchor=$('#quickAdd');if(!menu.hidden){closeQuickMenu();return}
 menu.innerHTML=quickTypes.map(([type,label,icon])=>'<button role="menuitem" data-action="quick-create" data-type="'+type+'"><span>'+icon+'</span>'+label+'</button>').join('');
 menu.hidden=false;const r=anchor.getBoundingClientRect();menu.style.left=Math.max(4,Math.min(r.right-menu.offsetWidth,innerWidth-menu.offsetWidth-4))+'px';menu.style.top=Math.min(r.bottom+6,innerHeight-menu.offsetHeight-4)+'px';anchor.setAttribute('aria-expanded','true');menu.querySelector('button')?.focus();
}
function closeQuickMenu(){const menu=$('#quickMenu');if(menu)menu.hidden=true;$('#quickAdd')?.setAttribute('aria-expanded','false')}
let focusRefreshTimer=null,focusRefreshPending=false,focusRefreshRunning=false;
function scheduleFocusRefresh(force=false){
 clearTimeout(focusRefreshTimer);
 focusRefreshTimer=setTimeout(async()=>{
  if(document.hidden)return;
  if($('#editor').open||dashboardDragged||dragged||draggedProject){focusRefreshPending=true;return}
  if(focusRefreshRunning){focusRefreshPending=true;return}
  if(!force&&Date.now()-lastRefreshAt<1000){focusRefreshPending=false;return}
  focusRefreshRunning=true;focusRefreshPending=false;
  try{await refresh();if(!$('#editor').open&&!dashboardDragged&&!dragged&&!draggedProject)render();else focusRefreshPending=true}catch(err){console.warn('Workspace refresh:',err.message)}
  finally{focusRefreshRunning=false;if(focusRefreshPending&&!$('#editor').open)scheduleFocusRefresh()}
 },220);
}
document.addEventListener('change',ev=>{if(ev.target.id==='dashboardScope'){dashboardPrefs.scope=ev.target.value;dashboardShowAll=false;saveDashboardPrefs();render();$('#dashboardScope')?.focus()}});
document.addEventListener('click',async ev=>{
 const button=ev.target.closest('[data-action]'),action=button?.dataset.action;
 if(action==='dashboard-edit'){dashboardEditing=!dashboardEditing;render()}
 if(action==='dashboard-toggle'){const key=button.dataset.key;dashboardPrefs.collapsed=dashboardPrefs.collapsed.includes(key)?dashboardPrefs.collapsed.filter(k=>k!==key):[...dashboardPrefs.collapsed,key];saveDashboardPrefs();render();$('#content [data-dashboard-section="'+key+'"] [data-action="dashboard-toggle"]')?.focus()}
 if(action==='dashboard-move')dashReorder(button.dataset.key,Number(button.dataset.offset));
 if(action==='dashboard-reset'){dashboardPrefs.order=[...dashboardSections];dashboardPrefs.collapsed=[];saveDashboardPrefs();render()}
 if(action==='dashboard-show-all'){dashboardShowAll=!dashboardShowAll;render()}
 if(action==='dashboard-refresh')scheduleFocusRefresh(true);
 if(action==='quick-create'){const c=quickContext(),type=button.dataset.type;closeQuickMenu();if(!['areas','projects'].includes(type)&&!c.project&&c.location.startsWith('area:')){toast('Create a project in this area first.');editor('projects',null,null,c.location)}else editor(type,null,null,c.location,null,c.project)}
 else if(!ev.target.closest('#quickAdd'))closeQuickMenu();
});
document.addEventListener('dragstart',ev=>{const handle=ev.target.closest('[data-dashboard-drag]');if(handle){dashboardDragged=handle.dataset.dashboardDrag;ev.dataTransfer.setData('text/plain',dashboardDragged);ev.dataTransfer.effectAllowed='move'}});
document.addEventListener('dragover',ev=>{const section=ev.target.closest('[data-dashboard-section]');if(dashboardDragged&&section){ev.preventDefault();for(const el of document.querySelectorAll('.dash-drop'))el.classList.remove('dash-drop');if(section.dataset.dashboardSection!==dashboardDragged)section.classList.add('dash-drop')}});
document.addEventListener('drop',ev=>{if(!dashboardDragged)return;const section=ev.target.closest('[data-dashboard-section]'),key=dashboardDragged;dashboardDragged=null;for(const el of document.querySelectorAll('.dash-drop'))el.classList.remove('dash-drop');if(section){ev.preventDefault();dashReorder(key,0,section.dataset.dashboardSection)}});
document.addEventListener('dragend',()=>{dashboardDragged=null;for(const el of document.querySelectorAll('.dash-drop'))el.classList.remove('dash-drop');if(focusRefreshPending)scheduleFocusRefresh()});
document.addEventListener('keydown',ev=>{if(ev.key==='Escape')closeQuickMenu()});
window.addEventListener('resize',closeQuickMenu);
window.addEventListener('focus',()=>scheduleFocusRefresh());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleFocusRefresh()});
document.querySelector('#editor').addEventListener('close',()=>{if(focusRefreshPending)scheduleFocusRefresh()});
