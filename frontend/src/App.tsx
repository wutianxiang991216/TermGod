import { useEffect, useState } from 'react';
import { backend } from '@/lib/backend';
import { applyTypographySettings } from '@/lib/fonts';
import { isMacPlatform, matchesModShortcut } from '@/lib/shortcuts';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import { ActivityRail } from '@/components/chrome/ActivityRail';
import { CommandPalette } from '@/components/chrome/CommandPalette';
import { ContextMenu } from '@/components/chrome/ContextMenu';
import { HostKeyTrustSheet } from '@/components/chrome/HostKeyTrustSheet';
import { LockScreen } from '@/components/chrome/LockScreen';
import { Sidebar } from '@/components/chrome/Sidebar';
import { SnippetParamsModal } from '@/components/chrome/SnippetParamsModal';
import { StatusBar } from '@/components/chrome/StatusBar';
import { TabBar } from '@/components/chrome/TabBar';
import { TitleBar } from '@/components/chrome/TitleBar';
import { ToastContainer } from '@/components/chrome/ToastContainer';
import { UpdateModal } from '@/components/chrome/UpdateModal';
import { GroupModal } from '@/components/views/GroupModal';
import { HostInspector } from '@/components/views/HostInspector';
import { HostsView } from '@/components/views/HostsView';
import { KeychainView } from '@/components/views/KeychainView';
import { KnownHostsView } from '@/components/views/KnownHostsView';
import { NetToolsView } from '@/components/views/NetToolsView';
import { SettingsSheet } from '@/components/views/SettingsSheet';
import { SnippetsView } from '@/components/views/SnippetsView';
import { TunnelsView } from '@/components/views/TunnelsView';
import { BatchExecView } from '@/components/views/BatchExecView';
import { TerminalWorkspace } from '@/components/terminal/TerminalWorkspace';
import { SFTPView } from '@/components/sftp/SFTPView';
import { FilePreviewTab } from '@/components/sftp/FilePreviewTab';

