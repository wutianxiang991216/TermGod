import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Code2,
  Columns2,
  Download,
  FolderOpen,
  FolderPlus,
  FolderSync,
  HelpCircle,
  History,
  KeyRound,
  Layers,
  Lock,
  Menu,
  Moon,
  MoreHorizontal,
  Network,
  PanelLeft,
  PanelRight,
  PlaySquare,
  Plus,
  Radar,
  Radio,
  Rows2,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Terminal,
  Upload,
  Zap,
} from 'lucide-react';
import { backend } from '@/lib/backend';
import { formatActionShortcut } from '@/lib/shortcuts';
import { collectLeafPanes, useWorkspaceStore } from '@/store/workspaceStore';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import type { ShellOption } from '@/types';
import { TabStrip } from './TabBar';

function ToolbarBtn({
  icon,
  label,
  onClick,
  active,
  primary,
  disabled,
  title,
  testId,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled}
      title={title || label}
      onClick={onClick}
      className={`tg-toolbar-btn ${primary ? 'primary' : ''} ${active ? 'active' : ''}`.trim()}
    >
      <span className="tg-toolbar-icon">{icon}</span>
      <span className="tg-toolbar-label">{label}</span>
    </button>
  );
}

function WindowsCaptionButtons({
  maximized,
  onToggleMaximize,
}: {
  maximized: boolean;
  onToggleMaximize: () => void;
}) {
  return (
    <div className="wails-nodrag flex items-center ml-1 shrink-0">
      <button
        type="button"
        aria-label="最小化"
        title="最小化"
        onClick={() => backend.windowMinimize()}
        className="w-7 h-6 rounded-[5px] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-toolbar-hover)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
          <path d="M1.5 5h7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      </button>

      <button
        type="button"
        aria-label={maximized ? '向下还原' : '最大化'}
        title={maximized ? '向下还原' : '最大化'}
        onClick={onToggleMaximize}
        className="w-7 h-6 rounded-[5px] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-toolbar-hover)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
      >
        {maximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path
              d="M3.2 1.8h4.6a.4.4 0 0 1 .4.4v4.6M1.8 3.6a.4.4 0 0 1 .4-.4h4.6a.4.4 0 0 1 .4.4v4.6a.4.4 0 0 1-.4.4H2.2a.4.4 0 0 1-.4-.4V3.6Z"
              stroke="currentColor"
              strokeWidth="1.1"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <rect
              x="1.6"
              y="1.6"
              width="6.8"
              height="6.8"
              rx="1"
              stroke="currentColor"
              strokeWidth="1.15"
            />
          </svg>
        )}
      </button>

      <button
        type="button"
        aria-label="关闭"
        title="关闭"
        onClick={() => backend.windowClose()}
        className="w-7 h-6 rounded-[5px] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[#ff3b30] hover:text-white cursor-pointer transition-colors"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
          <path
            d="M2 2l6 6M8 2L2 8"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      </button>
    </div>
  );
}

