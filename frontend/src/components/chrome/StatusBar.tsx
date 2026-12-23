import { Minus, Plus } from 'lucide-react';
import { formatActionShortcut } from '@/lib/shortcuts';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { collectLeafPanes, useWorkspaceStore } from '@/store/workspaceStore';

export function StatusBar() {
  const hosts = useVaultStore((s) => s.hosts);
  const portForwards = useVaultStore((s) => s.portForwards);
  const locked = useVaultStore((s) => s.vaultState.locked);

  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const platform = useWorkspaceStore((s) => s.platform);

  const selectedHostId = useUIStore((s) => s.selectedHostId);
  const uiZoom = useUIStore((s) => s.uiZoom);
  const zoomIn = useUIStore((s) => s.zoomIn);
  const zoomOut = useUIStore((s) => s.zoomOut);
  const resetZoom = useUIStore((s) => s.resetZoom);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeHostId = activeTab?.hostId ?? selectedHostId ?? undefined;
  const activeHost = activeHostId ? hosts.find((h) => h.id === activeHostId) : undefined;
  const activeTunnels = portForwards.filter((p) => p.active).length;

  const leaves = collectLeafPanes(activeTab?.rootPane);
  const connected = leaves.some((l) => l.status === 'connected');
  const activeAccent = activeHost?.color || undefined;

  const statusText = locked
    ? '保险库已锁定'
    : activeTab?.kind === 'preview'
      ? `正在预览 ${activeTab.previewTarget?.path ?? activeTab.title}`
      : activeTab?.kind === 'sftp'
        ? `SFTP 文件传输 · ${activeHost ? `${activeHost.username}@${activeHost.address}` : '本地浏览'}`
        : activeTab?.kind === 'terminal'
          ? `${leaves.length} 个终端窗格${activeTab.broadcastEnabled ? ' · 广播已开启' : ''}`
          : `${hosts.length} 台主机 · ${activeTunnels} 条活跃隧道`;

  return (
    <footer
      data-testid="statusbar"
      style={{
        background: activeAccent
          ? `linear-gradient(color-mix(in srgb, ${activeAccent} 8%, transparent), color-mix(in srgb, ${activeAccent} 8%, transparent)), var(--bg-statusbar)`
          : 'var(--bg-statusbar)',
        borderTop: activeAccent ? `2px solid ${activeAccent}` : '1px solid var(--border)',
        color: 'var(--text-secondary)',
      }}
      className="h-[26px] px-3 flex items-center justify-between gap-2 text-[11px] shrink-0 select-none"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="flex items-center gap-1.5 shrink-0 font-medium">
          <span
            className="w-2 h-2 rounded-full"
            style={{
              background: connected
                ? 'var(--sys-green)'
                : activeTab?.kind === 'terminal'
                  ? 'var(--sys-orange)'
                  : 'var(--text-tertiary)',
            }}
          />
          {activeAccent && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: activeAccent }}
            />
          )}
          <span>
            {activeHost
              ? `${activeHost.label} (${activeHost.username}@${activeHost.address})`
              : activeTab?.kind === 'terminal'
                ? '本地终端'
                : '未选择主机'}
          </span>
        </span>

        <span
          className="truncate opacity-85 pl-2"
          style={{ borderLeft: '1px solid var(--border)' }}
        >
          {statusText}
        </span>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        <span className="hidden lg:inline opacity-75">
          {formatActionShortcut('command-palette', platform)} 快速搜索
        </span>
        <span className="hidden lg:inline opacity-75">
          {formatActionShortcut('new-local-terminal', platform)} 本地终端
        </span>

        <div
          className="inline-flex items-center rounded-[5px] h-[18px] px-0.5 gap-0.5"
          style={{
            background: 'var(--bg-tab-inactive)',
            border: '0.5px solid var(--border)',
          }}
        >
          <button
            type="button"
            data-testid="statusbar-zoom-out"
            onClick={zoomOut}
            disabled={uiZoom <= 0.75}
            title="缩小界面"
            className="w-4 h-4 rounded-[3px] flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <Minus size={10} />
          </button>
          <button
            type="button"
            data-testid="statusbar-zoom-reset"
            onClick={resetZoom}
            title="重置界面缩放为 100%"
            className="px-1 h-4 rounded-[3px] font-mono text-[10.5px] leading-none flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] cursor-pointer tabular-nums"
          >
            {Math.round(uiZoom * 100)}%
          </button>
          <button
            type="button"
            data-testid="statusbar-zoom-in"
            onClick={zoomIn}
            disabled={uiZoom >= 1.5}
            title="放大界面"
            className="w-4 h-4 rounded-[3px] flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
          >
            <Plus size={10} />
          </button>
        </div>
      </div>
    </footer>
  );
}
