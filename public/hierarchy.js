/* Workspace navigation. Preferences are local to this browser, not project records. */
const treePrefsKey='ground-zero.navigation.v1';
let treePrefs={expanded:{},pinned:[]};
try{
 const saved=JSON.parse(localStorage.getItem(treePrefsKey)||'{}');
 if(saved.expanded&&typeof saved.expanded==='object'&&!Array.isArray(saved.expanded))treePrefs.expanded=Object.assign(Object.create(null),saved.expanded);
 if(Array.isArray(saved.pinned))treePrefs.pinned=saved.pinned.filter(x=>typeof x==='string');
}catch{}
function saveTreePrefs(){try{localStorage.setItem(treePrefsKey,JSON.stringify(treePrefs))}catch{}}
const treeSort=(a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})||a.id.localeCompare(b.id);
function projectLineage(id){
 const path=[],seen=new Set();
 while(id&&!seen.has(id)){seen.add(id);const p=state.projects.find(x=>x.id===id);if(!p)break;path.unshift(p);id=p.parent_id}
 return path;
}
function projectIsVisible(id){
 const path=projectLineage(id);
 if(!path.length||path[0].parent_id||path.some(p=>p.archived))return false;
 return !path[0].area_id||state.areas.some(a=>a.id===path[0].area_id&&!a.archived);
}
function projectArea(id){return projectLineage(id)[0]?.area_id??null}
function pathName(id){return projectLineage(id).map(x=>x.name).join(' / ')}
function treeExpanded(key){return treePrefs.expanded[key]??key.startsWith('area:')}
function revealProject(id){
 const path=projectLineage(id);
 if(path.length){treePrefs.expanded['area:'+(path[0].area_id??'none')]=true;for(const p of path.slice(0,-1))treePrefs.expanded['project:'+p.id]=true;saveTreePrefs()}
}
function locationOptions(exclude){
 const areas=all('areas').sort(treeSort);
 const projects=all('projects').filter(p=>!exclude||!projectLineage(p.id).some(x=>x.id===exclude)).sort((a,b)=>pathName(a.id).localeCompare(pathName(b.id)));
 return [['root:','Uncategorized (top level)'],...areas.map(a=>['area:'+a.id,'Area: '+a.name]),...projects.map(p=>['project:'+p.id,'Project: '+(state.areas.find(a=>a.id===projectArea(p.id))?.name?state.areas.find(a=>a.id===projectArea(p.id)).name+' / ':'')+pathName(p.id)])];
}
function locationValue(p){return p?.parent_id?'project:'+p.parent_id:p?.area_id?'area:'+p.area_id:'root:'}
function locationFields(value){const [kind,id]=String(value).split(':');if(kind==='project'&&id)return {parent_id:id,area_id:null};if(kind==='area'&&id)return {parent_id:null,area_id:id};if(kind==='root'&&!id)return {parent_id:null,area_id:null};throw Error('Invalid destination')}
function treeChevron(key,hasChildren){
 return hasChildren?'<button type="button" class="tree-chevron" data-action="tree-toggle" data-key="'+e(key)+'" aria-label="'+(treeExpanded(key)?'Collapse':'Expand')+'" aria-expanded="'+treeExpanded(key)+'">'+(treeExpanded(key)?'▾':'▸')+'</button>':'<span class="tree-spacer"></span>';
}
function treeRow(p,depth,children,pinned=false){
 const key='project:'+p.id,active=state.page==='project'&&state.project===p.id;
 return '<div class="tree-row '+(active?'selected':'')+'" style="--depth:'+Math.min(depth,8)+'" data-tree-kind="project" data-tree-id="'+e(p.id)+'" data-drop-kind="project" data-drop-id="'+e(p.id)+'">'+
 (pinned?'<span class="tree-spacer"></span>':treeChevron(key,children.length>0))+
 '<button class="tree-name" data-action="project" data-id="'+e(p.id)+'" draggable="true" data-drag-project="'+e(p.id)+'" title="'+e(pathName(p.id))+'" '+(active?'aria-current="page"':'')+'><span class="dot" style="background:'+e(p.color)+'"></span><span>'+e(p.name)+'</span></button>'+
 '<button class="tree-more" data-action="tree-menu" data-kind="project" data-id="'+e(p.id)+'" aria-label="Options for '+e(p.name)+'" title="Project options">⋯</button></div>';
}
function renderTree(){
 const ps=all('projects').sort(treeSort),areas=all('areas').sort(treeSort),byParent=new Map(),byArea=new Map();
 for(const p of ps){const map=p.parent_id?byParent:byArea;const key=p.parent_id??p.area_id??'none';if(!map.has(key))map.set(key,[]);map.get(key).push(p)}
 let html='';
 const pins=treePrefs.pinned.map(id=>ps.find(p=>p.id===id)).filter(Boolean);
 if(pins.length)html+='<div class="tree-section-label">PINNED</div>'+pins.map(p=>treeRow(p,0,[],true)).join('');
 for(const a of [...areas,{id:'none',name:'Uncategorized',color:'#7d879a'}]){
  const key='area:'+a.id,roots=byArea.get(a.id)??[],active=state.page==='area'&&state.area===a.id;
  html+='<div class="tree-row tree-area '+(active?'selected':'')+'" data-tree-kind="area" data-tree-id="'+e(a.id)+'" data-drop-kind="area" data-drop-id="'+e(a.id)+'">'+treeChevron(key,true)+'<button class="tree-name" data-action="area" data-id="'+e(a.id)+'" '+(active?'aria-current="page"':'')+' title="'+e(a.name)+'"><span class="area-symbol" style="--c:'+e(a.color)+'">▰</span><span>'+e(a.name)+'</span><small>'+roots.length+'</small></button><button class="tree-more" data-action="tree-menu" data-kind="area" data-id="'+e(a.id)+'" aria-label="Options for '+e(a.name)+'">⋯</button></div>';
  if(treeExpanded(key)){
   const stack=roots.slice().reverse().map(p=>[p,1]),seen=new Set();
   while(stack.length){const [p,depth]=stack.pop();if(seen.has(p.id))continue;seen.add(p.id);const children=byParent.get(p.id)??[];html+=treeRow(p,depth,children);if(treeExpanded('project:'+p.id))for(const c of children.slice().reverse())stack.push([c,depth+1])}
   if(!roots.length)html+='<button class="tree-empty" data-action="create" data-type="projects" data-location="'+e(a.id==='none'?'root:':'area:'+a.id)+'">＋ Add project</button>';
  }
 }
 $('#projectNav').innerHTML=html;
}
function renderBreadcrumb(){
 const link=(label,action,id)=>'<button data-action="'+action+'" '+(id!==undefined?'data-id="'+e(id)+'"':'data-page="overview"')+'>'+e(label)+'</button>';
 let parts=[link('Workspace','nav')];
 if(state.page==='project'){
  const path=projectLineage(state.project),a=state.areas.find(x=>x.id===path[0]?.area_id);
  parts.push(link(a?.name??'Uncategorized','area',a?.id??'none'));
  parts.push(...path.map(x=>link(x.name,'project',x.id)));
 }else if(state.page==='area')parts.push(link(state.areas.find(a=>a.id===state.area)?.name??'Uncategorized','area',state.area));
 else parts.push('<span>'+e(titles[state.page])+'</span>');
 $('#crumb').innerHTML=parts.join('<span class="crumb-separator">/</span>');
}
function openArea(id){state.area=id;nav('area');treePrefs.expanded['area:'+id]=true;saveTreePrefs();renderTree()}
function areaPage(){
 const a=state.areas.find(x=>x.id===state.area),id=a?.id??'none';
 const ps=all('projects').filter(p=>!p.parent_id&&(p.area_id??'none')===id).sort(treeSort);
 const descendants=all('projects').filter(p=>(projectArea(p.id)??'none')===id);
 const ids=new Set(descendants.map(p=>p.id)),tasks=all('tasks').filter(t=>ids.has(t.project_id));
 return head(a?.name??'Uncategorized',a?.description||'',act('create','data-type="projects" data-location="'+e(id==='none'?'root:':'area:'+id)+'"','＋ Project','primary'))+
 metrics([['Projects',descendants.length,ps.length+' top-level'],['Open tasks',tasks.filter(t=>t.status!=='done').length,tasks.filter(t=>t.status==='done').length+' completed']])+
 (a?'<div class="toolbar">'+act('edit','data-type="areas" data-id="'+e(id)+'"','Area settings')+'</div>':'')+
 '<div class="section-title"><h2>Projects</h2></div>'+ (ps.length?projectGrid(ps):empty('No projects in this area','Create a project or move one here from the sidebar.',act('create','data-type="projects" data-location="'+e(id==='none'?'root:':'area:'+id)+'"','＋ Project','primary')));
}
function contextMenu(kind,id,anchor,x,y){
 closeTreeMenu();
 const menu=$('#treeMenu'),project=kind==='project',isRoot=id==='none';
 const row=project?state.projects.find(p=>p.id===id):state.areas.find(a=>a.id===id);
 if(!row&&!isRoot)return;
 const item=(action,label,attrs='')=>'<button role="menuitem" data-action="'+action+'" '+attrs+'>'+e(label)+'</button>';
 const attrs='data-type="'+(project?'projects':'areas')+'" data-id="'+e(id)+'"';
 menu.innerHTML=project?
 item('create','New subproject','data-type="projects" data-location="project:'+e(id)+'"')+
 item('tree-rename','Rename',attrs)+item('tree-move','Move project',attrs)+
 item('tree-pin',treePrefs.pinned.includes(id)?'Unpin project':'Pin project',attrs)+item('tree-archive','Archive project',attrs):
 item('create','New project','data-type="projects" data-location="'+e(isRoot?'root:':'area:'+id)+'"')+
 (isRoot?'':item('tree-rename','Rename',attrs)+item('tree-archive','Archive area',attrs));
 menu.hidden=false;const r=anchor?.getBoundingClientRect();
 const left=x??r?.left??0,top=y??r?.bottom??0;
 menu.style.left=Math.max(4,Math.min(left,innerWidth-menu.offsetWidth-4))+'px';menu.style.top=Math.max(4,Math.min(top,innerHeight-menu.offsetHeight-4))+'px';
 menu.querySelector('button')?.focus();
}
function closeTreeMenu(){const menu=$('#treeMenu');if(menu)menu.hidden=true;}
function treeDialog(kind,id,type){
 const row=state[type].find(r=>r.id===id);if(!row)return;
 currentEditor={type,id,treeMode:kind};
 $('#editorTitle').textContent=kind==='rename'?'Rename '+(type==='areas'?'area':'project'):'Move project';
 $('#editorFields').innerHTML=kind==='rename'?field(['name','Name','text'],row):field(['location','Destination','location'],row);
 $('#archiveBtn').style.visibility='hidden';$('#editor').showModal();
}
function dragTargetValid(id,kind,target){
 if(!projectIsVisible(id))return false;
 if(kind==='area')return target==='none'||all('areas').some(a=>a.id===target);
 return target!==id&&projectIsVisible(target)&&!projectLineage(target).some(p=>p.id===id);
}
async function moveProject(id,kind,target){
 if(!dragTargetValid(id,kind,target))throw Error('A project cannot be moved inside itself or its descendants.');
 const location=kind==='area'?(target==='none'?'root:':'area:'+target):'project:'+target;
 if(locationValue(state.projects.find(p=>p.id===id))===location)return;
 await api('projects/'+id,'PATCH',locationFields(location));await refresh();revealProject(id);render();toast('Project moved');
}
