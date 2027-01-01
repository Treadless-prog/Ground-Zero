import {randomUUID} from 'node:crypto';
const SOURCES={
 areas:['name','description',"''",['name','description']],
 projects:['name','description',"''",['name','description']],
 tasks:['title',"description || ' ' || assignee",'tags',['title','description','assignee','tags']],
 milestones:['title','description',"''",['title','description']],
 documents:['title','body',"''",['title','body']],
 logs:['title','body',"''",['title','body']]
};
export const searchableTypes=Object.keys(SOURCES);
class SearchError extends Error{constructor(message){super(message);this.status=400}}
const tokens=text=>String(text??'').match(/[\p{L}\p{N}\p{M}]+/gu)??[];
const normalize=text=>String(text).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
export function parseSearch(query){
 if(typeof query!=='string'||query.length>240)throw new SearchError('Search accepts up to 240 characters');
 const terms=[];
 for(const match of query.matchAll(/"([^"]*)"|([^"\s]+)/gu)){
  const words=tokens(match[1]??match[2]);
  if(match[1]!==undefined){if(words.length)terms.push({words,phrase:true})}
  else for(const word of words)terms.push({words:[word],phrase:false});
 }
 if(terms.reduce((n,t)=>n+t.words.length,0)>24)throw new SearchError('Use up to 24 search words');
 const fts=terms.map(t=>'"'+t.words.join(' ')+'"'+(t.phrase?'':'*')).join(' AND ');
 return {terms,fts};
}
function segments(text,start,end){
 const result=[];let i=0,match=false;
 while(i<text.length){
  const marker=match?end:start,at=text.indexOf(marker,i);
  if(at<0){result.push({text:text.slice(i),match});break}
  if(at>i)result.push({text:text.slice(i,at),match});
  i=at+marker.length;match=!match;
 }
 return result;
}
function termMatches(words,term){
 const needle=term.words.map(normalize);
 return term.phrase?words.some((_,i)=>needle.every((word,j)=>word===words[i+j])):words.some(w=>w.startsWith(needle[0]));
}
function markFallback(text,terms,start,end){
 const hits=[...String(text).matchAll(/[\p{L}\p{N}\p{M}]+/gu)],words=hits.map(x=>normalize(x[0])),ranges=[];
 for(const t of terms){
  const needle=t.words.map(normalize);
  for(let i=0;i<words.length;i++){
   if(t.phrase?needle.every((w,j)=>words[i+j]===w):words[i].startsWith(needle[0])){
    const last=hits[i+(t.phrase?needle.length-1:0)];
    ranges.push([hits[i].index,last.index+last[0].length]);
   }
  }
 }
 ranges.sort((a,b)=>a[0]-b[0]);let output='',cursor=0;
 for(let i=0;i<ranges.length;i++){let [a,b]=ranges[i];while(i+1<ranges.length&&ranges[i+1][0]<=b){b=Math.max(b,ranges[++i][1])}output+=text.slice(cursor,a)+start+text.slice(a,b)+end;cursor=b}
 return output+text.slice(cursor);
}
export function initSearchIndex(db,{forceFallback=false}={}){
 let fts=!forceFallback;
 if(fts){try{db.exec('CREATE VIRTUAL TABLE temp.gz_fts_probe USING fts5(text); DROP TABLE temp.gz_fts_probe;')}catch(e){if(/no such module.*fts5/i.test(e.message))fts=false;else throw e}}
 db.exec('BEGIN IMMEDIATE');
 try{
  db.exec('CREATE TABLE IF NOT EXISTS search_records(rid INTEGER PRIMARY KEY,kind TEXT NOT NULL,record_id TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,tags TEXT NOT NULL,UNIQUE(kind,record_id));');
  // Local fallback mode keeps the source mapping up to date without FTS triggers.
  const ready=!!db.prepare("SELECT name FROM sqlite_master WHERE name='gz_search_insert' AND type='trigger'").get();
  if(!fts)db.exec('DROP TRIGGER IF EXISTS gz_search_insert; DROP TRIGGER IF EXISTS gz_search_update; DROP TRIGGER IF EXISTS gz_search_delete;');
  else{
   db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(title,body,tags,content='search_records',content_rowid='rid',tokenize='unicode61 remove_diacritics 2',prefix='2 3 4')");
   db.exec("CREATE TRIGGER IF NOT EXISTS gz_search_insert AFTER INSERT ON search_records BEGIN INSERT INTO search_fts(rowid,title,body,tags) VALUES(new.rid,new.title,new.body,new.tags); END; CREATE TRIGGER IF NOT EXISTS gz_search_delete AFTER DELETE ON search_records BEGIN INSERT INTO search_fts(search_fts,rowid,title,body,tags) VALUES('delete',old.rid,old.title,old.body,old.tags); END; CREATE TRIGGER IF NOT EXISTS gz_search_update AFTER UPDATE ON search_records BEGIN INSERT INTO search_fts(search_fts,rowid,title,body,tags) VALUES('delete',old.rid,old.title,old.body,old.tags); INSERT INTO search_fts(rowid,title,body,tags) VALUES(new.rid,new.title,new.body,new.tags); END;");
   if(!ready)db.exec("INSERT INTO search_fts(search_fts) VALUES('rebuild')");
  }
  for(const [type,[title,body,tags,columns]] of Object.entries(SOURCES)){
   const newColumn=x=>x==="''"?x:x.split(" || ' ' || ").map(c=>'new.'+c).join(" || ' ' || ");
   const values="'"+type+"',new.id,new."+title+","+newColumn(body)+","+newColumn(tags);
   const upsert="INSERT INTO search_records(kind,record_id,title,body,tags) VALUES("+values+") ON CONFLICT(kind,record_id) DO UPDATE SET title=excluded.title,body=excluded.body,tags=excluded.tags;";
   // Triggers also catch compatible writes made by the v0.3 application during rollback.
   db.exec("CREATE TRIGGER IF NOT EXISTS gz_src_"+type+"_insert AFTER INSERT ON "+type+" BEGIN "+upsert+" END;");
   db.exec("CREATE TRIGGER IF NOT EXISTS gz_src_"+type+"_update AFTER UPDATE OF "+columns.join(',')+" ON "+type+" BEGIN "+upsert+" END;");
   db.exec("CREATE TRIGGER IF NOT EXISTS gz_src_"+type+"_delete AFTER DELETE ON "+type+" BEGIN DELETE FROM search_records WHERE kind='"+type+"' AND record_id=old.id; END;");
   db.exec("INSERT OR IGNORE INTO search_records(kind,record_id,title,body,tags) SELECT '"+type+"',id,"+title+","+body+","+tags+" FROM "+type);
  }
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e}
 function* candidates(parsed){
  if(!parsed.terms.length)return;
  const nonce=randomUUID(),start='['+nonce+'+',end='-'+nonce+']';
  if(fts){
   const sql="SELECT r.kind,r.record_id,r.title,highlight(search_fts,0,?,?) AS title_marked,snippet(search_fts,1,?,?,' … ',30) AS body_marked,highlight(search_fts,2,?,?) AS tags_marked FROM search_fts JOIN search_records r ON r.rid=search_fts.rowid WHERE search_fts MATCH ? ORDER BY CASE WHEN instr(highlight(search_fts,0,?,?),?)>0 THEN 0 ELSE 1 END,bm25(search_fts,12.0,1.0,3.0),r.rid";
   for(const row of db.prepare(sql).iterate(start,end,start,end,start,end,parsed.fts,start,end,start)){
    yield {...row,title_segments:segments(row.title_marked,start,end),snippet_segments:segments(row.body_marked,start,end),tag_segments:segments(row.tags_marked,start,end)};
   }
  }else{
   const matches=[];
   for(const row of db.prepare('SELECT * FROM search_records').iterate()){
    const fields=[row.title,row.body,row.tags].map(x=>tokens(x).map(normalize));
    if(!parsed.terms.every(t=>fields.some(w=>termMatches(w,t))))continue;
    const score=parsed.terms.filter(t=>termMatches(fields[0],t)).length;
    const body=markFallback(row.body,parsed.terms,start,end),at=body.indexOf(start);
    // Use a compact excerpt around the first match, avoiding truncation inside markers.
    const marked=segments(body,start,end),first=marked.findIndex(x=>x.match);
    let snippet;
    if(first<0)snippet=[{text:row.body.slice(0,220),match:false}];
    else{snippet=marked.slice(Math.max(first-1,0),first+4).map((x,i)=>({...x,text:!x.match&&i===0&&first>0?x.text.slice(-70):x.text.slice(0,180)}))}
    matches.push({kind:row.kind,record_id:row.record_id,title:row.title,title_segments:segments(markFallback(row.title,parsed.terms,start,end),start,end),snippet_segments:snippet,tag_segments:segments(markFallback(row.tags,parsed.terms,start,end),start,end),score});
   }
   matches.sort((a,b)=>b.score-a.score||a.title.localeCompare(b.title));
   yield*matches;
  }
 }
 return {engine:fts?'fts5':'local-fallback',candidates};
}
