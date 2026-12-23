import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSync,
  KeyRound,
  Network,
  Plus,
  PlaySquare,
  Radar,
  Search,
  Server,
  ShieldCheck,
  Star,
  Terminal,
  X,
} from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { Host, SidebarSection } from '@/types';

interface NavRow {
  id: SidebarSection;
  label: string;
  icon: typeof Server;
  count?: number;
  badgeColor?: 'green' | 'neutral';
}

export function Sidebar() {
  const activeSection = useUIStore((s) => s.activeSection);
  const selectedGroupId = useUIStore((s) => s.selectedGroupId);
  const selectedHostId = useUIStore((s) => s.selectedHostId);
  const sidebarWidth = useUIStore((s) => s.sidebarWidth);
  const setActiveSection = useUIStore((s) => s.setActiveSection);
  const setSelectedGroupId = useUIStore((s) => s.setSelectedGroupId);
  const setSelectedTag = useUIStore((s) => s.setSelectedTag);
  const setSelectedHostId = useUIStore((s) => s.setSelectedHostId);
  const openInspector = useUIStore((s) => s.openInspector);
  const showContextMenu = useUIStore((s) => s.showContextMenu);

  const hosts = useVaultStore((s) => s.hosts);
  const groups = useVaultStore((s) => s.groups);
  const keys = useVaultStore((s) => s.keys);
  const snippets = useVaultStore((s) => s.snippets);
  const portForwards = useVaultStore((s) => s.portForwards);
  const knownHosts = useVaultStore((s) => s.knownHosts);
  const saveHost = useVaultStore((s) => s.saveHost);
  const toggleHostFavorite = useVaultStore((s) => s.toggleHostFavorite);
  const deleteHost = useVaultStore((s) => s.deleteHost);

  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openSSHTab = useWorkspaceStore((s) => s.openSSHTab);
  const openSFTPTab = useWorkspaceStore((s) => s.openSFTPTab);

  const [filterText, setFilterText] = useState('');
  const [treeFilter, setTreeFilter] = useState<'all' | 'favorites' | 'recent'>('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const activeTunnelCount = portForwards.filter((p) => p.active).length;

  const moduleItems: NavRow[] = [
    { id: 'hosts', label: '主机管理', icon: Server, count: hosts.length },
    { id: 'sftp', label: 'SFTP 与文件预览', icon: FolderSync },
    { id: 'batch', label: '批量执行', icon: PlaySquare },
    { id: 'keychain', label: '密钥管理', icon: KeyRound, count: keys.length },
    {
      id: 'tunnels',
      label: '端口转发',
      icon: Network,
      count: activeTunnelCount > 0 ? activeTunnelCount : portForwards.length,
      badgeColor: activeTunnelCount > 0 ? 'green' : 'neutral',
    },
    { id: 'snippets', label: '命令片段', icon: Code2, count: snippets.length },
    { id: 'nettools', label: '网络工具', icon: Radar },
    { id: 'known-hosts', label: '已知主机', icon: ShieldCheck, count: knownHosts.length },
  ];

  const { groupedHosts, ungroupedHosts, flatSpecialHosts } = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const matchHost = (h: Host) => {
      if (!q) return true;
      return `${h.label} ${h.username}@${h.address} ${h.tags.join(' ')}`.toLowerCase().includes(q);
    };

    if (treeFilter === 'favorites') {
      const favs = hosts.filter((h) => Boolean(h.favorite) && matchHost(h));
      return { groupedHosts: [], ungroupedHosts: [], flatSpecialHosts: favs };
    }

    if (treeFilter === 'recent') {
      const recents = [...hosts]
        .filter((h) => matchHost(h))
        .sort((a, b) => {
          const ta = a.lastConnectedAt ? Date.parse(a.lastConnectedAt) : 0;
          const tb = b.lastConnectedAt ? Date.parse(b.lastConnectedAt) : 0;
          return tb - ta;
        });
      return { groupedHosts: [], ungroupedHosts: [], flatSpecialHosts: recents };
    }

    const gList = groups
      .map((grp) => {
        const grpMatches = !q || grp.name.toLowerCase().includes(q);
        const list = hosts.filter(
          (h) => h.groupId === grp.id && (grpMatches || matchHost(h))
        );
        return { group: grp, hosts: list };
      })
      .filter((entry) => !q || entry.hosts.length > 0 || entry.group.name.toLowerCase().includes(q));

    const ungrouped = hosts.filter((h) => !h.groupId && matchHost(h));
    return { groupedHosts: gList, ungroupedHosts: ungrouped, flatSpecialHosts: [] };
  }, [hosts, groups, filterText, treeFilter]);

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const openHostCtx = (e: React.MouseEvent, host: Host) => {
    e.preventDefault();
    e.stopPropagation();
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
        {
          id: 'sftp',
          label: '打开 SFTP 文件浏览',
          onSelect: () => openSFTPTab(host.id),
        },
        { id: 'sep1', label: '', separator: true, onSelect: () => {} },
        {
          id: 'edit',
          label: '编辑主机配置...',
          onSelect: () => {
            setActiveTab('vault');
            setActiveSection('hosts');
            openInspector({ type: 'host', id: host.id });
          },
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

  const renderHostRow = (host: Host, indented: boolean) => {
    const isSelected = selectedHostId === host.id;
    return (
      <div
        key={host.id}
        role="button"
        tabIndex={0}
        onClick={() => {
          setSelectedHostId(host.id);
          setActiveTab('vault');
          setActiveSection('hosts');
        }}
        onDoubleClick={() => void openSSHTab(host.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void openSSHTab(host.id);
        }}
        onContextMenu={(e) => openHostCtx(e, host)}
        title={`${host.label} (${host.username}@${host.address}:${host.port}) — 双击连接 SSH`}
        style={{
          paddingLeft: indented ? '24px' : '10px',
          background: isSelected ? 'var(--bg-selected)' : undefined,
        }}
        className={`group pr-2 h-[28px] flex items-center justify-between gap-2 rounded-[6px] mx-1 cursor-pointer transition-colors ${
          isSelected ? 'text-[var(--text-primary)] font-medium' : 'hover:bg-[var(--bg-grid-hover)]'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-[3px] h-3.5 rounded-full shrink-0"
            style={{ backgroundColor: host.color || 'var(--accent)' }}
          />
          <Terminal
            size={12.5}
            className="shrink-0 opacity-75"
            style={{ color: host.color || 'var(--accent)' }}
          />
          <span className="truncate text-[12px]">{host.label}</span>
        </span>
        <span className="flex items-center gap-1 shrink-0">
          <span className="text-[10.5px] font-mono text-[var(--text-tertiary)] truncate max-w-[68px] opacity-80 group-hover:opacity-100">
            {host.address}
          </span>
          <button
            type="button"
            title={host.favorite ? '取消收藏' : '加入收藏'}
            onClick={(e) => {
              e.stopPropagation();
              void toggleHostFavorite(host.id);
            }}
            className={`w-4 h-4 rounded flex items-center justify-center transition-opacity ${
              host.favorite
                ? 'opacity-100 text-[var(--sys-orange)]'
                : 'opacity-0 group-hover:opacity-80 hover:!opacity-100 text-[var(--text-tertiary)]'
            }`}
          >
            <Star size={11} fill={host.favorite ? 'currentColor' : 'none'} />
          </button>
        </span>
      </div>
    );
  };

  return (
    <aside
      data-testid="sidebar-tree"
      style={{
        width: sidebarWidth,
        background: 'var(--bg-sidebar)',
        borderRight: '1px solid var(--border)',
      }}
      className="shrink-0 h-full flex flex-col overflow-hidden select-none"
    >
      {/* Finder-style Sidebar Header (h-[38px] aligned with TabBar) */}
      <div
        style={{ borderBottom: '1px solid var(--border)' }}
        className="h-[38px] px-2 flex items-center justify-between gap-1.5 shrink-0"
      >
        <div className="relative flex-1 min-w-0">
          <Search
            size={12}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--text-tertiary)' }}
          />
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && filterText) {
                e.preventDefault();
                setFilterText('');
              }
            }}
            placeholder="筛选主机与分组..."
            className="tg-input w-full !pl-7 !pr-6 !h-[26px] !rounded-[7px] text-[11.5px]"
          />
          {filterText && (
            <button
              type="button"
              aria-label="清除筛选"
              onClick={() => setFilterText('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-4 h-4 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-[var(--bg-toolbar-hover)] cursor-pointer"
              style={{ color: 'var(--text-tertiary)' }}
            >
              <X size={11} />
            </button>
          )}
        </div>

        <button
          type="button"
          title="新建分组"
          onClick={() => openInspector({ type: 'group', isNew: true })}
          className="tg-btn !px-1.5 !h-[26px]"
        >
          <FolderPlus size={13} />
        </button>

        <button
          type="button"
          title="新建 SSH 主机"
          onClick={() => {
            setActiveTab('vault');
            setActiveSection('hosts');
            openInspector({ type: 'host', isNew: true });
          }}
          className="tg-btn !px-1.5 !h-[26px]"
        >
          <Plus size={13} />
        </button>
      </div>

      {/* Collapsible Host Tree */}
      <div className="flex-1 overflow-y-auto py-1.5 text-[12px] space-y-0.5">
        <div className="px-2 pb-1.5 flex items-center justify-between gap-1">
          <div className="tg-segmented w-full">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'favorites', label: '收藏 ★' },
                { id: 'recent', label: '最近' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTreeFilter(f.id)}
                className={`tg-segmented-btn flex-1 !h-[20px] !text-[11px] ${
                  treeFilter === f.id ? 'active' : ''
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {treeFilter !== 'all' ? (
          flatSpecialHosts.length > 0 ? (
            <div className="space-y-0.5">
              {flatSpecialHosts.map((h) => renderHostRow(h, false))}
            </div>
          ) : (
            <div className="px-4 py-6 text-center text-[11.5px] text-[var(--text-tertiary)]">
              {treeFilter === 'favorites' ? '暂无收藏主机，点击主机右侧星标即可收藏' : '暂无连接记录'}
            </div>
          )
        ) : (
          <>
            {groupedHosts.map(({ group, hosts: list }) => {
              const isCollapsed = Boolean(collapsedGroups[group.id]) && !filterText.trim();
              const isGrpSelected = activeSection === 'hosts' && selectedGroupId === group.id;

              return (
                <div key={group.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      toggleGroup(group.id);
                      setSelectedTag(null);
                      setSelectedGroupId(group.id);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      showContextMenu({
                        x: e.clientX,
                        y: e.clientY,
                        items: [
                          {
                            id: 'edit-grp',
                            label: '编辑分组...',
                            onSelect: () => openInspector({ type: 'group', id: group.id }),
                          },
                          {
                            id: 'filter-grp',
                            label: '筛选该分组主机',
                            onSelect: () => {
                              setSelectedTag(null);
                              setSelectedGroupId(group.id);
                            },
                          },
                        ],
                      });
                    }}
                    style={{
                      background: isGrpSelected ? 'var(--bg-selected)' : undefined,
                    }}
                    className="mx-1 px-1.5 h-[27px] rounded-[6px] flex items-center justify-between gap-1.5 cursor-pointer hover:bg-[var(--bg-toolbar-hover)] transition-colors"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      {isCollapsed ? (
                        <ChevronRight size={12} className="text-[var(--text-tertiary)] shrink-0" />
                      ) : (
                        <ChevronDown size={12} className="text-[var(--text-tertiary)] shrink-0" />
                      )}
                      {isCollapsed ? (
                        <Folder size={13} style={{ color: group.color || 'var(--accent)' }} />
                      ) : (
                        <FolderOpen size={13} style={{ color: group.color || 'var(--accent)' }} />
                      )}
                      <span className="truncate font-medium text-[12px] text-[var(--text-primary)]">
                        {group.name}
                      </span>
                    </span>
                    <span className="text-[10.5px] font-mono text-[var(--text-tertiary)] tabular-nums pr-1">
                      {list.length}
                    </span>
                  </div>

                  {!isCollapsed && (
                    <div className="space-y-0.5 mt-0.5">
                      {list.map((h) => renderHostRow(h, true))}
                    </div>
                  )}
                </div>
              );
            })}

            {ungroupedHosts.length > 0 && (
              <div className="space-y-0.5 pt-0.5">
                {groupedHosts.length > 0 && (
                  <div className="px-3 pt-1 pb-0.5 text-[10.5px] text-[var(--text-tertiary)]">
                    未分组主机
                  </div>
                )}
                {ungroupedHosts.map((h) => renderHostRow(h, false))}
              </div>
            )}

            {groupedHosts.length === 0 && ungroupedHosts.length === 0 && (
              <div className="px-4 py-6 text-center text-[11.5px] text-[var(--text-tertiary)]">
                {filterText ? '无匹配的主机' : '暂无主机，点击右上角 + 添加'}
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Module Navigation */}
      <div
        className="p-1.5 space-y-0.5 shrink-0"
        style={{ borderTop: '1px solid var(--border)' }}
      >
        <div className="px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
          功能模块
        </div>
        {moduleItems.map((item) => {
          const Icon = item.icon;
          const isSelected =
            activeSection === item.id && (item.id !== 'hosts' || !selectedGroupId);

          return (
            <button
              key={item.id}
              type="button"
              data-testid={`sidebar-nav-${item.id}`}
              onClick={() => {
                setSelectedGroupId(null);
                setSelectedTag(null);
                setActiveTab('vault');
                setActiveSection(item.id);
              }}
              style={{
                background: isSelected ? 'var(--accent)' : undefined,
                color: isSelected ? '#ffffff' : 'var(--text-primary)',
              }}
              className={`w-full h-[27px] px-2 rounded-[6px] flex items-center justify-between text-[12px] transition-colors cursor-pointer ${
                isSelected ? 'font-medium shadow-apple-sm' : 'hover:bg-[var(--bg-toolbar-hover)]'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Icon
                  size={13.5}
                  className={isSelected ? 'text-white shrink-0' : 'text-[var(--accent)] shrink-0'}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span
                  className={`text-[10.5px] font-mono tabular-nums px-1.5 rounded-full ${
                    isSelected
                      ? 'bg-white/25 text-white'
                      : item.badgeColor === 'green'
                        ? 'bg-apple-green/15 text-[var(--sys-green)] font-semibold'
                        : 'text-[var(--text-tertiary)]'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
}
