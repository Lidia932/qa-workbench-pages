// Used in the browser and rechecked against the server's own catalog.
function routeTests(items, projects, custom = '') {
  if (!projects.regular || !items.length) return {};
  const kinds = new Set(items.map(item => {
    if (!item || item.tags.includes('unknown')) return 'unknown';
    if (item.tags.includes('default')) return 'isolated';
    if (item.tags.includes('fixture')) return 'fixture';
    if (['history','routing','dashboard','email'].includes(item.group)) return 'configured';
    return 'regular';
  }));
  if (kinds.size > 1) return {error:'Разделите выбор по проектам и условиям запуска.'};
  const [kind] = kinds;
  if (kind === 'unknown' && (!/^[1-9]\d{0,9}$/.test(custom) || custom===projects.regular))
    return {error:'Для нового сценария укажите отдельный проект после проверки условий запуска.', manual:true};
  if (kind === 'configured') return {project:projects.projectId, email:projects.emailtrackingProjectId};
  if (kind === 'fixture') return projects.analyticsFiltersProjectId
    ? {project:projects.analyticsFiltersProjectId} : {error:'Укажите analyticsFiltersProjectId в config.js.'};
  const isolated = kind === 'isolated';
  const fixed = items.some(item => item?.key === 'cc9db016df0a6557');
  const project = fixed ? projects.regular : custom || (isolated ? '' : projects.regular);
  if (!/^[1-9]\d{0,9}$/.test(project) || (isolated && project === projects.regular))
    return {manual:true,error:'Укажите отдельный тестовый проект для изменения основного отчёта.'};
  return {project,override:project,manual:!fixed};
}
if (typeof module !== 'undefined') module.exports = routeTests;
