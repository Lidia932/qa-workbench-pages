'use strict';
const $ = id => document.getElementById(id);
const local = document.documentElement.hasAttribute('data-local');
const names = { analytics: 'Аналитика', dashboard: 'КТ · Дашборд', history: 'КТ · История',
  routing: 'КТ · Сценарии', segments: 'Сегменты', email: 'Email-трекинг', projects: 'Проекты' };
const flags = { pbx:'Нужна АТС', cookie:'Очистка cookie', anonymous:'Новая сессия', manual:'По запросу',
  default:'Основной отчёт', share:'Общий доступ', fixture:'Спецпроект', change:'Настройки',
  build:'Пересчёт', creates:'Создание', unknown:'Новый', known:'Известное расхождение', locator:'Проверить локатор' };
const storageKey = 'roistat-qa.test-set.v1';
const envNames = { beta:'Бета', production:'Бой' };
const environment = () => $('environment').querySelector(':checked').value;
function setEnvironment(value) {
  const choice = [...document.querySelectorAll('input[name="env"]')].find(input=>input.value===value);
  if (choice) choice.checked=true;
}
const buttons = [...document.querySelectorAll('.pack')];
const info = new Map(scenarios.map(s => [s.key,s]));
let saved = [];
try {
  const values = JSON.parse(localStorage.getItem(storageKey));
  if (Array.isArray(values)) saved = values.filter(key => typeof key === 'string');
} catch { /* Storage is optional. */ }
let inventory = [], visible = [], projects = {}, pickedOnly = false;
let disconnected = false, loading = false, currentRun;
const labels = { queued: 'В очереди', running: 'Выполняется', passed: 'Успешно', failed: 'Неуспешно',
  skipped: 'Пропущен', flaky: 'Пройден с повтора', unfinished: 'Не завершён' };

const selected = new Set();
let active = false;
let starting = false;
let lastReport = '';
let refreshTimer;
let revision;
let panelVersion;
const routeFor = items => {
  const route=routeTests(items,projects);
  return route.manual ? routeTests(items,projects,$('projectId').value.trim()) : route;
};

