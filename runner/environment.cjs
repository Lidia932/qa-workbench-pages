const fs = require('node:fs/promises');

const flag = 'beta_server';

// This module runs only in the isolated Playwright CLI and its workers.
// Use the project's own Playwright instance, including global setup and teardown.
function install(playwright, config, environment, target) {
  if (!['beta', 'production'].includes(environment)) throw Error('Не выбран стенд.');
  const url = new URL(config.use.baseURL);
  if (!['https:', 'http:'].includes(url.protocol) || url.origin !== target) {
    throw Error('Адрес стенда изменился. Обновите список перед запуском.');
  }
  const beta = environment === 'beta';
  const cookie = {
    name: flag, value: '1', domain: url.hostname, path: '/', secure: url.protocol === 'https:',
    httpOnly: false, sameSite: 'Lax', expires: -1,
  };
  function applies(c) {
    const domain = c.domain.replace(/^\./, '').toLowerCase();
    return c.name === flag && (domain === url.hostname || (c.domain.startsWith('.') && url.hostname.endsWith('.' + domain)));
  }
  function clean(state) {
    return { ...state, cookies: (state.cookies || []).filter(c => !applies(c)) };
  }

  // Set the cookie before the first navigation, including anonymous and parallel
  // contexts. Do not copy any login cookies back when a test clears its session.
  async function configure(context) {
    const clear = context.clearCookies.bind(context);
    const existing = (await context.cookies()).filter(applies);
    for (const c of existing) await clear({ name: flag, domain: c.domain, path: c.path });
    if (beta) {
      await context.addCookies([cookie]);
      context.clearCookies = async (...args) => {
        await clear(...args);
        await context.addCookies([cookie]);
      };
    }
    const active = (await context.cookies(url.origin)).filter(c => c.name === flag);
    if (beta ? active.length !== 1 || active[0].value !== '1' : active.length !== 0) {
      await context.close();
      throw Error('Не удалось установить выбранный стенд в контексте Playwright.');
    }
    return context;
  }
  for (const type of [playwright.chromium, playwright.firefox, playwright.webkit]) {
    const launch = type.launch.bind(type);
    type.launch = async (...args) => {
      const browser = await launch(...args);
      const create = browser.newContext.bind(browser);
      browser.newContext = async (...options) => configure(await create(...options));
      return browser;
    };
  }

  // Standalone API clients have their own cookie jar. A worker's request
  // fixture inherits the login state; global setup must start unauthenticated.
  const createRequest = playwright.request.newContext.bind(playwright.request);
  playwright.request.newContext = async (options = {}) => {
    const inWorker = process.env.TEST_WORKER_INDEX !== undefined;
    const input = options.storageState ?? (inWorker ? config.use.storageState : undefined);
    const state = clean(typeof input === 'string' ? JSON.parse(await fs.readFile(input, 'utf8')) : input || {});
    if (beta) state.cookies.push(cookie);
    const client = await createRequest({ ...options, storageState: state });
    if (!inWorker) {
      // The project's login helper writes this state into a shared auth file.
      const storageState = client.storageState.bind(client);
      client.storageState = async (...args) => clean(await storageState(...args));
    }
    return client;
  };

  // Email tracking uses Node fetch directly. Scope to the configured origin
  // and preserve all other headers/cookies, including for Request inputs.
  const fetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const address = input instanceof Request ? input.url : input;
    if (new URL(address).origin !== url.origin) return fetch(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const cookies = (headers.get('cookie') || '').split(';').map(c => c.trim())
      .filter(c => c && c.split('=', 1)[0].trim() !== flag);
    if (beta) cookies.push(flag + '=1');
    if (cookies.length) headers.set('cookie', cookies.join('; '));
    else headers.delete('cookie');
    return fetch(input, { ...init, headers });
  };
}

module.exports = { install };
