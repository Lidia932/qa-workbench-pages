'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {resolveRelease, extract} = require('./release.cjs');
const settings = require('./settings.json');
const dir = path.join(__dirname, 'cache');
let active, pending, ended = false;
let buffer = Buffer.alloc(0);

function send(data) {
  if (ended) return;
  const text = Buffer.from(JSON.stringify(data));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(text.length);
  process.stdout.write(Buffer.concat([size, text]));
}

async function launch(release, warning) {
  const folder = extract(dir, release);
  const entry = path.join(folder, 'windows.cjs');
  let instance;
  let closed = false;
  function onClose() {
    if (closed) return;
    closed = true;
    if (active === instance) active = null;
    delete require.cache[entry];
    try { fs.rmSync(folder, {recursive: true, force: true, maxRetries: 3}); }
    catch { /* Windows can keep a file locked after the process exits. */ }
  }
  try {
    const start = require(entry);
    instance = await start({settings, version: release.version, warning, send, onClose});
    return instance;
  } catch (error) {
    onClose();
    throw error;
  }
}

async function open() {
  fs.mkdirSync(dir, {recursive: true});
  const {chosen, fallback, commit, warning} = await resolveRelease(dir);
  if (ended) return;
  if (active && active.version >= chosen.version) {
    active.warn(warning);
  } else {
    if (active && !await active.stopIfIdle()) {
      send({type: 'ready'});
      return;
    }
    if (ended) return;
    try {
      active = await launch(chosen, warning);
    } catch (error) {
      if (!fallback || ended) throw error;
      active = await launch(fallback, 'Обновление не запустилось. Используется предыдущая версия Windows и пульта.');
    }
    if (commit && active.version === chosen.version) {
      try { commit(); }
      catch { active.warn('Обновление работает, но сохранить его на диске не удалось.'); }
    }
  }
  if (ended) active.disconnect();
  else send({type: 'ready'});
}

// Chrome may request an open, but never supplies a path, URL or command.
process.stdin.on('data', chunk => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length >= 4) {
    const length = buffer.readUInt32LE(0);
    if (length > 1024) process.exit(1);
    if (buffer.length < 4 + length) return;
    const message = JSON.parse(buffer.toString('utf8', 4, length + 4));
    buffer = buffer.subarray(length + 4);
    if (message.type === 'open' && !pending) {
      pending = open().catch(() => send({type: 'error', message:
        'Не удалось открыть пульт. Проверьте cloud-e2e, порт 41732 и установку компонента Windows.'}))
        .finally(() => { pending = null; });
    }
  }
});
process.stdin.on('end', () => {
  ended = true;
  active?.disconnect();
});
