// 冒烟：UI 交互（打开项目弹窗、画布里通过弹窗新建主题）
module.exports = [
  { label: 'ui-home', wait: 900, code: `location.hash = '#/'; 'nav'` },
  {
    label: 'ui-click-new-project',
    wait: 700,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === '新建项目');
  if (!btn) return 'no-btn';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'ui-project-modal',
    wait: 400,
    code: `JSON.stringify({
  hasName: document.body.innerText.includes('项目名称'),
  hasParent: document.body.innerText.includes('所属主项目'),
  hasColor: document.body.innerText.includes('项目颜色'),
  hasStage: document.body.innerText.includes('当前阶段'),
  errors: window.__errors
})`,
  },
  {
    label: 'ui-close-project-modal',
    wait: 500,
    code: `(function(){
  const modal = Array.from(document.querySelectorAll('.ant-modal')).find(m => m.offsetParent !== null);
  const btn = modal ? Array.from(modal.querySelectorAll('button')).find(b => b.innerText.replace(/\\s+/g, '') === '取消') : null;
  if (btn) btn.click();
  return btn ? 'closed' : 'no-cancel';
})()`,
  },
  {
    label: 'ui-goto-canvas',
    wait: 2200,
    code: `location.hash = '#/projects/' + window.__pk.repo.listProjects()[0].id + '?tab=canvas'; 'nav'`,
  },
  {
    label: 'ui-open-new-topic',
    wait: 700,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('.cv-toolbar button')).find(b => b.innerText.trim() === '新建主题');
  if (!btn) return 'no-btn';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'ui-type-topic-name',
    wait: 800,
    code: `(function(){
  const modal = Array.from(document.querySelectorAll('.ant-modal')).find(m => m.offsetParent !== null);
  const input = modal ? modal.querySelector('input') : null;
  if (!input) return 'no-input';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, 'UI新增主题X');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return 'typed';
})()`,
  },
  {
    label: 'ui-confirm-topic',
    wait: 1200,
    code: `(function(){
  const modal = Array.from(document.querySelectorAll('.ant-modal')).find(m => m.offsetParent !== null);
  const btn = modal ? Array.from(modal.querySelectorAll('button')).find(b => b.innerText.replace(/\\s+/g, '') === '确定') : null;
  if (!btn) return 'no-ok';
  btn.click();
  return 'confirmed';
})()`,
  },
  {
    label: 'ui-topic-state',
    wait: 400,
    code: `JSON.stringify({
  hasNewTopic: document.body.innerText.includes('UI新增主题X'),
  nodes: document.querySelectorAll('.cv-node').length,
  outlineHas: document.querySelector('.cv-outline').innerText.includes('UI新增主题X'),
  errors: window.__errors,
  outbox: window.__pk.repo.outboxTotal()
})`,
  },
];