export default function App() {
  const initialize = useVaultStore((s) => s.initialize);
  const initialized = useVaultStore((s) => s.initialized);
  const locked = useVaultStore((s) => s.vaultState.locked);
  const settings = useVaultStore((s) => s.settings);
  const lock = useVaultStore((s) => s.lock);

  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const platform = useWorkspaceStore((s) => s.platform);
  const detectAndSetPlatform = useWorkspaceStore((s) => s.detectAndSetPlatform);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openLocalTab = useWorkspaceStore((s) => s.openLocalTab);
  const closePane = useWorkspaceStore((s) => s.closePane);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const splitPane = useWorkspaceStore((s) => s.splitPane);
  const toggleBroadcast = useWorkspaceStore((s) => s.toggleBroadcast);

  const activeSection = useUIStore((s) => s.activeSection);
  const sidebarCollapsed = useUIStore((s) => s.sidebarCollapsed);
  const sidebarWidth = useUIStore((s) => s.sidebarWidth);
  const setSidebarWidth = useUIStore((s) => s.setSidebarWidth);
  const uiZoom = useUIStore((s) => s.uiZoom);
  const zoomIn = useUIStore((s) => s.zoomIn);
  const zoomOut = useUIStore((s) => s.zoomOut);
  const resetZoom = useUIStore((s) => s.resetZoom);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const openInspector = useUIStore((s) => s.openInspector);
  const commandPaletteOpen = useUIStore((s) => s.commandPaletteOpen);
  const setCommandPaletteOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const settingsOpen = useUIStore((s) => s.settingsOpen);
  const setSettingsOpen = useUIStore((s) => s.setSettingsOpen);
  const setHostKeyChallenge = useUIStore((s) => s.setHostKeyChallenge);
  const autoCheckUpdates = useUIStore((s) => s.autoCheckUpdates);
  const loadAppVersionInfo = useUIStore((s) => s.loadAppVersionInfo);
  const checkForUpdates = useUIStore((s) => s.checkForUpdates);
  const setUpdateStatus = useUIStore((s) => s.setUpdateStatus);

  const [resizingSidebar, setResizingSidebar] = useState(false);

  // Boot vault, platform & updater listener
  useEffect(() => {
    void initialize();
    void detectAndSetPlatform();
    void loadAppVersionInfo();
    const unsubHostKey = backend.onHostKeyChallenge((challenge) => {
      setHostKeyChallenge(challenge);
    });
    const unsubUpdater = backend.onUpdaterStatus((status) => {
      setUpdateStatus(status);
    });
    return () => {
      unsubHostKey();
      unsubUpdater();
    };
  }, [initialize, detectAndSetPlatform, loadAppVersionInfo, setHostKeyChallenge, setUpdateStatus]);

  // Silent startup update check after 3 seconds
  useEffect(() => {
    if (!initialized || !autoCheckUpdates) return;
    const timer = window.setTimeout(() => {
      void checkForUpdates(false, true);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [initialized, autoCheckUpdates, checkForUpdates]);

  // Apply SQLGod light-first / dark theme, accent color, and vibrancy attributes
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const resolvedDark =
        settings.appearance === 'dark' ||
        (settings.appearance === 'system' && mq.matches);
      root.setAttribute('data-theme', resolvedDark ? 'dark' : 'light');
      root.setAttribute('data-accent', settings.accentColor || 'blue');
      root.setAttribute('data-vibrancy', String(settings.vibrancy ?? true));
    };

    applyTheme();
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [settings.appearance, settings.accentColor, settings.vibrancy]);

  // Apply custom UI & Mono typography settings immediately
  useEffect(() => {
    applyTypographySettings(settings);
  }, [settings.uiFontFamily, settings.uiFontSize, settings.fontFamily]);

  // Apply UI Zoom (75% - 150%) and notify ResizeObservers
  useEffect(() => {
    document.documentElement.style.zoom = uiZoom === 1 ? '' : String(uiZoom);
    const raf = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [uiZoom]);

  // Global keyboard shortcuts (preserving Windows/Linux shell Ctrl sequences inside terminal)
  useEffect(() => {
    const mac = isMacPlatform(platform);

    const onKeyDown = (e: KeyboardEvent) => {
      if (locked) return;

      const targetEl = e.target;
      const inTerminal = targetEl instanceof Element && Boolean(targetEl.closest('.xterm'));

      // Command Palette: Cmd+K (macOS) | Ctrl+Shift+P / Ctrl+Shift+K (anywhere) or Ctrl+K (outside terminal)
      if (
        (mac && matchesModShortcut(e, 'k', { platform })) ||
        (!mac &&
          (matchesModShortcut(e, 'p', { shift: true, platform }) ||
            matchesModShortcut(e, 'k', { shift: true, platform }) ||
            (!inTerminal && matchesModShortcut(e, 'k', { platform }))))
      ) {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
        return;
      }

      if (matchesModShortcut(e, ',', { platform })) {
        e.preventDefault();
        setSettingsOpen(!settingsOpen);
        return;
      }

      // UI Zoom shortcuts (Cmd/Ctrl + '=', '-', '0')
      if (!inTerminal && (matchesModShortcut(e, '=', { platform }) || matchesModShortcut(e, '+', { shift: true, platform }))) {
        e.preventDefault();
        zoomIn();
        return;
      }
      if (!inTerminal && matchesModShortcut(e, '-', { platform })) {
        e.preventDefault();
        zoomOut();
        return;
      }
      if (!inTerminal && matchesModShortcut(e, '0', { platform })) {
        e.preventDefault();
        resetZoom();
        return;
      }

      if (matchesModShortcut(e, 's', { shift: true, platform })) {
        e.preventDefault();
        toggleSidebar();
        return;
      }

      if (matchesModShortcut(e, 'b', { shift: true, platform })) {
        const activeTab = tabs.find((t) => t.id === activeTabId && t.kind === 'terminal');
        if (activeTab) {
          e.preventDefault();
          toggleBroadcast(activeTab.id);
        }
        return;
      }

      // New Local Terminal: Cmd+T (macOS) | Ctrl+Shift+T (anywhere) or Ctrl+T (Vault)
      if (
        (mac && matchesModShortcut(e, 't', { platform })) ||
        (!mac &&
          (matchesModShortcut(e, 't', { shift: true, platform }) ||
            (!inTerminal && matchesModShortcut(e, 't', { platform }))))
      ) {
        e.preventDefault();
        void openLocalTab();
        return;
      }

      // Close Tab/Pane: Cmd+W (macOS) | Ctrl+Shift+W (anywhere) or Ctrl+W (Vault)
      if (
        (mac && matchesModShortcut(e, 'w', { platform })) ||
        (!mac &&
          (matchesModShortcut(e, 'w', { shift: true, platform }) ||
            (!inTerminal && matchesModShortcut(e, 'w', { platform }))))
      ) {
        if (activeTabId !== 'vault') {
          e.preventDefault();
          const activeTab = tabs.find((t) => t.id === activeTabId);
          if (activeTab?.kind === 'terminal' && activeTab.activePaneId) {
            void closePane(activeTab.id, activeTab.activePaneId);
          } else {
            void closeTab(activeTabId);
          }
        }
        return;
      }

      // Split Right (Vertical): Cmd+D (macOS) | Ctrl+Shift+D or Alt+Shift+D (Windows/Linux)
      if (
        (mac && matchesModShortcut(e, 'd', { platform })) ||
        (!mac &&
          (matchesModShortcut(e, 'd', { shift: true, platform }) ||
            (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'd')))
      ) {
        const activeTab = tabs.find((t) => t.id === activeTabId && t.kind === 'terminal');
        if (activeTab?.activePaneId) {
          e.preventDefault();
          void splitPane(activeTab.id, activeTab.activePaneId, 'vertical');
        }
        return;
      }

      // Split Down (Horizontal): Shift+Cmd+D (macOS) | Ctrl+Shift+E or Alt+Shift+H (Windows/Linux)
      if (
        (mac && matchesModShortcut(e, 'd', { shift: true, platform })) ||
        (!mac &&
          (matchesModShortcut(e, 'e', { shift: true, platform }) ||
            (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'h')))
      ) {
        const activeTab = tabs.find((t) => t.id === activeTabId && t.kind === 'terminal');
        if (activeTab?.activePaneId) {
          e.preventDefault();
          void splitPane(activeTab.id, activeTab.activePaneId, 'horizontal');
        }
        return;
      }

      // New Host: Cmd+N (macOS) | Ctrl+N (Vault)
      if ((mac || !inTerminal) && matchesModShortcut(e, 'n', { platform })) {
        e.preventDefault();
        setActiveTab('vault');
        openInspector({ type: 'host', isNew: true });
        return;
      }

      // Lock Vault: Cmd+L (macOS) | Ctrl+Alt+L (anywhere) or Ctrl+L (Vault)
      if (
        (mac && matchesModShortcut(e, 'l', { platform })) ||
        (!mac &&
          (matchesModShortcut(e, 'l', { alt: true, platform }) ||
            (!inTerminal && matchesModShortcut(e, 'l', { platform }))))
      ) {
        e.preventDefault();
        void lock();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    locked,
    platform,
    tabs,
    activeTabId,
    commandPaletteOpen,
    settingsOpen,
    setCommandPaletteOpen,
    setSettingsOpen,
    zoomIn,
    zoomOut,
    resetZoom,
    toggleSidebar,
    toggleBroadcast,
    openLocalTab,
    closePane,
    closeTab,
    splitPane,
    setActiveTab,
    openInspector,
    lock,
  ]);

  const startResizeSidebar = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    setResizingSidebar(true);

    const onMove = (moveEvent: MouseEvent) => {
      const delta = (moveEvent.clientX - startX) / Math.max(0.75, uiZoom);
      setSidebarWidth(startWidth + delta);
    };
    const onUp = () => {
      setResizingSidebar(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const renderVaultSection = () => {
    switch (activeSection) {
      case 'hosts':
        return <HostsView />;
      case 'sftp':
        return <SFTPView isActive={activeTabId === 'vault' && activeSection === 'sftp'} />;
      case 'batch':
        return <BatchExecView />;
      case 'keychain':
        return <KeychainView />;
      case 'tunnels':
        return <TunnelsView />;
      case 'snippets':
        return <SnippetsView />;
      case 'nettools':
        return <NetToolsView />;
      case 'known-hosts':
        return <KnownHostsView />;
      default:
        return <HostsView />;
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--bg-surface)] text-[var(--text-primary)] overflow-hidden">
      <TitleBar />

      {resizingSidebar && (
        <div className="fixed inset-0 z-50 cursor-col-resize select-none" />
      )}

      {!initialized ? (
        <div className="flex-1 flex items-center justify-center text-[12.5px] text-apple-secondary">
          正在初始化加密保险库...
        </div>
      ) : locked ? (
        <LockScreen />
      ) : (
        <div className="flex-1 flex min-h-0 overflow-hidden relative">
          <ActivityRail />
          {!sidebarCollapsed && (
            <>
              <Sidebar />
              <div
                data-testid="sidebar-resizer"
                onMouseDown={startResizeSidebar}
                onDoubleClick={() => setSidebarWidth(236)}
                title="拖动调整侧栏宽度，双击重置"
                className="w-1 cursor-col-resize hover:bg-[var(--accent)] transition-colors shrink-0"
              />
            </>
          )}

          {/* Center Workspace (classic mode renders separate Row-3 TabBar; unified mode merges tabs into TitleBar) */}
          <main className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
            {settings.layoutMode === 'classic' && <TabBar />}

            <div className="flex-1 flex min-h-0 overflow-hidden relative">
              {/* Vault Workspace */}
              <div
                className={`flex-1 flex min-w-0 min-h-0 overflow-hidden ${
                  activeTabId === 'vault' ? 'flex' : 'hidden'
                }`}
              >
                {renderVaultSection()}
                <HostInspector />
              </div>

              {/* Open Terminal, SFTP, and File Preview Tabs (kept mounted) */}
              {tabs.map((tab) => {
                const isActive = activeTabId === tab.id;
                return (
                  <div
                    key={tab.id}
                    className={`flex-1 flex min-w-0 min-h-0 overflow-hidden ${
                      isActive ? 'flex' : 'hidden'
                    }`}
                  >
                    {tab.kind === 'terminal' ? (
                      <TerminalWorkspace tab={tab} isActive={isActive} />
                    ) : tab.kind === 'sftp' ? (
                      <SFTPView hostId={tab.hostId} tab={tab} isActive={isActive} />
                    ) : (
                      <FilePreviewTab tab={tab} />
                    )}
                  </div>
                );
              })}
            </div>
          </main>
        </div>
      )}

      <StatusBar />

      {/* Global Overlays & Sheets */}
      <CommandPalette />
      <SettingsSheet />
      <UpdateModal />
      <SnippetParamsModal />
      <GroupModal />
      <HostKeyTrustSheet />
      <ContextMenu />
      <ToastContainer />
    </div>
  );
}
