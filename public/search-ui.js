/* Scoped live search UI. Results are escaped text segments, never trusted HTML. */
let searchTimer=null,searchAbort=null,searchSequence=0,searchOpen=false;
const searchTypes={areas:'Area',projects:'Project',tasks:'Task',milestones:'Milestone',documents:'Document',logs:'Log'};
function cancelSearch(){searchOpen=false;clearTimeout(searchTimer);searchAbort?.abort();searchAbort=null;searchSequence++}
function searchScopeOptions(){
 const options=[['workspace:','Entire workspace']];
 if(state.page==='area')options.unshift([state.area==='none'?'uncategorized:':'area:'+state.area,'Current area']);
 if(state.page==='project'){
  const id=projectArea(state.project);
  options.unshift(['project:'+state.project,'Current project + subprojects'],[id?'area:'+id:'uncategorized:','Current area']);
 }

 return options;
}
function selectSearch(id,label,options){
 return '<label class="search-filter">'+e(label)+'<select id="'+id+'">'+options.map(([v,n])=>'<option value="'+e(v)+'">'+e(n)+'</option>').join('')+'</select></label>';
}
function highlightSegments(segments){return (segments??[]).map(s=>s.match?'<mark>'+e(s.text)+'</mark>':e(s.text)).join('')}
function resultMarkup(r){
 const info=[searchTypes[r.type]??human(r.type),r.status?human(r.status):'',r.priority?human(r.priority):'',r.archived?'Archived':''].filter(Boolean).join(' · ');
 const tagMatches=(r.tag_segments??[]).filter(s=>s.match).map(s=>s.text.toLowerCase());
 const tags=(r.tags??[]).map(t=>tagMatches.some(m=>t.toLowerCase().includes(m))?'<mark>'+e(t)+'</mark>':e(t)).join(' · ');
 return '<button type="button" class="search-result" data-action="search-open" data-type="'+e(r.type)+'" data-id="'+e(r.id)+'" data-archived="'+Boolean(r.archived)+'"><div class="search-result-head"><strong>'+highlightSegments(r.title_segments)+'</strong><small>'+e(info)+'</small></div><small class="search-path">'+e(r.path.join(' / '))+'</small>'+(r.snippet_segments?.length?'<div class="search-snippet">'+highlightSegments(r.snippet_segments)+'</div>':'')+(tags?'<small class="search-tags">'+tags+'</small>':'')+'</button>';
}
function openSearch(){
 const dialog=$('#editor');
 if(dialog.open){if(searchOpen)$('#searchInput')?.focus();return}
 currentEditor=null;searchOpen=true;$('#editorTitle').textContent='Search';$('#editorError').textContent='';
 const statusOptions=[['','Any status'],...['planned','active','on-hold','complete','backlog','todo','in-progress','blocked','review','done','achieved'].map(x=>[x,human(x)])];
 const tags=[...new Set(state.tasks.flatMap(t=>t.tags??[]))].sort();
 $('#editorFields').innerHTML='<input id="searchInput" placeholder="Search keywords or &quot;exact phrase&quot;…" aria-label="Search keywords" autocomplete="off" maxlength="240">'+
 '<div class="search-filters">'+selectSearch('searchScope','Scope',searchScopeOptions())+selectSearch('searchType','Type',[['','All types'],...Object.entries(searchTypes)])+selectSearch('searchStatus','Status',statusOptions)+selectSearch('searchPriority','Priority',[['','Any priority'],...['low','normal','high','urgent'].map(x=>[x,human(x)])])+selectSearch('searchTag','Tag',[['','Any tag'],...tags.map(x=>[x,x])])+'<label class="search-archive"><input id="searchArchived" type="checkbox"> Include archived</label></div><div id="searchSummary" role="status" class="muted"></div><div id="results" class="search-results" aria-live="polite"><p class="muted">Start typing to search.</p></div>';
 $('#archiveBtn').style.visibility='hidden';$('#editorForm').querySelector('[type=submit]').style.display='none';dialog.classList.add('search-dialog');dialog.showModal();$('#searchInput').focus();
 $('#searchInput').addEventListener('input',scheduleSearch);
 $('#searchInput').addEventListener('keydown',ev=>{if(ev.key==='Enter'||ev.key==='ArrowDown'){ev.preventDefault();$('#results .search-result')?.focus()}});
 for(const id of ['searchScope','searchType','searchStatus','searchPriority','searchTag','searchArchived'])$('#'+id).addEventListener('change',scheduleSearch);
}
function scheduleSearch(){
 clearTimeout(searchTimer);searchAbort?.abort();let seq=++searchSequence;
 const q=$('#searchInput').value.trim();
 if(!q){$('#searchSummary').textContent='';$('#results').innerHTML='<p class="muted">Start typing to search.</p>';return}
 $('#searchSummary').textContent='Searching…';$('#results').innerHTML='';
 searchTimer=setTimeout(()=>runSearch(q,seq),130);
}
async function runSearch(q,seq){
 if(!searchOpen||seq!==searchSequence)return;
 const [scope,scope_id]=$('#searchScope').value.split(':');
 const params=new URLSearchParams({q,scope,scope_id,type:$('#searchType').value,status:$('#searchStatus').value,priority:$('#searchPriority').value,tag:$('#searchTag').value,include_archived:String($('#searchArchived').checked),limit:'50'});
 const controller=new AbortController();searchAbort=controller;
 try{
  const r=await fetch('/api/search?'+params.toString(),{signal:controller.signal}),data=await r.json();
  if(!r.ok)throw Error(data.error??'Search failed');
  if(!searchOpen||seq!==searchSequence)return;
  $('#searchSummary').textContent=(data.more?'First ':'')+data.items.length+' result(s)';
  $('#results').innerHTML=data.items.map(resultMarkup).join('')||'<p class="muted">No matching records.</p>';
 }catch(err){if(!searchOpen||seq!==searchSequence||err.name==='AbortError')return;$('#searchSummary').textContent='Search failed';$('#results').textContent=err.message}
}
async function closeWorkspaceDialog(){
 const d=$('#editor');if(!d.open)return;
 const closed=new Promise(resolve=>d.addEventListener('close',resolve,{once:true}));d.close();await closed;
}
async function openSearchResult(type,id,archived){
 cancelSearch();await closeWorkspaceDialog();await refresh();
 const r=state[type]?.find(x=>x.id===id);if(!r){toast('Record no longer available');return}
 const hidden=archived||r.archived||(type==='projects'?!projectIsVisible(id):r.project_id?!projectIsVisible(r.project_id):false);
 if(hidden){
  currentEditor=null;$('#editorTitle').textContent=r.name??r.title;$('#editorFields').innerHTML='';
  const msg=document.createElement('p');msg.className='muted';msg.textContent='Archived item · read-only preview';
  const body=document.createElement('div');body.className='search-archived-body';body.textContent=r.body??r.description??'';
  const action=document.createElement('button');action.type='button';action.className='secondary';action.dataset.action='search-archive';action.textContent='Open archive';
  $('#editorFields').append(msg,body,action);$('#archiveBtn').style.visibility='hidden';$('#editorForm').querySelector('[type=submit]').style.display='none';$('#editor').showModal();return;
 }
 if(type==='areas')openArea(id);
 else if(type==='projects'){state.tab='tasks';nav('project',id)}
 else if(type==='documents'){state.tab='documents';nav('project',r.project_id);state.doc=id;render()}
 else{editor(type,id)}
}
document.addEventListener('keydown',ev=>{
 if((ev.ctrlKey||ev.metaKey)&&ev.key.toLowerCase()==='k'){ev.preventDefault();openSearch()}
 if(searchOpen&&ev.target.closest?.('#results .search-result')&&['ArrowDown','ArrowUp'].includes(ev.key)){
  ev.preventDefault();const el=ev.key==='ArrowDown'?ev.target.nextElementSibling:ev.target.previousElementSibling;
  if(el?.matches('button'))el.focus();else if(ev.key==='ArrowUp')$('#searchInput').focus();
 }
});
document.querySelector('#editor').addEventListener('close',()=>document.querySelector('#editor').classList.remove('search-dialog'));
