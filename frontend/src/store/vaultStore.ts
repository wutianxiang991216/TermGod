import { create } from 'zustand';
import {
  backend,
  DEFAULT_AI_CONFIG,
  DEFAULT_CLOUD_SYNC,
  DEFAULT_HIGHLIGHT_RULES,
  DEFAULT_SETTINGS,
} from '@/lib/backend';
import type {
  AppSettings,
  CommandHistoryEntry,
  Host,
  HostGroup,
  KnownHost,
  PortForward,
  PortForwardStatus,
  SSHKey,
  Snippet,
  VaultSnapshot,
  VaultState,
} from '@/types';

interface VaultStoreState {
  vaultState: VaultState;
  hosts: Host[];
  groups: HostGroup[];
  keys: SSHKey[];
  snippets: Snippet[];
  portForwards: PortForward[];
  knownHosts: KnownHost[];
  commandHistory: CommandHistoryEntry[];
  settings: AppSettings;
  initialized: boolean;
  loading: boolean;
  error: string | null;

  initialize: () => Promise<void>;
  refreshSnapshot: () => Promise<void>;
  applySnapshot: (snap: VaultSnapshot) => void;
  unlock: (password: string) => Promise<void>;
  lock: () => Promise<void>;
  setMasterPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  exportVault: (password: string) => Promise<string>;
  importVault: (data: string, password: string) => Promise<void>;

  saveHost: (host: Partial<Host>) => Promise<Host>;
  saveHostNotes: (hostId: string, notes: string) => Promise<void>;
  toggleHostFavorite: (hostId: string) => Promise<void>;
  deleteHost: (id: string) => Promise<void>;
  saveGroup: (group: Partial<HostGroup>) => Promise<HostGroup>;
  deleteGroup: (id: string) => Promise<void>;
  importSSHConfig: () => Promise<Host[]>;

  saveKey: (key: Partial<SSHKey>) => Promise<SSHKey>;
  generateKey: (name: string, keyType: 'ed25519' | 'rsa', passphrase?: string) => Promise<SSHKey>;
  importLocalSSHKeys: () => Promise<SSHKey[]>;
  deleteKey: (id: string) => Promise<void>;

  saveSnippet: (snippet: Partial<Snippet>) => Promise<Snippet>;
  deleteSnippet: (id: string) => Promise<void>;

  savePortForward: (pf: Partial<PortForward>) => Promise<PortForward>;
  deletePortForward: (id: string) => Promise<void>;
  startPortForward: (id: string) => Promise<PortForwardStatus>;
  stopPortForward: (id: string) => Promise<PortForwardStatus>;
  applyTunnelStatus: (status: PortForwardStatus) => void;

  deleteKnownHost: (id: string) => Promise<void>;
  refreshKnownHosts: () => Promise<void>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  recordCommandHistory: (command: string, hostId?: string, hostLabel?: string) => Promise<void>;
  clearCommandHistory: () => Promise<void>;
}

let tunnelUnsubscribe: (() => void) | null = null;

