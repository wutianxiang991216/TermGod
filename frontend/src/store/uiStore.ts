import { create } from 'zustand';
import { backend } from '@/lib/backend';
import type {
  ActiveSection,
  AppVersionInfo,
  ContextMenuState,
  HostKeyChallenge,
  InspectorTarget,
  SidebarSection,
  ToastItem,
  UpdateCheckResult,
  UpdateProgressStatus,
} from '@/types';

const UI_ZOOM_KEY = 'termgod.ui.zoom.v1';
const SIDEBAR_WIDTH_KEY = 'termgod.sidebar.width.v1';
const PREVIEW_POSITION_KEY = 'termgod:previewPosition';
const SESSION_FILES_OPEN_KEY = 'termgod:sessionFilesOpen';
const SESSION_FILES_POS_KEY = 'termgod:sessionFilesPosition';
const SESSION_RIGHT_DRAWER_KEY = 'termgod:sessionRightDrawer';
const AUTO_CHECK_UPDATES_KEY = 'termgod:autoCheckUpdates';
const SKIPPED_UPDATE_VERSION_KEY = 'termgod:skippedUpdateVersion';

export type PreviewPosition = 'right' | 'bottom';
export type SessionFilesPosition = 'bottom' | 'right';
export type SessionRightDrawer = 'none' | 'monitor' | 'ai' | 'snippets' | 'history' | 'notes';
export type SettingsTabId =
  | 'general'
  | 'appearance'
  | 'terminal'
  | 'sync'
  | 'ai'
  | 'highlight'
  | 'shortcuts'
  | 'security';

export interface SnippetParamDialogState {
  command: string;
  title: string;
  autoExecute: boolean;
  onConfirm: (resolvedCommand: string) => void;
}

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  } catch {
    return fallback;
  }
}

function writeStoredValue(key: string, val: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, val);
    }
  } catch {
    // ignore
  }
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

function readStoredString(key: string, fallback: string): string {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}

function readStoredPreviewPosition(): PreviewPosition {
  try {
    if (typeof localStorage === 'undefined') return 'bottom';
    return localStorage.getItem(PREVIEW_POSITION_KEY) === 'right' ? 'right' : 'bottom';
  } catch {
    return 'bottom';
  }
}

function readStoredSessionFilesPosition(): SessionFilesPosition {
  try {
    if (typeof localStorage === 'undefined') return 'bottom';
    return localStorage.getItem(SESSION_FILES_POS_KEY) === 'right' ? 'right' : 'bottom';
  } catch {
    return 'bottom';
  }
}

function readStoredSessionRightDrawer(): SessionRightDrawer {
  try {
    if (typeof localStorage === 'undefined') return 'none';
    const raw = localStorage.getItem(SESSION_RIGHT_DRAWER_KEY);
    if (
      raw === 'none' ||
      raw === 'monitor' ||
      raw === 'ai' ||
      raw === 'snippets' ||
      raw === 'history' ||
      raw === 'notes'
    ) {
      return raw;
    }
    return 'none';
  } catch {
    return 'none';
  }
}

interface UIStoreState {
  activeSection: ActiveSection;
  selectedGroupId: string | null;
  selectedTag: string | null;
  selectedHostId: string | null;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  showInfoPane: boolean;
  previewPosition: PreviewPosition;
  sessionFilesOpen: boolean;
  sessionFilesPosition: SessionFilesPosition;
  sessionRightDrawer: SessionRightDrawer;
  uiZoom: number;
  inspector: InspectorTarget | null;
  snippetParamDialog: SnippetParamDialogState | null;
  commandPaletteOpen: boolean;
  settingsOpen: boolean;
  settingsTab: SettingsTabId;
  hostKeyChallenge: HostKeyChallenge | null;
  appVersionInfo: AppVersionInfo | null;
  updateModalOpen: boolean;
  updateInfo: UpdateCheckResult | null;
  updateChecking: boolean;
  updateError: string | null;
  updateStatus: UpdateProgressStatus;
  autoCheckUpdates: boolean;
  skippedUpdateVersion: string;
  toasts: ToastItem[];
  contextMenu: ContextMenuState | null;

