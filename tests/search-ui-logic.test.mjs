import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../public/search-ui.js',import.meta.url),'utf8');
function setup(page){
 const state={page,area:'a',project:'p',tasks:[]};
 const el={addEventListener(){}};
 const ctx=vm.createContext({state,document:{addEventListener(){},querySelector(){return el}},projectArea:()=> 'a',e:x=>String(x??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])),human:x=>x});
 vm.runInContext(script,ctx);return {run:x=>vm.runInContext(x,ctx),ctx};
}
test('default search scope is current project or area; workspace remains accessible',()=>{
 for(const [page,first] of [['project','project:p'],['area','area:a'],['overview','workspace:']]){
  const {run}=setup(page);
  assert.equal(run('searchScopeOptions()[0][0]'),first);
  assert.equal(run('searchScopeOptions().some(([x])=>x==="workspace:")'),true);
 }
});
test('search result highlighting never interprets record text as HTML',()=>{
 const {run,ctx}=setup('project');
 ctx.result={type:'documents',id:'x',title_segments:[{text:'<img src=x onerror=alert(1)>',match:true}],snippet_segments:[{text:'<script>alert(1)</script>',match:false}],path:['Workspace','<Area>','Project'],archived:false,tags:[],tag_segments:[]};
 const html=run('resultMarkup(result)');
 assert.match(html,/<mark>&lt;img/);assert.doesNotMatch(html,/<img|<script>/);
 assert.match(html,/&lt;Area&gt;/);
});
