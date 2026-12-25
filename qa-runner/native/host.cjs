'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {fork}=require('node:child_process');
const {resolveRelease,extract}=require('./release.cjs');
const settings=require('./settings.json');
const {repo}=settings;
const dir=path.join(__dirname,'cache');
let child,version,pending,buffer=Buffer.alloc(0);

function send(data) {
  const text=Buffer.from(JSON.stringify(data));
  const size=Buffer.alloc(4);
  size.writeUInt32LE(text.length);
  process.stdout.write(Buffer.concat([size,text]));
}
function notify(message){ send({type:'error',message}); }
function launch(release,warning){
  const folder=extract(dir,release);
  const server=fork(path.join(folder,'server.cjs'),[repo],{
    cwd:folder,silent:true,windowsHide:true,execArgv:[],
    env:{...process.env,QA_WORKBENCH_PORT:'41732',QA_RUNNER_VERSION:String(release.version),
      QA_ANALYTICS_PROJECT:settings.analytics,QA_RUNNER_WARNING:warning}
  });
  child=server;
  version=release.version;
  server.stdout.resume();
  server.stderr.resume();
  let ready=false;
  server.on('message',msg=>{
    if(msg.type==='ready'){ready=true; send({type:'ready'});}
    if(['running','finished','error'].includes(msg.type))send(msg);
  });
  server.on('error',()=>notify('Не удалось запустить Node.js.'));
  server.once('close',()=>{
    if(child===server){child=null;version=null;}
    fs.rmSync(folder,{recursive:true,force:true,maxRetries:3});
    if(!ready)notify('Проверьте папку cloud-e2e и зависимости. Возможно, порт 41732 уже занят пультом в другом профиле Chrome.');
  });
}
async function open(){
  fs.mkdirSync(dir,{recursive:true});
  const {chosen,warning}=await resolveRelease(dir);
  if(child && version!==chosen.version) {
    const idle=await new Promise(resolve=>{
      const proc=child;
      const onClose=()=>resolve(true);
      const onMessage=msg=>{if(msg.type==='busy'){proc.off('message',onMessage);proc.off('close',onClose);resolve(false);}};
      proc.on('message',onMessage);
      proc.once('close',onClose);
      proc.send({type:'update'});
    });
    if(!idle){send({type:'ready'});return;}
  }
  if(!child)launch(chosen,warning);
  else { child.send({type:'warning',warning}); send({type:'ready'}); }
}
// The native channel accepts one fixed operation. No commands, URLs or file paths from Chrome.
process.stdin.on('data',chunk=>{
  buffer=Buffer.concat([buffer,chunk]);
  while(buffer.length>=4){
    const len=buffer.readUInt32LE(0);
    if(len>1024) process.exit(1);
    if(buffer.length<4+len) return;
    const message=JSON.parse(buffer.toString('utf8',4,len+4));
    buffer=buffer.subarray(len+4);
    if(message.type==='open' && !pending){
      pending=open().catch(()=>notify('Не удалось проверить подписанную версию. Повторите установку из доверенного архива.')).finally(()=>{pending=null;});
    }
  }
});
process.stdin.on('end',()=>{if(child?.connected)child.disconnect();else process.exit(0)});