  setActiveSection: (section: SidebarSection) => void;
  setSelectedGroupId: (groupId: string | null) => void;
  setSelectedTag: (tag: string | null) => void;
  setSelectedHostId: (hostId: string | null) => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setSidebarWidth: (width: number) => void;
  toggleInfoPane: () => void;
  setShowInfoPane: (show: boolean) => void;
  setPreviewPosition: (pos: PreviewPosition) => void;
  setSessionFilesOpen: (open: boolean) => void;
  toggleSessionFiles: () => void;
  setSessionFilesPosition: (pos: SessionFilesPosition) => void;
  setSessionRightDrawer: (tab: SessionRightDrawer) => void;
  toggleSessionRightDrawer: (tab: Exclude<SessionRightDrawer, 'none'>) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  openInspector: (inspector: InspectorTarget) => void;
  closeInspector: () => void;
  openSnippetParamDialog: (dialog: SnippetParamDialogState) => void;
  closeSnippetParamDialog: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setSettingsTab: (tab: SettingsTabId) => void;
  openSettingsTab: (tab: SettingsTabId) => void;
  setHostKeyChallenge: (challenge: HostKeyChallenge | null) => void;
  setUpdateModalOpen: (open: boolean) => void;
  setAutoCheckUpdates: (enabled: boolean) => void;
  skipUpdateVersion: (version: string) => void;
  loadAppVersionInfo: () => Promise<void>;
  checkForUpdates: (force?: boolean, silent?: boolean) => Promise<void>;
  setUpdateStatus: (status: UpdateProgressStatus) => void;
  addToast: (toast: Omit<ToastItem, 'id'>) => string;
  removeToast: (id: string) => void;
  showContextMenu: (menu: ContextMenuState) => void;
  hideContextMenu: () => void;
}

