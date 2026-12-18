// 冒烟：子项目继承主项目共享主题
module.exports = [
  {
    label: 'make-subproject',
    wait: 500,
    code: `(function(){
  const r = window.__pk.repo;
  const parent = r.listProjects()[0].id;
  const sub = r.createProject({ name: '自动化子项目（继承测试）', parent_id: parent, stage_id: 'stage-02' });
  r.addMember(sub, r.listPeople()[0].id, '测试角色');
  window.__s = { parent, sub };
  const inh = r.listInheritedShared(sub);
  return JSON.stringify({ parent, sub, inheritedTopics: inh.topics.map(t => t.name), inheritedRefs: inh.refs.map(x => x.name) });
})()`,
  },
  {
    label: 'goto-sub-canvas',
    wait: 2200,
    code: `location.hash = '#/projects/' + window.__s.sub + '?tab=canvas'; 'navigated'`,
  },
  {
    label: 'sub-canvas-state',
    wait: 400,
    code: `JSON.stringify({
  nodes: document.querySelectorAll('.cv-node').length,
  hasSharedTopicText: document.body.innerText.includes('自动化测试主题'),
  hasSharedBadge: document.body.innerText.includes('公共'),
  hasInheritedSection: document.body.innerText.includes('继承自主项目的公共资料'),
  errors: window.__errors
})`,
  },
];