export function TitleBar() {
  const platform = useWorkspaceStore((s) => s.platform);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openLocalTab = useWorkspaceStore((s) => s.openLocalTab);
  const openSSHTab = useWorkspaceStore((s) => s.openSSHTab);
  const openSFTPTab = useWorkspaceStore((s) => s.openSFTPTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const closePane = useWorkspaceStore((s) => s.closePane);
  const splitPane = useWorkspaceStore((s) => s.splitPane);
  const toggleBroadcast = useWorkspaceStore((s) => s.toggleBroadcast);

  const activeSection = useUIStore((s) => s.activeSection);
  const setActiveSection = useUIStore((s) => s.setActiveSection);
  const selectedHostId = useUIStore((s) => s.selectedHostId);
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const showInfoPane = useUIStore((s) => s.showInfoPane);
  const toggleInfoPane = useUIStore((s) => s.toggleInfoPane);
  const sessionFilesOpen = useUIStore((s) => s.sessionFilesOpen);
  const toggleSessionFiles = useUIStore((s) => s.toggleSessionFiles);
  const sessionRightDrawer = useUIStore((s) => s.sessionRightDrawer);
  const toggleSessionRightDrawer = useUIStore((s) => s.toggleSessionRightDrawer);
  const uiZoom = useUIStore((s) => s.uiZoom);
  const zoomIn = useUIStore((s) => s.zoomIn);
  const zoomOut = useUIStore((s) => s.zoomOut);
  const resetZoom = useUIStore((s) => s.resetZoom);
  const openInspector = useUIStore((s) => s.openInspector);
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const setSettingsOpen = useUIStore((s) => s.setSettingsOpen);
  const openSettingsTab = useUIStore((s) => s.openSettingsTab);
  const updateInfo = useUIStore((s) => s.updateInfo);
  const updateStatus = useUIStore((s) => s.updateStatus);
  const skippedUpdateVersion = useUIStore((s) => s.skippedUpdateVersion);
  const setUpdateModalOpen = useUIStore((s) => s.setUpdateModalOpen);
  const checkForUpdates = useUIStore((s) => s.checkForUpdates);
  const addToast = useUIStore((s) => s.addToast);

  const hosts = useVaultStore((s) => s.hosts);
  const settings = useVaultStore((s) => s.settings);
  const locked = useVaultStore((s) => s.vaultState.locked);
  const lock = useVaultStore((s) => s.lock);
  const updateSettings = useVaultStore((s) => s.updateSettings);
  const importSSHConfig = useVaultStore((s) => s.importSSHConfig);

  const [maximized, setMaximized] = useState(false);
  const [shells, setShells] = useState<ShellOption[]>([]);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [unifiedMenuOpen, setUnifiedMenuOpen] = useState(false);
  const [unifiedMenuCat, setUnifiedMenuCat] = useState<'file' | 'session' | 'view' | 'tools' | 'help'>('file');
  const [connDropdownOpen, setConnDropdownOpen] = useState(false);
  const [shellDropdownOpen, setShellDropdownOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const menuRef = useRef<HTMLDivElement>(null);
  const unifiedMenuRef = useRef<HTMLDivElement>(null);
  const connMenuRef = useRef<HTMLDivElement>(null);
  const shellMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const toolbarScrollRef = useRef<HTMLDivElement>(null);

  const refreshMaximized = useCallback(async () => {
    if (platform === 'darwin') return;
    try {
      const isMax = await backend.windowIsMaximised();
      setMaximized(isMax);
    } catch {
      // ignore
    }
  }, [platform]);

  useEffect(() => {
    void refreshMaximized();
    if (platform === 'darwin') return;
    const onResize = () => void refreshMaximized();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [platform, refreshMaximized]);

  useEffect(() => {
    let active = true;
    void backend
      .listAvailableShells()
      .then((list) => {
        if (active) setShells(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [platform]);

  const updateToolbarScroll = useCallback(() => {
    const el = toolbarScrollRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeHostId = activeTab?.hostId ?? selectedHostId ?? undefined;
  const activeHost = activeHostId ? hosts.find((h) => h.id === activeHostId) : undefined;
  const isTerminalTab = activeTab?.kind === 'terminal';
  const activeLeafCount = activeTab?.rootPane ? collectLeafPanes(activeTab.rootPane).length : 0;

  useEffect(() => {
    updateToolbarScroll();
    const raf = window.requestAnimationFrame(updateToolbarScroll);
    const el = toolbarScrollRef.current;
    if (!el) {
      return () => window.cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(updateToolbarScroll);
    ro.observe(el);
    window.addEventListener('resize', updateToolbarScroll);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', updateToolbarScroll);
    };
  }, [updateToolbarScroll, locked, isTerminalTab, activeTabId, activeLeafCount]);

  const isUnifiedLayout = (settings.layoutMode ?? 'unified') !== 'classic';

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setOpenMenu(null);
      if (unifiedMenuRef.current && !unifiedMenuRef.current.contains(e.target as Node)) {
        setUnifiedMenuOpen(false);
      }
      if (connMenuRef.current && !connMenuRef.current.contains(e.target as Node)) {
        setConnDropdownOpen(false);
      }
      if (shellMenuRef.current && !shellMenuRef.current.contains(e.target as Node)) {
        setShellDropdownOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setUnifiedMenuOpen(false);
        setConnDropdownOpen(false);
        setShellDropdownOpen(false);
        setMoreOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handleToggleMaximize = () => {
    backend.windowToggleMaximize();
    window.setTimeout(() => void refreshMaximized(), 80);
  };

  const isDarkTheme =
    settings.appearance === 'dark' ||
    (settings.appearance === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const handleToggleTheme = () => {
    void updateSettings({ appearance: isDarkTheme ? 'light' : 'dark' });
  };

  const handleImportSSH = async () => {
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
    }
  };

  const navMenus: Array<{
    id: string;
    label: string;
    items: Array<{
      label: string;
      shortcut?: string;
      disabled?: boolean;
      divider?: boolean;
      action: () => void;
    }>;
  }> = [
    {
      id: 'file',
      label: '文件',
      items: [
        {
          label: '新建 SSH 主机...',
          shortcut: formatActionShortcut('new-host', platform),
          action: () => {
            setActiveTab('vault');
            openInspector({ type: 'host', isNew: true });
          },
        },
        {
          label: '新建本地终端',
          shortcut: formatActionShortcut('new-local-terminal', platform),
          action: () => void openLocalTab(),
        },
        {
          label: '新建主机分组...',
          action: () => {
            setActiveTab('vault');
            openInspector({ type: 'group', isNew: true });
          },
        },
        {
          label: '导入 ~/.ssh/config...',
          action: () => void handleImportSSH(),
        },
        { label: '', divider: true, action: () => {} },
        {
          label: '关闭当前标签页',
          shortcut: formatActionShortcut('close-tab', platform),
          disabled: activeTabId === 'vault',
          action: () => {
            if (activeTabId !== 'vault') void closeTab(activeTabId);
          },
        },
        {
          label: '锁定 Vault 保险库',
          shortcut: formatActionShortcut('lock-vault', platform),
          action: () => void lock(),
        },
      ],
    },
    {
      id: 'session',
      label: '会话',
      items: [
        {
          label: '连接当前选中主机',
          disabled: !activeHost,
          action: () => {
            if (activeHost) void openSSHTab(activeHost.id);
          },
        },
        {
          label: '打开 SFTP 文件浏览器',
          action: () => {
            if (activeHost) {
              openSFTPTab(activeHost.id);
            } else {
              setActiveTab('vault');
              setActiveSection('sftp');
            }
          },
        },
        { label: '', divider: true, action: () => {} },
        {
          label: '向右纵分屏',
          shortcut: formatActionShortcut('split-vertical', platform),
          disabled: !isTerminalTab || !activeTab?.activePaneId,
          action: () => {
            if (activeTab?.activePaneId) {
              void splitPane(activeTab.id, activeTab.activePaneId, 'vertical');
            }
          },
        },
        {
          label: '向下横分屏',
          shortcut: formatActionShortcut('split-horizontal', platform),
          disabled: !isTerminalTab || !activeTab?.activePaneId,
          action: () => {
            if (activeTab?.activePaneId) {
              void splitPane(activeTab.id, activeTab.activePaneId, 'horizontal');
            }
          },
        },
        {
          label: activeTab?.broadcastEnabled ? '关闭广播输入' : '开启广播输入',
          shortcut: formatActionShortcut('toggle-broadcast', platform),
          disabled: !isTerminalTab,
          action: () => {
            if (activeTab) toggleBroadcast(activeTab.id);
          },
        },
        {
          label: '关闭当前窗格',
          disabled: !isTerminalTab || !activeTab?.activePaneId,
          action: () => {
            if (activeTab?.activePaneId) {
              void closePane(activeTab.id, activeTab.activePaneId);
            }
          },
        },
      ],
    },
    {
      id: 'view',
      label: '视图',
      items: [
        {
          label: '工作台概览',
          action: () => setActiveTab('vault'),
        },
        {
          label: sidebarCollapsed ? '显示左侧边栏' : '隐藏左侧边栏',
          shortcut: formatActionShortcut('toggle-sidebar', platform),
          action: toggleSidebar,
        },
        {
          label: showInfoPane ? '隐藏右侧信息面板' : '显示右侧信息面板',
          action: toggleInfoPane,
        },
        { label: '', divider: true, action: () => {} },
        {
          label: `放大界面 (${Math.round(uiZoom * 100)}%)`,
          shortcut: platform === 'darwin' ? '⌘=' : 'Ctrl+=',
          action: zoomIn,
        },
        {
          label: '缩小界面',
          shortcut: platform === 'darwin' ? '⌘-' : 'Ctrl+-',
          action: zoomOut,
        },
        {
          label: '重置界面缩放 (100%)',
          shortcut: platform === 'darwin' ? '⌘0' : 'Ctrl+0',
          action: resetZoom,
        },
        { label: '', divider: true, action: () => {} },
        {
          label: isDarkTheme ? '切换为浅色外观' : '切换为深色外观',
          action: handleToggleTheme,
        },
        {
          label: isUnifiedLayout ? '切换为经典双行工具栏' : '切换为简洁苹果统一顶栏',
          action: () =>
            void updateSettings({
              layoutMode: isUnifiedLayout ? 'classic' : 'unified',
            }),
        },
        {
          label: '偏好设置...',
          shortcut: formatActionShortcut('open-settings', platform),
          action: () => setSettingsOpen(true),
        },
      ],
    },
    {
      id: 'tools',
      label: '工具',
      items: [
        {
          label: '快速搜索 / 命令面板',
          shortcut: formatActionShortcut('command-palette', platform),
          action: () => setCommandPaletteOpen(true),
        },
        {
          label: '多主机批量执行',
          action: () => {
            setActiveTab('vault');
            setActiveSection('batch');
          },
        },
        {
          label: 'SSH 密钥管理',
          action: () => {
            setActiveTab('vault');
            setActiveSection('keychain');
          },
        },
        {
          label: '端口转发隧道',
          action: () => {
            setActiveTab('vault');
            setActiveSection('tunnels');
          },
        },
        {
          label: '命令片段库',
          action: () => {
            setActiveTab('vault');
            setActiveSection('snippets');
          },
        },
        {
          label: '网络诊断工具箱 (Ping / 端口 / DNS)',
          action: () => {
            setActiveTab('vault');
            setActiveSection('nettools');
          },
        },
        {
          label: '已知主机指纹',
          action: () => {
            setActiveTab('vault');
            setActiveSection('known-hosts');
          },
        },
      ],
    },
    {
      id: 'help',
      label: '帮助',
      items: [
        {
          label: '检查更新...',
          action: () => {
            setUpdateModalOpen(true);
            void checkForUpdates(true, false);
          },
        },
        { label: '', divider: true, action: () => {} },
        {
          label: '快捷键速查...',
          action: () => setSettingsOpen(true),
        },
        {
          label: '关于 TermGod v0.1.1',
          action: () =>
            addToast({
              title: 'TermGod v0.1.1',
              message: '轻量级跨平台 SSH / SFTP 与多格式文件预览终端工作台',
              variant: 'info',
            }),
        },
      ],
    },
  ];

  const renderUpdateBadge = () => {
    const show =
      updateStatus.phase === 'downloaded' ||
      updateStatus.phase === 'downloading' ||
      updateStatus.phase === 'checking' ||
      (updateInfo?.hasUpdate && updateInfo.latestVersion !== skippedUpdateVersion);
    if (!show) return null;
    return (
      <button
        type="button"
        data-testid="update-available-badge"
        onClick={() => setUpdateModalOpen(true)}
        title={
          updateStatus.phase === 'downloaded'
            ? '新版本已下载完成，点击立即安装更新'
            : updateStatus.phase === 'downloading'
              ? '正在后台下载更新包，点击查看进度'
              : `发现新版本 v${updateInfo?.latestVersion || ''}，点击查看更新说明`
        }
        className="flex items-center gap-1 px-2.5 h-6 rounded-full text-[11px] font-medium cursor-pointer transition-all hover:brightness-95 shrink-0"
        style={
          updateStatus.phase === 'downloaded'
            ? {
                background: 'color-mix(in srgb, var(--sys-green) 16%, transparent)',
                color: 'color-mix(in srgb, var(--sys-green) 80%, var(--text-primary))',
                border: '1px solid color-mix(in srgb, var(--sys-green) 42%, transparent)',
              }
            : {
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                border: '1px solid color-mix(in srgb, var(--accent) 30%, transparent)',
              }
        }
      >
        <Download size={12} />
        <span>
          {updateStatus.phase === 'downloaded'
            ? `重启更新 v${updateStatus.version || updateInfo?.latestVersion || ''}`
            : updateStatus.phase === 'downloading'
              ? `下载中 ${Math.round(updateStatus.percent || 0)}%`
              : updateStatus.phase === 'checking'
                ? '准备更新...'
                : `新版本 v${updateInfo?.latestVersion || ''}`}
        </span>
      </button>
    );
  };

  const renderCloudSyncPill = (compact: boolean) => (
    <button
      type="button"
      data-testid="cloud-sync-pill"
      onClick={() => openSettingsTab('sync')}
      title={
        settings.cloudSync?.lastError
          ? `云同步错误：${settings.cloudSync.lastError}`
          : settings.cloudSync?.lastSyncedAt
            ? `最近同步：${new Date(settings.cloudSync.lastSyncedAt).toLocaleString('zh-CN')}`
            : '配置端到端加密云同步'
      }
      className={`flex items-center gap-1.5 h-6 rounded-full text-[11px] font-medium hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors shrink-0 ${
        compact ? 'px-2' : 'px-2.5'
      }`}
      style={{
        background: 'var(--bg-toolbar-hover)',
        color: 'var(--text-secondary)',
      }}
    >
      <span
        className="w-1.5 h-1.5 rounded-full shrink-0"
        style={{
          background: settings.cloudSync?.lastError
            ? '#ff3b30'
            : settings.cloudSync?.enabled && settings.cloudSync?.lastSyncedAt
              ? '#28cd41'
              : settings.cloudSync?.enabled
                ? 'var(--accent)'
                : 'var(--text-tertiary)',
        }}
      />
      <Cloud size={12} />
      {!compact && (
        <span className="hidden lg:inline">
          {settings.cloudSync?.lastError
            ? '同步异常'
            : settings.cloudSync?.enabled && settings.cloudSync?.lastSyncedAt
              ? '已同步'
              : '云同步'}
        </span>
      )}
    </button>
  );

  if (!locked && isUnifiedLayout) {
    const activeCatMenu = navMenus.find((m) => m.id === unifiedMenuCat) ?? navMenus[0];
    return (
      <header
        data-testid="unified-titlebar"
        style={{
          background: 'var(--bg-menubar)',
          borderBottom: '1px solid var(--border)',
        }}
        className="relative z-30 shrink-0 select-none"
      >
        <div
          onDoubleClick={(e) => {
            if (platform === 'darwin') return;
            if ((e.target as HTMLElement).closest('.wails-nodrag')) return;
            handleToggleMaximize();
          }}
          style={{
            paddingLeft:
              platform === 'darwin'
                ? `${Math.ceil(78 / Math.max(0.75, uiZoom))}px`
                : undefined,
          }}
          className="wails-drag h-[40px] flex items-center gap-2 px-2.5"
        >
          {/* Left: Crown Icon + Compact Menu + Sidebar Toggle */}
          <div className="wails-nodrag flex items-center gap-1 shrink-0">
            <div className="flex items-center gap-1.5 pr-1">
              <img
                src="./favicon.png"
                alt="TermGod"
                className="w-[18px] h-[18px] rounded-[4.5px] object-contain shrink-0"
              />
              <span className="hidden 2xl:inline font-semibold text-[12.5px] tracking-tight text-[var(--text-primary)]">
                TermGod
              </span>
            </div>

            <div ref={unifiedMenuRef} className="relative">
              <button
                type="button"
                data-testid="unified-menu-btn"
                title="应用菜单 (文件 / 会话 / 视图 / 工具 / 帮助)"
                onClick={() => setUnifiedMenuOpen((v) => !v)}
                className="h-[26px] px-2 rounded-[6px] flex items-center gap-1 text-[11.5px] font-medium hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
                style={{
                  background: unifiedMenuOpen ? 'var(--bg-toolbar-hover)' : 'transparent',
                  color: 'var(--text-primary)',
                }}
              >
                <Menu size={13.5} />
                <span className="hidden md:inline">菜单</span>
              </button>

              {unifiedMenuOpen && (
                <div className="tg-menu-glass tg-sheet-in absolute left-0 top-full mt-1.5 z-50 w-[268px] rounded-[10px] overflow-hidden">
                  <div
                    className="p-1.5 flex items-center gap-0.5 border-b"
                    style={{ borderColor: 'var(--border-light)' }}
                  >
                    {navMenus.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() =>
                          setUnifiedMenuCat(
                            cat.id as 'file' | 'session' | 'view' | 'tools' | 'help'
                          )
                        }
                        className={`flex-1 h-[24px] rounded-[5px] text-[11px] font-medium transition-colors cursor-pointer ${
                          unifiedMenuCat === cat.id
                            ? 'bg-[var(--accent)] text-white'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-toolbar-hover)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                  <div className="p-1 max-h-[320px] overflow-y-auto">
                    {activeCatMenu.items.map((item, idx) =>
                      item.divider ? (
                        <div
                          key={`udiv-${idx}`}
                          className="my-1 mx-2"
                          style={{ borderTop: '1px solid var(--border-light)' }}
                        />
                      ) : (
                        <button
                          type="button"
                          key={item.label}
                          disabled={item.disabled}
                          onClick={() => {
                            if (item.disabled) return;
                            setUnifiedMenuOpen(false);
                            item.action();
                          }}
                          className="tg-menu-item"
                        >
                          <span>{item.label}</span>
                          {item.shortcut && (
                            <span className="text-[10.5px] opacity-65 font-mono">
                              {item.shortcut}
                            </span>
                          )}
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="toggle-sidebar-btn"
              onClick={toggleSidebar}
              title={`切换左侧边栏 (${formatActionShortcut('toggle-sidebar', platform)})`}
              className="w-[26px] h-[26px] rounded-[6px] flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
              style={{
                background: !sidebarCollapsed ? 'var(--accent-soft)' : 'transparent',
                color: !sidebarCollapsed ? 'var(--accent)' : 'var(--text-secondary)',
              }}
            >
              <PanelLeft size={14.5} />
            </button>
          </div>

          {/* Center: Unified Floating Tab Strip */}
          <TabStrip unified />

          {/* Right: Compact Search + Update Pill + Cloud Sync + Theme + Settings + Lock + Caption */}
          <div className="wails-nodrag flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="menubar-quick-search-btn"
              onClick={() => setCommandPaletteOpen(true)}
              title={`快速搜索 (${formatActionShortcut('command-palette', platform)})`}
              className="flex items-center gap-1.5 px-2.5 h-6 rounded-full text-[11px] font-medium hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
              style={{
                background: 'var(--bg-toolbar-hover)',
                color: 'var(--text-secondary)',
              }}
            >
              <Search size={12} />
              <span className="hidden lg:inline">搜索</span>
              <kbd className="hidden xl:inline text-[10px] font-mono opacity-75">
                {formatActionShortcut('command-palette', platform)}
              </kbd>
            </button>

            {renderUpdateBadge()}
            {renderCloudSyncPill(true)}

            <button
              type="button"
              data-testid="theme-toggle-btn"
              onClick={handleToggleTheme}
              title={isDarkTheme ? '切换为浅色外观' : '切换为深色外观'}
              className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
              style={{ color: 'var(--text-secondary)' }}
            >
              {isDarkTheme ? <Sun size={13} /> : <Moon size={13} />}
            </button>

            <button
              type="button"
              data-testid="open-preferences-btn"
              onClick={() => setSettingsOpen(true)}
              title={`偏好设置 (${formatActionShortcut('open-settings', platform)})`}
              className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Settings size={13} />
            </button>

            <button
              type="button"
              data-testid="lock-vault-btn"
              onClick={() => void lock()}
              title={`锁定保险库 (${formatActionShortcut('lock-vault', platform)})`}
              className="w-6 h-6 rounded-full flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Lock size={12.5} />
            </button>

            {platform !== 'darwin' && (
              <WindowsCaptionButtons maximized={maximized} onToggleMaximize={handleToggleMaximize} />
            )}
          </div>
        </div>
      </header>
    );
  }

  return (
    <header
      style={{
        background: 'var(--bg-chrome)',
        borderBottom: '1px solid var(--border)',
      }}
      className="relative z-30 shrink-0 select-none"
    >
      {/* Row 1: 32px Menubar */}
      <div
        onDoubleClick={(e) => {
          if (platform === 'darwin') return;
          if ((e.target as HTMLElement).closest('.wails-nodrag')) return;
          handleToggleMaximize();
        }}
        style={{
          background: 'var(--bg-menubar)',
          borderBottom: '1px solid var(--border-light)',
          paddingLeft:
            platform === 'darwin'
              ? `${Math.ceil(78 / Math.max(0.75, uiZoom))}px`
              : undefined,
        }}
        className="wails-drag h-8 flex items-center justify-between px-3 gap-2"
      >
        {/* Left: Brand + Dropdown Menus */}
        <div ref={menuRef} className="wails-nodrag flex items-center gap-0.5 shrink-0">
          <div className="flex items-center gap-2 pr-2.5 mr-1">
            <img
              src="./favicon.png"
              alt="TermGod"
              className="w-[18px] h-[18px] rounded-[4.5px] object-contain shrink-0"
            />
            <span className="font-semibold text-[12.5px] tracking-tight text-[var(--text-primary)]">
              TermGod
            </span>
          </div>

          {!locked &&
            navMenus.map((m) => (
              <div key={m.id} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setConnDropdownOpen(false);
                    setShellDropdownOpen(false);
                    setMoreOpen(false);
                    setOpenMenu(openMenu === m.id ? null : m.id);
                  }}
                  onMouseEnter={() => {
                    if (openMenu !== null && openMenu !== m.id) {
                      setOpenMenu(m.id);
                    }
                  }}
                  className="px-2.5 py-0.5 rounded-[6px] text-[12px] font-medium cursor-pointer hover:bg-[var(--bg-toolbar-hover)] transition-colors"
                  style={{
                    background: openMenu === m.id ? 'var(--bg-toolbar-hover)' : 'transparent',
                    color: 'var(--text-primary)',
                  }}
                >
                  {m.label}
                </button>
                {openMenu === m.id && (
                  <div className="tg-glass tg-sheet-in absolute left-0 top-full mt-1 z-50 min-w-[228px] rounded-[10px] p-1">
                    {m.items.map((item, idx) =>
                      item.divider ? (
                        <div
                          key={`div-${idx}`}
                          className="my-1 mx-2"
                          style={{ borderTop: '1px solid var(--border-light)' }}
                        />
                      ) : (
                        <button
                          type="button"
                          key={item.label}
                          disabled={item.disabled}
                          onClick={() => {
                            if (item.disabled) return;
                            setOpenMenu(null);
                            item.action();
                          }}
                          className="tg-menu-item"
                        >
                          <span>{item.label}</span>
                          {item.shortcut && (
                            <span className="text-[10.5px] opacity-65 font-mono">
                              {item.shortcut}
                            </span>
                          )}
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            ))}
        </div>

        {/* Center: Active Host / Session Status Pill */}
        <div
          className="text-[11px] truncate px-3 py-0.5 rounded-full pointer-events-none flex items-center gap-1.5 max-w-[340px]"
          style={{
            background: activeHost || activeTab ? 'var(--bg-toolbar-hover)' : 'transparent',
            border: activeHost?.color
              ? `1px solid color-mix(in srgb, ${activeHost.color} 35%, transparent)`
              : '1px solid transparent',
            color: 'var(--text-secondary)',
          }}
        >
          {activeHost && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: activeHost.color || 'var(--accent)' }}
            />
          )}
          <span className="truncate font-medium">
            {activeTab
              ? activeTab.title
              : activeHost
                ? `${activeHost.label} (${activeHost.username}@${activeHost.address})`
                : 'TermGod 终端工作台'}
          </span>
        </div>

        {/* Right: Pill Buttons + Native Windows Controls */}
        <div className="wails-nodrag flex items-center gap-1.5 shrink-0">
          {!locked && (
            <>
              {renderUpdateBadge()}
              {renderCloudSyncPill(false)}

              <button
                type="button"
                data-testid="menubar-quick-search-btn"
                onClick={() => setCommandPaletteOpen(true)}
                title={`快速搜索 (${formatActionShortcut('command-palette', platform)})`}
                className="flex items-center gap-1 px-2.5 h-6 rounded-full text-[11px] font-medium hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
                style={{
                  background: 'var(--bg-toolbar-hover)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Search size={12} />
                <span className="hidden sm:inline">快速搜索</span>
              </button>

              <button
                type="button"
                data-testid="open-preferences-btn"
                onClick={() => setSettingsOpen(true)}
                title={`偏好设置 (${formatActionShortcut('open-settings', platform)})`}
                className="flex items-center gap-1 px-2.5 h-6 rounded-full text-[11px] font-medium hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
                style={{
                  background: 'var(--bg-toolbar-hover)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Settings size={12} />
                <span>设置</span>
              </button>

              <button
                type="button"
                data-testid="theme-toggle-btn"
                onClick={handleToggleTheme}
                title={isDarkTheme ? '切换为浅色外观' : '切换为深色外观'}
                className="flex items-center gap-1 px-2.5 h-6 rounded-full text-[11px] font-medium hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
                style={{
                  background: 'var(--bg-toolbar-hover)',
                  color: 'var(--text-secondary)',
                }}
              >
                {isDarkTheme ? <Sun size={12} /> : <Moon size={12} />}
                <span>{isDarkTheme ? '浅色' : '深色'}</span>
              </button>

              <button
                type="button"
                data-testid="lock-vault-btn"
                onClick={() => void lock()}
                title={`锁定保险库 (${formatActionShortcut('lock-vault', platform)})`}
                className="flex items-center gap-1 px-2.5 h-6 rounded-full text-[11px] font-medium hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
                style={{
                  background: 'var(--bg-toolbar-hover)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Lock size={11.5} />
                <span className="hidden md:inline">锁定</span>
              </button>
            </>
          )}

          {platform !== 'darwin' && (
            <WindowsCaptionButtons maximized={maximized} onToggleMaximize={handleToggleMaximize} />
          )}
        </div>
      </div>

      {/* Row 2: 54px Unified Pro Toolbar (hidden only when locked) */}
      {!locked && (
        <div
          style={{ background: 'var(--bg-toolbar)' }}
          className="h-[54px] flex items-center justify-between px-3 gap-2 overflow-visible"
        >
          {/* Fixed Left Primary: 新建连接 ▾ + 本地终端 ▾ */}
          <div className="flex items-center gap-1 shrink-0">
            <div ref={connMenuRef} className="relative shrink-0">
              <button
                type="button"
                data-testid="toolbar-new-connection-btn"
                onClick={() => {
                  setOpenMenu(null);
                  setShellDropdownOpen(false);
                  setMoreOpen(false);
                  setConnDropdownOpen((v) => !v);
                }}
                className={`tg-toolbar-btn primary ${connDropdownOpen ? 'active' : ''}`.trim()}
              >
                <span className="tg-toolbar-icon gap-0.5">
                  <Server size={18} strokeWidth={1.65} />
                  <ChevronDown size={10} className="opacity-65 -ml-0.5" />
                </span>
                <span className="tg-toolbar-label">新建连接</span>
              </button>

              {connDropdownOpen && (
                <div className="tg-glass tg-sheet-in absolute left-0 top-full mt-1 z-50 w-[215px] rounded-[10px] p-1">
                  <div
                    className="px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
                    style={{ color: 'var(--text-tertiary)' }}
                  >
                    连接与主机管理
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setConnDropdownOpen(false);
                      setActiveTab('vault');
                      openInspector({ type: 'host', isNew: true });
                    }}
                    className="tg-menu-item"
                  >
                    <span className="flex items-center gap-2">
                      <Plus size={14} className="text-[var(--accent)]" />
                      <span>新建 SSH 主机</span>
                    </span>
                    <span className="text-[10.5px] opacity-65 font-mono">
                      {formatActionShortcut('new-host', platform)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConnDropdownOpen(false);
                      void handleImportSSH();
                    }}
                    className="tg-menu-item"
                  >
                    <span className="flex items-center gap-2">
                      <Upload size={14} className="opacity-75" />
                      <span>导入 ~/.ssh/config</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConnDropdownOpen(false);
                      setActiveTab('vault');
                      openInspector({ type: 'group', isNew: true });
                    }}
                    className="tg-menu-item"
                  >
                    <span className="flex items-center gap-2">
                      <FolderPlus size={14} className="opacity-75" />
                      <span>新建主机分组</span>
                    </span>
                  </button>
                </div>
              )}
            </div>

            <div ref={shellMenuRef} className="relative shrink-0">
              <button
                type="button"
                data-testid="toolbar-local-terminal-btn"
                title={`启动本地终端 (${formatActionShortcut('new-local-terminal', platform)})`}
                onClick={() => {
                  setOpenMenu(null);
                  setConnDropdownOpen(false);
                  setMoreOpen(false);
                  setShellDropdownOpen((v) => !v);
                }}
                className={`tg-toolbar-btn ${shellDropdownOpen ? 'active' : ''}`.trim()}
              >
                <span className="tg-toolbar-icon gap-0.5">
                  <Terminal size={18} strokeWidth={1.65} />
                  <ChevronDown size={10} className="opacity-65 -ml-0.5" />
                </span>
                <span className="tg-toolbar-label">本地终端</span>
              </button>

              {shellDropdownOpen && (
                <div className="tg-glass tg-sheet-in absolute left-0 top-full mt-1 z-50 w-[230px] rounded-[10px] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShellDropdownOpen(false);
                      void openLocalTab();
                    }}
                    className="tg-menu-item font-medium"
                  >
                    <span className="flex items-center gap-2">
                      <Terminal size={14} className="text-[var(--accent)]" />
                      <span>默认系统终端</span>
                    </span>
                    <span className="text-[10.5px] opacity-65 font-mono">
                      {formatActionShortcut('new-local-terminal', platform)}
                    </span>
                  </button>
                  {shells.length > 0 && (
                    <>
                      <div
                        className="my-1 mx-2"
                        style={{ borderTop: '1px solid var(--border-light)' }}
                      />
                      <div
                        className="px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
                        style={{ color: 'var(--text-tertiary)' }}
                      >
                        选择 Shell 环境
                      </div>
                      {shells.map((sh) => (
                        <button
                          key={sh.id}
                          type="button"
                          onClick={() => {
                            setShellDropdownOpen(false);
                            void openLocalTab(sh.path);
                          }}
                          className="tg-menu-item"
                        >
                          <span className="truncate">{sh.name}</span>
                          <span className="text-[10px] font-mono uppercase opacity-65 shrink-0">
                            {sh.kind}
                          </span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="h-6 shrink-0" style={{ borderLeft: '1px solid var(--border)' }} />

          {/* Middle Scrollable Action Strip */}
          <div className="flex-1 min-w-0 flex items-center gap-0.5 h-full">
            {canScrollLeft && (
              <button
                type="button"
                onClick={() => toolbarScrollRef.current?.scrollBy({ left: -200, behavior: 'smooth' })}
                title="向左滚动工具栏"
                className="w-5 h-8 rounded-[5px] flex items-center justify-center shrink-0 hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronLeft size={13} />
              </button>
            )}

            <div
              ref={toolbarScrollRef}
              onScroll={updateToolbarScroll}
              onWheel={(e) => {
                if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                  e.currentTarget.scrollLeft += e.deltaY;
                }
              }}
              className="tg-no-scrollbar flex-1 min-w-0 flex items-center gap-0.5 overflow-x-auto overflow-y-hidden h-full py-1"
            >
              <ToolbarBtn
                testId="toolbar-sftp-btn"
                icon={<FolderSync size={18} />}
                label="SFTP 文件"
                active={
                  activeTab?.kind === 'sftp' ||
                  (activeTabId === 'vault' && activeSection === 'sftp')
                }
                onClick={() => {
                  if (activeHost && activeTab?.kind !== 'sftp') {
                    openSFTPTab(activeHost.id);
                  } else {
                    setActiveTab('vault');
                    setActiveSection('sftp');
                  }
                }}
              />

              <ToolbarBtn
                testId="toolbar-batch-btn"
                icon={<PlaySquare size={18} />}
                label="批量执行"
                active={activeTabId === 'vault' && activeSection === 'batch'}
                onClick={() => {
                  setActiveTab('vault');
                  setActiveSection('batch');
                }}
              />

              <ToolbarBtn
                testId="toolbar-keychain-btn"
                icon={<KeyRound size={18} />}
                label="密钥库"
                active={activeTabId === 'vault' && activeSection === 'keychain'}
                onClick={() => {
                  setActiveTab('vault');
                  setActiveSection('keychain');
                }}
              />

              <ToolbarBtn
                testId="toolbar-tunnels-btn"
                icon={<Network size={18} />}
                label="端口转发"
                active={activeTabId === 'vault' && activeSection === 'tunnels'}
                onClick={() => {
                  setActiveTab('vault');
                  setActiveSection('tunnels');
                }}
              />

              <ToolbarBtn
                testId="toolbar-snippets-btn"
                icon={<Code2 size={18} />}
                label="命令片段"
                active={activeTabId === 'vault' && activeSection === 'snippets'}
                onClick={() => {
                  setActiveTab('vault');
                  setActiveSection('snippets');
                }}
              />

              <ToolbarBtn
                testId="toolbar-nettools-btn"
                icon={<Radar size={18} />}
                label="网络工具"
                title="TCP Ping 监控、端口扫描、DNS 查询与本机网卡"
                active={activeTabId === 'vault' && activeSection === 'nettools'}
                onClick={() => {
                  setActiveTab('vault');
                  setActiveSection('nettools');
                }}
              />

              <div className="h-6 mx-1 shrink-0" style={{ borderLeft: '1px solid var(--border)' }} />

              <ToolbarBtn
                testId="toolbar-split-v-btn"
                icon={<Columns2 size={18} />}
                label="纵分屏"
                title={`向右纵分屏 (${formatActionShortcut('split-vertical', platform)})`}
                disabled={!isTerminalTab || !activeTab?.activePaneId}
                onClick={() => {
                  if (activeTab?.activePaneId) {
                    void splitPane(activeTab.id, activeTab.activePaneId, 'vertical');
                  }
                }}
              />

              <ToolbarBtn
                testId="toolbar-split-h-btn"
                icon={<Rows2 size={18} />}
                label="横分屏"
                title={`向下横分屏 (${formatActionShortcut('split-horizontal', platform)})`}
                disabled={!isTerminalTab || !activeTab?.activePaneId}
                onClick={() => {
                  if (activeTab?.activePaneId) {
                    void splitPane(activeTab.id, activeTab.activePaneId, 'horizontal');
                  }
                }}
              />

              <ToolbarBtn
                testId="toolbar-broadcast-btn"
                icon={<Radio size={18} />}
                label="广播输入"
                title={`广播输入到所有分屏 (${formatActionShortcut('toggle-broadcast', platform)})`}
                disabled={!isTerminalTab || activeLeafCount < 1}
                active={Boolean(isTerminalTab && activeTab?.broadcastEnabled)}
                onClick={() => {
                  if (activeTab) toggleBroadcast(activeTab.id);
                }}
              />

              {isTerminalTab && (
                <>
                  <div
                    className="h-6 mx-1 shrink-0"
                    style={{ borderLeft: '1px solid var(--border)' }}
                  />
                  <ToolbarBtn
                    testId="toolbar-session-files-btn"
                    icon={<FolderOpen size={18} />}
                    label="内嵌文件"
                    title="显示/隐藏会话内嵌文件面板"
                    active={sessionFilesOpen}
                    onClick={toggleSessionFiles}
                  />
                  <ToolbarBtn
                    testId="toolbar-session-monitor-btn"
                    icon={<Activity size={18} />}
                    label="系统监控"
                    title="显示/隐藏实时资源监控"
                    active={sessionRightDrawer === 'monitor'}
                    onClick={() => toggleSessionRightDrawer('monitor')}
                  />
                  <ToolbarBtn
                    testId="toolbar-session-ai-btn"
                    icon={<Sparkles size={18} />}
                    label="AI 助手"
                    title="显示/隐藏 Warp 风格 AI 命令生成与报错诊断"
                    active={sessionRightDrawer === 'ai'}
                    onClick={() => toggleSessionRightDrawer('ai')}
                  />
                  <ToolbarBtn
                    testId="toolbar-session-snippets-btn"
                    icon={<Zap size={18} />}
                    label="快捷命令"
                    title="显示/隐藏右侧快捷命令抽屉"
                    active={sessionRightDrawer === 'snippets'}
                    onClick={() => toggleSessionRightDrawer('snippets')}
                  />
                  <ToolbarBtn
                    testId="toolbar-session-history-btn"
                    icon={<History size={18} />}
                    label="历史命令"
                    title="显示/隐藏全局去重命令历史"
                    active={sessionRightDrawer === 'history'}
                    onClick={() => toggleSessionRightDrawer('history')}
                  />
                  <ToolbarBtn
                    testId="toolbar-session-notes-btn"
                    icon={<BookOpen size={18} />}
                    label="主机笔记"
                    title="显示/隐藏主机 Markdown 笔记"
                    active={sessionRightDrawer === 'notes'}
                    onClick={() => toggleSessionRightDrawer('notes')}
                  />
                </>
              )}
            </div>

            {canScrollRight && (
              <button
                type="button"
                onClick={() => toolbarScrollRef.current?.scrollBy({ left: 200, behavior: 'smooth' })}
                title="向右滚动工具栏"
                className="w-5 h-8 rounded-[5px] flex items-center justify-center shrink-0 hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronRight size={13} />
              </button>
            )}
          </div>

          {/* 更多 Dropdown */}
          <div ref={moreMenuRef} className="relative shrink-0">
            <ToolbarBtn
              testId="toolbar-more-btn"
              icon={<MoreHorizontal size={18} />}
              label="更多"
              active={
                moreOpen || (activeTabId === 'vault' && activeSection === 'known-hosts')
              }
              onClick={() => {
                setOpenMenu(null);
                setConnDropdownOpen(false);
                setShellDropdownOpen(false);
                setMoreOpen((v) => !v);
              }}
            />

            {moreOpen && (
              <div className="tg-glass tg-sheet-in absolute right-0 top-full mt-1 z-50 rounded-[10px] p-1 w-[212px]">
                <div
                  className="px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  安全与布局
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setActiveTab('vault');
                    setActiveSection('known-hosts');
                  }}
                  className="tg-menu-item"
                >
                  <span className="flex items-center gap-2">
                    <ShieldCheck size={14} className="opacity-80" />
                    <span>已知主机指纹</span>
                  </span>
                  {activeTabId === 'vault' && activeSection === 'known-hosts' && (
                    <Check size={12} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setSettingsOpen(true);
                  }}
                  className="tg-menu-item"
                >
                  <span className="flex items-center gap-2">
                    <HelpCircle size={14} className="opacity-80" />
                    <span>导入 / 导出加密库 (.tgod)</span>
                  </span>
                </button>
                <div
                  className="my-1 mx-2"
                  style={{ borderTop: '1px solid var(--border-light)' }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    toggleSidebar();
                  }}
                  className="tg-menu-item"
                >
                  <span className="flex items-center gap-2">
                    <PanelLeft size={14} className="opacity-80" />
                    <span>{sidebarCollapsed ? '显示左侧栏' : '隐藏左侧栏'}</span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    toggleInfoPane();
                  }}
                  className="tg-menu-item"
                >
                  <span className="flex items-center gap-2">
                    <PanelRight size={14} className="opacity-80" />
                    <span>{showInfoPane ? '隐藏右侧信息面板' : '显示右侧信息面板'}</span>
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Fixed Right Strip: Quick Search + Sidebar + Vault + Info */}
          <div
            className="flex items-center gap-1 shrink-0 pl-2"
            style={{ borderLeft: '1px solid var(--border-light)' }}
          >
            <button
              type="button"
              data-testid="toolbar-quick-search-btn"
              onClick={() => setCommandPaletteOpen(true)}
              className="flex items-center gap-1.5 px-2.5 h-7 rounded-[7px] text-[11.5px] cursor-pointer hover:border-[var(--accent)] transition-colors"
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                color: 'var(--text-tertiary)',
              }}
            >
              <Search size={12} />
              <span className="hidden xl:inline">快速搜索</span>
              <kbd
                className="text-[10px] px-1.5 py-0.2 rounded-[4px] font-mono"
                style={{
                  background: 'var(--bg-tab-inactive)',
                  border: '0.5px solid var(--border-light)',
                }}
              >
                {formatActionShortcut('command-palette', platform)}
              </kbd>
            </button>

            <ToolbarBtn
              testId="toggle-sidebar-btn"
              icon={<PanelLeft size={17} />}
              label="侧栏"
              title={`侧栏 (${formatActionShortcut('toggle-sidebar', platform)})`}
              active={!sidebarCollapsed}
              onClick={toggleSidebar}
            />

            <ToolbarBtn
              testId="toolbar-vault-btn"
              icon={<Layers size={17} />}
              label="工作台"
              active={activeTabId === 'vault'}
              onClick={() => setActiveTab('vault')}
            />

            <ToolbarBtn
              testId="toggle-info-pane-btn"
              icon={<PanelRight size={17} />}
              label="信息"
              title="右侧信息检查器"
              active={showInfoPane}
              onClick={toggleInfoPane}
            />
          </div>
        </div>
      )}
    </header>
  );
}
