import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderSync,
  Layers,
  Plus,
  Radio,
  Search,
  Terminal,
  X,
} from 'lucide-react';
import { formatActionShortcut } from '@/lib/shortcuts';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { collectLeafPanes, useWorkspaceStore } from '@/store/workspaceStore';
import type { WorkspaceTab } from '@/types';

function TabIcon({ tab, isActive }: { tab: WorkspaceTab; isActive: boolean }) {
  const cls = `shrink-0 ${isActive ? 'opacity-90' : 'opacity-65'}`;
  if (tab.kind === 'sftp') {
    return <FolderSync size={13} className={`${cls} text-[var(--sys-teal)]`} />;
  }
  if (tab.kind === 'preview') {
    return <FileText size={13} className={`${cls} text-[var(--accent)]`} />;
  }
  return <Terminal size={13} className={cls} />;
}

export function TabStrip({ unified = false }: { unified?: boolean }) {
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const platform = useWorkspaceStore((s) => s.platform);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openLocalTab = useWorkspaceStore((s) => s.openLocalTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);

  const hosts = useVaultStore((s) => s.hosts);
  const showContextMenu = useUIStore((s) => s.showContextMenu);

  const [allTabsOpen, setAllTabsOpen] = useState(false);
  const [tabSearch, setTabSearch] = useState('');
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const allTabsRef = useRef<HTMLDivElement>(null);

  const updateScrollButtons = useCallback(() => {
    const el = scrollRef.current;
    if (!el) {
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    updateScrollButtons();
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(updateScrollButtons);
    ro.observe(el);
    window.addEventListener('resize', updateScrollButtons);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateScrollButtons);
    };
  }, [tabs.length, updateScrollButtons]);

  useEffect(() => {
    const el = tabRefs.current[activeTabId];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
      const timer = window.setTimeout(updateScrollButtons, 180);
      return () => window.clearTimeout(timer);
    }
  }, [activeTabId, tabs.length, updateScrollButtons]);

  useEffect(() => {
    if (!allTabsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (allTabsRef.current && !allTabsRef.current.contains(e.target as Node)) {
        setAllTabsOpen(false);
        setTabSearch('');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAllTabsOpen(false);
        setTabSearch('');
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [allTabsOpen]);

  const closeOtherTabs = (keepTabId: string) => {
    for (const t of tabs) {
      if (t.id !== keepTabId) {
        void closeTab(t.id);
      }
    }
  };

  const closeAllTabs = () => {
    for (const t of tabs) {
      void closeTab(t.id);
    }
    setActiveTab('vault');
  };

  const openTabContextMenu = (e: React.MouseEvent, tabId: string) => {
    e.preventDefault();
    const isVault = tabId === 'vault';
    showContextMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'close',
          label: '关闭标签页',
          disabled: isVault,
          onSelect: () => void closeTab(tabId),
        },
        {
          id: 'close-others',
          label: '关闭其他标签页',
          disabled: tabs.length === 0 || (isVault && tabs.length === 0),
          onSelect: () => closeOtherTabs(tabId),
        },
        {
          id: 'close-all',
          label: '关闭全部标签页',
          disabled: tabs.length === 0,
          onSelect: closeAllTabs,
        },
      ],
    });
  };

  const filteredTabs = tabs.filter((t) =>
    !tabSearch.trim() ? true : t.title.toLowerCase().includes(tabSearch.trim().toLowerCase())
  );

  return (
    <div
      data-testid={unified ? 'unified-tabstrip' : 'workspace-tabbar'}
      style={
        unified
          ? undefined
          : {
              background: 'var(--bg-tab-inactive)',
              borderBottom: '1px solid var(--border)',
            }
      }
      className={
        unified
          ? 'flex-1 min-w-0 h-full flex items-center select-none relative'
          : 'h-[38px] flex items-center shrink-0 select-none relative'
      }
    >
      {canScrollLeft && (
        <button
          type="button"
          title="向左滚动标签页"
          onClick={() => scrollRef.current?.scrollBy({ left: -220, behavior: 'smooth' })}
          style={
            unified
              ? { color: 'var(--text-secondary)' }
              : {
                  background: 'var(--bg-tab-inactive)',
                  borderRight: '1px solid var(--border-light)',
                  color: 'var(--text-secondary)',
                }
          }
          className="wails-nodrag w-6 h-7 rounded-[6px] shrink-0 flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
        >
          <ChevronLeft size={14} />
        </button>
      )}

      {/* Floating Pill Tab Strip */}
      <div
        ref={scrollRef}
        role="tablist"
        onScroll={updateScrollButtons}
        onDoubleClick={(e) => {
          if (!unified && e.target === e.currentTarget) void openLocalTab();
        }}
        onWheel={(e) => {
          if (scrollRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            scrollRef.current.scrollLeft += e.deltaY;
          }
        }}
        className={`tg-no-scrollbar flex-1 min-w-0 flex items-center overflow-x-auto overflow-y-hidden py-1 gap-1.5 h-full ${
          unified ? 'px-1' : 'px-2'
        }`}
      >
        {/* Pinned 工作台 Tab */}
        <div
          ref={(node) => {
            tabRefs.current['vault'] = node;
          }}
          role="tab"
          aria-selected={activeTabId === 'vault'}
          data-testid="tab-vault"
          onClick={() => setActiveTab('vault')}
          onContextMenu={(e) => openTabContextMenu(e, 'vault')}
          style={{
            background: activeTabId === 'vault' ? 'var(--bg-tab-active)' : 'transparent',
            boxShadow: activeTabId === 'vault' ? 'var(--shadow-tab)' : 'none',
            color: activeTabId === 'vault' ? 'var(--text-primary)' : 'var(--text-secondary)',
          }}
          className={`wails-nodrag h-[28px] flex items-center gap-1.5 px-2.5 rounded-[7px] cursor-pointer text-[12px] shrink-0 transition-all ${
            activeTabId === 'vault'
              ? 'font-medium'
              : 'hover:bg-[var(--bg-toolbar-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Layers size={13} className="text-[var(--accent)] shrink-0" />
          <span>工作台</span>
        </div>

        {/* Open Session / SFTP / File Preview Tabs */}
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const host = tab.hostId ? hosts.find((h) => h.id === tab.hostId) : undefined;
          const leaves = collectLeafPanes(tab.rootPane);
          const anyError = leaves.some((l) => l.status === 'error');
          const anyConnected = leaves.some((l) => l.status === 'connected');
          const anyConnecting = leaves.some((l) => l.status === 'connecting');

          return (
            <div
              key={tab.id}
              ref={(node) => {
                tabRefs.current[tab.id] = node;
              }}
              role="tab"
              aria-selected={isActive}
              data-testid={`tab-${tab.kind}`}
              title={tab.previewTarget?.path || tab.title}
              onClick={() => setActiveTab(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) void closeTab(tab.id);
              }}
              onContextMenu={(e) => openTabContextMenu(e, tab.id)}
              style={{
                background: isActive ? 'var(--bg-tab-active)' : 'transparent',
                boxShadow: isActive ? 'var(--shadow-tab)' : 'none',
                color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
              className={`wails-nodrag group relative h-[28px] flex items-center gap-1.5 px-2 rounded-[7px] cursor-pointer text-[12px] max-w-[230px] shrink-0 transition-all ${
                isActive
                  ? 'font-medium'
                  : 'hover:bg-[var(--bg-toolbar-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              {host?.color && (
                <span
                  aria-hidden="true"
                  className="w-[3px] h-[14px] rounded-full shrink-0"
                  style={{ background: host.color, opacity: isActive ? 1 : 0.8 }}
                />
              )}

              <span className="relative flex items-center justify-center shrink-0">
                <TabIcon tab={tab} isActive={isActive} />
                {tab.kind === 'terminal' && leaves.length > 0 && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ml-1 ${
                      anyError
                        ? 'bg-[var(--sys-red)]'
                        : anyConnected
                          ? 'bg-[var(--sys-green)]'
                          : anyConnecting
                            ? 'bg-[var(--sys-orange)]'
                            : 'bg-[var(--text-tertiary)]'
                    }`}
                  />
                )}
              </span>

              <span className="truncate">{tab.title}</span>

              {tab.kind === 'preview' && (
                <span
                  className="px-1.5 h-[16px] rounded-[4px] text-[10px] leading-none font-medium inline-flex items-center shrink-0"
                  style={{
                    background: 'var(--accent-soft)',
                    color: 'var(--accent)',
                  }}
                >
                  {tab.previewTarget?.source === 'local' ? '本地' : '远程'}
                </span>
              )}

              {tab.broadcastEnabled && (
                <Radio
                  size={11}
                  className="text-[var(--sys-orange)] shrink-0"
                  aria-label="已开启广播输入"
                />
              )}

              <button
                type="button"
                title="关闭标签页"
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(tab.id);
                }}
                className={`ml-0.5 p-0.5 rounded-full hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-opacity shrink-0 ${
                  isActive
                    ? 'opacity-70 hover:opacity-100'
                    : 'opacity-0 group-hover:opacity-80 hover:!opacity-100'
                }`}
              >
                <X size={11} />
              </button>
            </div>
          );
        })}

        {/* Quick Local Shell '+' Button */}
        <button
          type="button"
          data-testid="tabbar-new-local-btn"
          title={`新建本地终端 (${formatActionShortcut('new-local-terminal', platform)})`}
          onClick={() => void openLocalTab()}
          className="wails-nodrag w-[24px] h-[24px] rounded-[6px] flex items-center justify-center shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-toolbar-hover)] transition-colors cursor-pointer"
        >
          <Plus size={13.5} />
        </button>
      </div>

      {canScrollRight && (
        <button
          type="button"
          title="向右滚动标签页"
          onClick={() => scrollRef.current?.scrollBy({ left: 220, behavior: 'smooth' })}
          style={
            unified
              ? { color: 'var(--text-secondary)' }
              : {
                  background: 'var(--bg-tab-inactive)',
                  borderLeft: '1px solid var(--border-light)',
                  color: 'var(--text-secondary)',
                }
          }
          className="wails-nodrag w-6 h-7 rounded-[6px] shrink-0 flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
        >
          <ChevronRight size={14} />
        </button>
      )}

      {/* Pinned All-Tabs Popover */}
      <div
        ref={allTabsRef}
        className="wails-nodrag relative shrink-0 h-full flex items-center px-1 z-20"
        style={unified ? undefined : { borderLeft: '1px solid var(--border-light)' }}
      >
        <button
          type="button"
          data-testid="tabbar-all-tabs-btn"
          title={`查看全部已打开标签页 (${tabs.length + 1})`}
          onClick={() => setAllTabsOpen((v) => !v)}
          className="h-[26px] px-2 rounded-[6px] flex items-center gap-1 hover:bg-[var(--bg-toolbar-hover)] cursor-pointer text-[11px] transition-colors"
          style={{
            background: allTabsOpen ? 'var(--bg-toolbar-hover)' : 'transparent',
            color: 'var(--text-secondary)',
          }}
        >
          <span className="font-mono font-semibold">{tabs.length + 1}</span>
          <ChevronDown size={12} />
        </button>

        {allTabsOpen && (
          <div
            style={{ color: 'var(--text-primary)' }}
            className="tg-menu-glass tg-sheet-in absolute right-1.5 top-full mt-1.5 w-64 max-h-80 rounded-[10px] flex flex-col overflow-hidden z-50"
          >
            {tabs.length > 3 && (
              <div className="p-2 border-b" style={{ borderColor: 'var(--border-light)' }}>
                <div className="relative">
                  <Search
                    size={11}
                    className="absolute left-2.5 top-2 pointer-events-none"
                    style={{ color: 'var(--text-tertiary)' }}
                  />
                  <input
                    autoFocus
                    value={tabSearch}
                    onChange={(e) => setTabSearch(e.target.value)}
                    placeholder="筛选已打开标签页..."
                    className="tg-input w-full !pl-7 !h-6 text-[11px]"
                  />
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-1 space-y-0.5">
              {/* Pinned Vault item */}
              <div
                onClick={() => {
                  setActiveTab('vault');
                  setAllTabsOpen(false);
                  setTabSearch('');
                }}
                style={{
                  background: activeTabId === 'vault' ? 'var(--accent-soft)' : 'transparent',
                }}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] text-[12px] cursor-pointer hover:bg-[var(--bg-toolbar-hover)] transition-colors"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <Layers size={13} className="text-[var(--accent)] shrink-0" />
                  <span className={activeTabId === 'vault' ? 'font-semibold' : ''}>工作台</span>
                </span>
                {activeTabId === 'vault' && <Check size={12} style={{ color: 'var(--accent)' }} />}
              </div>

              {filteredTabs.map((t) => {
                const isAct = t.id === activeTabId;
                return (
                  <div
                    key={t.id}
                    onClick={() => {
                      setActiveTab(t.id);
                      setAllTabsOpen(false);
                      setTabSearch('');
                    }}
                    style={{
                      background: isAct ? 'var(--accent-soft)' : 'transparent',
                    }}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] text-[12px] cursor-pointer hover:bg-[var(--bg-toolbar-hover)] transition-colors"
                  >
                    <span className="flex items-center gap-1.5 min-w-0 flex-1">
                      <TabIcon tab={t} isActive={isAct} />
                      <span className={`truncate ${isAct ? 'font-semibold' : ''}`}>
                        {t.title}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {isAct && <Check size={12} style={{ color: 'var(--accent)' }} />}
                      <button
                        type="button"
                        title="关闭"
                        onClick={(e) => {
                          e.stopPropagation();
                          void closeTab(t.id);
                        }}
                        className="p-0.5 rounded-full opacity-55 hover:opacity-100 hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  </div>
                );
              })}

              {filteredTabs.length === 0 && tabSearch.trim() && (
                <div
                  className="py-4 text-center text-[11px]"
                  style={{ color: 'var(--text-tertiary)' }}
                >
                  无匹配标签页
                </div>
              )}
            </div>

            <div
              className="p-1.5 border-t flex items-center justify-between gap-1.5 text-[11px]"
              style={{ borderColor: 'var(--border-light)' }}
            >
              <button
                type="button"
                disabled={tabs.length <= 1}
                onClick={() => {
                  closeOtherTabs(activeTabId);
                  setAllTabsOpen(false);
                }}
                className="tg-btn !h-6 text-[11px] flex-1"
              >
                关闭其他
              </button>
              <button
                type="button"
                disabled={tabs.length === 0}
                onClick={() => {
                  closeAllTabs();
                  setAllTabsOpen(false);
                }}
                className="tg-btn !h-6 text-[11px] flex-1"
              >
                关闭全部 ({tabs.length})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function TabBar() {
  return <TabStrip />;
}
