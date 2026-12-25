const host = 'com.roistat.qa_runner';
const launcher = chrome.runtime.getURL('open.html');
let channel, waiting;
function openPanel(env = 'beta', tests = '') {
  if (!['beta','production'].includes(env) || typeof tests !== 'string' ||
      (tests && !/^[a-f0-9]{16}(,[a-f0-9]{16}){0,499}$/.test(tests))) return;
  chrome.tabs.create({url:launcher + '#' + new URLSearchParams({env,tests})});
}
chrome.action.onClicked.addListener(() => openPanel());

function finished({count,passed,ok}) {
  chrome.action.setBadgeBackgroundColor({color:ok?'#08705d':'#b42318'});
  chrome.action.setBadgeText({text:ok?'OK':'!'});
  chrome.notifications.create({
    type:'basic',iconUrl:'qa128.png',title:ok?'Прогон завершён':'Есть ошибки прогона',
    message:'Успешно ' + passed + ' из ' + count + '. Откройте пульт для просмотра результатов.'
  }).catch(()=>{});
}
function connect() {
  if (waiting) return waiting;
  if (!channel) {
    const port = chrome.runtime.connectNative(host);
    channel = port;
    port.onMessage.addListener(msg => {
      if (msg.type === 'running') chrome.action.setBadgeText({text:'…'});
      if (msg.type === 'finished') finished(msg);
      if (msg.type === 'ready' || msg.type === 'error') {
        waiting?.resolve(msg);
        waiting = null;
      }
    });
    port.onDisconnect.addListener(() => {
      const error = chrome.runtime.lastError;
      if (port !== channel) return;
      channel = null;
      waiting?.resolve({type:'error',message:error?.message || 'Нет связи с компонентом Windows.'});
      waiting = null;
    });
  }
  let resolve;
  const promise = new Promise(done=>{resolve=done});
  waiting = {promise,resolve};
  channel.postMessage({type:'open'});
  return waiting;
}
chrome.runtime.onMessage.addListener((msg,sender,respond) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg.type === 'panel' && sender.frameId === 0 &&
      sender.url?.split(/[?#]/)[0] === 'https://lidia932.github.io/qa-workbench-pages/autotests.html') {
    openPanel(msg.env,msg.tests);
    return;
  }
  if (msg.type !== 'connect' || sender.url?.split('#')[0] !== launcher) return;
  chrome.action.setBadgeText({text:''});
  connect().promise.then(respond);
  return true;
});
