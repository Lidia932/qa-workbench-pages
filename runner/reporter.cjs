const path = require('node:path');
const { createHash } = require('node:crypto');
const { stripVTControlCharacters } = require('node:util');

function reason(error) {
  return stripVTControlCharacters(error?.message || error?.value || '').slice(0, 5000);
}

module.exports = class WorkbenchReporter {
  onBegin(config, suite) {
    const tests = suite.allTests().map(test => {
      const file = path.relative(config.rootDir, test.location.file).split(path.sep).join('/');
      const titles = [test.title];
      for (let parent = test.parent; parent; parent = parent.parent) {
        if (parent.type === 'describe' && parent.title) titles.unshift(parent.title);
      }
      const project = test.parent.project()?.name;
      const selector = [...(project ? ['[' + project + ']'] : []), file, ...titles].join(' › ');
      const title = titles.join(' · ');
      const key = createHash('sha256').update(file + '\n' + title).digest('hex').slice(0, 16);
      return { id: test.id, group: file.includes('/') ? file.split('/')[0] : 'Общие',
        title, key, file, selector };
    });
    const baseUrl = config.projects[0]?.use.baseURL;
    const configPath = path.join(path.dirname(config.rootDir), 'src/helpers/runtimeConfig.js');
    const settings = require(configPath).loadRuntimeConfig();
    const projects = {};
    for (const key of ['projectId', 'analyticsFiltersProjectId', 'emailtrackingProjectId']) {
      if (/^[1-9]\d*$/.test(String(settings[key]))) projects[key] = String(settings[key]);
    }
    process.send({ type: 'catalog', tests, projects, target: baseUrl ? new URL(baseUrl).origin : '' });
  }
  onTestBegin(test) { process.send({ type: 'running', id: test.id }); }
  onTestEnd(test, result) {
    const statuses = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' };
    process.send({ type: 'result', id: test.id, status: statuses[test.outcome()],
      duration: result.duration, error: reason(result.error) });
  }
  onError(error) { process.send({ type: 'error', message: reason(error) }); }
  onEnd(result) { process.send({ type: 'end', status: result.status }); }
};
