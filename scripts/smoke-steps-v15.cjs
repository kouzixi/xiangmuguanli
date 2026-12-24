// 冒烟（v15 / 2.9.0）：首次启动向导（新库出现、选空白；老库不出现）+ 设置页清理示例按钮
module.exports = [
  {
    label: 'v15-wizard-shown-on-fresh-db',
    wait: 1500,
    code: `(function(){
      const modal = Array.from(document.querySelectorAll('.ant-modal-wrap')).find(m => getComputedStyle(m).display !== 'none' && (m.innerText || '').includes('欢迎使用'));
      const text = (modal && modal.innerText) || '';
      return JSON.stringify({
        hasModal: !!modal,
        title: text.includes('欢迎使用'),
        optBlank: text.includes('从空白项目开始'),
        optImport: text.includes('导入同事发来的项目包'),
        optSync: text.includes('连接团队服务器'),
        noProjectYet: window.__pk.repo.listProjects().length === 0,
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v15-click-blank',
    wait: 1500,
    code: `(function(){
      const modal = Array.from(document.querySelectorAll('.ant-modal-wrap')).find(m => getComputedStyle(m).display !== 'none' && (m.innerText || '').includes('欢迎使用'));
      if (!modal) return JSON.stringify({ clicked: false, reason: 'no modal' });
      const target = Array.from(modal.querySelectorAll('button')).find(el => (el.innerText || '').includes('从空白项目开始'));
      if (!target) return JSON.stringify({ clicked: false, text: (modal.innerText || '').slice(0, 300) });
      target.click();
      return JSON.stringify({ clicked: true });
    })()`,
  },
  {
    label: 'v15-after-blank',
    wait: 1200,
    code: `(function(){
      const r = window.__pk.repo;
      return JSON.stringify({
        modalGone: !Array.from(document.querySelectorAll('.ant-modal-wrap')).some(m => getComputedStyle(m).display !== 'none' && (m.innerText || '').includes('欢迎使用')),
        projects: r.listProjects().map(p => p.name),
        flag: r.getLocalState('welcome_done'), choice: r.getLocalState('welcome_choice'),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v15-settings-has-cleanup',
    wait: 1500,
    code: `(function(){ location.hash = '#/settings'; return 'nav'; })()`,
  },
  {
    label: 'v15-settings-text',
    wait: 1500,
    code: `(function(){
      const text = document.body.innerText;
      return JSON.stringify({ hasCleanup: text.includes('清理示例数据'), hasImportPkg: text.includes('导入项目包'), errors: window.__errors });
    })()`,
  },
  {
    label: 'v15-final',
    wait: 300,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
