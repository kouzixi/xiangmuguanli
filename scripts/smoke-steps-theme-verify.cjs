// 冒烟：再次启动应保持深色模式；验证后切回浅色
module.exports = [
  {
    label: 'theme-persisted',
    wait: 400,
    code: `JSON.stringify({
  theme: document.documentElement.dataset.theme,
  bodyBg: getComputedStyle(document.body).backgroundColor,
  activeSeg: (document.querySelector('.app-theme-row .ant-segmented-item-selected') || {}).innerText,
  errors: window.__errors
})`,
  },
  {
    label: 'theme-reset-light',
    wait: 500,
    code: `(function(){
  const items = document.querySelectorAll('.app-theme-row .ant-segmented-item');
  items[0].click();
  return 'clicked light';
})()`,
  },
  {
    label: 'theme-reset-state',
    wait: 400,
    code: `JSON.stringify({ theme: document.documentElement.dataset.theme, saved: (window.__pk.repo.listLocalState().find(x => x.key === 'ui_theme') || {}).value, errors: window.__errors })`,
  },
];
