'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const readline=require('node:readline/promises');
const {verifyWindows,replaceFile}=require('./native/release.cjs');
const name='com.roistat.qa_runner';
const key='HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\'+name;
const dest=path.join(process.env.LOCALAPPDATA,'RoistatQARunner');
const chrome=path.join(dest,'chrome');
const host=path.join(dest,'native');
const manifest=path.join(host,'manifest.json');
const reg=(...args)=>execFileSync(path.join(process.env.SystemRoot,'System32','reg.exe'),args,{stdio:'ignore',windowsHide:true});
function installWindows() {
  const source = path.join(__dirname, 'native');
  const bundle = fs.readFileSync(path.join(source, 'bundled.json'), 'utf8');
  const release = verifyWindows(bundle);
  const destination = path.join(host, 'bundled.json');
  if (fs.existsSync(destination)) {
    let installed;
    try { installed = verifyWindows(fs.readFileSync(destination, 'utf8')); }
    catch { /* The original 1.0.0 bundle contains only the panel. */ }
    if (installed?.version > release.version) throw Error('Уже установлен более новый выпуск. Скачайте свежий ZIP.');
  }
  // The previous launcher can read the new bundle. Switch launchers last.
  replaceFile(destination, bundle);
  for (const file of ['release.cjs', 'host.cjs']) {
    replaceFile(path.join(host, file), fs.readFileSync(path.join(source, file)));
  }
}
async function install(){
  if(process.platform!=='win32' || Number(process.versions.node.split('.')[0])<22) throw Error('Нужны Windows и Node.js 22 или новее.');
  if(process.argv[2]==='--remove'){
    reg('delete',key,'/ve','/f');
    console.log('Регистрация отключена. Удалите расширение в chrome://extensions и затем папку '+dest);
    return;
  }
  execFileSync('git',['--version'],{windowsHide:true});
  if (process.argv[2] === '--update-windows') {
    if (!['settings.json', 'manifest.json', 'launch.cmd', 'host.cjs'].every(file => fs.existsSync(path.join(host, file)))) {
      throw Error('Установленный QA Runner не найден. Откройте install.cmd.');
    }
    installWindows();
    console.log('Автообновление Windows включено. После завершения прогонов перезапустите Chrome один раз.');
    return;
  }
  const ready=folder=>['playwright.config.js','config.js','node_modules/@playwright/test/cli.js'].every(f=>fs.existsSync(path.join(folder,f)));
  const input=readline.createInterface({input:process.stdin,output:process.stdout});
  let repo,analytics;
  try {
    const guess=path.join(process.env.USERPROFILE,'Documents','New project','cloud-e2e-git');
    const fallback=ready(guess)?guess:'';
    const answer=process.argv[2] || (await input.question('Папка cloud-e2e'+(fallback?' [Enter — '+fallback+']':'')+': ')).trim().replace(/^"|"$/g,'') || fallback;
    if(!answer || !ready(answer)) throw Error('Не найдены config.js, playwright.config.js или Playwright. Проверьте путь к рабочей копии.');
    repo=fs.realpathSync(answer);
    analytics=process.argv[3] || (await input.question('ID проекта для обычных проверок аналитики: ')).trim();
    if(!/^[1-9]\d{0,9}$/.test(analytics)) throw Error('Укажите числовой ID проекта.');
  }finally{input.close()}
  fs.mkdirSync(chrome,{recursive:true});
  fs.mkdirSync(host,{recursive:true});
  installWindows();
  for(const name of ['manifest.json','worker.js','open.html','open.js','workbench.js','qa16.png','qa32.png','qa48.png','qa128.png'])
    fs.copyFileSync(path.join(__dirname,'chrome',name),path.join(chrome,name));
  fs.writeFileSync(path.join(host,'settings.json'),JSON.stringify({repo,analytics}));
  const cmd=path.join(host,'launch.cmd');
  fs.writeFileSync(cmd,'@echo off\r\n@node "%~dp0host.cjs"\r\n','ascii');
  fs.writeFileSync(manifest,JSON.stringify({name,description:'Roistat QA Runner',path:cmd,type:'stdio',
    allowed_origins:['chrome-extension://opdenhbaocoibhomkdidjanfgggbbbdm/']},null,2));
  reg('add',key,'/ve','/t','REG_SZ','/d',manifest,'/f');
  console.log('Готово. В chrome://extensions включите режим разработчика и загрузите распакованное расширение из папки\n'+chrome);
}
install().catch(err=>{console.error(err.message);process.exitCode=1});
