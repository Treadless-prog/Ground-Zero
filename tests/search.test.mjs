import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../store.mjs';
import {parseSearch} from '../lib/search-index.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
function fixture(options){
 const s=openStore(':memory:',options);
 const a=s.create('areas',{name:'Networks'}),b=s.create('areas',{name:'Personal'});
 const p=s.create('projects',{name:'Firewall deployment',area_id:a.id});
 const child=s.create('projects',{name:'Router',parent_id:p.id});
 const other=s.create('projects',{name:'House',area_id:b.id});
 const outside=s.create('projects',{name:'Firewall test'});
 const d=s.create('documents',{project_id:child.id,title:'Setup guide',body:'Café instructions. Configure the firewall rules for network traffic.'});
 const m=s.create('milestones',{project_id:child.id,title:'Firewall acceptance'});
 const log=s.create('logs',{project_id:other.id,title:'Daily note',body:'Firewall rules need review.'});
 const task=s.create('tasks',{project_id:child.id,title:'Configure network',description:'Firewall rules',tags:['Security','router'],priority:'urgent'});
 const archived=s.create('documents',{project_id:child.id,title:'Old firewall notes'});
 s.update('documents',archived.id,{archived:true});
 return {s,a,b,p,child,other,outside,d,m,log,task,archived};
}
for(const forceSearchFallback of [false,true]){
 test('search ranking, prefix, phrase, hierarchy, filters and highlights ('+(forceSearchFallback?'fallback':'FTS5')+')',()=>{
  const {s,a,p,child,outside,d,m,task,archived}=fixture({forceSearchFallback});
  try{
   let r=s.search({q:'firew'});assert.equal(r.engine,forceSearchFallback?'local-fallback':'fts5');
   assert.ok(r.items.some(x=>x.id===p.id));assert.ok(r.items.some(x=>x.id===d.id));assert.ok(r.items.some(x=>x.id===m.id));assert.ok(!r.items.some(x=>x.id===archived.id));
   assert.equal(r.items[0].title_segments.some(x=>x.match),true);
   assert.ok(r.items.find(x=>x.id===d.id).snippet_segments.some(x=>x.match));
   assert.deepEqual(r.items.find(x=>x.id===d.id).path,['Workspace','Networks','Firewall deployment','Router']);
   r=s.search({q:'"firewall rules"',scope:'project',scope_id:p.id});
   assert.deepEqual(new Set(r.items.map(x=>x.id)),new Set([d.id,task.id]));
   r=s.search({q:'firew',scope:'area',scope_id:a.id,type:'tasks',status:'todo',priority:'urgent',tag:'security'});
   assert.deepEqual(r.items.map(x=>x.id),[task.id]);
   assert.ok(s.search({q:'secur',scope:'project',scope_id:p.id}).items.some(x=>x.id===task.id));
   assert.ok(s.search({q:'cafe'}).items.some(x=>x.id===d.id));
   assert.ok(s.search({q:'firewall network'}).items.some(x=>x.id===task.id));
   assert.deepEqual(s.search({q:'firewall',scope:'uncategorized'}).items.map(x=>x.id),[outside.id]);
   assert.ok(s.search({q:'firew',include_archived:true}).items.find(x=>x.id===archived.id).archived);
   assert.ok(s.search({q:'netw',scope:'area',scope_id:a.id}).items.some(x=>x.id===a.id));
   assert.equal(s.search({q:'firew',limit:1}).more,true);
   assert.deepEqual(s.search({q:'"no such phrase"'}).items,[]);
   assert.ok(s.search({q:'firewall OR garbage'}).items.length===0);
   assert.doesNotThrow(()=>s.search({q:'" * : ( firewall'}));
   assert.throws(()=>s.search({q:'a'.repeat(241)}),/240/);
  }finally{s.db.close()}
 });
}
test('FTS follows edits, moves, archives, restores and fallback-to-FTS reindex',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gz-search-'));const file=join(dir,'workspace.sqlite');
 let s;
 try{
  s=openStore(file);const a=s.create('areas',{name:'A'}),b=s.create('areas',{name:'B'}),p=s.create('projects',{name:'Project',area_id:a.id});
  const d=s.create('documents',{project_id:p.id,title:'Oldterm',body:'previous body'});
  s.update('documents',d.id,{title:'Newterm',body:'brand new content'});
  assert.equal(s.search({q:'oldterm'}).items.length,0);assert.equal(s.search({q:'newterm'}).items[0].id,d.id);
  s.update('projects',p.id,{area_id:b.id});assert.equal(s.search({q:'newterm',scope:'area',scope_id:a.id}).items.length,0);
  assert.equal(s.search({q:'newterm',scope:'area',scope_id:b.id}).items[0].id,d.id);
  s.update('projects',p.id,{archived:true});assert.equal(s.search({q:'newterm'}).items.length,0);
  assert.equal(s.search({q:'newterm',include_archived:true}).items[0].archived,true);
  s.update('projects',p.id,{archived:false});assert.equal(s.search({q:'newterm'}).items.length,1);s.db.close();
  s=openStore(file,{forceSearchFallback:true});s.update('documents',d.id,{title:'Fallback edit'});assert.equal(s.search({q:'fallback'}).items.length,1);s.db.close();
  s=openStore(file);assert.equal(s.search({q:'newterm'}).items.length,0);assert.equal(s.search({q:'fallback'}).items.length,1);
 }finally{try{s?.db.close()}catch{}rmSync(dir,{recursive:true,force:true})}
});
test('FTS parser treats operator-looking input as words, with exact quoted phrases',()=>{
 assert.equal(parseSearch('fire OR "network rules"').fts,'"fire"* AND "OR"* AND "network rules"');
 assert.equal(parseSearch(' : * () ').fts,'');
});
