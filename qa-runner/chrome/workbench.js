// Capture a real button click. No communication channel from page scripts to the host.
if (location.pathname === '/qa-workbench-pages/autotests.html') {
  document.addEventListener('DOMContentLoaded', () => {
    document.documentElement.dataset.qaRunner = 'installed';
    const install = document.getElementById('install');
    if (install) install.hidden = true;
    const hint = document.getElementById('hint');
    if (hint) hint.textContent = 'Расширение откроет пульт. Проверьте проект и подтвердите запуск.';
  });
  document.addEventListener('click', event => {
    const button = event.target.closest('#start, #direct');
    if (!event.isTrusted || !button || button.disabled) return;
    const tests = button.dataset.tests;
    if (button.id === 'start' && !tests) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const env = document.querySelector('input[name="env"]:checked')?.value;
    chrome.runtime.sendMessage({type:'panel', env, tests: button.id === 'start' ? tests : ''});
  }, true);
}
