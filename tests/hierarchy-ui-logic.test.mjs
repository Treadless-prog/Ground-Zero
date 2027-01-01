import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const code=readFileSync(new URL('../public/hierarchy.js',import.meta.url),'utf8');
const state={areas:[{id:'a',name:'Area A',color:'#818cf8',archived:0},{id:'b',name:'Area B',color:'#818cf8',archived:0}],projects:[
 {id:'p',name:'Root',area_id:'a',parent_id:null,color:'#818cf8',archived:0},
 {id:'q',name:'<Child>',area_id:null,parent_id:'p',color:'#818cf8',archived:0},
 {id:'r',name:'Deep',area_id:null,parent_id:'q',color:'#818cf8',archived:0},
 {id:'u',name:'Loose',area_id:null,parent_id:null,color:'#818cf8',archived:0}
],page:'project',project:'r'};
function setup(saved){
 const el={projectNav:{innerHTML:''},crumb:{innerHTML:''}};
 const storage={value:saved??null,getItem(){return this.value},setItem(k,v){this.value=v}};
 const ctx=vm.createContext({state:structuredClone(state),localStorage:storage,$:s=>el[s.slice(1)],e:x=>String(x??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])),titles:{}});
 vm.runInContext(code+'\nconst all=type=>state[type].filter(x=>!x.archived&&(type!=="projects"||projectIsVisible(x.id)));',ctx);
 return {run:s=>vm.runInContext(s,ctx),el,storage,ctx};
}
test('hierarchy UI derives paths, inherited area and safe move destinations',()=>{
 const {run,ctx}=setup();
 assert.equal(run('pathName("r")'),'Root / <Child> / Deep');
 assert.equal(run('projectArea("r")'),'a');
 assert.equal(run('dragTargetValid("p","project","r")'),false);
 assert.equal(run('dragTargetValid("r","project","p")'),true);
 assert.equal(run('dragTargetValid("r","area","b")'),true);
 assert.equal(run('dragTargetValid("r","area","missing")'),false);
 assert.equal(run('JSON.stringify(locationFields("project:p"))'),'{"parent_id":"p","area_id":null}');
 assert.equal(run('JSON.stringify(locationFields("area:b"))'),'{"parent_id":null,"area_id":"b"}');
 assert.equal(run('locationOptions("p").some(([id])=>["project:p","project:q","project:r"].includes(id))'),false);
 ctx.state.projects[0].archived=1;
 assert.equal(run('projectIsVisible("r")'),false);
});
test('tree rows escape user text and expansion and pins survive a restored preference snapshot',()=>{
 const {run,el,storage}=setup();
 run('revealProject("r");treePrefs.pinned=["q"];saveTreePrefs();renderTree();renderBreadcrumb()');
 assert.match(el.projectNav.innerHTML,/PINNED/);
 assert.match(el.projectNav.innerHTML,/&lt;Child&gt;/);
 assert.doesNotMatch(el.projectNav.innerHTML,/<Child>/);
 assert.match(el.projectNav.innerHTML,/data-tree-id="r"/);
 assert.match(el.crumb.innerHTML,/Area A.*Root.*&lt;Child&gt;.*Deep/s);
 run('treePrefs.expanded["project:p"]=false;saveTreePrefs();renderTree()');
 assert.doesNotMatch(el.projectNav.innerHTML,/data-tree-id="r"/);
 const restored=setup(storage.value);
 restored.run('renderTree()');
 assert.match(restored.el.projectNav.innerHTML,/PINNED/);
 assert.doesNotMatch(restored.el.projectNav.innerHTML,/data-tree-id="r"/);
});
