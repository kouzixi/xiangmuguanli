// 冒烟：切换为深色模式（用于验证下次启动仍保持深色）
module.exports = [
  {
    label: 'theme-check-and-set-dark',
    wait: 600,
    code: `(function(){
  const before = document.documentElement.dataset.theme;
  const items = document.querySelectorAll('.app-theme-row .ant-segmented-item');
  if (items.length < 2) return 'no-segmented';
  items[1].click();
  return JSON.stringify({ before, clicked: items.length });
})()`,
  },
  {
    label: 'theme-after-dark',
    wait: 400,
    code: `JSON.stringify({ theme: document.documentElement.dataset.theme, saved: (window.__pk.repo.listLocalState().find(x => x.key === 'ui_theme') || {}).value, errors: window.__errors })`,
  },
];
