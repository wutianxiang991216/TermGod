import {
  Code2,
  FolderSync,
  KeyRound,
  Lock,
  Network,
  PanelLeft,
  PlaySquare,
  Radar,
  Server,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { SidebarSection } from '@/types';

interface RailItem {
  id: SidebarSection;
  label: string;
  icon: typeof Server;
  tooltip: string;
}

export function ActivityRail() {
  const activeSection = useUIStore((s) => s.activeSection);
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed);
  const setActiveSection = useUIStore((s) => s.setActiveSection);
  const setSelectedGroupId = useUIStore((s) => s.setSelectedGroupId);
  const setSelectedTag = useUIStore((s) => s.setSelectedTag);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const setSettingsOpen = useUIStore((s) => s.setSettingsOpen);

  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);

  const hosts = useVaultStore((s) => s.hosts);
  const keys = useVaultStore((s) => s.keys);
  const snippets = useVaultStore((s) => s.snippets);
  const portForwards = useVaultStore((s) => s.portForwards);
  const knownHosts = useVaultStore((s) => s.knownHosts);
  const lock = useVaultStore((s) => s.lock);

  const activeTunnelCount = portForwards.filter((p) => p.active).length;

  const primaryItems: RailItem[] = [
    {
      id: 'hosts',
      label: '主机管理',
      icon: Server,
      tooltip: `主机管理 (${hosts.length}) · 再次点击可折叠/展开主机树`,
    },
    {
      id: 'sftp',
      label: 'SFTP 与文件预览',
      icon: FolderSync,
      tooltip: 'SFTP 与文件预览',
    },
    {
      id: 'batch',
      label: '批量执行',
      icon: PlaySquare,
      tooltip: '多主机并发批量执行',
    },
    {
      id: 'nettools',
      label: '网络工具',
      icon: Radar,
      tooltip: '网络诊断工具箱 (TCP Ping / 端口扫描 / DNS / 网卡)',
    },
  ];

  const secondaryItems: RailItem[] = [
    {
      id: 'keychain',
      label: '密钥管理',
      icon: KeyRound,
      tooltip: `密钥管理 (${keys.length})`,
    },
    {
      id: 'tunnels',
      label: '端口转发',
      icon: Network,
      tooltip:
        activeTunnelCount > 0
          ? `端口转发 (${activeTunnelCount} 条活跃 / 共 ${portForwards.length} 条)`
          : `端口转发 (${portForwards.length})`,
    },
    {
      id: 'snippets',
      label: '命令片段',
      icon: Code2,
      tooltip: `命令片段 (${snippets.length})`,
    },
    {
      id: 'known-hosts',
      label: '已知主机',
      icon: ShieldCheck,
      tooltip: `已知主机 (${knownHosts.length})`,
    },
  ];

  const handleSelectSection = (id: SidebarSection) => {
    if (id === 'hosts' && activeTabId === 'vault' && activeSection === 'hosts') {
      toggleSidebar();
      return;
    }
    setSelectedGroupId(null);
    setSelectedTag(null);
    setActiveTab('vault');
    setActiveSection(id);
  };

  const renderRailButton = (item: RailItem) => {
    const Icon = item.icon;
    const isActive = activeTabId === 'vault' && activeSection === item.id;

    return (
      <div key={item.id} className="relative w-full flex items-center justify-center">
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-1/2 -translate-y-1/2 w-[2.5px] h-4 rounded-r-full bg-[var(--accent)]"
          />
        )}
        <button
          type="button"
          data-testid={`sidebar-nav-${item.id}`}
          aria-label={item.label}
          aria-pressed={isActive}
          title={item.tooltip}
          onClick={() => handleSelectSection(item.id)}
          className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
            isActive
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-toolbar-hover)]'
          }`}
        >
          <Icon size={16} />
        </button>
      </div>
    );
  };

  return (
    <aside
      data-testid="activity-rail"
      aria-label="主功能导航栏"
      style={{
        background: 'var(--bg-chrome)',
        borderRight: '1px solid var(--border)',
      }}
      className="w-[44px] shrink-0 flex flex-col items-center justify-between py-2 select-none"
    >
      <div className="w-full flex flex-col items-center gap-1">
        {primaryItems.map(renderRailButton)}
        <div className="w-5 h-px my-1.5 bg-[var(--border)]" />
        {secondaryItems.map(renderRailButton)}
      </div>

      <div className="w-full flex flex-col items-center gap-1 pt-2">
        <button
          type="button"
          data-testid="activity-rail-toggle-sidebar"
          aria-label={sidebarCollapsed ? '展开主机树' : '折叠主机树'}
          title={sidebarCollapsed ? '展开主机树' : '折叠主机树'}
          onClick={toggleSidebar}
          className={`w-8 h-8 rounded-[8px] flex items-center justify-center transition-colors cursor-pointer ${
            !sidebarCollapsed
              ? 'text-[var(--text-primary)] hover:bg-[var(--bg-toolbar-hover)]'
              : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-toolbar-hover)]'
          }`}
        >
          <PanelLeft size={15.5} />
        </button>

        <button
          type="button"
          data-testid="activity-rail-settings"
          aria-label="偏好设置"
          title="偏好设置"
          onClick={() => setSettingsOpen(true)}
          className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-toolbar-hover)] transition-colors cursor-pointer"
        >
          <Settings size={15.5} />
        </button>

        <button
          type="button"
          data-testid="activity-rail-lock"
          aria-label="锁定保险库"
          title="锁定保险库"
          onClick={() => void lock()}
          className="w-8 h-8 rounded-[8px] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-toolbar-hover)] transition-colors cursor-pointer"
        >
          <Lock size={15} />
        </button>
      </div>
    </aside>
  );
}
