import { useMemo } from 'react';
import { Button, Empty, Progress, Tag } from 'antd';
import { ApartmentOutlined, PlusOutlined } from '@ant-design/icons';
import { useApp } from '../../app-context';
import { listSubprojects } from '../../db/repo';
import type { ProjectView } from '../../types';
import { DEAL_STATUS } from '../../utils';

export default function SubprojectsTab({ project }: { project: ProjectView }) {
  const { rev, navigate, openNewProject } = useApp();
  const subs = useMemo(() => listSubprojects(project.id), [project.id, rev]);

  return (
    <div className="tab-scroll">
      {!project.parent_id ? (
        <div className="subproj-note">
          <ApartmentOutlined /> 环评、洪评等专项可作为本项目的子项目（只有一层），各有自己的阶段、负责人、进度；
          主项目画布上标记为「共享 / 公共」的主题资料会自动显示在子项目画布中。
        </div>
      ) : (
        <div className="subproj-note">
          当前项目是「{project.parent_name}」的子项目，子项目只有一层，不能再创建下级子项目。
        </div>
      )}

      {!project.parent_id && (
        <div className="subproj-actions">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openNewProject(project.id)}>
            新建子项目
          </Button>
        </div>
      )}

      {subs.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有子项目" />
      ) : (
        <div className="subproj-list">
          {subs.map((s) => (
            <div key={s.id} className="subproj-card" onClick={() => navigate(`/projects/${s.id}`)}>
              <span className="recent-dot" style={{ background: s.color ?? s.stage_color ?? '#94a3b8' }} />
              <div className="subproj-main">
                <div className="subproj-name">
                  {s.name}
                  {s.stage_name && <Tag className="ml6">{s.stage_name}</Tag>}
                  <Tag color={DEAL_STATUS[s.deal_status].color}>{DEAL_STATUS[s.deal_status].label}</Tag>
                </div>
                <div className="subproj-meta">
                  {s.code ?? '未编号'} · 负责人 {s.owner_name ?? '未指定'} · 待办 {s.open_todos ?? 0} 条未完成
                </div>
              </div>
              <Progress percent={s.progress} size="small" style={{ width: 140 }} strokeColor={s.color ?? '#2563eb'} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
