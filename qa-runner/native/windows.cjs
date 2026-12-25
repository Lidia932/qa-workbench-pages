'use strict';
const path = require('node:path');
const {fork} = require('node:child_process');

// This module travels with the panel in the signed release.
module.exports = function start({settings, version, warning, send, onClose}) {
  const server = fork(path.join(__dirname, 'server.cjs'), [settings.repo], {
    cwd: __dirname, silent: true, windowsHide: true, execArgv: [],
    env: {
      ...process.env,
      QA_WORKBENCH_PORT: '41732',
      QA_RUNNER_VERSION: String(version),
      QA_WINDOWS_COMPONENT: '1.1.0',
      QA_ANALYTICS_PROJECT: settings.analytics,
      QA_RUNNER_WARNING: warning
    }
  });
  server.stdout.resume();
  server.stderr.resume();

  function disconnect() {
    if (server.connected) server.disconnect();
  }
  function warn(message) {
    if (server.connected) server.send({type: 'warning', warning: message});
  }
  function stopIfIdle() {
    if (!server.connected) return Promise.resolve(true);
    return new Promise(resolve => {
      function settle(stopped) {
        server.off('message', checkBusy);
        server.off('close', closed);
        resolve(stopped);
      }
      function checkBusy(message) {
        if (message.type === 'busy') settle(false);
      }
      function closed() { settle(true); }
      server.on('message', checkBusy);
      server.once('close', closed);
      server.send({type: 'update'});
    });
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => server.kill(), 6000);
    server.on('error', () => disconnect());
    server.once('close', () => {
      clearTimeout(timer);
      onClose();
      reject(Error('Не удалось запустить пульт. Проверьте cloud-e2e и доступность порта 41732.'));
    });
    server.on('message', message => {
      if (message.type === 'ready') {
        clearTimeout(timer);
        resolve({version, stopIfIdle, warn, disconnect});
      }
      if (['running', 'finished', 'error'].includes(message.type)) send(message);
    });
  });
};
