/* Optional browser integration smoke test: requires Playwright and Chromium. */
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,WORKSPACE_DB:':memory:',PORT:'0'}});
let browser;
try{
 const port=await new Promise((resolve,reject)=>{server.on('error',reject);server.on('exit',n=>reject(Error('Server exited '+n)));server.stdout.on('data',buf=>{const m=String(buf).match(/127\.0\.0\.1:(\d+)/);if(m)resolve(m[1])});setTimeout(()=>reject(Error('Server startup timed out')),5000).unref()});
 const base='http://127.0.0.1:'+port;
 const api=async(path,method='GET',body)=>{const r=await fetch(base+'/api/'+path,{method,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});assert.ok(r.ok,await r.clone().text());return r.json()};
 const a=await api('areas','POST',{name:'Software'});
 const b=await api('areas','POST',{name:'Infrastructure'});
 const root=await api('projects','POST',{name:'Ground Zero',area_id:a.id});
 const sub=await api('projects','POST',{name:'Command Center',parent_id:root.id});
 const childTask=await api('tasks','POST',{title:'Regression checks',project_id:sub.id});
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1440,height:900}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(base);await page.locator('#projectNav .tree-row').first().waitFor();
 const projectRow=id=>page.locator('#projectNav [data-tree-kind="project"][data-tree-id="'+id+'"]').last();
 const areaRow=id=>page.locator('#projectNav [data-tree-kind="area"][data-tree-id="'+id+'"]');
 const menu=page.locator('#treeMenu');
 // Expand and navigate through actual sidebar.
 await projectRow(root.id).locator('[data-action="tree-toggle"]').click();
 await projectRow(sub.id).locator('[data-action="project"]').click();
 assert.match(await page.locator('#crumb').innerText(),/Software.*Ground Zero.*Command Center/s);
 // Rename through right-click menu.
 await projectRow(sub.id).locator('.tree-name').click({button:'right'});
 await menu.getByRole('menuitem',{name:'Rename'}).click();
 await page.locator('#name').fill('Command Center v0.4');
 await page.locator('#editor button[type=submit]').click();
 await page.getByRole('heading',{name:'Command Center v0.4',exact:true}).waitFor();
 // Pin; ensure expansion and pin survive reload.
 await projectRow(sub.id).locator('.tree-more').click();
 await menu.getByRole('menuitem',{name:'Pin project',exact:true}).click();
 await page.reload();
 await page.locator('#projectNav .tree-section-label').waitFor();
 assert.equal(await page.locator('#projectNav [data-tree-id="'+sub.id+'"]').count(),2);
 // Drag root into different area; descendants and task stay attached.
 await projectRow(root.id).locator('.tree-name').dragTo(areaRow(b.id).locator('.tree-name'));
 await page.waitForFunction(id=>state.projects.some(p=>p.id===id&&p.area_id!==null&&state.areas.find(a=>a.id===p.area_id)?.name==='Infrastructure'),root.id);
 assert.equal((await api('projects/'+root.id)).area_id,b.id);
 assert.equal((await api('tasks/'+childTask.id)).project_id,sub.id);
 // Move through accessible menu, instead of drag.
 await projectRow(sub.id).locator('.tree-more').click();
 await menu.getByRole('menuitem',{name:'Move project'}).click();
 await page.locator('#location').selectOption('area:'+a.id);
 await page.locator('#editor button[type=submit]').click();
 await page.waitForFunction(id=>state.projects.some(p=>p.id===id&&p.parent_id===null&&state.areas.find(a=>a.id===p.area_id)?.name==='Software'),sub.id);
 // Create child via context menu.
 await projectRow(root.id).locator('.tree-more').click();
 await menu.getByRole('menuitem',{name:'New subproject'}).click();
 await page.locator('#name').fill('Migration checks');
 await page.locator('#editor button[type=submit]').click();
 await page.getByRole('heading',{name:'Migration checks',exact:true}).waitFor();
 const leaf=(await api('projects')).find(p=>p.name==='Migration checks');
 assert.equal(leaf.parent_id,root.id);
 // Archive with live children is refused, then archive leaf and restore via archive view.
 await projectRow(root.id).locator('.tree-more').click();
 await menu.getByRole('menuitem',{name:'Archive project'}).click();
 await page.locator('#toast').filter({hasText:'active subprojects'}).waitFor();
 await projectRow(leaf.id).locator('.tree-more').click();
 await menu.getByRole('menuitem',{name:'Archive project'}).click();
 await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
 await page.locator('#mainNav [data-page="archive"]').click();
 await page.locator('#content .list-row').filter({hasText:'Migration checks'}).getByRole('button',{name:'Restore'}).click();
 await page.waitForFunction(id=>state.projects.some(p=>p.id===id&&!p.archived),leaf.id);
 // Add area via sidebar and navigate via breadcrumb.
 await page.locator('#newArea').click();
 await page.locator('#name').fill('Personal');
 await page.locator('#editor button[type=submit]').click();
 await page.getByRole('heading',{name:'Personal',exact:true}).waitFor();
 await page.locator('#crumb').getByRole('button',{name:'Workspace'}).click();
 await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
 assert.deepEqual(errors,[]);
 if(process.env.SCREENSHOT_PATH)await page.screenshot({path:process.env.SCREENSHOT_PATH,fullPage:true});
 console.log('Hierarchy UI: create, rename, pin/reload, drag, move, archive guard, restore, breadcrumbs passed');
}finally{await browser?.close();server.kill();}
