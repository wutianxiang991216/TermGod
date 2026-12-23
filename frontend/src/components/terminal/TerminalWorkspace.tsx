import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  ChevronDown,
  FolderOpen,
  History,
  Radio,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import { collectLeafPanes, dispatchToPane, useWorkspaceStore } from '@/store/workspaceStore';
import type { PaneNode, WorkspaceTab } from '@/types';
import { SessionFileDock } from './SessionFileDock';
import { SessionRightDrawer } from './SessionRightDrawer';
import { TerminalPane } from './TerminalPane';

export interface TerminalWorkspaceProps {
  tab: WorkspaceTab;
  isActive?: boolean;
}

const SESSION_FILES_HEIGHT_KEY = 'termgod:sessionFilesHeight';
const SESSION_FILES_WIDTH_KEY = 'termgod:sessionFilesWidth';
const SESSION_DRAWER_WIDTH_KEY = 'termgod:sessionDrawerWidth';

function readStoredSize(key: string, fallback: number, min: number, max: number): number {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  } catch {
    return fallback;
  }
}

function writeStoredSize(key: string, val: number): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(Math.round(val)));
    }
  } catch {
    // ignore
  }
}

interface SplitNodeViewProps {
  tabId: string;
  node: PaneNode;
  activePaneId?: string;
  paneCount: number;
  isTabActive: boolean;
  broadcastEnabled: boolean;
  globalBroadcastActive: boolean;
  onCwdDetected: (paneId: string, cwd: string) => void;
  onRegisterBufferGetter: (paneId: string, getter: () => string) => () => void;
}

function SplitNodeView({
  tabId,
  node,
  activePaneId,
  paneCount,
  isTabActive,
  broadcastEnabled,
  globalBroadcastActive,
  onCwdDetected,
  onRegisterBufferGetter,
}: SplitNodeViewProps) {
  const updateSplitRatio = useWorkspaceStore((s) => s.updateSplitRatio);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (node.type !== 'split') return;
      e.preventDefault();
      e.stopPropagation();

      const container = containerRef.current;
      if (!container) return;

      const splitId = node.id;
      const direction = node.direction;
      setDragging(true);

      const updateFromEvent = (clientX: number, clientY: number) => {
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const rawRatio =
          direction === 'vertical'
            ? (clientX - rect.left) / rect.width
            : (clientY - rect.top) / rect.height;
        updateSplitRatio(tabId, splitId, rawRatio);
      };

      const onPointerMove = (moveEvent: PointerEvent) => {
        updateFromEvent(moveEvent.clientX, moveEvent.clientY);
      };

      const onPointerUp = () => {
        setDragging(false);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };

      document.body.style.cursor = direction === 'vertical' ? 'col-resize' : 'row-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    },
    [node, tabId, updateSplitRatio]
  );

  useEffect(() => {
    return () => {
      if (dragging) {
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    };
  }, [dragging]);

  if (node.type === 'leaf') {
    return (
      <TerminalPane
        tabId={tabId}
        leaf={node}
        isActivePane={activePaneId === node.paneId}
        isTabActive={isTabActive}
        paneCount={paneCount}
        broadcastEnabled={broadcastEnabled}
        globalBroadcastActive={globalBroadcastActive}
        onCwdDetected={onCwdDetected}
        onRegisterBufferGetter={onRegisterBufferGetter}
      />
    );
  }

  const isVerticalSplit = node.direction === 'vertical'; // left | right
  const firstRatio = Math.min(0.85, Math.max(0.15, node.ratio));
  const secondRatio = 1 - firstRatio;

  return (
    <div
      ref={containerRef}
      className={`flex-1 flex min-w-0 min-h-0 w-full h-full overflow-hidden ${
        isVerticalSplit ? 'flex-row' : 'flex-col'
      }`}
    >
      <div
        className="flex min-w-0 min-h-0 overflow-hidden"
        style={{ flexGrow: firstRatio, flexShrink: 1, flexBasis: 0 }}
      >
        <SplitNodeView
          tabId={tabId}
          node={node.first}
          activePaneId={activePaneId}
          paneCount={paneCount}
          isTabActive={isTabActive}
          broadcastEnabled={broadcastEnabled}
          globalBroadcastActive={globalBroadcastActive}
          onCwdDetected={onCwdDetected}
          onRegisterBufferGetter={onRegisterBufferGetter}
        />
      </div>

      {/* 4px hit-area / 1px crisp hairline resize sash */}
      <div
        role="separator"
        aria-orientation={isVerticalSplit ? 'vertical' : 'horizontal'}
        aria-label="调整终端分栏大小"
        onPointerDown={handlePointerDown}
        onDoubleClick={() => updateSplitRatio(tabId, node.id, 0.5)}
        className={`group relative shrink-0 z-20 select-none flex items-center justify-center ${
          isVerticalSplit
            ? 'w-[5px] -mx-[2px] cursor-col-resize'
            : 'h-[5px] -my-[2px] cursor-row-resize'
        }`}
      >
        <div
          className={`transition-colors ${
            isVerticalSplit ? 'w-[1px] h-full' : 'h-[1px] w-full'
          } ${
            dragging
              ? 'bg-[var(--accent)]'
              : 'bg-[var(--separator-strong)] group-hover:bg-[var(--accent)]'
          }`}
        />
      </div>

      <div
        className="flex min-w-0 min-h-0 overflow-hidden"
        style={{ flexGrow: secondRatio, flexShrink: 1, flexBasis: 0 }}
      >
        <SplitNodeView
          tabId={tabId}
          node={node.second}
          activePaneId={activePaneId}
          paneCount={paneCount}
          isTabActive={isTabActive}
          broadcastEnabled={broadcastEnabled}
          globalBroadcastActive={globalBroadcastActive}
          onCwdDetected={onCwdDetected}
          onRegisterBufferGetter={onRegisterBufferGetter}
        />
      </div>
    </div>
  );
}

