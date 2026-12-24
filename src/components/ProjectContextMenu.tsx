import { useCallback, useMemo } from 'react';
import { App, Button } from 'antd';
import {
  ApartmentOutlined,
  BgColorsOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  PushpinFilled,
  PushpinOutlined,
  SendOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import { deleteProject, listStages, setProjectPinned, updateProject } from '../db/repo';
import { exportProjectPackage } from '../db/projectPackage';
import { restoreTrashItem } from '../db/trash';
import type { ProjectView } from '../types';
import { DEAL_STATUS, formatBytes } from '../utils';
import { MENU_COLORS, type CtxMenuItems } from './ContextMenu';

export interface ProjectMenuResult {
  items: CtxMenuItems;
  onClick: (key: string) => void;
}

function copyToClipboard(text: string, onOk: () => void, onFail: () => void) {
  try {
    void navigator.clipboard.writeText(text).then(onOk).catch(onFail);
  } catch {
    onFail();
  }
}

/**
 * 项目卡片的右键菜单构造器（项目页与工作台最近项目共用）。
 * 用法：
 *   const menuFor = useProjectMenu();
 *   const menu = menuFor(p);
 *   <div onContextMenu={(e) => { e.preventDefault(); show(e, menu.items, menu.onClick); }}>
 */
export function useProjectMenu() {
  const { rev, bump, navigate, openNewProject, openEditProject } = useApp();
  const { message, modal, notification } = App.useApp();
  const stages = useMemo(() => listStages(), [rev]);

  return useCallback(
    (p: ProjectView): ProjectMenuResult => {
      const stageName = p.stage_name ?? '未设阶段';
      const colorMenuItems: CtxMenuItems = [
        ...MENU_COLORS.map((c) => ({
          key: `color:${c.value}`,
          label: (
            <span className="ctx-color-item">
              <i className="ctx-color-dot" style={{ background: c.value }} />
              <span>{c.label}</span>
              {p.color === c.value ? <span className="ctx-color-check">当前</span> : null}
            </span>
          ),
        })),
        { type: 'divider' as const },
        { key: 'color:clear', label: '清除颜色' },
      ];

      const stageMenuItems: CtxMenuItems = stages.length
        ? stages.map((s) => ({
            key: `stage:${s.id}`,
            label: (
              <span className="ctx-color-item">
                <i className="ctx-color-dot" style={{ background: s.color }} />
                <span>{s.name}</span>
                {p.stage_id === s.id ? <span className="ctx-color-check">当前</span> : null}
              </span>
            ),
          }))
        : [{ key: 'stage:__none__', label: '暂无阶段', disabled: true }];

      const dealMenuItems: CtxMenuItems = Object.entries(DEAL_STATUS).map(([k, v]) => ({
        key: `deal:${k}`,
        label: (
          <span className="ctx-color-item">
            <span>{v.label}</span>
            {p.deal_status === k ? <span className="ctx-color-check">当前</span> : null}
          </span>
        ),
      }));

      const items: CtxMenuItems = [
        { key: 'view', label: '查看详情', icon: <EyeOutlined /> },
        { key: 'canvas', label: '打开画布', icon: <ApartmentOutlined /> },
        { key: 'sub', label: '新建子项目', icon: <PlusOutlined /> },
        { key: 'edit', label: '编辑项目', icon: <EditOutlined /> },
        { type: 'divider' },
        {
          key: 'pin',
          label: p.pinned_at ? '取消置顶' : '置顶',
          icon: p.pinned_at ? <PushpinFilled style={{ color: '#f59e0b' }} /> : <PushpinOutlined />,
        },
        { key: 'color', label: '颜色', icon: <BgColorsOutlined />, children: colorMenuItems },
        { key: 'stage', label: '阶段', icon: <UnorderedListOutlined />, children: stageMenuItems },
        { key: 'deal', label: '项目状态', icon: <UnorderedListOutlined />, children: dealMenuItems },
        { type: 'divider' },
        { key: 'copyName', label: '复制名称', icon: <CopyOutlined /> },
        { key: 'copyInfo', label: '复制项目信息', icon: <CopyOutlined /> },
        { key: 'send', label: '发送给同事', icon: <SendOutlined /> },
        { key: 'exportPkg', label: '导出项目包…', icon: <DownloadOutlined /> },
        { type: 'divider' },
        { key: 'delete', label: '删除项目', danger: true, icon: <DeleteOutlined /> },
      ];

      const onClick = (key: string) => {
        if (key === 'view') {
          navigate(`/projects/${p.id}`);
          return;
        }
        if (key === 'canvas') {
          navigate(`/projects/${p.id}?tab=canvas`);
          return;
        }
        if (key === 'sub') {
          openNewProject(p.id);
          return;
        }
        if (key === 'edit') {
          openEditProject(p.id);
          return;
        }
        if (key === 'pin') {
          setProjectPinned(p.id, !p.pinned_at);
          bump();
          message.success(p.pinned_at ? '已取消置顶' : '已置顶');
          return;
        }
        if (key.startsWith('color:')) {
          const v = key.slice('color:'.length);
          updateProject(p.id, { color: v === 'clear' ? null : v });
          bump();
          return;
        }
        if (key.startsWith('stage:')) {
          const sid = key.slice('stage:'.length);
          if (sid === '__none__') return;
          updateProject(p.id, { stage_id: sid });
          bump();
          message.success('阶段已更新');
          return;
        }
        if (key.startsWith('deal:')) {
          const v = key.slice('deal:'.length) as keyof typeof DEAL_STATUS;
          updateProject(p.id, { deal_status: v });
          bump();
          message.success('项目状态已更新');
          return;
        }
        if (key === 'copyName') {
          copyToClipboard(
            p.name,
            () => message.success('已复制项目名称'),
            () => message.warning('复制失败，请检查剪贴板权限'),
          );
          return;
        }
        if (key === 'copyInfo') {
          const text = [
            `名称：${p.name}`,
            `项目单位：${p.owner_unit ?? ''}`,
            `编号：${p.code ?? ''}`,
            `客户：${p.client ?? ''}`,
            `阶段：${stageName}`,
            `状态：${DEAL_STATUS[p.deal_status]?.label ?? p.deal_status}`,
          ].join('\n');
          copyToClipboard(
            text,
            () => message.success('已复制项目信息'),
            () => message.warning('复制失败，请检查剪贴板权限'),
          );
          return;
        }
        if (key === 'send') {
          try {
            sessionStorage.setItem('nearby_prefill_note', `共享项目：${p.name}（${p.code ?? ''}）`);
          } catch {
            /* ignore */
          }
          navigate('/nearby');
          return;
        }
        if (key === 'exportPkg') {
          const hide = message.loading(`正在打包「${p.name}」…`, 0);
          void (async () => {
            try {
              const r = await exportProjectPackage(p.id);
              hide();
              if (!r.ok) {
                if (!r.canceled) message.error('导出项目包失败：' + (r.error || '未知错误'));
                return;
              }
              message.success(
                `项目包已导出：${r.path ?? ''}（${r.filesCount ?? 0} 个文件，${formatBytes(r.bytes ?? 0)}）`,
              );
              const warns: string[] = [];
              if (r.missingFiles && r.missingFiles.length) {
                warns.push(`${r.missingFiles.length} 个文件在本机找不到，未打包`);
              }
              if (r.skipped && r.skipped.length) {
                warns.push(`${r.skipped.length} 个文件过大（>200MB）已跳过`);
              }
              if (warns.length) {
                message.warning(warns.join('；') + (r.missingFiles && r.missingFiles.length ? `（如：${r.missingFiles.slice(0, 3).map((f) => f.name).join('、')}）` : ''));
              }
            } catch (e) {
              hide();
              message.error('导出项目包失败：' + (e instanceof Error ? e.message : String(e)));
            }
          })();
          return;
        }
        if (key === 'delete') {
          modal.confirm({
            title: '删除项目',
            content: `确定删除「${p.name}」吗？项目下的子项目也会一起删除。删除后可在回收站恢复。`,
            okText: '删除',
            okButtonProps: { danger: true },
            cancelText: '取消',
            onOk: () => {
              deleteProject(p.id);
              bump();
              notification.open({
                message: '项目已删除',
                description: '可在回收站恢复',
                duration: 6,
                btn: (
                  <Button
                    size="small"
                    onClick={() => {
                      const n = restoreTrashItem('projects', p.id);
                      bump();
                      notification.destroy();
                      if (n > 0) message.success('已恢复');
                      else message.warning('未找到可恢复的项目');
                    }}
                  >
                    撤销
                  </Button>
                ),
              });
            },
          });
          return;
        }
      };

      return { items, onClick };
    },
    [bump, navigate, openNewProject, openEditProject, message, modal, notification, stages],
  );
}