export const useUIStore = create<UIStoreState>((set, get) => ({
  activeSection: 'hosts',
  selectedGroupId: null,
  selectedTag: null,
  selectedHostId: null,
  sidebarCollapsed: false,
  sidebarWidth: readStoredNumber(SIDEBAR_WIDTH_KEY, 236, 190, 360),
  showInfoPane: false,
  previewPosition: readStoredPreviewPosition(),
  sessionFilesOpen: readStoredBool(SESSION_FILES_OPEN_KEY, true),
  sessionFilesPosition: readStoredSessionFilesPosition(),
  sessionRightDrawer: readStoredSessionRightDrawer(),
  uiZoom: readStoredNumber(UI_ZOOM_KEY, 1.0, 0.75, 1.5),
  inspector: null,
  snippetParamDialog: null,
  commandPaletteOpen: false,
  settingsOpen: false,
  settingsTab: 'general',
  hostKeyChallenge: null,
  appVersionInfo: null,
  updateModalOpen: false,
  updateInfo: null,
  updateChecking: false,
  updateError: null,
  updateStatus: { phase: 'idle' },
  autoCheckUpdates: readStoredBool(AUTO_CHECK_UPDATES_KEY, true),
  skippedUpdateVersion: readStoredString(SKIPPED_UPDATE_VERSION_KEY, ''),
  toasts: [],
  contextMenu: null,

  setActiveSection: (section) => set({ activeSection: section }),
  setSelectedGroupId: (groupId) =>
    set({ selectedGroupId: groupId, activeSection: 'hosts' }),
  setSelectedTag: (tag) => set({ selectedTag: tag, activeSection: 'hosts' }),
  setSelectedHostId: (hostId) => set({ selectedHostId: hostId }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
  setSidebarWidth: (width) => {
    const clamped = Math.round(Math.min(360, Math.max(190, width)));
    writeStoredValue(SIDEBAR_WIDTH_KEY, String(clamped));
    set({ sidebarWidth: clamped });
  },
  toggleInfoPane: () =>
    set((s) => {
      const next = !s.showInfoPane;
      if (!next && s.inspector?.type === 'host') {
        return { showInfoPane: false, inspector: null };
      }
      return { showInfoPane: next };
    }),
  setShowInfoPane: (show) => set({ showInfoPane: show }),
  setPreviewPosition: (pos) => {
    writeStoredValue(PREVIEW_POSITION_KEY, pos);
    set({ previewPosition: pos });
  },
  setSessionFilesOpen: (open) => {
    writeStoredValue(SESSION_FILES_OPEN_KEY, String(open));
    set({ sessionFilesOpen: open });
  },
  toggleSessionFiles: () =>
    set((s) => {
      const next = !s.sessionFilesOpen;
      writeStoredValue(SESSION_FILES_OPEN_KEY, String(next));
      return { sessionFilesOpen: next };
    }),
  setSessionFilesPosition: (pos) => {
    writeStoredValue(SESSION_FILES_POS_KEY, pos);
    set({ sessionFilesPosition: pos });
  },
  setSessionRightDrawer: (tab) => {
    writeStoredValue(SESSION_RIGHT_DRAWER_KEY, tab);
    set({ sessionRightDrawer: tab });
  },
  toggleSessionRightDrawer: (tab) =>
    set((s) => {
      const next: SessionRightDrawer = s.sessionRightDrawer === tab ? 'none' : tab;
      writeStoredValue(SESSION_RIGHT_DRAWER_KEY, next);
      return { sessionRightDrawer: next };
    }),
  zoomIn: () =>
    set((s) => {
      const next = Math.min(1.5, Math.round((s.uiZoom + 0.05) * 100) / 100);
      writeStoredValue(UI_ZOOM_KEY, String(next));
      return { uiZoom: next };
    }),
  zoomOut: () =>
    set((s) => {
      const next = Math.max(0.75, Math.round((s.uiZoom - 0.05) * 100) / 100);
      writeStoredValue(UI_ZOOM_KEY, String(next));
      return { uiZoom: next };
    }),
  resetZoom: () => {
    writeStoredValue(UI_ZOOM_KEY, '1');
    set({ uiZoom: 1.0 });
  },
  openInspector: (inspector) =>
    set({
      inspector,
      ...(inspector.type === 'host'
        ? {
            showInfoPane: true,
            selectedHostId: inspector.id ?? null,
          }
        : {}),
    }),
  closeInspector: () => set({ inspector: null, showInfoPane: false }),
  openSnippetParamDialog: (dialog) => set({ snippetParamDialog: dialog }),
  closeSnippetParamDialog: () => set({ snippetParamDialog: null }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setSettingsTab: (settingsTab) => set({ settingsTab }),
  openSettingsTab: (settingsTab) => set({ settingsOpen: true, settingsTab }),
  setHostKeyChallenge: (challenge) => set({ hostKeyChallenge: challenge }),
  setUpdateModalOpen: (open) => set({ updateModalOpen: open }),
  setAutoCheckUpdates: (enabled) => {
    writeStoredValue(AUTO_CHECK_UPDATES_KEY, String(enabled));
    set({ autoCheckUpdates: enabled });
  },
  skipUpdateVersion: (version) => {
    const clean = version.trim();
    writeStoredValue(SKIPPED_UPDATE_VERSION_KEY, clean);
    set({ skippedUpdateVersion: clean, updateModalOpen: false });
  },
  loadAppVersionInfo: async () => {
    try {
      const info = await backend.getAppVersionInfo();
      set({ appVersionInfo: info });
    } catch {
      // ignore startup probe errors
    }
  },
  checkForUpdates: async (force = false, silent = false) => {
    if (get().updateChecking && !force) return;
    set({ updateChecking: true, updateError: null });
    try {
      const res = await backend.checkForUpdates(force);
      set({ updateInfo: res, updateChecking: false, updateError: null });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      set({
        updateChecking: false,
        updateError: silent ? get().updateError : msg,
      });
    }
  },
  setUpdateStatus: (status) => set({ updateStatus: status }),

  addToast: (toast) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const item: ToastItem = { ...toast, id };
    set((state) => ({ toasts: [...state.toasts.slice(-4), item] }));
    const duration = toast.durationMs ?? 3600;
    if (duration > 0 && typeof window !== 'undefined') {
      window.setTimeout(() => {
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
      }, duration);
    }
    return id;
  },

  removeToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),

  showContextMenu: (menu) => set({ contextMenu: menu }),
  hideContextMenu: () => set({ contextMenu: null }),
}));