export const useVaultStore = create<VaultStoreState>((set, get) => ({
  vaultState: {
    locked: false,
    hasMasterPassword: false,
    vaultPath: '',
  },
  hosts: [],
  groups: [],
  keys: [],
  snippets: [],
  portForwards: [],
  knownHosts: [],
  commandHistory: [],
  settings: { ...DEFAULT_SETTINGS },
  initialized: false,
  loading: false,
  error: null,

  applySnapshot: (snap: VaultSnapshot) => {
    const incomingSettings = snap.settings ?? ({} as Partial<AppSettings>);
    const mergedSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...incomingSettings,
      uiFontFamily: incomingSettings.uiFontFamily || DEFAULT_SETTINGS.uiFontFamily,
      uiFontSize: incomingSettings.uiFontSize || DEFAULT_SETTINGS.uiFontSize,
      layoutMode: incomingSettings.layoutMode || DEFAULT_SETTINGS.layoutMode,
      highlightEnabled: incomingSettings.highlightEnabled ?? true,
      highlightRules:
        incomingSettings.highlightRules && incomingSettings.highlightRules.length > 0
          ? incomingSettings.highlightRules
          : DEFAULT_HIGHLIGHT_RULES.map((r) => ({ ...r })),
      aiConfig: {
        ...DEFAULT_AI_CONFIG,
        ...(incomingSettings.aiConfig ?? {}),
      },
      cloudSync: {
        ...DEFAULT_CLOUD_SYNC,
        ...(incomingSettings.cloudSync ?? {}),
      },
    };
    set({
      hosts: snap.hosts ?? [],
      groups: snap.groups ?? [],
      keys: snap.keys ?? [],
      snippets: snap.snippets ?? [],
      portForwards: snap.portForwards ?? [],
      knownHosts: snap.knownHosts ?? [],
      commandHistory: snap.commandHistory ?? [],
      settings: mergedSettings,
      error: null,
    });
  },

  initialize: async () => {
    set({ loading: true, error: null });
    try {
      const vaultState = await backend.getVaultState();
      set({ vaultState });

      if (!vaultState.locked) {
        const snap = await backend.getVaultSnapshot();
        get().applySnapshot(snap);
      }

      if (!tunnelUnsubscribe) {
        tunnelUnsubscribe = backend.onTunnelStatus((status) => {
          get().applyTunnelStatus(status);
        });
      }
      set({ initialized: true, loading: false });
    } catch (err) {
      set({
        initialized: true,
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  refreshSnapshot: async () => {
    const snap = await backend.getVaultSnapshot();
    get().applySnapshot(snap);
  },

  unlock: async (password: string) => {
    set({ loading: true, error: null });
    try {
      const snap = await backend.unlockVault(password);
      const vaultState = await backend.getVaultState();
      set({ vaultState: { ...vaultState, locked: false }, loading: false });
      get().applySnapshot(snap);
    } catch (err) {
      set({
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }
  },

  lock: async () => {
    await backend.lockVault();
    set((state) => ({
      vaultState: { ...state.vaultState, locked: true },
    }));
  },

  setMasterPassword: async (currentPassword: string, newPassword: string) => {
    const next = await backend.setMasterPassword(currentPassword, newPassword);
    set({ vaultState: next });
  },

  exportVault: async (password: string) => {
    return backend.exportVault(password);
  },

  importVault: async (data: string, password: string) => {
    const snap = await backend.importVault(data, password);
    get().applySnapshot(snap);
  },

  saveHost: async (host: Partial<Host>) => {
    const saved = await backend.saveHost(host);
    set((state) => {
      const exists = state.hosts.some((h) => h.id === saved.id);
      return {
        hosts: exists
          ? state.hosts.map((h) => (h.id === saved.id ? saved : h))
          : [saved, ...state.hosts],
      };
    });
    return saved;
  },

  saveHostNotes: async (hostId: string, notes: string) => {
    await backend.saveHostNotes(hostId, notes);
    set((state) => ({
      hosts: state.hosts.map((h) => (h.id === hostId ? { ...h, notes } : h)),
    }));
  },

  toggleHostFavorite: async (hostId: string) => {
    const target = get().hosts.find((h) => h.id === hostId);
    if (!target) return;
    const saved = await backend.saveHost({ ...target, favorite: !target.favorite });
    set((state) => ({
      hosts: state.hosts.map((h) => (h.id === saved.id ? saved : h)),
    }));
  },

  deleteHost: async (id: string) => {
    await backend.deleteHost(id);
    set((state) => ({
      hosts: state.hosts.filter((h) => h.id !== id),
    }));
  },

  saveGroup: async (group: Partial<HostGroup>) => {
    const saved = await backend.saveGroup(group);
    set((state) => {
      const exists = state.groups.some((g) => g.id === saved.id);
      return {
        groups: exists
          ? state.groups.map((g) => (g.id === saved.id ? saved : g))
          : [...state.groups, saved],
      };
    });
    return saved;
  },

  deleteGroup: async (id: string) => {
    await backend.deleteGroup(id);
    set((state) => ({
      groups: state.groups.filter((g) => g.id !== id),
      hosts: state.hosts.map((h) => (h.groupId === id ? { ...h, groupId: undefined } : h)),
    }));
  },

  importSSHConfig: async () => {
    const imported = await backend.importSSHConfig();
    await get().refreshSnapshot();
    return imported;
  },

  saveKey: async (key: Partial<SSHKey>) => {
    const saved = await backend.saveKey(key);
    set((state) => {
      const exists = state.keys.some((k) => k.id === saved.id);
      return {
        keys: exists
          ? state.keys.map((k) => (k.id === saved.id ? saved : k))
          : [saved, ...state.keys],
      };
    });
    return saved;
  },

  generateKey: async (name: string, keyType: 'ed25519' | 'rsa', passphrase = '') => {
    const saved = await backend.generateKey(name, keyType, passphrase);
    set((state) => ({ keys: [saved, ...state.keys] }));
    return saved;
  },

  importLocalSSHKeys: async () => {
    const imported = await backend.importLocalSSHKeys();
    await get().refreshSnapshot();
    return imported;
  },

  deleteKey: async (id: string) => {
    await backend.deleteKey(id);
    set((state) => ({
      keys: state.keys.filter((k) => k.id !== id),
    }));
  },

  saveSnippet: async (snippet: Partial<Snippet>) => {
    const saved = await backend.saveSnippet(snippet);
    set((state) => {
      const exists = state.snippets.some((s) => s.id === saved.id);
      return {
        snippets: exists
          ? state.snippets.map((s) => (s.id === saved.id ? saved : s))
          : [saved, ...state.snippets],
      };
    });
    return saved;
  },

  deleteSnippet: async (id: string) => {
    await backend.deleteSnippet(id);
    set((state) => ({
      snippets: state.snippets.filter((s) => s.id !== id),
    }));
  },

  savePortForward: async (pf: Partial<PortForward>) => {
    const saved = await backend.savePortForward(pf);
    set((state) => {
      const exists = state.portForwards.some((p) => p.id === saved.id);
      return {
        portForwards: exists
          ? state.portForwards.map((p) => (p.id === saved.id ? saved : p))
          : [saved, ...state.portForwards],
      };
    });
    return saved;
  },

  deletePortForward: async (id: string) => {
    await backend.deletePortForward(id);
    set((state) => ({
      portForwards: state.portForwards.filter((p) => p.id !== id),
    }));
  },

  startPortForward: async (id: string) => {
    const status = await backend.startPortForward(id);
    get().applyTunnelStatus(status);
    return status;
  },

  stopPortForward: async (id: string) => {
    const status = await backend.stopPortForward(id);
    get().applyTunnelStatus(status);
    return status;
  },

  applyTunnelStatus: (status: PortForwardStatus) => {
    set((state) => ({
      portForwards: state.portForwards.map((pf) =>
        pf.id === status.id
          ? {
              ...pf,
              active: status.active,
              connections: status.connections,
              error: status.error,
            }
          : pf
      ),
    }));
  },

  deleteKnownHost: async (id: string) => {
    await backend.deleteKnownHost(id);
    set((state) => ({
      knownHosts: state.knownHosts.filter((k) => k.id !== id),
    }));
  },

  refreshKnownHosts: async () => {
    const knownHosts = await backend.listKnownHosts();
    set({ knownHosts });
  },

  updateSettings: async (partial: Partial<AppSettings>) => {
    const merged: AppSettings = { ...get().settings, ...partial };
    set({ settings: merged });
    const saved = await backend.saveSettings(merged);
    set({ settings: saved });
  },

  recordCommandHistory: async (command: string, hostId = '', hostLabel = '') => {
    const clean = command.trim();
    if (!clean) return;
    try {
      const updated = await backend.recordCommandHistory(clean, hostId, hostLabel);
      set({ commandHistory: updated });
    } catch {
      // ignore non-fatal history persistence error
    }
  },

  clearCommandHistory: async () => {
    await backend.clearCommandHistory();
    set({ commandHistory: [] });
  },
}));
