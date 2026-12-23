import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  FolderSync,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Server,
  Star,
  Terminal,
  Upload,
} from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { Host } from '@/types';

type ViewSegment = 'all' | 'favorites' | 'recent' | 'groups' | 'tags';
type LayoutMode = 'table' | 'grid';

function parseQuickTarget(
  value: string
): { kind: 'ssh' | 'telnet'; target: string; port?: number } | null {
  const q = value.trim();
  if (!q) return null;
  if (/^telnet:\/\//i.test(q)) {
    const rest = q.replace(/^telnet:\/\//i, '').trim();
    if (!rest) return null;
    const m = rest.match(/^([^:\s]+)(?::(\d+))?$/);
    return m
      ? { kind: 'telnet', target: m[1], port: m[2] ? Number(m[2]) : 23 }
      : null;
  }
  if (/^telnet\s+/i.test(q)) {
    const rest = q.replace(/^telnet\s+/i, '').trim();
    const parts = rest.split(/[:\s]+/).filter(Boolean);
    if (parts.length === 0) return null;
    const p = parts[1] && /^\d+$/.test(parts[1]) ? Number(parts[1]) : 23;
    return { kind: 'telnet', target: parts[0], port: p };
  }
  if (q.toLowerCase().startsWith('ssh ')) {
    const rest = q.replace(/^ssh\s+/i, '').trim();
    return rest ? { kind: 'ssh', target: rest } : null;
  }
  if (/^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+(:\d+)?$/.test(q)) {
    return { kind: 'ssh', target: q };
  }
  return null;
}

const AUTH_LABELS: Record<Host['authType'], string> = {
  key: 'SSH 密钥',
  password: '密码认证',
  agent: 'SSH Agent',
};

export function HostsView() {
  const hosts = useVaultStore((s) => s.hosts);
  const groups = useVaultStore((s) => s.groups);
  const importSSHConfig = useVaultStore((s) => s.importSSHConfig);
  const deleteHost = useVaultStore((s) => s.deleteHost);
  const saveHost = useVaultStore((s) => s.saveHost);
  const toggleHostFavorite = useVaultStore((s) => s.toggleHostFavorite);

  const selectedGroupId = useUIStore((s) => s.selectedGroupId);
  const selectedTag = useUIStore((s) => s.selectedTag);
  const selectedHostId = useUIStore((s) => s.selectedHostId);
  const setSelectedGroupId = useUIStore((s) => s.setSelectedGroupId);
  const setSelectedTag = useUIStore((s) => s.setSelectedTag);
  const setSelectedHostId = useUIStore((s) => s.setSelectedHostId);
  const openInspector = useUIStore((s) => s.openInspector);
  const showContextMenu = useUIStore((s) => s.showContextMenu);
  const addToast = useUIStore((s) => s.addToast);

  const openSSHTab = useWorkspaceStore((s) => s.openSSHTab);
  const openQuickSSHTab = useWorkspaceStore((s) => s.openQuickSSHTab);
  const openTelnetTab = useWorkspaceStore((s) => s.openTelnetTab);
  const openSFTPTab = useWorkspaceStore((s) => s.openSFTPTab);

  const [query, setQuery] = useState('');
  const [segment, setSegment] = useState<ViewSegment>('all');
  const [layout, setLayout] = useState<LayoutMode>('table');
  const [importing, setImporting] = useState(false);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const hostMap = useMemo(() => new Map(hosts.map((h) => [h.id, h])), [hosts]);

  const filteredHosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = hosts.filter((h) => {
      if (selectedGroupId && h.groupId !== selectedGroupId) return false;
      if (selectedTag && !h.tags.includes(selectedTag)) return false;
      if (segment === 'favorites' && !h.favorite) return false;
      if (!q) return true;
      const cleanQ = q.replace(/^(ssh|telnet)\s+/i, '').replace(/^telnet:\/\//i, '');
      const hay = `${h.label} ${h.username}@${h.address} ${h.protocol ?? 'ssh'} ${h.tags.join(' ')} ${h.notes ?? ''}`.toLowerCase();
      return hay.includes(cleanQ);
    });
    if (segment === 'recent') {
      return [...list].sort((a, b) => {
        const ta = a.lastConnectedAt ? Date.parse(a.lastConnectedAt) : 0;
        const tb = b.lastConnectedAt ? Date.parse(b.lastConnectedAt) : 0;
        return tb - ta;
      });
    }
    return list;
  }, [hosts, selectedGroupId, selectedTag, segment, query]);

  const handleImportSSH = async () => {
    setImporting(true);
    try {
      const imported = await importSSHConfig();
      addToast({
        title: 'SSH 配置已导入',
        message:
          imported.length > 0
            ? `已从 ~/.ssh/config 导入 ${imported.length} 台主机`
            : '~/.ssh/config 中未发现新增主机',
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: '导入失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setImporting(false);
    }
  };

  const openHostContextMenu = (e: React.MouseEvent, host: Host) => {
    e.preventDefault();
    setSelectedHostId(host.id);
    showContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'connect',
          label: host.protocol === 'telnet' ? '连接 Telnet 终端' : '连接 SSH 终端',
          shortcut: '双击',
          onSelect: () => void openSSHTab(host.id),
        },
        ...(host.protocol === 'telnet'
          ? []
          : [
              {
                id: 'sftp',
                label: '打开 SFTP 文件浏览',
                onSelect: () => openSFTPTab(host.id),
              },
            ]),
        { id: 'sep1', label: '', separator: true, onSelect: () => {} },
        {
          id: 'edit',
          label: '编辑主机配置...',
          onSelect: () => openInspector({ type: 'host', id: host.id }),
        },
        {
          id: 'dup',
          label: '复制主机',
          onSelect: () => {
            const { id: _id, createdAt: _c, updatedAt: _u, lastConnectedAt: _l, ...rest } = host;
            void saveHost({ ...rest, label: `${host.label} 副本` });
          },
        },
        { id: 'sep2', label: '', separator: true, onSelect: () => {} },
        {
          id: 'delete',
          label: '删除主机',
          danger: true,
          onSelect: () => void deleteHost(host.id),
        },
      ],
    });
  };

  const renderHostTable = (items: Host[]) => (
    <div
      className="rounded-[8px] overflow-x-auto"
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border)',
      }}
    >
      <table className="w-full border-collapse text-left text-[12px]">
        <thead>
          <tr
            className="h-[30px] text-[11px] font-semibold text-[var(--text-secondary)] whitespace-nowrap"
            style={{
              background: 'var(--bg-grid-header)',
              borderBottom: '1px solid var(--border)',
            }}
          >
            <th className="px-3 min-w-[130px]">主机名称</th>
            <th className="px-3 min-w-[135px]">地址与端口</th>
            <th className="px-3">用户名</th>
            <th className="px-3">认证方式</th>
            <th className="px-3">分组 / 标签</th>
            <th className="px-3 text-right">操作</th>
          </tr>
        </thead>
        <tbody>
          {items.map((host, idx) => {
            const grp = host.groupId ? groupMap.get(host.groupId) : undefined;
            const jump = host.jumpHostId ? hostMap.get(host.jumpHostId) : undefined;
            const badgeColor = host.color || grp?.color || 'var(--accent)';
            const isSelected = selectedHostId === host.id;
            const firstTag = host.tags[0];
            const extraTagCount = Math.max(0, host.tags.length - 1);

            return (
              <tr
                key={host.id}
                onClick={() => setSelectedHostId(host.id)}
                onDoubleClick={() => void openSSHTab(host.id)}
                onContextMenu={(e) => openHostContextMenu(e, host)}
                style={{
                  background: isSelected
                    ? 'var(--bg-selected)'
                    : idx % 2 === 1
                      ? 'var(--bg-grid-stripe)'
                      : 'var(--bg-surface)',
                  borderBottom: '1px solid var(--border-light)',
                }}
                className="group h-[35px] hover:bg-[var(--bg-grid-hover)] transition-colors cursor-default"
              >
                <td className="px-3 font-medium text-[var(--text-primary)] max-w-[200px]">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-[3px] h-4 rounded-full shrink-0"
                      style={{ backgroundColor: badgeColor }}
                    />
                    <button
                      type="button"
                      title={host.favorite ? '取消收藏' : '加入收藏'}
                      onClick={(e) => {
                        e.stopPropagation();
                        void toggleHostFavorite(host.id);
                      }}
                      className={`w-4 h-4 rounded flex items-center justify-center shrink-0 transition-opacity ${
                        host.favorite
                          ? 'text-[var(--sys-orange)] opacity-100'
                          : 'text-[var(--text-tertiary)] opacity-25 group-hover:opacity-80 hover:!opacity-100'
                      }`}
                    >
                      <Star size={11.5} fill={host.favorite ? 'currentColor' : 'none'} />
                    </button>
                    <span className="truncate">{host.label}</span>
                    {host.protocol === 'telnet' && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-apple-control text-[var(--accent)] font-mono shrink-0">
                        Telnet
                      </span>
                    )}
                    {jump && (
                      <span
                        title={`跳板机: ${jump.label}`}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-apple-control text-[var(--text-tertiary)] shrink-0"
                      >
                        跳板
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-3 font-mono text-[11.5px] text-[var(--text-secondary)] max-w-[200px]">
                  <span className="truncate block">
                    {host.address}:{host.port}
                  </span>
                </td>
                <td className="px-3 font-mono text-[11.5px] text-[var(--text-secondary)] whitespace-nowrap">
                  {host.username}
                </td>
                <td className="px-3 text-[11.5px] text-[var(--text-secondary)] whitespace-nowrap">
                  {host.protocol === 'telnet' ? 'Telnet 交互' : AUTH_LABELS[host.authType]}
                </td>
                <td className="px-3 max-w-[190px]">
                  <div className="flex items-center gap-1 min-w-0">
                    {grp && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] text-[10.5px] bg-apple-control text-[var(--text-primary)] max-w-[92px] shrink-0">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: grp.color }}
                        />
                        <span className="truncate">{grp.name}</span>
                      </span>
                    )}
                    {firstTag && (
                      <span className="px-1.5 py-0.5 rounded-[4px] text-[10.5px] bg-apple-control text-[var(--text-tertiary)] max-w-[76px] truncate">
                        #{firstTag}
                      </span>
                    )}
                    {extraTagCount > 0 && (
                      <span className="px-1 py-0.5 rounded-[4px] text-[10px] bg-apple-control text-[var(--text-tertiary)] shrink-0 tabular-nums">
                        +{extraTagCount}
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-3 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openSSHTab(host.id);
                      }}
                      className="tg-btn-primary !h-[23px] !px-2 text-[11px]"
                    >
                      <Terminal className="w-3 h-3" />
                      <span>连接</span>
                    </button>
                    <button
                      type="button"
                      disabled={host.protocol === 'telnet'}
                      title={host.protocol === 'telnet' ? 'Telnet 协议不支持 SFTP' : 'SFTP'}
                      onClick={(e) => {
                        e.stopPropagation();
                        openSFTPTab(host.id);
                      }}
                      className="tg-btn !h-[23px] !w-[24px] !px-0 disabled:opacity-40"
                    >
                      <FolderSync className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="编辑主机"
                      onClick={(e) => {
                        e.stopPropagation();
                        openInspector({ type: 'host', id: host.id });
                      }}
                      className="tg-btn !h-[23px] !w-[24px] !px-0"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const renderHostCard = (host: Host) => {
    const grp = host.groupId ? groupMap.get(host.groupId) : undefined;
    const jump = host.jumpHostId ? hostMap.get(host.jumpHostId) : undefined;
    const badgeColor = host.color || grp?.color || '#007aff';
    const isSelected = selectedHostId === host.id;

    return (
      <div
        key={host.id}
        onClick={() => setSelectedHostId(host.id)}
        onDoubleClick={() => void openSSHTab(host.id)}
        onContextMenu={(e) => openHostContextMenu(e, host)}
        style={{
          borderColor: isSelected ? 'var(--accent)' : undefined,
          boxShadow: isSelected ? '0 0 0 2px var(--accent-ring)' : undefined,
        }}
        className="group apple-card rounded-[10px] p-3.5 flex flex-col justify-between gap-2.5 cursor-default"
      >
        <div>
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${badgeColor}18`, color: badgeColor }}
              >
                {host.osHint === 'macos' ? (
                  <Cpu className="w-4 h-4" />
                ) : (
                  <Server className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-[13px] font-semibold text-apple-text truncate">
                  {host.label}
                </h3>
                <p className="text-[11.5px] font-mono text-apple-secondary truncate">
                  {host.username}@{host.address}
                  {host.port !== 22 ? `:${host.port}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                title={host.favorite ? '取消收藏' : '加入收藏'}
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleHostFavorite(host.id);
                }}
                className={`w-6 h-6 rounded-[6px] flex items-center justify-center transition-all shrink-0 ${
                  host.favorite
                    ? 'text-[var(--sys-orange)] opacity-100'
                    : 'text-apple-tertiary opacity-0 group-hover:opacity-100 hover:bg-apple-hover'
                }`}
              >
                <Star className="w-3.5 h-3.5" fill={host.favorite ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openInspector({ type: 'host', id: host.id });
                }}
                title="编辑主机"
                className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-tertiary opacity-0 group-hover:opacity-100 hover:bg-apple-hover hover:text-apple-text transition-all shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1">
            {grp && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10.5px] bg-apple-control text-apple-text font-medium">
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: grp.color }}
                />
                {grp.name}
              </span>
            )}
            {jump && (
              <span className="px-1.5 py-0.5 rounded-[5px] text-[10.5px] bg-apple-control text-apple-secondary">
                经由 {jump.label}
              </span>
            )}
            {host.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="px-1.5 py-0.5 rounded-[5px] text-[10.5px] bg-apple-control text-apple-tertiary"
              >
                #{tag}
              </span>
            ))}
          </div>
        </div>

        <div className="pt-2 border-t border-[var(--border-light)] flex items-center justify-between gap-2">
          <span className="text-[11px] text-apple-tertiary min-w-0 truncate">
            {host.protocol === 'telnet' ? 'Telnet' : AUTH_LABELS[host.authType]}
            {host.osHint ? ` · ${host.osHint}` : ''}
          </span>

          <div className="flex items-center gap-1.5 shrink-0">
            {host.protocol !== 'telnet' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openSFTPTab(host.id);
                }}
                title="打开 SFTP"
                className="tg-btn !h-[25px] !px-2 text-[11.5px] shrink-0"
              >
                <FolderSync className="w-3 h-3" />
                <span>SFTP</span>
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void openSSHTab(host.id);
              }}
              className="tg-btn-primary !h-[25px] !px-2.5 text-[11.5px] shrink-0"
            >
              <Terminal className="w-3 h-3" />
              <span>连接</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderHostsCollection = (items: Host[]) => {
    if (layout === 'table') {
      return renderHostTable(items);
    }
    return (
      <div className="grid grid-cols-[repeat(auto-fill,minmax(275px,1fr))] gap-3">
        {items.map(renderHostCard)}
      </div>
    );
  };

  const groupedSections = useMemo(() => {
    if (segment === 'groups') {
      const buckets: Array<{ id: string; title: string; color?: string; hosts: Host[] }> = [];
      for (const grp of groups) {
        const list = filteredHosts.filter((h) => h.groupId === grp.id);
        if (list.length > 0) {
          buckets.push({ id: grp.id, title: grp.name, color: grp.color, hosts: list });
        }
      }
      const ungrouped = filteredHosts.filter((h) => !h.groupId);
      if (ungrouped.length > 0) {
        buckets.push({ id: 'ungrouped', title: '未分组主机', hosts: ungrouped });
      }
      return buckets;
    }
    if (segment === 'tags') {
      const tagMap = new Map<string, Host[]>();
      const untagged: Host[] = [];
      for (const h of filteredHosts) {
        if (h.tags.length === 0) {
          untagged.push(h);
        } else {
          for (const tag of h.tags) {
            const arr = tagMap.get(tag) ?? [];
            arr.push(h);
            tagMap.set(tag, arr);
          }
        }
      }
      const buckets: Array<{ id: string; title: string; color?: string; hosts: Host[] }> = Array.from(
        tagMap.entries()
      ).map(([tag, list]) => ({
        id: `tag:${tag}`,
        title: `#${tag}`,
        hosts: list,
      }));
      if (untagged.length > 0) {
        buckets.push({ id: 'untagged', title: '无标签主机', hosts: untagged });
      }
      return buckets;
    }
    return null;
  }, [segment, groups, filteredHosts]);

  const activeGroup = selectedGroupId ? groupMap.get(selectedGroupId) : undefined;
  const quickConnect = parseQuickTarget(query);

  const handleQuickConnect = () => {
    if (!quickConnect) return;
    if (quickConnect.kind === 'telnet') {
      void openTelnetTab(quickConnect.target, quickConnect.port ?? 23);
    } else {
      void openQuickSSHTab(quickConnect.target);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--bg-surface)]">
      {/* Sub-header Bar */}
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0"
        style={{
          background: 'var(--bg-panel)',
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <h1 className="text-[14px] font-semibold tracking-tight text-apple-text">
            {activeGroup ? activeGroup.name : selectedTag ? `#${selectedTag}` : 'SSH 主机工作台'}
          </h1>
          <span className="text-[11.5px] text-apple-tertiary tabular-nums">
            共 {filteredHosts.length} 台 · 双击即可连接
          </span>
          {(activeGroup || selectedTag) && (
            <button
              type="button"
              onClick={() => {
                setSelectedGroupId(null);
                setSelectedTag(null);
              }}
              className="tg-btn !h-[22px] !px-2 text-[11px]"
            >
              清除筛选
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-apple-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && quickConnect) {
                  e.preventDefault();
                  handleQuickConnect();
                }
              }}
              placeholder="筛选主机或输入 ssh / telnet 地址"
              className="tg-input !w-[230px] !pl-8 !pr-3 text-[12px]"
            />
          </div>

          {quickConnect && (
            <button
              type="button"
              onClick={handleQuickConnect}
              className="tg-btn-primary text-[11.5px]"
            >
              <span>
                直连 {quickConnect.kind === 'telnet' ? `telnet://${quickConnect.target}:${quickConnect.port ?? 23}` : quickConnect.target}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="tg-segmented">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'favorites', label: '收藏' },
                { id: 'recent', label: '最近' },
                { id: 'groups', label: '分组' },
                { id: 'tags', label: '标签' },
              ] as const
            ).map((seg) => (
              <button
                key={seg.id}
                type="button"
                onClick={() => setSegment(seg.id)}
                className={`tg-segmented-btn ${segment === seg.id ? 'active' : ''}`}
              >
                {seg.label}
              </button>
            ))}
          </div>

          <div className="tg-segmented">
            <button
              type="button"
              onClick={() => setLayout('table')}
              title="表格列表视图"
              className={`tg-segmented-btn !px-2 ${layout === 'table' ? 'active' : ''}`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setLayout('grid')}
              title="紧凑卡片视图"
              className={`tg-segmented-btn !px-2 ${layout === 'grid' ? 'active' : ''}`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={importing}
            onClick={() => void handleImportSSH()}
            className="tg-btn text-[11.5px]"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">
              {importing ? '正在导入...' : '导入 ~/.ssh/config'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openInspector({ type: 'host', isNew: true })}
            className="tg-btn-primary text-[12px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建主机</span>
          </button>
        </div>
      </div>

      {/* Main Host Area */}
      <div className="flex-1 overflow-y-auto p-4">
        {filteredHosts.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-[380px] mx-auto">
            <div className="w-11 h-11 rounded-[12px] bg-apple-accentSoft text-apple-accent flex items-center justify-center mb-3">
              <Server className="w-5 h-5" />
            </div>
            <h3 className="text-[14px] font-semibold text-apple-text">
              {query ? '未找到匹配的主机' : '当前视图暂无主机'}
            </h3>
            <p className="text-[12px] text-apple-secondary mt-1">
              {quickConnect
                ? `按回车键或点击上方按钮即可快速连接 ${quickConnect.target}。`
                : '点击「新建主机」手动添加，或直接导入本机 ~/.ssh/config 配置。'}
            </p>
            {!query && (
              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openInspector({ type: 'host', isNew: true })}
                  className="tg-btn-primary"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加主机</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportSSH()}
                  className="tg-btn"
                >
                  导入 SSH 配置
                </button>
              </div>
            )}
          </div>
        ) : groupedSections ? (
          <div className="space-y-5">
            {groupedSections.map((sec) => (
              <section key={sec.id} className="space-y-2">
                <div className="flex items-center gap-2">
                  {sec.color && (
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: sec.color }}
                    />
                  )}
                  <h2 className="text-[11.5px] font-semibold uppercase tracking-wider text-apple-secondary">
                    {sec.title}
                  </h2>
                  <span className="text-[11px] text-apple-tertiary tabular-nums">
                    ({sec.hosts.length})
                  </span>
                </div>
                {renderHostsCollection(sec.hosts)}
              </section>
            ))}
          </div>
        ) : (
          renderHostsCollection(filteredHosts)
        )}
      </div>
    </div>
  );
}
