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
// Older panel-only hosts verify the same envelope and ignore the extra file.
function verifyWindows(input) {
  const release = verify(input);
  if (typeof release.files['windows.cjs'] !== 'string' || !release.files['windows.cjs'].trim()) {
    throw Error('В выпуске отсутствует компонент Windows.');
  }
  return release;
}

function readCache(file) {
  try { return verifyWindows(fs.readFileSync(file, 'utf8')); }
  catch { return null; }
}

function replaceFile(file, content) {
  const temp = file + '.' + crypto.randomUUID();
  try {
    fs.writeFileSync(temp, content, {flag: 'wx'});
    fs.renameSync(temp, file);
  } finally { fs.rmSync(temp, {force: true}); }
}

async function resolveRelease(dir,download=fetch){
  const cache = path.join(dir, 'windows.json');
  const bundled = verifyWindows(fs.readFileSync(path.join(__dirname, 'bundled.json'), 'utf8'));
  const saved = readCache(cache);
  const installed = saved?.version > bundled.version ? saved : bundled;
  let warning='';
  try {
    const response=await download('https://lidia932.github.io/qa-workbench-pages/downloads/qa-runner-v1.json?t='+Date.now(),
      {signal:AbortSignal.timeout(8000),redirect:'error',cache:'no-store'});
    if(!response.ok) throw Error();
    const text=await response.text();
    const newer = verifyWindows(text);
    if (newer.version > installed.version) {
      // Remember the candidate only after its local server reports ready.
      function commit() {
        if ((readCache(cache)?.version ?? 0) < newer.version) replaceFile(cache, text);
      }
      return {chosen: newer, fallback: installed, commit, warning};
    }
  } catch {
    warning='Не удалось проверить обновление Windows и пульта. Используется сохранённая подписанная версия.';
  }
  return {chosen: installed, fallback: installed === saved ? bundled : null, warning};
}
function extract(dir,release) {
  const dest=fs.mkdtempSync(path.join(dir,'panel-'));
  try {
    for (const name of [...files, 'windows.cjs']) fs.writeFileSync(path.join(dest,name),release.files[name],{flag:'wx'});
    return dest;
  } catch (error) {
    fs.rmSync(dest, {recursive:true, force:true});
    throw error;
  }
}
module.exports={files,verify,verifyWindows,resolveRelease,extract,replaceFile};
