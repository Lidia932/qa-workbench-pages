// Release maintainer only. Signing material is never included in the repository or ZIP.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {files,verify,verifyWindows}=require('./native/release.cjs');
const root=path.dirname(__dirname);
const key=fs.readFileSync(path.join(root,'.git','qa-runner-signing.pem'));
const content={};
for(const file of files) content[file]=fs.readFileSync(path.join(root,/\.(?:css|html)$|^theme\.js$/.test(file)?'':'runner',file),'utf8').replace(/\r\n/g,'\n');
const dest=path.join(root,'downloads','qa-runner-v1.json');
content['windows.cjs']=fs.readFileSync(path.join(__dirname,'native','windows.cjs'),'utf8').replace(/\r\n/g,'\n');
const previous=fs.existsSync(dest)?verify(fs.readFileSync(dest,'utf8')):null;
if(!previous || JSON.stringify(content)!==JSON.stringify(previous.files)){
  const payload=JSON.stringify({schema:1,version:Math.max(Date.now(),(previous?.version||0)+1),files:content});
  const signature=crypto.sign(null,Buffer.from(payload),key).toString('base64');
  const release=JSON.stringify({payload,signature});
  verifyWindows(release);
  fs.writeFileSync(dest,release);
}
console.log('Verified release',verify(fs.readFileSync(dest,'utf8')).version);
