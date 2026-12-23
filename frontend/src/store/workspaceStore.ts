import { create } from 'zustand';
import { backend } from '@/lib/backend';
import { useUIStore } from './uiStore';
import { useVaultStore } from './vaultStore';
import type {
  PaneLeaf,
  PaneNode,
  PaneStatus,
  PlatformOS,
  PreviewTarget,
  SessionOpenResult,
  WorkspaceTab,
} from '@/types';
import { detectPlatform } from '@/lib/shortcuts';

// ============================================================================
// Pane Tree Utilities
// ============================================================================

function genId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function collectLeafPanes(node?: PaneNode): PaneLeaf[] {
  if (!node) return [];
  if (node.type === 'leaf') return [node];
  return [...collectLeafPanes(node.first), ...collectLeafPanes(node.second)];
}

export function findPaneLeaf(node: PaneNode | undefined, paneId: string): PaneLeaf | null {
  if (!node) return null;
  if (node.type === 'leaf') return node.paneId === paneId ? node : null;
  return findPaneLeaf(node.first, paneId) ?? findPaneLeaf(node.second, paneId);
}

function replacePaneWithSplit(
  node: PaneNode,
  targetPaneId: string,
  direction: 'horizontal' | 'vertical',
  newLeaf: PaneLeaf
): PaneNode {
  if (node.type === 'leaf') {
    if (node.paneId !== targetPaneId) return node;
    return {
      type: 'split',
      id: genId('split'),
      direction,
      ratio: 0.5,
      first: node,
      second: newLeaf,
    };
  }
  return {
    ...node,
    first: replacePaneWithSplit(node.first, targetPaneId, direction, newLeaf),
    second: replacePaneWithSplit(node.second, targetPaneId, direction, newLeaf),
  };
}

function removePaneFromTree(node: PaneNode, targetPaneId: string): PaneNode | null {
  if (node.type === 'leaf') {
    return node.paneId === targetPaneId ? null : node;
  }
  const nextFirst = removePaneFromTree(node.first, targetPaneId);
  const nextSecond = removePaneFromTree(node.second, targetPaneId);
  if (!nextFirst && !nextSecond) return null;
  if (!nextFirst) return nextSecond;
  if (!nextSecond) return nextFirst;
  return { ...node, first: nextFirst, second: nextSecond };
}

function updateSplitRatioInTree(node: PaneNode, splitId: string, ratio: number): PaneNode {
  if (node.type === 'leaf') return node;
  const clamped = Math.min(0.85, Math.max(0.15, ratio));
  if (node.id === splitId) {
    return { ...node, ratio: clamped };
  }
  return {
    ...node,
    first: updateSplitRatioInTree(node.first, splitId, clamped),
    second: updateSplitRatioInTree(node.second, splitId, clamped),
  };
}

function updateLeafStatusInTree(
  node: PaneNode,
  sessionId: string,
  status: PaneStatus,
  errorMessage?: string
): PaneNode {
  if (node.type === 'leaf') {
    if (node.sessionId !== sessionId) return node;
    return { ...node, status, errorMessage };
  }
  return {
    ...node,
    first: updateLeafStatusInTree(node.first, sessionId, status, errorMessage),
    second: updateLeafStatusInTree(node.second, sessionId, status, errorMessage),
  };
}

// ============================================================================
// Snippet / Broadcast Input Event Bus
// ============================================================================

type PaneWriteListener = (data: string) => void;
const paneWriteListeners = new Map<string, Set<PaneWriteListener>>();

export function dispatchToPane(paneId: string, data: string): boolean {
  const listeners = paneWriteListeners.get(paneId);
  if (!listeners || listeners.size === 0) return false;
  for (const fn of listeners) {
    fn(data);
  }
  return true;
}

// ============================================================================
// Workspace Store
// ============================================================================

interface WorkspaceStoreState {
  activeTabId: 'vault' | string;
  tabs: WorkspaceTab[];
  globalBroadcastTabIds: string[];
  platform: PlatformOS;

  detectAndSetPlatform: () => Promise<void>;
  setActiveTab: (tabId: 'vault' | string) => void;
  openSSHTab: (hostId: string, cols?: number, rows?: number) => Promise<WorkspaceTab | null>;
  openQuickSSHTab: (target: string, cols?: number, rows?: number) => Promise<WorkspaceTab | null>;
  openLocalTab: (shell?: string, cols?: number, rows?: number) => Promise<WorkspaceTab | null>;
  openTelnetTab: (
    hostIdOrAddress: string,
    port?: number,
    cols?: number,
    rows?: number
  ) => Promise<WorkspaceTab | null>;
  openSFTPTab: (hostId: string) => void;
  openFilePreviewTab: (target: PreviewTarget) => void;
  closeTab: (tabId: string) => Promise<void>;

