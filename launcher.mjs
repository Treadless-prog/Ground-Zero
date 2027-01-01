import { fork } from 'node:child_process';
import { current, latest, recover, install, rollback, setState, ROOT } from './updater.mjs';
import { resolve } from 'node:path';
import { existsSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
// A single launcher supervises the local server. The database is not part of a release.
const lock=resolve(ROOT,'updates','launcher.lock');mkdirSync(resolve(ROOT,'updates'),{recursive:true});
try{if(existsSync(lock)){const old=Number(readFileSync(lock,'utf8'));let alive=true;try{process.kill(old,0)}catch(e){if(e.code==='ESRCH')alive=false}if(alive)throw Error('Ground Zero is already running. Close the old instance first.');rmSync(lock,{force:true})}writeFileSync(lock,String(process.pid),{flag:'wx'});recover()}catch(e){console.error(e.message);process.exit(1)}
let child,stopping=false,busy=false;
function cleanup(){try{if(readFileSync(lock,'utf8')===String(process.pid))rmSync(lock,{force:true})}catch{}}
process.on('exit',cleanup);
function stop(){stopping=true;if(child&&!child.killed)child.kill();else process.exit(0)}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
function start(){if(stopping)return process.exit(0);child=fork(resolve(ROOT,'server.mjs'),[],{cwd:ROOT,stdio:['inherit','inherit','inherit','ipc']});child.on('message',async msg=>{if(!msg||!['install','rollback'].includes(msg.action)||busy||stopping)return;busy=true;const old=child;try{await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{old.kill();reject(Error('Could not stop server'))},5000);old.once('exit',()=>{clearTimeout(timer);resolve()});old.send({action:'stop-for-update'})});child=null;if(msg.action==='install'){const rel=await latest();if(!rel||rel.version!==msg.version)throw Error('Release changed; check for updates again');await install(ROOT,rel)}else await rollback(ROOT)}catch(e){console.error('Update failed:',e.message);setState({message:'Update failed: '+e.message})}finally{busy=false;start()}});child.on('exit',(code)=>{if(!busy){child=null;process.exit(stopping?0:(code??1))}})}
console.log('Ground Zero '+current());start();
