document.querySelector('button').onclick=()=>location.reload();
async function start(){
  const result=await Promise.race([
    chrome.runtime.sendMessage({type:'connect'}),
    new Promise((_,reject)=>setTimeout(()=>reject(Error('Компонент не ответил за 25 секунд.')),25000))
  ]);
  if(result?.type!=='ready') throw Error(result?.message || 'Компонент не ответил.');
  location.replace('http://127.0.0.1:41732/' + location.hash);
}
start().catch(e=>{
  document.querySelector('h1').textContent='Не удалось открыть пульт';
  document.querySelector('p').textContent=e.message;
  document.querySelector('progress').hidden=true;
  document.querySelector('div').hidden=false;
});