  splitPane: (
    tabId: string,
    paneId: string,
    direction: 'horizontal' | 'vertical'
  ) => Promise<void>;
  closePane: (tabId: string, paneId: string) => Promise<void>;
  setActivePane: (tabId: string, paneId: string) => void;
  updateSplitRatio: (tabId: string, splitId: string, ratio: number) => void;
  toggleBroadcast: (tabId: string) => void;
  toggleGlobalBroadcastTab: (tabId: string) => void;
  clearGlobalBroadcast: () => void;
  dispatchToBroadcastTargets: (sourceTabId: string, sourcePaneId: string, data: string) => void;
  updatePaneStatus: (sessionId: string, status: PaneStatus, errorMessage?: string) => void;

  sendSnippetToActivePane: (command: string, autoExecute?: boolean) => boolean;
  subscribePaneWrite: (paneId: string, listener: PaneWriteListener) => () => void;
}

function createTabFromSession(res: SessionOpenResult): WorkspaceTab {
  const paneId = genId('pane');
  const leaf: PaneLeaf = {
    type: 'leaf',
    paneId,
    sessionId: res.sessionId,
    title: res.title,
    kind: res.kind,
    hostId: res.hostId,
    status: 'connecting',
  };
  return {
    id: genId('tab'),
    title: res.title,
    kind: 'terminal',
    hostId: res.hostId,
    rootPane: leaf,
    activePaneId: paneId,
    broadcastEnabled: false,
  };
}

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  activeTabId: 'vault',
  tabs: [],
  globalBroadcastTabIds: [],
  platform: detectPlatform(),

  detectAndSetPlatform: async () => {
    try {
      const ep = await backend.getStreamEndpoint();
      set({ platform: ep.platform });
    } catch {
      set({ platform: detectPlatform() });
    }
  },

  setActiveTab: (tabId) => set({ activeTabId: tabId }),

  openSSHTab: async (hostId, cols = 100, rows = 30) => {
    try {
      const res = await backend.openSSHSession(hostId, cols, rows);
      if (res.hostKeyPrompt) {
        useUIStore.getState().setHostKeyChallenge(res.hostKeyPrompt);
      }
      const tab = createTabFromSession(res);
      set((state) => ({
        tabs: [...state.tabs, tab],
        activeTabId: tab.id,
      }));
      useVaultStore.getState().refreshSnapshot().catch(() => {});
      return tab;
    } catch (err) {
      useUIStore.getState().addToast({
        title: 'SSH Connection Failed',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
      return null;
    }
  },

  openQuickSSHTab: async (target, cols = 100, rows = 30) => {
    try {
      const res = await backend.openQuickSSHSession(target, cols, rows);
      if (res.hostKeyPrompt) {
        useUIStore.getState().setHostKeyChallenge(res.hostKeyPrompt);
      }
      const tab = createTabFromSession(res);
      set((state) => ({
        tabs: [...state.tabs, tab],
        activeTabId: tab.id,
      }));
      return tab;
    } catch (err) {
      useUIStore.getState().addToast({
        title: 'Quick Connect Failed',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
      return null;
    }
  },

  openLocalTab: async (shell, cols = 100, rows = 30) => {
    try {
      const defaultShell = shell ?? useVaultStore.getState().settings.defaultShell ?? '';
      const res = await backend.openLocalSession(defaultShell, cols, rows);
      const tab = createTabFromSession(res);
      set((state) => ({
        tabs: [...state.tabs, tab],
        activeTabId: tab.id,
      }));
      return tab;
    } catch (err) {
      useUIStore.getState().addToast({
        title: 'Local Terminal Error',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
      return null;
    }
  },

  openTelnetTab: async (hostIdOrAddress, port = 23, cols = 100, rows = 30) => {
    const savedHost = useVaultStore.getState().hosts.find((h) => h.id === hostIdOrAddress);
    if (savedHost) {
      return get().openSSHTab(savedHost.id, cols, rows);
    }
    try {
      let addr = hostIdOrAddress.trim();
      let resolvedPort = port;
      if (addr.includes(':') && !addr.startsWith('[')) {
        const idx = addr.lastIndexOf(':');
        const p = Number(addr.slice(idx + 1));
        if (Number.isFinite(p) && p > 0) {
          addr = addr.slice(0, idx);
          resolvedPort = p;
        }
      }
      const res = await backend.openTelnetSession(addr, resolvedPort, cols, rows);
      const tab = createTabFromSession(res);
      set((state) => ({
        tabs: [...state.tabs, tab],
        activeTabId: tab.id,
      }));
      return tab;
    } catch (err) {
      useUIStore.getState().addToast({
        title: 'Telnet 连接失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
      return null;
    }
  },

  openSFTPTab: (hostId) => {
    const existing = get().tabs.find((t) => t.kind === 'sftp' && t.hostId === hostId);
    if (existing) {
      set({ activeTabId: existing.id });
      return;
    }
    const host = useVaultStore.getState().hosts.find((h) => h.id === hostId);
    const tab: WorkspaceTab = {
      id: genId('sftp'),
      title: host ? `SFTP · ${host.label}` : 'SFTP',
      kind: 'sftp',
      hostId,
    };
    set((state) => ({
      tabs: [...state.tabs, tab],
      activeTabId: tab.id,
    }));
  },

  openFilePreviewTab: (target) => {
    const existing = get().tabs.find(
      (t) =>
        t.kind === 'preview' &&
        t.previewTarget?.source === target.source &&
        (t.previewTarget?.hostId ?? '') === (target.hostId ?? '') &&
        t.previewTarget?.path === target.path
    );
    if (existing) {
      set({ activeTabId: existing.id });
      return;
    }
    const tab: WorkspaceTab = {
      id: genId('preview'),
      title: target.name || target.path.split(/[\\/]/).pop() || '文件预览',
      kind: 'preview',
      hostId: target.hostId,
      previewTarget: target,
    };
    set((state) => ({
      tabs: [...state.tabs, tab],
      activeTabId: tab.id,
    }));
  },

  closeTab: async (tabId) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab) return;

    const leaves = collectLeafPanes(tab.rootPane);
    await Promise.allSettled(leaves.map((l) => backend.closeSession(l.sessionId)));

    set((state) => {
      const idx = state.tabs.findIndex((t) => t.id === tabId);
      const nextTabs = state.tabs.filter((t) => t.id !== tabId);
      let nextActive = state.activeTabId;
      if (state.activeTabId === tabId) {
        if (nextTabs.length === 0) {
          nextActive = 'vault';
        } else {
          const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)];
          nextActive = fallback.id;
        }
      }
      return {
        tabs: nextTabs,
        activeTabId: nextActive,
        globalBroadcastTabIds: state.globalBroadcastTabIds.filter((id) => id !== tabId),
      };
    });
  },

  splitPane: async (tabId, paneId, direction) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab || !tab.rootPane) return;

    const sourceLeaf = findPaneLeaf(tab.rootPane, paneId);
    if (!sourceLeaf) return;

    try {
      let res: SessionOpenResult;
      if (sourceLeaf.kind === 'ssh' && sourceLeaf.hostId) {
        res = await backend.openSSHSession(sourceLeaf.hostId, 80, 24);
      } else if (sourceLeaf.kind === 'telnet') {
        const clean = sourceLeaf.title.replace(/^telnet:\/\//i, '');
        const [addr, p] = clean.split(':');
        res = await backend.openTelnetSession(addr || 'localhost', Number(p) || 23, 80, 24);
      } else {
        const defaultShell = useVaultStore.getState().settings.defaultShell ?? '';
        res = await backend.openLocalSession(defaultShell, 80, 24);
      }
      if (res.hostKeyPrompt) {
        useUIStore.getState().setHostKeyChallenge(res.hostKeyPrompt);
      }

      const newLeaf: PaneLeaf = {
        type: 'leaf',
        paneId: genId('pane'),
        sessionId: res.sessionId,
        title: res.title,
        kind: res.kind,
        hostId: res.hostId,
        status: 'connecting',
      };

      set((state) => ({
        tabs: state.tabs.map((t) => {
          if (t.id !== tabId || !t.rootPane) return t;
          return {
            ...t,
            rootPane: replacePaneWithSplit(t.rootPane, paneId, direction, newLeaf),
            activePaneId: newLeaf.paneId,
          };
        }),
      }));
    } catch (err) {
      useUIStore.getState().addToast({
        title: 'Split Pane Failed',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  },

  closePane: async (tabId, paneId) => {
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab || !tab.rootPane) return;

    const leaves = collectLeafPanes(tab.rootPane);
    if (leaves.length <= 1) {
      await get().closeTab(tabId);
      return;
    }

    const closing = findPaneLeaf(tab.rootPane, paneId);
    if (closing) {
      backend.closeSession(closing.sessionId).catch(() => {});
    }

    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId || !t.rootPane) return t;
        const nextTree = removePaneFromTree(t.rootPane, paneId);
        if (!nextTree) return t;
        const remainingLeaves = collectLeafPanes(nextTree);
        const nextActive =
          t.activePaneId === paneId ? remainingLeaves[0]?.paneId : t.activePaneId;
        return {
          ...t,
          rootPane: nextTree,
          activePaneId: nextActive,
        };
      }),
    }));
  },

  setActivePane: (tabId, paneId) => {
    set((state) => ({
      tabs: state.tabs.map((t) => (t.id === tabId ? { ...t, activePaneId: paneId } : t)),
    }));
  },

  updateSplitRatio: (tabId, splitId, ratio) => {
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (t.id !== tabId || !t.rootPane) return t;
        return {
          ...t,
          rootPane: updateSplitRatioInTree(t.rootPane, splitId, ratio),
        };
      }),
    }));
  },

  toggleBroadcast: (tabId) => {
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.id === tabId ? { ...t, broadcastEnabled: !t.broadcastEnabled } : t
      ),
    }));
  },

  toggleGlobalBroadcastTab: (tabId) => {
    set((state) => {
      const exists = state.globalBroadcastTabIds.includes(tabId);
      return {
        globalBroadcastTabIds: exists
          ? state.globalBroadcastTabIds.filter((id) => id !== tabId)
          : [...state.globalBroadcastTabIds, tabId],
      };
    });
  },

  clearGlobalBroadcast: () => set({ globalBroadcastTabIds: [] }),

  dispatchToBroadcastTargets: (sourceTabId, sourcePaneId, data) => {
    if (!data) return;
    const { tabs, globalBroadcastTabIds } = get();
    const sourceTab = tabs.find((t) => t.id === sourceTabId);
    if (sourceTab?.broadcastEnabled && sourceTab.rootPane) {
      for (const leaf of collectLeafPanes(sourceTab.rootPane)) {
        if (leaf.paneId !== sourcePaneId) {
          dispatchToPane(leaf.paneId, data);
        }
      }
    }

    if (globalBroadcastTabIds.includes(sourceTabId)) {
      for (const targetTabId of globalBroadcastTabIds) {
        if (targetTabId === sourceTabId) continue;
        const targetTab = tabs.find((t) => t.id === targetTabId && t.kind === 'terminal');
        if (!targetTab?.rootPane) continue;
        if (targetTab.broadcastEnabled) {
          for (const leaf of collectLeafPanes(targetTab.rootPane)) {
            dispatchToPane(leaf.paneId, data);
          }
        } else {
          const targetPane =
            targetTab.activePaneId ?? collectLeafPanes(targetTab.rootPane)[0]?.paneId;
          if (targetPane) dispatchToPane(targetPane, data);
        }
      }
    }
  },

  updatePaneStatus: (sessionId, status, errorMessage) => {
    set((state) => ({
      tabs: state.tabs.map((t) => {
        if (!t.rootPane) return t;
        return {
          ...t,
          rootPane: updateLeafStatusInTree(t.rootPane, sessionId, status, errorMessage),
        };
      }),
    }));
  },

  sendSnippetToActivePane: (command, autoExecute = false) => {
    const { activeTabId, tabs, globalBroadcastTabIds } = get();
    const activeTab =
      tabs.find((t) => t.id === activeTabId && t.kind === 'terminal') ??
      tabs.find((t) => t.kind === 'terminal');

    if (!activeTab || !activeTab.rootPane) return false;
    if (activeTab.id !== activeTabId) {
      set({ activeTabId: activeTab.id });
    }

    const payload = autoExecute ? `${command}\r` : command;
    const targetPaneId =
      activeTab.activePaneId ?? collectLeafPanes(activeTab.rootPane)[0]?.paneId;

    let delivered = false;
    if (activeTab.broadcastEnabled) {
      const leaves = collectLeafPanes(activeTab.rootPane);
      for (const leaf of leaves) {
        if (dispatchToPane(leaf.paneId, payload)) delivered = true;
      }
    } else if (targetPaneId) {
      delivered = dispatchToPane(targetPaneId, payload);
    }

    if (targetPaneId && globalBroadcastTabIds.includes(activeTab.id)) {
      get().dispatchToBroadcastTargets(activeTab.id, targetPaneId, payload);
    }

    return delivered;
  },

  subscribePaneWrite: (paneId, listener) => {
    let set = paneWriteListeners.get(paneId);
    if (!set) {
      set = new Set();
      paneWriteListeners.set(paneId, set);
    }
    set.add(listener);
    return () => {
      paneWriteListeners.get(paneId)?.delete(listener);
    };
  },
}));
