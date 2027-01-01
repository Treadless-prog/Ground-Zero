import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const code=readFileSync(new URL('../public/task-ui.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const script=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../public/style.css',import.meta.url),'utf8');
function context(answer=true){
 let confirms=0;
 const ctx=vm.createContext({state:{tasks:[]},e:x=>String(x??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])),date:()=> 'No date',pill:x=>'<span>'+x+'</span>',confirm:()=>{confirms++;return answer}});
 vm.runInContext(code,ctx);
 return {run:(expression,row)=>{ctx.row=row;return vm.runInContext(expression,ctx)},count:()=>confirms};
}
test('task cards have independent accessible edit and complete actions, reopen completed work',()=>{
 const {run}=context();const row={id:'x',title:'<Task>',status:'todo',priority:'normal'};
 const card=run('taskCard(row)',row);
 assert.match(card,/<article[^>]*draggable="true"/);
 assert.match(card,/data-action="edit"[^>]*>.*&lt;Task&gt;/);
 assert.match(card,/<\/button><footer>.*<button[^>]*data-action="toggle-task"[^>]*aria-label="Mark this task complete: &lt;Task&gt;"/);
 assert.match(run('taskCompletionMarkup(row)',{...row,status:'done'}),/Reopen/);
 assert.equal(run('editorCompletionState(row).status',row),'done');
 assert.equal(run('editorCompletionState(row).label',{...row,status:'done'}),'Save & reopen');
 assert.equal(run('editorCompletionState(row).visible',null),false);
});
test('managed parent task does not expose a misleading independent completion toggle',()=>{
 const {run}=context();
 for(const status of ['todo','done']){
  const parent={id:'x',title:'Parent',status,subtask_count:2,completed_subtasks:status==='done'?2:0};
  assert.equal(run('taskCompletionState(row).managed',parent),true);
  assert.doesNotMatch(run('taskCompletionMarkup(row)',parent),/data-action="toggle-task"/);
  assert.equal(run('editorCompletionState(row).visible',parent),false);
 }
});
test('dependency warning remains explicit for quick completion and cancellation',()=>{
 const row={id:'x',title:'Blocked',status:'todo',unmet_dependencies:['p']};
 const yes=context(),no=context(false);
 assert.equal(yes.run('taskGuard(row,"done").override_dependencies',row),true);
 assert.equal(no.run('taskGuard(row,"done")',row),null);
 assert.equal(no.count(),1);
 assert.equal(no.run('JSON.stringify(taskGuard(row,"todo"))',row),'{}');
 assert.equal(no.count(),1);
});
test('editor footer has separate save and complete controls and scroll is confined to fields',()=>{
 assert.match(html,/id="editorSave"[^>]*type="submit"/);
 assert.match(html,/id="editorComplete"[^>]*type="submit" hidden/);
 assert.match(script,/ev\.submitter\?\.id==='editorComplete'/);
 assert.match(css,/#editorFields\{[^}]*overflow-y:auto[^}]*overscroll-behavior:contain/);
 assert.match(css,/#editorForm \.dialog-foot\{flex:none/);
 assert.match(css,/#editor::backdrop\{[^}]*backdrop-filter:none/);
});
