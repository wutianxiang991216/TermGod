import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Code2,
  Columns2,
  FolderSync,
  Lock,
  Moon,
  Plus,
  Rows2,
  Search,
  Server,
  Settings,
  Terminal,
  Upload,
} from 'lucide-react';
import { formatActionShortcut } from '@/lib/shortcuts';
import { extractTemplateVars } from '@/lib/snippetTemplate';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';

interface PaletteItem {
  id: string;
  group: '快速直连' | '主机' | '已打开标签页' | '命令片段' | '快捷操作';
  title: string;
  subtitle?: string;
  shortcut?: string;
  badgeColor?: string;
  kind: 'quick-ssh' | 'host' | 'tab' | 'snippet' | 'action';
  hostId?: string;
  onExecute: (opts?: { shift?: boolean }) => void;
}

function fuzzyScore(text: string, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const target = text.toLowerCase();
  if (target.includes(q)) {
    return target.startsWith(q) ? 100 : 70;
  }
  let qi = 0;
  let score = 0;
  for (let ti = 0; ti < target.length && qi < q.length; ti++) {
    if (target[ti] === q[qi]) {
      score += 4;
      qi++;
    }
  }
  return qi === q.length ? score : 0;
}

export function CommandPalette() {
  const open = useUIStore((s) => s.commandPaletteOpen);
  const setOpen = useUIStore((s) => s.setCommandPaletteOpen);
  const setSettingsOpen = useUIStore((s) => s.setSettingsOpen);
  const openInspector = useUIStore((s) => s.openInspector);
  const openSnippetParamDialog = useUIStore((s) => s.openSnippetParamDialog);
  const addToast = useUIStore((s) => s.addToast);

  const hosts = useVaultStore((s) => s.hosts);
  const groups = useVaultStore((s) => s.groups);
  const snippets = useVaultStore((s) => s.snippets);
  const settings = useVaultStore((s) => s.settings);
  const updateSettings = useVaultStore((s) => s.updateSettings);
  const importSSHConfig = useVaultStore((s) => s.importSSHConfig);
  const lock = useVaultStore((s) => s.lock);

  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const platform = useWorkspaceStore((s) => s.platform);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const openSSHTab = useWorkspaceStore((s) => s.openSSHTab);
  const openQuickSSHTab = useWorkspaceStore((s) => s.openQuickSSHTab);
  const openSFTPTab = useWorkspaceStore((s) => s.openSFTPTab);
  const openLocalTab = useWorkspaceStore((s) => s.openLocalTab);
  const splitPane = useWorkspaceStore((s) => s.splitPane);
  const sendSnippetToActivePane = useWorkspaceStore((s) => s.sendSnippetToActivePane);

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    const groupMap = new Map(groups.map((g) => [g.id, g]));
    const all: PaletteItem[] = [];

    const trimmed = query.trim();
    const looksLikeSshTarget =
      trimmed.startsWith('ssh ') ||
      /^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+(:\d+)?$/.test(trimmed) ||
      (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(:\d+)?$/.test(trimmed) && !trimmed.includes(' '));

    if (looksLikeSshTarget) {
      const target = trimmed.replace(/^ssh\s+/i, '');
      all.push({
        id: `quick:${target}`,
        group: '快速直连',
        title: `快速连接 ${target}`,
        subtitle: '打开临时 SSH 会话',
        shortcut: '↵',
        kind: 'quick-ssh',
        onExecute: () => {
          setOpen(false);
          void openQuickSSHTab(target);
        },
      });
    }

    for (const host of hosts) {
      const grp = host.groupId ? groupMap.get(host.groupId) : undefined;
      all.push({
        id: `host:${host.id}`,
        group: '主机',
        title: host.label,
        subtitle: `${host.username}@${host.address}:${host.port}${grp ? ` · ${grp.name}` : ''}`,
        badgeColor: host.color || grp?.color,
        kind: 'host',
        hostId: host.id,
        shortcut: '↵ SSH · ⇧↵ SFTP',
        onExecute: (opts) => {
          setOpen(false);
          if (opts?.shift) {
            openSFTPTab(host.id);
          } else {
            void openSSHTab(host.id);
          }
        },
      });
    }

    for (const tab of tabs) {
      all.push({
        id: `tab:${tab.id}`,
        group: '已打开标签页',
        title: tab.title,
        subtitle:
          tab.kind === 'sftp'
            ? 'SFTP 文件浏览器'
            : tab.kind === 'preview'
              ? '文件预览标签页'
              : '终端会话标签页',
        kind: 'tab',
        onExecute: () => {
          setOpen(false);
          setActiveTab(tab.id);
        },
      });
    }

    for (const snip of snippets) {
      all.push({
        id: `snip:${snip.id}`,
        group: '命令片段',
        title: snip.name,
        subtitle: snip.command,
        kind: 'snippet',
        onExecute: () => {
          setOpen(false);
          const sendCmd = (cmd: string) => {
            const sent = sendSnippetToActivePane(cmd, snip.autoExecute);
            if (!sent) {
              addToast({
                title: '无活跃终端窗口',
                message: '请先打开一个本地、SSH 或 Telnet 终端会话，再执行命令片段。',
                variant: 'info',
              });
            }
          };
          if (extractTemplateVars(snip.command).length > 0) {
            openSnippetParamDialog({
              command: snip.command,
              title: snip.name,
              autoExecute: snip.autoExecute,
              onConfirm: sendCmd,
            });
            return;
          }
          sendCmd(snip.command);
        },
      });
    }

    const activeTab = tabs.find((t) => t.id === activeTabId);
    const activePaneId = activeTab?.activePaneId;

    all.push(
      {
        id: 'act:local',
        group: '快捷操作',
        title: '新建本地终端',
        subtitle: '打开一个新的本地 Shell 标签页',
        shortcut: formatActionShortcut('new-local-terminal', platform),
        kind: 'action',
        onExecute: () => {
          setOpen(false);
          void openLocalTab();
        },
      },
      {
        id: 'act:new-host',
        group: '快捷操作',
        title: '新建 SSH 主机',
        subtitle: '添加主机配置到加密库',
        shortcut: formatActionShortcut('new-host', platform),
        kind: 'action',
        onExecute: () => {
          setOpen(false);
          setActiveTab('vault');
          openInspector({ type: 'host', isNew: true });
        },
      }
    );

    if (activeTab?.kind === 'terminal' && activePaneId) {
      all.push(
        {
          id: 'act:split-v',
          group: '快捷操作',
          title: '向右纵分屏',
          subtitle: '将当前终端左右拆分为两个窗格',
          shortcut: formatActionShortcut('split-vertical', platform),
          kind: 'action',
          onExecute: () => {
            setOpen(false);
            void splitPane(activeTab.id, activePaneId, 'vertical');
          },
        },
        {
          id: 'act:split-h',
          group: '快捷操作',
          title: '向下横分屏',
          subtitle: '将当前终端上下拆分为两个窗格',
          shortcut: formatActionShortcut('split-horizontal', platform),
          kind: 'action',
          onExecute: () => {
            setOpen(false);
            void splitPane(activeTab.id, activePaneId, 'horizontal');
          },
        }
      );
    }

    all.push(
      {
        id: 'act:import-ssh',
        group: '快捷操作',
        title: '导入 ~/.ssh/config',
        subtitle: '扫描本机 OpenSSH 配置并导入主机',
        kind: 'action',
        onExecute: () => {
          setOpen(false);
          void importSSHConfig().then((imported) => {
            addToast({
              title: 'SSH 配置已导入',
              message: `已导入 ${imported.length} 台主机`,
              variant: 'success',
            });
          });
        },
      },
      {
        id: 'act:toggle-theme',
        group: '快捷操作',
        title: '切换浅色 / 深色外观',
        subtitle: `当前外观：${settings.appearance === 'dark' ? '深色' : settings.appearance === 'light' ? '浅色' : '跟随系统'}`,
        kind: 'action',
        onExecute: () => {
          setOpen(false);
          const next = settings.appearance === 'dark' ? 'light' : 'dark';
          void updateSettings({ appearance: next });
        },
      },
      {
        id: 'act:settings',
        group: '快捷操作',
        title: '打开偏好设置',
        subtitle: '外观、终端配色方案、快捷键与加密库安全',
        shortcut: formatActionShortcut('open-settings', platform),
        kind: 'action',
        onExecute: () => {
          setOpen(false);
          setSettingsOpen(true);
        },
      },
      {
        id: 'act:lock',
        group: '快捷操作',
        title: '锁定保险库',
        subtitle: '锁定当前加密 Vault，需解锁后访问',
        shortcut: formatActionShortcut('lock-vault', platform),
        kind: 'action',
        onExecute: () => {
          setOpen(false);
          void lock();
        },
      }
    );

    if (!trimmed) return all;

    return all
      .map((item) => {
        const hay = `${item.title} ${item.subtitle ?? ''} ${item.group}`;
        const score = item.kind === 'quick-ssh' ? 120 : fuzzyScore(hay, trimmed);
        return { item, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item);
  }, [
    query,
    hosts,
    groups,
    tabs,
    snippets,
    activeTabId,
    platform,
    settings.appearance,
    setOpen,
    openQuickSSHTab,
    openSFTPTab,
    openSSHTab,
    setActiveTab,
    sendSnippetToActivePane,
    addToast,
    openLocalTab,
    openInspector,
    splitPane,
    importSSHConfig,
    updateSettings,
    setSettingsOpen,
    lock,
  ]);

  useEffect(() => {
    setSelectedIndex((prev) => Math.min(prev, Math.max(0, items.length - 1)));
  }, [items.length]);

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${selectedIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!open) return null;

  const renderIcon = (item: PaletteItem) => {
    switch (item.kind) {
      case 'quick-ssh':
        return <Terminal className="w-4 h-4 text-apple-accent shrink-0" />;
      case 'host':
        return (
          <span className="relative flex items-center justify-center shrink-0">
            <Server className="w-4 h-4 text-apple-accent" />
            {item.badgeColor && (
              <span
                className="absolute -right-0.5 -bottom-0.5 w-2 h-2 rounded-full ring-1 ring-[var(--bg-sheet)]"
                style={{ backgroundColor: item.badgeColor }}
              />
            )}
          </span>
        );
      case 'tab':
        return <FolderSync className="w-4 h-4 text-apple-teal shrink-0" />;
      case 'snippet':
        return <Code2 className="w-4 h-4 text-apple-purple shrink-0" />;
      default:
        if (item.id === 'act:split-v') return <Columns2 className="w-4 h-4 text-apple-secondary shrink-0" />;
        if (item.id === 'act:split-h') return <Rows2 className="w-4 h-4 text-apple-secondary shrink-0" />;
        if (item.id === 'act:toggle-theme') return <Moon className="w-4 h-4 text-apple-secondary shrink-0" />;
        if (item.id === 'act:settings') return <Settings className="w-4 h-4 text-apple-secondary shrink-0" />;
        if (item.id === 'act:lock') return <Lock className="w-4 h-4 text-apple-secondary shrink-0" />;
        if (item.id === 'act:import-ssh') return <Upload className="w-4 h-4 text-apple-secondary shrink-0" />;
        return <Plus className="w-4 h-4 text-apple-secondary shrink-0" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-[var(--bg-backdrop)] flex items-start justify-center pt-[14vh] px-4"
      onMouseDown={() => setOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-[600px] tg-glass rounded-[12px] overflow-hidden animate-apple-sheet"
      >
        <div className="flex items-center gap-3 px-4 h-[48px] border-b border-[var(--border)]">
          <Search className="w-4 h-4 text-apple-secondary shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) => (items.length ? (i + 1) % items.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const current = items[selectedIndex];
                current?.onExecute({ shift: e.shiftKey });
              }
            }}
            placeholder="搜索主机、命令片段、快捷操作，或输入 ssh user@host..."
            className="flex-1 bg-transparent text-[13.5px] text-apple-text placeholder:text-apple-tertiary outline-none focus:shadow-none"
          />
          <kbd className="text-[10.5px] font-mono px-1.5 py-0.5 rounded bg-apple-control text-apple-tertiary">
            ESC
          </kbd>
        </div>

        <div ref={listRef} className="max-h-[380px] overflow-y-auto p-2 space-y-1">
          {items.length === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-apple-secondary">
              未找到匹配的主机、命令片段或操作。
            </div>
          ) : (
            items.map((item, idx) => {
              const prevGroup = idx > 0 ? items[idx - 1].group : null;
              const showGroupHeader = item.group !== prevGroup;
              const isSelected = idx === selectedIndex;

              return (
                <div key={item.id}>
                  {showGroupHeader && (
                    <div className="px-2.5 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-apple-tertiary">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    data-idx={idx}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={(e) => item.onExecute({ shift: e.shiftKey })}
                    className={`w-full px-3 py-2 rounded-[7px] flex items-center justify-between gap-3 text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-apple-text hover:bg-apple-hover'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={isSelected ? 'brightness-0 invert' : ''}>
                        {renderIcon(item)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate">{item.title}</div>
                        {item.subtitle && (
                          <div
                            className={`text-[11px] truncate font-mono ${
                              isSelected ? 'text-white/80' : 'text-apple-secondary'
                            }`}
                          >
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                    </div>

                    {item.shortcut && (
                      <span
                        className={`text-[10.5px] font-mono shrink-0 px-1.5 py-0.5 rounded ${
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-apple-control text-apple-tertiary'
                        }`}
                      >
                        {item.shortcut}
                      </span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-[var(--border-light)] flex items-center justify-between text-[11px] text-apple-tertiary bg-[var(--bg-panel)]">
          <span>↑↓ 选择 · ↵ 执行 / SSH · ⇧↵ 打开 SFTP</span>
          <span>TermGod 命令面板</span>
        </div>
      </div>
    </div>
  );
}