function explainFailure(message) {
  const heading = message.trim().split(/\r?\n/, 1)[0].replace(/^(?:(?:Assertion)?Error|Ошибка):\s*/i, '');
  const expected = message.match(/^\s*Expected(?: (?:value|length|string|substring|pattern|array|object))?:\s*([^\r\n]+)/im)?.[1]?.trim();
  const received = message.match(/^\s*Received(?: (?:value|length|string|array|object))?:\s*([^\r\n]+)/im)?.[1]?.trim();
  if (/^Set E2E_ANALYTICS_FILTERS_PROJECT_ID\b/i.test(heading)) {
    const requiredId = expected?.match(/^"?(\d+)"?$/)?.[1] || heading.match(/PROJECT_ID=(\d+)/)?.[1];
    const actualId = received?.match(/^"?(\d+)"?$/)?.[1];
    const project = requiredId ? 'в проекте ' + requiredId : 'в отдельном проекте';
    const actual = actualId ? ' Для запуска выбран проект ' + actualId + '.' : received === '""' ? ' ID проекта для запуска пуст.' : '';
    const setting = requiredId ? 'analyticsFiltersProjectId: "' + requiredId + '"' : 'analyticsFiltersProjectId с ID подготовленного проекта';
    return 'Проверка фильтров не началась. Тестовые данные подготовлены ' + project + '.' + actual +
      ' В config.js рабочей копии cloud-e2e укажите ' + setting + ' и повторите запуск.';
  }
  if (/One aggregate per number/i.test(message)) {
    if (/^\d+$/.test(expected) && /^\d+$/.test(received)) {
      return 'В распределении звонков номера повторяются. На ' + expected + ' строк приходится ' + received + ' уникальных номеров. Ожидалась одна строка на номер.';
    }
    return 'В распределении звонков ожидалась одна строка на каждый номер. Количество строк и уникальных номеров различается.';
  }
  if (/recovery (?:is )?required|requires recovery/i.test(message)) return 'Для тестового ресурса осталось незавершённое восстановление после предыдущего прогона. Подробности указывают, какой ресурс требует проверки.';
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND/.test(message)) return 'Не удалось найти сервер по имени. Проверьте подключение к рабочей сети и адрес сервера.';
  if (/ECONNREFUSED|ERR_CONNECTION_REFUSED/.test(message)) return 'Сервер отклонил подключение. Тест не смог продолжить работу.';
  if (/executable doesn't exist/i.test(message)) return 'Playwright не нашёл установленный браузер для этой версии тестов.';
  if (/strict mode violation/i.test(message)) return 'Вместо одного элемента на странице найдено несколько. Тест не смог однозначно выбрать элемент.';
  if (expected && received) {
    const context = heading && !/^(?:expect\s*\(|Expected\b|Received\b)/i.test(heading)
      ? 'Условие теста: «' + heading + '». ' : '';
    return context + 'Ожидалось: ' + expected + '. Получено: ' + received + '.';
  }
  const duration = message.match(/(?:timeout(?: of)?|timed out(?: after)?)\s+(\d+)\s*ms/i)?.[1];
  if (/timeout|timed out/i.test(message)) return 'Истекло время ожидания' + (duration ? ' (' + Number(duration) / 1000 + ' с)' : '') + '. Проверяемое действие не завершилось вовремя.';
  if (/[а-яё]/i.test(heading)) return heading;
  if (/expect\(/.test(message)) return 'Фактический результат не соответствует условию проверки. Точное условие приведено в технических подробностях.';
  return 'Playwright сообщил об ошибке. Точное сообщение и место сбоя приведены в технических подробностях.';
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
async function api(route, options) {
  const response = await fetch('/api/' + route, options);
  const result = await response.json();
  if (!response.ok) throw Object.assign(Error(result), { status: response.status });
  return result;
}
function showError(message) {
  $('error').hidden = !message;
  $('error').textContent = message;
}

function noun(n) {
  return n%10===1 && n%100!==11 ? 'тест' : n%10>=2 && n%10<=4 && (n%100<12 || n%100>14) ? 'теста' : 'тестов';
}

function renderPacks() {
  [...packs,saved].forEach((keys,i) => {
    const button = buttons[i];
    button.disabled = !inventory.length || !keys.length;
    button.querySelector('b').textContent = keys.length || '—';
    if (i===3 && keys.length) button.querySelector('small').textContent = 'Загрузить из браузера';
    button.setAttribute('aria-pressed', !!keys.length && keys.length === selected.size && keys.every(k=>selected.has(k)));
    button.onclick = () => applyKeys(keys);
  });
}

function applyKeys(keys) {
  const available = new Set(inventory.map(s=>s.key));
  selected.clear();
  const missing = [];
  for (const key of new Set(keys)) {
    if (available.has(key)) selected.add(key);
    else missing.push(info.get(key)?.title || 'Сценарий из прежней версии');
  }
  showError(missing.length ? 'Не найдены в текущем каталоге — ' + missing.join(', ') + '. Проверьте оставшийся выбор.' : '');
  resetFilters(selected.size > 0);
}

function auditTags(items) {
  const tags = new Set(items.flatMap(t => t.tags));
  const warnings = [];
  if (tags.has('pbx')) warnings.push('Нужен рабочий имитатор АТС. При недоступности выберите тесты без АТС.');
  if (environment()==='beta' && (tags.has('cookie') || tags.has('anonymous'))) warnings.push('После очистки cookies пульт восстановит только флаг беты.');
  if (tags.has('fixture')) warnings.push('Для фильтров нужен отдельный проект с подготовленными данными и UTC+4.');
  if (tags.has('known')) warnings.push('Известное расхождение в числе визитов. Сверьте условия с контрольным примером в README. Статус падения сохраняется.');
  if (tags.has('locator')) warnings.push('Ранее локатор шапки находил несколько строк. Проверьте причину перед регистрацией дефекта.');
  if (tags.has('default')) warnings.push('Меняет основной отчёт. Используйте изолированный проект.');
  if (tags.has('share')) warnings.push('Временно меняет доступ к отчёту. Используйте тестовые данные.');
  if (tags.has('build')) warnings.push('Запускает пересчёт аналитики. Нужен доступ к ST.');
  if (tags.has('change')) warnings.push('Меняет настройки телефонии. Проверьте восстановление после запуска.');
  if (tags.has('creates')) warnings.push('Созданный сегмент нужно удалить после проверки.');
  if (items.some(t=>t.group==='email')) warnings.push('Отправляет тестовые письма и запускает импорт. Проверьте ящик и CRM.');
  if (items.some(t=>t.group==='analytics') && items.some(t=>['history','routing','dashboard','email'].includes(t.group)))
    warnings.push('Разделите выбор по проектам. Пульт использует общую конфигурацию.');
  if (tags.has('unknown')) warnings.push('Новые сценарии из Stash ещё не классифицированы. Проверьте условия вручную.');
  return warnings;
}

function updateSelection() {
  const items = inventory.filter(t=>selected.has(t.key));
  const n = selected.size;
  const checked = visible.filter(t=>selected.has(t.key)).length;
  $('whole').disabled = !visible.length;
  $('whole').checked = checked>0 && checked===visible.length;
  $('whole').indeterminate = checked>0 && checked<visible.length;
  $('clear').disabled = $('save').disabled = !n;
  const route=routeFor(items);
  $('customProject').hidden=!route.manual;
  $('projectId').disabled=active || starting || loading;
  if(projects.regular) {
    $('config').hidden=false;
    $('config').textContent=route.error || (route.project ? 'Проект запуска — '+route.project+
      (route.email && route.email!==route.project ? ' · Email — '+route.email : '') :
      'Проект выбирается по набору. Для обычных проверок — '+projects.regular+'.');
  }
  $('start').disabled = !n || !!route.error || (local && (!revision || starting || active || disconnected || loading));
  $('environment').disabled = active || starting || loading;
  const beta = environment() === 'beta';
  if (!local) {
    $('direct').hash = 'env=' + environment();
    $('start').dataset.tests=[...selected].join(',');
  }
  $('envHint').textContent = beta ? 'С кукой beta_server=1' : 'Боевой сервер без куки beta_server';
  $('start').textContent = !local ? 'Открыть в пульте ↗' : active ? 'Идёт прогон…' : starting ? 'Запускаем…' : 'Запустить ' + (beta ? 'на бете' : 'на бою');
  $('feedback').textContent = '';
  $('count').textContent = n + ' ' + noun(n) + ' из ' + inventory.length;
  $('jump').hidden = !n;
  $('jump').textContent = 'К запуску · ' + n + ' ↑';
  $('picked').textContent = 'Только выбранные' + (n ? ' · '+n : '');
  $('picked').setAttribute('aria-pressed',pickedOnly);
  const rows = [];
  for (const group of new Set(items.map(item=>item.group))) {
    const line=element('div','');
    line.className='row';
    line.append(element('span',names[group]||group), element('strong',items.filter(t=>t.group===group).length));
    rows.push(line);
  }
  $('selection').replaceChildren(...(n ? rows : [element('p','Выберите готовый набор или отметьте сценарии в списке.')]));
  $('warnings').replaceChildren(...auditTags(items).map(w=>element('p',w)));
  renderPacks();
}

function resetFilters(only=false) {
  $('section').value = $('filter').value = $('search').value = '';
  pickedOnly = only;
  drawSection();
}
function drawSection() {
  const search = $('search').value.toLowerCase().trim().split(/\s+/);
  const section = $('section').value;
  const option = $('filter').value;
  visible = inventory.filter(t=>{
    if (pickedOnly && !selected.has(t.key) || section && t.group!==section) return false;
    if (option==='regular' ? t.tags.some(x=>['pbx','manual','unknown'].includes(x)) : option && !t.tags.includes(option)) return false;
    const terms = [t.title,t.original,t.file,names[t.group],['history','dashboard','routing'].includes(t.group)?'коллтрекинг':''].join(' ').toLowerCase();
    return search.every(word=>terms.includes(word));
  });
  $('total').textContent=visible.length;
  $('reset').hidden = !(section || option || pickedOnly || search[0]);
  const rows = visible.map(t=>{
    const row=element('label','');
    row.className='check';
    const box=document.createElement('input');
    box.type='checkbox';
    box.checked=selected.has(t.key);
    box.onchange=()=>{
      if (box.checked) selected.add(t.key); else selected.delete(t.key);
      if (pickedOnly) {
        pickedOnly=selected.size>0;
        drawSection();
      } else updateSelection();
    };
    const text=element('span',t.title);
    if (t.file) { row.title=t.original+' • '+t.file; }
    const meta=element('small',names[t.group]||t.group);
    const code=t.original?.match(/\b(?:CLOUD-)?\d{6}\b/)?.[0];
    if (code) meta.append(' · '+code);
    text.prepend(meta);
    const chips=element('span','');
    chips.className='chips';
    for (const tag of t.tags) {
      const chip=element('span',flags[tag]);
      chip.dataset.tag=tag;
      chips.append(chip);
    }
    row.append(box,text,chips);
    return row;
  });
  $('checks').replaceChildren(...(rows.length ? rows : [element('p',inventory.length?'Нет подходящих тестов. Измените условия или сбросьте фильтры.':'Каталог пока недоступен.')]));
  updateSelection();
}

function populate(tests) {
  inventory=tests;
  const section=$('section');
  const previous=section.value;
  section.replaceChildren(new Option('Все разделы',''));
  for (const group of new Set(tests.map(t=>t.group))) {
    const total=tests.filter(t=>t.group===group).length;
    section.add(new Option((names[group]||group)+' ('+total+')',group));
  }
  if ([...section.options].some(o=>o.value===previous)) section.value=previous;
  drawSection();
}
$('section').onchange = $('filter').onchange = $('search').oninput = drawSection;
$('environment').onchange = updateSelection;
$('projectId').oninput = updateSelection;
$('picked').onclick=()=>{pickedOnly=!pickedOnly;drawSection()};
$('reset').onclick=()=>resetFilters();
$('whole').onchange=()=>{
  for(const test of visible) {
    if($('whole').checked) selected.add(test.key); else selected.delete(test.key);
  }
  if (!selected.size) pickedOnly=false;
  drawSection();
};
$('clear').onclick=()=>{ selected.clear();pickedOnly=false;showError('');drawSection() };
$('save').onclick=()=>{
  try {
    localStorage.setItem(storageKey,JSON.stringify([...selected]));
    saved=[...selected];renderPacks();
    $('feedback').textContent='Набор сохранён в этом браузере.';
  } catch { $('feedback').textContent='Браузер запретил сохранение набора.'; }
};
$('help').onclick=()=>$('guide').showModal();
$('close').onclick=()=>$('guide').close();
$('jump').onclick=()=>{
  $('cart').scrollIntoView({block:'start'});
  $('start').focus({preventScroll:true});
};
function failedKeys() {
  const ids=new Set(currentRun?.rows.filter(r=>['failed','unfinished'].includes(r.status)).map(r=>r.id));
  return inventory.filter(t=>ids.has(t.id)).map(t=>t.key);
}
$('retry').onclick=()=>{
  setEnvironment(currentRun.environment);
  applyKeys(failedKeys());
  $('library').scrollIntoView();
};
$('copy').onclick=async()=>{
  const text=[$('heading').textContent,$('summary').textContent,...currentRun.rows.map(row=>{
    const item=inventory.find(t=>t.id===row.id);
    return labels[row.status]+' — '+(item?.title || row.title);
  })].join('\n');
  try { await navigator.clipboard.writeText(text); $('copy').textContent='Скопировано'; }
  catch { $('copy').textContent='Копирование запрещено браузером'; }
};
function display(run) {
  active = run?.status === 'running';

  const serialized = JSON.stringify(run);
  if (serialized === lastReport) return;
  lastReport = serialized;
  currentRun = run;
  if(active) setEnvironment(run.environment);
  updateSelection();
  $('copy').textContent = 'Скопировать итог';
  $('retry').disabled = active || !failedKeys().length;
  $('report').hidden = !run;
  if (!run) return;
  const counts = Object.create(null);
  for (const row of run.rows) counts[row.status] = (counts[row.status] || 0) + 1;
  $('heading').textContent = active ? 'Идёт прогон' : run.status === 'failed' ? 'Прогон завершился с ошибкой' : 'Прогон завершён';
  $('summary').textContent = [
    envNames[run.environment] || 'Стенд неизвестен',
    run.project ? 'Проект '+run.project : '',
    'Старт ' + new Date(run.started).toLocaleTimeString('ru'),
    run.revision ? 'Stash master · ' + run.revision.slice(0, 8) : 'Локальный прогон',
    'Всего: ' + run.rows.length,
    ...Object.entries(labels).filter(([key]) => counts[key]).map(([key, label]) => label + ': ' + counts[key])
  ].join(' · ');
  $('progress').max = run.rows.length;
  $('progress').value = run.rows.length - (counts.queued || 0) - (counts.running || 0) - (counts.unfinished || 0);
  const expanded = new Set(Array.from($('results').querySelectorAll('details[open]'), box => box.dataset.id));
  // Playwright groups tests by worker fixtures, even with one worker.
  // Keep completed attempts first, then the current test and the waiting queue.
  const phase = row => row.status === 'running' ? 1 : ['queued', 'unfinished'].includes(row.status) ? 2 : 0;
  const ordered = [...run.rows].sort((a, b) => phase(a) - phase(b) || (a.order ?? 0) - (b.order ?? 0));
  const nodes = ordered.map(row => {
    const line = element('div', '');
    line.className = 'result-row';
    const badge = element('span', labels[row.status]);
    badge.className = 'badge';
    badge.dataset.status = row.status;
    const scenario=inventory.find(t=>t.id===row.id);
    line.append(badge, element('span', scenario?.title || row.title));
    if (row.status==='failed' && scenario?.tags.includes('known')) {
      line.append(element('p','Проверьте число визитов, заявок и разбивку по источникам по примеру в README. Известный случай нельзя определить по одному статусу.'));
    }
    if (Number.isFinite(row.duration)) line.append(element('time', (row.duration / 1000).toLocaleString('ru', { maximumFractionDigits: 2 }) + ' с'));
    if (row.error || row.status === 'failed') {
      const explanation = element('p', row.error ? explainFailure(row.error) : 'Итог сценария отличается от результата, заданного в тесте.');
      explanation.className = 'failure-summary';
      line.append(explanation);
    }
    if (row.error) {
      const details = element('details', '');
      details.dataset.id = row.id;
      details.open = expanded.has(row.id);
      details.append(element('summary', 'Технические подробности'), element('pre', row.error));
      line.append(details);
    }
    return line;
  });
  if (run.error) {
    const details = element('details', '');
    details.dataset.id = 'run-error';
    details.open = expanded.has(details.dataset.id);
    details.append(element('summary', 'Технические подробности прогона'), element('pre', run.error));
    nodes.unshift(element('p', explainFailure(run.error)), details);
  }
  $('results').replaceChildren(...nodes);
}

async function refresh() {
  clearTimeout(refreshTimer);
  try {
    const run=await api('run');
    if(disconnected){ disconnected=false; $('connection').hidden=true;updateSelection(); }
    display(run);
  } catch {
    disconnected=true;
    updateSelection();
    $('connection').textContent='Потеряна связь. Откройте пульт через иконку QA или запустите start.cmd.';
    $('connection').hidden=false;
  }
  refreshTimer=setTimeout(refresh,active ? 1000 : 5000);
}

async function loadCatalog(keys) {
  loading=true;
  $('reload').disabled=true;
  $('inventory').textContent='Читаем master из Stash…';
  showError('');
  updateSelection();
  try {
    const catalog=await api('catalog');
    if(!catalog.revision || catalog.tests.some(t=>!t.key)) throw Error('Обновите локальный пульт и запустите start.cmd.');
    revision=catalog.revision;
    panelVersion=catalog.version;
    $('updateNote').hidden=!catalog.warning;
    $('updateNote').textContent=catalog.warning||'';
    projects=catalog.projects || {};
    const tests=catalog.tests.map(t=>{
      const meta=info.get(t.key);
      return {...t,original:t.title,...(meta||{tags:['unknown']})};
    });
    if (new Set(tests.map(t=>t.key)).size!==tests.length) throw Error('Неоднозначные названия в каталоге. Проверьте версии тестов.');
    const keep=keys ?? (inventory.length ? [...selected] : incoming);
    populate(tests);
    if(keep.length) applyKeys(keep);
    const component = catalog.windowsComponent ? 'Windows ' + catalog.windowsComponent : '';
    $('inventory').textContent=['Локальный пульт',component,'master · '+revision.slice(0,8),catalog.target,tests.length+' '+noun(tests.length)].filter(Boolean).join('   /   ');
    $('config').hidden=false;
    $('config').textContent=['Проект в конфиге — '+(projects.projectId || 'не задан'),
      'Фильтры — '+(projects.analyticsFiltersProjectId || projects.projectId || 'не задан'),
      'Email — '+(projects.emailtrackingProjectId || projects.projectId || 'не задан')].join(' · ')+'. В отдельных тестах проект задан в коде.';
    $('retry').disabled=active || !failedKeys().length;
  } catch (e) {
    revision=null;
    $('inventory').textContent='Каталог недоступен';
    showError(e.message);
  } finally { loading=false; $('reload').disabled=false; updateSelection(); }
}

async function startRun() {
  if ($('start').disabled) return;
  const ids=inventory.filter(t=>selected.has(t.key)).map(t=>t.id);
  starting=true;
  showError('');
  updateSelection();
  try {
    const custom=$('customProject').hidden?'':$('projectId').value.trim();
    const run=await api('run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids,revision,environment:environment(),custom,panelVersion})});
    display(run);
    $('report').scrollIntoView({block:'start'});
    await refresh();
  } catch (e) {
    if(e.status===412) await loadCatalog();
    showError([e.message,$('error').textContent].filter(Boolean).join(' '));
    $('error').scrollIntoView({block:'center'});
  } finally {starting=false;updateSelection();}
}

const params=new URLSearchParams(location.hash.slice(1));
const fragment=params.get('tests');
const incoming=fragment?.split(',').filter(k=>/^[a-f0-9]{16}$/.test(k)) || [];
if(local) {
  setEnvironment(params.get('env'));
  $('hint').textContent='Стенд применяется только к этому прогону. Настройки браузера не изменятся.';
  $('home').href='https://lidia932.github.io/qa-workbench-pages/';
  for(const id of ['zip','classic']) $(id).href=new URL($(id).getAttribute('href'),$('home').href);
  $('direct').hidden=$('install').hidden=true;
  $('reload').hidden=false;
  $('reload').onclick=()=>loadCatalog();
  $('start').onclick=startRun;
  $('search').placeholder='Поиск по названию, файлу или ID';
  loadCatalog(incoming).finally(refresh);
} else {
  populate(scenarios);
  $('inventory').textContent='Выберите сценарии и передайте их в локальный пульт.';
  $('hint').textContent='Перед запуском проверьте проект и стенд в пульте. Для автоматического открытия установите расширение.';
  if(location.hash==='#install') $('guide').showModal();
  $('start').onclick=()=>{
    if(!selected.size) return;
    const link=new URL($('direct').href);
    link.hash='tests='+[...selected].join(',')+'&env='+environment();
    window.open(link.href,'_blank','noopener,noreferrer');
    $('feedback').textContent='Если пульт не открылся, запустите start.cmd и повторите переход.';
  };
}