export function TerminalWorkspace({ tab, isActive }: TerminalWorkspaceProps) {
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const globalBroadcastTabIds = useWorkspaceStore((s) => s.globalBroadcastTabIds);
  const toggleBroadcast = useWorkspaceStore((s) => s.toggleBroadcast);
  const toggleGlobalBroadcastTab = useWorkspaceStore((s) => s.toggleGlobalBroadcastTab);
  const clearGlobalBroadcast = useWorkspaceStore((s) => s.clearGlobalBroadcast);
  const dispatchToBroadcastTargets = useWorkspaceStore((s) => s.dispatchToBroadcastTargets);

  const sessionFilesOpen = useUIStore((s) => s.sessionFilesOpen);
  const setSessionFilesOpen = useUIStore((s) => s.setSessionFilesOpen);
  const toggleSessionFiles = useUIStore((s) => s.toggleSessionFiles);
  const sessionFilesPosition = useUIStore((s) => s.sessionFilesPosition);
  const setSessionFilesPosition = useUIStore((s) => s.setSessionFilesPosition);
  const sessionRightDrawer = useUIStore((s) => s.sessionRightDrawer);
  const setSessionRightDrawer = useUIStore((s) => s.setSessionRightDrawer);
  const toggleSessionRightDrawer = useUIStore((s) => s.toggleSessionRightDrawer);

  const tabActive = isActive ?? activeTabId === tab.id;
  const leaves = useMemo(() => collectLeafPanes(tab.rootPane), [tab.rootPane]);
  const paneCount = leaves.length;
  const broadcastEnabled = Boolean(tab.broadcastEnabled);
  const globalBroadcastActive = globalBroadcastTabIds.includes(tab.id);
  const connectedCount = leaves.filter((l) => l.status === 'connected').length;

  const terminalTabs = useMemo(() => tabs.filter((t) => t.kind === 'terminal'), [tabs]);

  const activeLeaf = useMemo(
    () => leaves.find((l) => l.paneId === tab.activePaneId) ?? leaves[0],
    [leaves, tab.activePaneId]
  );
  const activeHostId = activeLeaf?.kind === 'ssh' ? activeLeaf.hostId : tab.hostId;

  const leavesRef = useRef(leaves);
  leavesRef.current = leaves;

  const centerRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const bufferGettersRef = useRef<Map<string, () => string>>(new Map());

  // CWD tracking per paneId
  const [paneCwds, setPaneCwds] = useState<Record<string, string>>({});

  // Cross-tab Broadcast Popover
  const [broadcastMenuOpen, setBroadcastMenuOpen] = useState(false);
  const broadcastMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!broadcastMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!broadcastMenuRef.current?.contains(e.target as Node)) {
        setBroadcastMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [broadcastMenuOpen]);

  const [dockHeight, setDockHeight] = useState<number>(() =>
    readStoredSize(SESSION_FILES_HEIGHT_KEY, 260, 160, 700)
  );
  const [dockWidth, setDockWidth] = useState<number>(() =>
    readStoredSize(SESSION_FILES_WIDTH_KEY, 420, 280, 900)
  );
  const [drawerWidth, setDrawerWidth] = useState<number>(() =>
    readStoredSize(SESSION_DRAWER_WIDTH_KEY, 296, 260, 400)
  );

  const dockHeightRef = useRef(dockHeight);
  dockHeightRef.current = dockHeight;
  const dockWidthRef = useRef(dockWidth);
  dockWidthRef.current = dockWidth;
  const drawerWidthRef = useRef(drawerWidth);
  drawerWidthRef.current = drawerWidth;

  const handleCwdDetected = useCallback((paneId: string, cwd: string) => {
    setPaneCwds((prev) => (prev[paneId] === cwd ? prev : { ...prev, [paneId]: cwd }));
  }, []);

  const handleRegisterBufferGetter = useCallback(
    (paneId: string, getter: () => string) => {
      bufferGettersRef.current.set(paneId, getter);
      return () => {
        bufferGettersRef.current.delete(paneId);
      };
    },
    []
  );

  const getActiveTerminalContext = useCallback(() => {
    const targetPaneId = tab.activePaneId ?? leavesRef.current[0]?.paneId;
    if (!targetPaneId) return '';
    return bufferGettersRef.current.get(targetPaneId)?.() ?? '';
  }, [tab.activePaneId]);

  const handleSendCommand = useCallback(
    (command: string, autoExecute = true) => {
      const payload = autoExecute ? `${command}\r` : command;
      const targetPaneId = tab.activePaneId ?? leavesRef.current[0]?.paneId;
      let delivered = false;

      if (tab.broadcastEnabled) {
        for (const leaf of leavesRef.current) {
          if (leaf.status === 'connected' && dispatchToPane(leaf.paneId, payload)) {
            delivered = true;
          }
        }
      } else if (targetPaneId) {
        delivered = dispatchToPane(targetPaneId, payload);
      }

      if (targetPaneId && globalBroadcastTabIds.includes(tab.id)) {
        dispatchToBroadcastTargets(tab.id, targetPaneId, payload);
        delivered = true;
      }
      return delivered;
    },
    [tab.id, tab.broadcastEnabled, tab.activePaneId, globalBroadcastTabIds, dispatchToBroadcastTargets]
  );

  const handleDockResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const container = centerRef.current;
      if (!container) return;

      const isBottom = sessionFilesPosition === 'bottom';

      const onMove = (moveEvent: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        if (isBottom) {
          const nextH = rect.bottom - moveEvent.clientY;
          const maxH = Math.max(200, Math.floor(rect.height * 0.65));
          const clamped = Math.round(Math.max(160, Math.min(maxH, nextH)));
          dockHeightRef.current = clamped;
          setDockHeight(clamped);
        } else {
          const nextW = rect.right - moveEvent.clientX;
          const maxW = Math.max(320, Math.floor(rect.width * 0.6));
          const clamped = Math.round(Math.max(280, Math.min(maxW, nextW)));
          dockWidthRef.current = clamped;
          setDockWidth(clamped);
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        if (isBottom) {
          writeStoredSize(SESSION_FILES_HEIGHT_KEY, dockHeightRef.current);
        } else {
          writeStoredSize(SESSION_FILES_WIDTH_KEY, dockWidthRef.current);
        }
      };

      document.body.style.cursor = isBottom ? 'row-resize' : 'col-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [sessionFilesPosition]
  );

  const handleDrawerResizeStart = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const container = workspaceRef.current;
    if (!container) return;

    const onMove = (moveEvent: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nextW = rect.right - 34 - moveEvent.clientX;
      const clamped = Math.round(Math.max(260, Math.min(400, nextW)));
      drawerWidthRef.current = clamped;
      setDrawerWidth(clamped);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      writeStoredSize(SESSION_DRAWER_WIDTH_KEY, drawerWidthRef.current);
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, []);

  if (!tab.rootPane) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[var(--bg-terminal)] text-[12.5px] text-apple-secondary">
        终端会话不可用
      </div>
    );
  }

  return (
    <div
      ref={workspaceRef}
      className="flex-1 flex min-w-0 min-h-0 w-full h-full overflow-hidden bg-apple-surface relative"
    >
      {/* 1. Center-Main Area: Terminal Split Stage + Optional Integrated File Dock */}
      <div
        ref={centerRef}
        className={`flex-1 flex min-w-0 min-h-0 overflow-hidden ${
          sessionFilesOpen && sessionFilesPosition === 'bottom' ? 'flex-col' : 'flex-row'
        }`}
      >
        {/* Terminal Panes */}
        <div className="flex-1 flex flex-col min-w-[220px] min-h-[140px] overflow-hidden bg-[var(--bg-terminal)]">
          {(broadcastEnabled || globalBroadcastActive) && (
            <div className="h-[26px] shrink-0 px-3 bg-apple-orange/15 border-b border-apple-orange/30 flex items-center justify-between text-[11.5px] text-apple-orange select-none relative z-30">
              <div className="flex items-center gap-1.5 font-medium min-w-0">
                <Radio className="w-3.5 h-3.5 animate-pulse shrink-0" />
                <span className="truncate">
                  {globalBroadcastActive
                    ? `跨标签全局广播中（已选中 ${globalBroadcastTabIds.length} 个标签页）`
                    : `窗格广播输入已启用 — 按键将同步发送至 ${connectedCount} 个已连接窗格`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {terminalTabs.length > 1 && (
                  <div className="relative" ref={broadcastMenuRef}>
                    <button
                      type="button"
                      onClick={() => setBroadcastMenuOpen((v) => !v)}
                      className="px-2 py-0.5 rounded-[5px] bg-apple-orange/20 hover:bg-apple-orange/30 text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                    >
                      <span>跨标签广播</span>
                      <ChevronDown className="w-3 h-3" />
                    </button>

                    {broadcastMenuOpen && (
                      <div className="absolute right-0 top-[26px] w-[240px] tg-menu-glass rounded-[9px] p-2 space-y-1.5 z-50 text-apple-text tg-sheet-in">
                        <div className="px-1 text-[11px] font-semibold text-apple-secondary flex items-center justify-between">
                          <span>选择同步输入标签页</span>
                          {globalBroadcastTabIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => clearGlobalBroadcast()}
                              className="text-[10.5px] text-apple-accent hover:underline"
                            >
                              清空
                            </button>
                          )}
                        </div>
                        <div className="max-h-[200px] overflow-y-auto space-y-0.5">
                          {terminalTabs.map((t) => {
                            const checked = globalBroadcastTabIds.includes(t.id);
                            return (
                              <label
                                key={t.id}
                                className="flex items-center gap-2 px-2 py-1 rounded-[5px] hover:bg-apple-toolbarHover cursor-pointer text-[12px]"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleGlobalBroadcastTab(t.id)}
                                  className="accent-[var(--accent)]"
                                />
                                <span className="truncate flex-1">{t.title}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (globalBroadcastActive) toggleGlobalBroadcastTab(tab.id);
                    if (broadcastEnabled) toggleBroadcast(tab.id);
                  }}
                  className="px-2 py-0.5 rounded-[5px] bg-apple-orange/20 hover:bg-apple-orange/30 text-[11px] font-medium transition-colors"
                >
                  关闭广播
                </button>
              </div>
            </div>
          )}

          <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
            <SplitNodeView
              tabId={tab.id}
              node={tab.rootPane}
              activePaneId={tab.activePaneId ?? leaves[0]?.paneId}
              paneCount={paneCount}
              isTabActive={tabActive}
              broadcastEnabled={broadcastEnabled}
              globalBroadcastActive={globalBroadcastActive}
              onCwdDetected={handleCwdDetected}
              onRegisterBufferGetter={handleRegisterBufferGetter}
            />
          </div>
        </div>

        {/* Integrated Dockable SFTP / Local File Manager */}
        {sessionFilesOpen && (
          <>
            <div
              role="separator"
              aria-orientation={sessionFilesPosition === 'bottom' ? 'horizontal' : 'vertical'}
              aria-label={sessionFilesPosition === 'bottom' ? '调整文件面板高度' : '调整文件面板宽度'}
              onPointerDown={handleDockResizeStart}
              onDoubleClick={() => {
                if (sessionFilesPosition === 'bottom') {
                  setDockHeight(260);
                  writeStoredSize(SESSION_FILES_HEIGHT_KEY, 260);
                } else {
                  setDockWidth(420);
                  writeStoredSize(SESSION_FILES_WIDTH_KEY, 420);
                }
              }}
              className={`group relative shrink-0 z-20 flex items-center justify-center select-none ${
                sessionFilesPosition === 'bottom'
                  ? 'h-[5px] -my-[2px] cursor-row-resize'
                  : 'w-[5px] -mx-[2px] cursor-col-resize'
              }`}
            >
              <div
                className={`bg-[var(--border)] group-hover:bg-[var(--accent)] transition-colors ${
                  sessionFilesPosition === 'bottom' ? 'h-[1px] w-full' : 'w-[1px] h-full'
                }`}
              />
            </div>

            <div
              style={
                sessionFilesPosition === 'bottom'
                  ? { height: `${dockHeight}px` }
                  : { width: `${dockWidth}px` }
              }
              className={`shrink-0 flex flex-col overflow-hidden bg-apple-surface ${
                sessionFilesPosition === 'bottom'
                  ? 'min-h-[160px] max-h-[65%] min-w-0'
                  : 'min-w-[280px] max-w-[60%] min-h-0'
              }`}
            >
              <SessionFileDock
                hostId={activeHostId}
                detectedCwd={activeLeaf ? paneCwds[activeLeaf.paneId] : undefined}
                dockPosition={sessionFilesPosition}
                onChangeDockPosition={setSessionFilesPosition}
                onClose={() => setSessionFilesOpen(false)}
              />
            </div>
          </>
        )}
      </div>

      {/* 2. Right Collapsible Modular Drawer */}
      {sessionRightDrawer !== 'none' && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="调整右侧边栏宽度"
            onPointerDown={handleDrawerResizeStart}
            onDoubleClick={() => {
              setDrawerWidth(296);
              writeStoredSize(SESSION_DRAWER_WIDTH_KEY, 296);
            }}
            className="group relative w-[5px] -mx-[2px] cursor-col-resize shrink-0 z-20 flex items-center justify-center select-none"
          >
            <div className="w-[1px] h-full bg-[var(--border)] group-hover:bg-[var(--accent)] transition-colors" />
          </div>

          <div
            style={{ width: `${drawerWidth}px` }}
            className="shrink-0 min-w-[260px] max-w-[400px] flex flex-col min-h-0 overflow-hidden"
          >
            <SessionRightDrawer
              activeTab={sessionRightDrawer}
              isTabActive={tabActive}
              hostId={activeHostId}
              broadcastEnabled={broadcastEnabled || globalBroadcastActive}
              onSelectTab={setSessionRightDrawer}
              onClose={() => setSessionRightDrawer('none')}
              onSendCommand={handleSendCommand}
              onGetTerminalContext={getActiveTerminalContext}
            />
          </div>
        </>
      )}

      {/* 3. Slim 34px Right-Edge Activity Rail (6 Power Tools) */}
      <aside
        aria-label="会话工具栏"
        className="w-[34px] shrink-0 border-l border-[var(--border)] bg-apple-sidebar flex flex-col items-center py-2 gap-1.5 select-none"
      >
        <button
          type="button"
          onClick={toggleSessionFiles}
          title="文件面板"
          aria-pressed={sessionFilesOpen}
          className={`w-[26px] h-[26px] rounded-[6px] flex items-center justify-center transition-colors ${
            sessionFilesOpen
              ? 'bg-[var(--accent)] text-white shadow-apple-sm'
              : 'text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5" />
        </button>

        <div className="w-4 h-[1px] bg-[var(--border)] my-0.5" />

        <button
          type="button"
          onClick={() => toggleSessionRightDrawer('monitor')}
          title="系统监控"
          aria-pressed={sessionRightDrawer === 'monitor'}
          className={`w-[26px] h-[26px] rounded-[6px] flex items-center justify-center transition-colors ${
            sessionRightDrawer === 'monitor'
              ? 'bg-[var(--accent)] text-white shadow-apple-sm'
              : 'text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover'
          }`}
        >
          <Activity className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => toggleSessionRightDrawer('ai')}
          title="AI 助手"
          aria-pressed={sessionRightDrawer === 'ai'}
          className={`w-[26px] h-[26px] rounded-[6px] flex items-center justify-center transition-colors ${
            sessionRightDrawer === 'ai'
              ? 'bg-[var(--accent)] text-white shadow-apple-sm'
              : 'text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => toggleSessionRightDrawer('snippets')}
          title="快捷命令"
          aria-pressed={sessionRightDrawer === 'snippets'}
          className={`w-[26px] h-[26px] rounded-[6px] flex items-center justify-center transition-colors ${
            sessionRightDrawer === 'snippets'
              ? 'bg-[var(--accent)] text-white shadow-apple-sm'
              : 'text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover'
          }`}
        >
          <Zap className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => toggleSessionRightDrawer('history')}
          title="历史命令"
          aria-pressed={sessionRightDrawer === 'history'}
          className={`w-[26px] h-[26px] rounded-[6px] flex items-center justify-center transition-colors ${
            sessionRightDrawer === 'history'
              ? 'bg-[var(--accent)] text-white shadow-apple-sm'
              : 'text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover'
          }`}
        >
          <History className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => toggleSessionRightDrawer('notes')}
          title="主机笔记"
          aria-pressed={sessionRightDrawer === 'notes'}
          className={`w-[26px] h-[26px] rounded-[6px] flex items-center justify-center transition-colors ${
            sessionRightDrawer === 'notes'
              ? 'bg-[var(--accent)] text-white shadow-apple-sm'
              : 'text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
        </button>

        {terminalTabs.length > 1 && (
          <>
            <div className="w-4 h-[1px] bg-[var(--border)] my-0.5" />
            <button
              type="button"
              onClick={() => toggleGlobalBroadcastTab(tab.id)}
              title="跨标签全局广播开关"
              aria-pressed={globalBroadcastActive}
              className={`w-[26px] h-[26px] rounded-[6px] flex items-center justify-center transition-colors ${
                globalBroadcastActive
                  ? 'bg-apple-orange text-white shadow-apple-sm'
                  : 'text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </aside>
    </div>
  );
}

export default TerminalWorkspace;
