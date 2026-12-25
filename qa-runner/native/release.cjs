const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const files=['autotests.html','autotests.css','style.css','theme.css','theme.js',
  'server.cjs','environment.cjs','source.cjs','reporter.cjs','panel.js','scenarios.js','routing.js'];
const key=crypto.createPublicKey({type:'spki',format:'der',key:Buffer.from('MCowBQYDK2VwAyEAYC5caxEUi05tkfLJIvnnqUK0AUOoQ3YJw78jDN1Tc/0=','base64')});
function verify(input){
  const {payload,signature}=JSON.parse(input);
  if(!crypto.verify(null,Buffer.from(payload),key,Buffer.from(signature,'base64'))) throw Error('Неверная подпись пульта.');
  const release=JSON.parse(payload);
  if(release.schema!==1 || !Number.isSafeInteger(release.version) ||
     !files.every(name=>typeof release.files[name]==='string')) throw Error('Неподдерживаемая версия пульта.');
  return release;
}
async function resolveRelease(dir,download=fetch){
  const cache=path.join(dir,'current.json');
  let chosen=verify(fs.readFileSync(path.join(__dirname,'bundled.json'),'utf8'));
  if(fs.existsSync(cache)){
    const saved=verify(fs.readFileSync(cache,'utf8'));
    if(saved.version>chosen.version) chosen=saved;
  }
  let warning='';
  try {
    const response=await download('https://lidia932.github.io/qa-workbench-pages/downloads/qa-runner-v1.json?t='+Date.now(),
      {signal:AbortSignal.timeout(8000),redirect:'error',cache:'no-store'});
    if(!response.ok) throw Error();
    const text=await response.text();
    const newer=verify(text);
    if(newer.version>chosen.version){
      const temp=cache+'.'+crypto.randomUUID();
      fs.writeFileSync(temp,text,{flag:'wx'});
      fs.renameSync(temp,cache);
      chosen=newer;
    }
  } catch {
    warning='Обновление пульта не подтверждено. Используется сохранённая подписанная версия. Тесты сверяются со Stash.';
  }
  return {chosen,warning};
}
function extract(dir,release) {
  const dest=fs.mkdtempSync(path.join(dir,'panel-'));
  for(const name of files) fs.writeFileSync(path.join(dest,name),release.files[name],{flag:'wx'});
  return dest;
}
module.exports={files,verify,resolveRelease,extract};
