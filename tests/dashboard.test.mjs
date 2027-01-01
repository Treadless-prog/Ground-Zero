import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../public/dashboard.js',import.meta.url),'utf8');
function setup(saved=null){
 const state={page:'overview',areas:[{id:'a',name:'Area A'},{id:'b',name:'Area B'}],projects:[
  {id:'p',name:'Parent',area_id:'a',status:'active',due:'2027-01-06'},
  {id:'c',name:'Child',parent_id:'p',status:'active'},
  {id:'q',name:'Other',area_id:'b',status:'planned'}, {id:'x',name:'Archived',area_id:'a',archived:1},
  {id:'z',name:'Uncategorized',status:'complete'}],
 tasks:[{id:'today',project_id:'p',title:'Today',status:'todo',start:'2026-12-31'},
  {id:'late',project_id:'c',title:'Late',status:'in-progress',due:'2026-12-30',unmet_dependencies:['dep']},
  {id:'soon',project_id:'c',title:'Soon',status:'todo',due:'2027-01-05'},
  {id:'outside',project_id:'c',title:'Outside',status:'todo',due:'2027-01-07'},
  {id:'done',project_id:'p',title:'Done',status:'done',due:'2026-12-31'},
  {id:'archived',project_id:'p',title:'Archived',status:'todo',archived:1},
  {id:'hidden',project_id:'x',title:'Hidden by parent',status:'todo'},
  {id:'other',project_id:'q',title:'Other',status:'blocked',due:'2026-12-31'}],
 milestones:[{id:'m',project_id:'c',title:'Target',status:'planned',due:'2027-01-06'},{id:'m2',project_id:'p',title:'Achieved',status:'achieved',due:'2026-12-31'}],
 activity:[{title:'<AI edit>',project_id:'c',actor:'ai-relay',entity:'tasks',action:'update',created_at:'2026-12-31'},{title:'Other edit',project_id:'q',actor:'user',entity:'tasks',action:'update'}]};
 const lineage=id=>{const p=state.projects.find(p=>p.id===id);return p?[...(p.parent_id?lineage(p.parent_id):[]),p]:[]};
 const all=type=>state[type].filter(x=>!x.archived&&!lineage(type==='projects'?x.id:x.project_id).some(p=>p.archived));
 const el={addEventListener(){},focus(){}};
 let storage=saved?JSON.stringify(saved):null;
 const ctx=vm.createContext({state,all,projectLineage:lineage,projectArea:id=>lineage(id)[0]?.area_id,pathName:id=>lineage(id).map(p=>p.name).join(' / '),treeSort:(a,b)=>a.name.localeCompare(b.name),taskStatus:t=>t.status,e:x=>String(x??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])),human:x=>x,date:x=>x,metrics:()=>'',projectCard:p=>p.name,taskRow:t=>t.title,render(){},$:()=>el,localStorage:{getItem:()=>storage,setItem:(_,v)=>storage=v},document:{addEventListener(){},querySelector:()=>el},window:{addEventListener(){}}});
 vm.runInContext(script,ctx);return {run:x=>vm.runInContext(x,ctx),stored:()=>JSON.parse(storage)};
}
test('dashboard focus and deadlines honor nested scope, archives, completion and local calendar boundary',()=>{
 const {run}=setup({scope:'project:p'});
 const d=run('dashboardData(new Date(2026,11,31,12))');
 assert.equal(d.today,'2026-12-31');assert.equal(d.end,'2027-01-06');
 assert.deepEqual(Array.from(d.projects,p=>p.id),['p','c']);
 assert.deepEqual(Array.from(d.open,t=>t.id).sort(),['late','outside','soon','today']);
 assert.deepEqual(Array.from(d.todayTasks,t=>t.id),['today']);
 assert.deepEqual(Array.from(d.overdue,t=>t.id),['late']);
 assert.deepEqual(Array.from(d.blocked,t=>t.id),['late']);
 assert.deepEqual(Array.from(d.deadlines,t=>t.id).sort(),['m','p','soon']);
 assert.equal(d.activeProjects.length,2);
 assert.equal(d.activity.length,1);
 assert.match(run('dashboardActivity(state.activity)'),/&lt;AI edit&gt;.*ChatGPT/);
 assert.match(run('projectMilestoneMarkup(state.projects[0])'),/1 \/ 2 milestones/);
 assert.equal(run('quickContext().project'),'p');
});
test('dashboard area and workspace scope, invalid scope fallback, customizable persisted order',()=>{
 const {run,stored}=setup({scope:'area:a',order:['activity','today','activity','unknown'],collapsed:['today','unknown']});
 assert.deepEqual(Array.from(run('dashboardScope().ids')),['p','c']);
 assert.equal(run('quickContext().location'),'area:a');
 assert.equal(run('dashboardPrefs.order.length'),7);
 assert.equal(run('dashboardPrefs.order[0]'),'activity');
 assert.match(run('dashboardSection("today","body")'),/aria-expanded="false"/);
 assert.doesNotMatch(run('dashboardSection("today","secret")'),/secret/);
 run('dashReorder("activity",1)');assert.equal(stored().order[1],'activity');
 assert.deepEqual(stored().collapsed,['today']);
 run('dashboardPrefs.scope="area:absent";dashboardScope()');assert.equal(stored().scope,'workspace:');
 assert.equal(run('dashboardScope().projects.length'),4);
 assert.equal(run('quickTypes.length'),6);
 assert.match(run('dashboardPage()'),/Customize.*Upcoming deadlines/s);
});
