import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { backend } from '@/lib/backend';
import { useUIStore } from '@/store/uiStore';

const FALLBACK_RELEASES_URL = 'https://github.com/wutianxiang991216/TermGod/releases';

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatPublishedDate(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatCheckTime(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRx = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRx.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="font-mono px-1 py-0.5 rounded-[4px] text-[11px]"
          style={{
            background: 'var(--bg-toolbar-hover)',
            border: '0.5px solid var(--border-light)',
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = tokenRx.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function ReleaseNotesView({ notes }: { notes: string }) {
  const lines = notes.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ text: string; nested: boolean }> = [];
  let keyIdx = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    blocks.push(
      <ul key={`ul-${keyIdx++}`} className="space-y-1 pl-4 my-1.5 list-disc">
        {listItems.map((item, idx) => (
          <li
            key={idx}
            className={item.nested ? 'ml-4 text-[11.5px] opacity-90' : 'text-[12px] leading-relaxed'}
          >
            {renderInlineMarkdown(item.text)}
          </li>
        ))}
      </ul>
    );
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const content = headingMatch[2];
      blocks.push(
        <div
          key={`h-${keyIdx++}`}
          className={
            level === 1
              ? 'text-[13px] font-bold mt-2.5 mb-1 text-[var(--text-primary)]'
              : level === 2
                ? 'text-[12.5px] font-semibold mt-2.5 mb-1 text-[var(--text-primary)]'
                : 'text-[12px] font-semibold mt-2 mb-0.5 text-[var(--text-primary)]'
          }
        >
          {renderInlineMarkdown(content)}
        </div>
      );
      continue;
    }

    const bulletMatch = /^(\s*)[-*]\s+(.+)$/.exec(rawLine);
    if (bulletMatch) {
      listItems.push({
        nested: bulletMatch[1].length >= 2,
        text: bulletMatch[2].trim(),
      });
      continue;
    }

    flushList();
    blocks.push(
      <p key={`p-${keyIdx++}`} className="text-[12px] leading-relaxed my-1">
        {renderInlineMarkdown(trimmed)}
      </p>
    );
  }

  flushList();

  if (blocks.length === 0) {
    return (
      <p className="text-[12px] text-[var(--text-tertiary)]">
        暂无详细更新说明，可前往 GitHub Releases 查看。
      </p>
    );
  }

  return <div className="space-y-0.5 text-[var(--text-secondary)]">{blocks}</div>;
}

export function UpdateModal() {
  const open = useUIStore((s) => s.updateModalOpen);
  const setOpen = useUIStore((s) => s.setUpdateModalOpen);
  const appVersionInfo = useUIStore((s) => s.appVersionInfo);
  const updateInfo = useUIStore((s) => s.updateInfo);
  const updateChecking = useUIStore((s) => s.updateChecking);
  const updateError = useUIStore((s) => s.updateError);
  const updateStatus = useUIStore((s) => s.updateStatus);
  const autoCheckUpdates = useUIStore((s) => s.autoCheckUpdates);
  const setAutoCheckUpdates = useUIStore((s) => s.setAutoCheckUpdates);
  const skipUpdateVersion = useUIStore((s) => s.skipUpdateVersion);
  const checkForUpdates = useUIStore((s) => s.checkForUpdates);
  const setUpdateStatus = useUIStore((s) => s.setUpdateStatus);
  const addToast = useUIStore((s) => s.addToast);

  const [showAllAssets, setShowAllAssets] = useState(false);
  const [showCurrentNotes, setShowCurrentNotes] = useState(false);
  const [installing, setInstalling] = useState(false);

  const phase = updateStatus.phase;
  const isTransferActive = phase === 'checking' || phase === 'downloading' || phase === 'downloaded';
  const isBusy = updateChecking || phase === 'checking' || phase === 'downloading';

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isBusy) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isBusy, setOpen]);

  if (!open) return null;

  const currentVer = updateInfo?.currentVersion || appVersionInfo?.version || '0.1.2';
  const targetVer = updateStatus.version || updateInfo?.latestVersion || '';
  const hasUpdate = Boolean(!updateChecking && !updateError && updateInfo?.hasUpdate);
  const isUpToDate = Boolean(!updateChecking && !updateError && updateInfo && !updateInfo.hasUpdate);
  const publishedDate = formatPublishedDate(updateInfo?.publishedAt);
  const checkedAtLabel = formatCheckTime(updateInfo?.checkedAt);
  const repoReleasesUrl = appVersionInfo?.repoUrl
    ? `${appVersionInfo.repoUrl.replace(/\/$/, '')}/releases`
    : FALLBACK_RELEASES_URL;
  const primaryDownloadUrl =
    updateInfo?.recommendedAsset?.downloadUrl || updateInfo?.releaseUrl || repoReleasesUrl;

  const handleStartDownload = async (asset?: {
    downloadUrl: string;
    name: string;
  }) => {
    const target = asset ?? updateInfo?.recommendedAsset;
    if (!target || !updateInfo) {
      void backend.openExternalUrl(primaryDownloadUrl);
      return;
    }
    setUpdateStatus({
      phase: 'checking',
      version: updateInfo.latestVersion,
      message: '准备下载更新包...',
    });
    try {
      await backend.startUpdateDownload(
        target.downloadUrl,
        target.name,
        updateInfo.latestVersion,
        updateInfo.checksumsUrl ?? ''
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateStatus({
        phase: 'error',
        version: updateInfo.latestVersion,
        message: msg,
      });
      addToast({ title: '更新下载失败', message: msg, variant: 'error' });
    }
  };

  const handleCancelDownload = async () => {
    try {
      await backend.cancelUpdateDownload();
      setUpdateStatus({ phase: 'idle' });
    } catch (err) {
      addToast({
        title: '取消下载失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleInstall = async () => {
    setInstalling(true);
    try {
      await backend.installDownloadedUpdate();
      window.setTimeout(() => {
        setInstalling(false);
      }, 3000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setUpdateStatus({
        phase: 'error',
        version: targetVer,
        message: msg,
      });
      addToast({ title: '启动更新失败', message: msg, variant: 'error' });
      setInstalling(false);
    }
  };

  return (
    <div
      data-modal-busy={isBusy ? 'true' : undefined}
      className="fixed inset-0 z-[82] bg-[var(--bg-backdrop)] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isBusy) {
          setOpen(false);
        }
      }}
    >
      <div
        data-testid="update-modal"
        className="tg-glass animate-apple-sheet max-w-[560px] w-[92vw] max-h-[82vh] flex flex-col overflow-hidden rounded-[12px]"
        style={{ color: 'var(--text-primary)' }}
      >
        {/* Header */}
        <div
          className="px-4 py-3 flex items-center justify-between shrink-0"
          style={{
            background: 'var(--bg-toolbar)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <span className="font-semibold text-[13.5px] flex items-center gap-2">
            <img
              src="./favicon.png"
              alt="TermGod"
              className="w-[18px] h-[18px] rounded-[4px] object-contain"
            />
            <span>软件更新</span>
            <span className="apple-badge apple-badge-neutral font-mono">v{currentVer}</span>
          </span>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setOpen(false)}
            className="w-6 h-6 rounded-[6px] flex items-center justify-center hover:bg-[var(--bg-toolbar-hover)] cursor-pointer disabled:opacity-40"
            title={isBusy ? '下载进行中，点击下方“后台下载”可收起' : '关闭 (Esc)'}
          >
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[var(--bg-surface)]">
          {isTransferActive && (
            <div className="space-y-3">
              {phase === 'checking' && (
                <div
                  className="p-4 rounded-[10px] border flex items-center gap-3"
                  style={{
                    background: 'var(--bg-panel)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <Loader2
                    size={20}
                    className="animate-spin shrink-0 text-[var(--accent)]"
                  />
                  <div>
                    <div className="text-[13px] font-semibold">正在获取更新清单与校验信息...</div>
                    <div className="text-[11.5px] text-[var(--text-tertiary)]">
                      {updateStatus.message ||
                        `准备从 GitHub 下载 TermGod ${targetVer ? `v${targetVer}` : '最新版本'}`}
                    </div>
                  </div>
                </div>
              )}

              {phase === 'downloading' && (
                <div
                  data-testid="update-download-progress"
                  className="p-3.5 rounded-[10px] border space-y-2.5"
                  style={{
                    background: 'var(--bg-panel)',
                    borderColor: 'color-mix(in srgb, var(--accent) 36%, var(--border))',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[13px] font-semibold flex items-center gap-1.5">
                      <Loader2 size={14} className="animate-spin text-[var(--accent)]" />
                      <span>正在下载 TermGod {targetVer ? `v${targetVer}` : ''}</span>
                    </div>
                    <span className="font-mono text-[12px] font-semibold text-[var(--accent)]">
                      {(updateStatus.percent || 0).toFixed(1)}%
                    </span>
                  </div>

                  <div
                    className="w-full h-2 rounded-full overflow-hidden"
                    style={{ background: 'var(--bg-toolbar-hover)' }}
                  >
                    <div
                      className="h-full rounded-full transition-all duration-150"
                      style={{
                        width: `${Math.max(0, Math.min(100, updateStatus.percent || 0))}%`,
                        background: 'var(--accent)',
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono text-[var(--text-tertiary)]">
                    <span>
                      {updateStatus.total && updateStatus.total > 0
                        ? `${formatBytes(updateStatus.transferred)} / ${formatBytes(updateStatus.total)}`
                        : '正在连接下载节点...'}
                    </span>
                    <span>
                      {updateStatus.bytesPerSecond && updateStatus.bytesPerSecond > 0
                        ? `${formatBytes(updateStatus.bytesPerSecond)}/s`
                        : ''}
                    </span>
                  </div>
                </div>
              )}

              {phase === 'downloaded' && (
                <div
                  data-testid="update-downloaded-banner"
                  className="p-3.5 rounded-[10px] border space-y-1.5"
                  style={{
                    background: 'color-mix(in srgb, var(--sys-green) 12%, var(--bg-panel))',
                    borderColor: 'color-mix(in srgb, var(--sys-green) 45%, transparent)',
                  }}
                >
                  <div className="text-[13.5px] font-semibold flex items-center gap-2">
                    <ShieldCheck size={16} className="text-[var(--sys-green)] shrink-0" />
                    <span>
                      SHA-256 校验通过，TermGod {targetVer ? `v${targetVer}` : ''} 安装包已就绪
                    </span>
                  </div>
                  <div className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    点击下方「立即重启并更新」将自动退出当前窗口、应用新版本并重新启动 TermGod（保留全部本地加密主机库与偏好配置）。
                  </div>
                  {updateStatus.downloadedPath && (
                    <div className="text-[11px] font-mono text-[var(--text-tertiary)] break-all pt-0.5">
                      {updateStatus.downloadedPath}
                    </div>
                  )}
                </div>
              )}

              {updateInfo?.releaseNotes.trim() && (
                <div
                  className="p-3 rounded-[10px] border space-y-1.5"
                  style={{
                    background: 'var(--bg-panel)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <div className="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                    更新内容说明
                  </div>
                  <div className="max-h-[200px] overflow-y-auto pr-1">
                    <ReleaseNotesView notes={updateInfo.releaseNotes} />
                  </div>
                </div>
              )}
            </div>
          )}

          {!isTransferActive && updateChecking && (
            <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-center">
              <Loader2 size={24} className="animate-spin text-[var(--accent)]" />
              <div className="text-[13px] font-medium">正在检查 GitHub 最新版本...</div>
              <div className="text-[11.5px] text-[var(--text-tertiary)]">
                当前本地版本：v{currentVer}
              </div>
            </div>
          )}

          {!isTransferActive && !updateChecking && updateError && (
            <div
              className="p-3.5 rounded-[10px] border space-y-3"
              style={{
                background: 'var(--bg-panel)',
                borderColor: 'var(--border)',
              }}
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle size={18} className="shrink-0 mt-0.5 text-[var(--sys-orange)]" />
                <div className="space-y-1 min-w-0">
                  <div className="text-[13px] font-semibold">检查更新失败</div>
                  <div className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                    {updateError}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void checkForUpdates(true, false)}
                  className="tg-btn-primary"
                >
                  <RefreshCw size={12} />
                  <span>重试检查</span>
                </button>
                <button
                  type="button"
                  onClick={() => void backend.openExternalUrl(repoReleasesUrl)}
                  className="tg-btn"
                >
                  <ExternalLink size={12} />
                  <span>前往 GitHub Releases</span>
                </button>
              </div>
            </div>
          )}

          {!isTransferActive && hasUpdate && updateInfo && (
            <>
              <div
                className="p-3.5 rounded-[10px] border flex flex-wrap items-center justify-between gap-2"
                style={{
                  background: 'var(--accent-soft)',
                  borderColor: 'color-mix(in srgb, var(--accent) 32%, transparent)',
                }}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-[8px] flex items-center justify-center shrink-0 bg-[var(--accent)] text-white">
                    <Sparkles size={16} />
                  </div>
                  <div>
                    <div className="text-[13.5px] font-semibold flex items-center gap-2">
                      <span>发现新版本 v{updateInfo.latestVersion}</span>
                      <span className="apple-badge apple-badge-blue font-mono">
                        {updateInfo.tagName || `v${updateInfo.latestVersion}`}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-[var(--text-secondary)]">
                      当前版本 v{updateInfo.currentVersion}
                      {publishedDate ? ` · 发布于 ${publishedDate}` : ''}
                      {checkedAtLabel ? ` · 检查于 ${checkedAtLabel}` : ''}
                    </div>
                  </div>
                </div>
              </div>

              {/* Release notes */}
              <div
                className="p-3 rounded-[10px] border space-y-1.5"
                style={{
                  background: 'var(--bg-panel)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="text-[11.5px] font-semibold text-[var(--text-secondary)]">
                  更新内容说明
                </div>
                <div className="max-h-[240px] overflow-y-auto pr-1">
                  {updateInfo.releaseNotes.trim() ? (
                    <ReleaseNotesView notes={updateInfo.releaseNotes} />
                  ) : (
                    <p className="text-[12px] text-[var(--text-tertiary)]">
                      暂无详细更新说明，可前往 GitHub Releases 查看。
                    </p>
                  )}
                </div>
              </div>

              {phase === 'error' && (
                <div
                  className="p-3 rounded-[10px] border space-y-2"
                  style={{
                    background: 'var(--bg-panel)',
                    borderColor: 'color-mix(in srgb, var(--sys-orange) 45%, var(--border))',
                  }}
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle size={15} className="shrink-0 mt-0.5 text-[var(--sys-orange)]" />
                    <div className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
                      {updateStatus.message || '应用内下载失败，请重试或改用浏览器下载。'}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleStartDownload()}
                      className="tg-btn"
                    >
                      <RefreshCw size={12} />
                      <span>重试下载</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void backend.openExternalUrl(primaryDownloadUrl)}
                      className="tg-btn-primary"
                    >
                      <ExternalLink size={12} />
                      <span>浏览器下载</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Recommended installer card */}
              {updateInfo.recommendedAsset && (
                <div
                  className="p-3 rounded-[10px] border flex items-center justify-between gap-3"
                  style={{
                    background: 'var(--bg-panel)',
                    borderColor: 'color-mix(in srgb, var(--accent) 40%, var(--border))',
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-semibold flex items-center gap-1.5">
                      <Download size={13} className="text-[var(--accent)] shrink-0" />
                      <span className="truncate">
                        推荐安装包：{updateInfo.recommendedAsset.label}
                      </span>
                      <span className="apple-badge apple-badge-neutral font-mono shrink-0">
                        {formatBytes(updateInfo.recommendedAsset.size)}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] truncate mt-0.5 text-[var(--text-tertiary)]">
                      {updateInfo.recommendedAsset.name}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void backend.openExternalUrl(updateInfo.recommendedAsset!.downloadUrl)
                      }
                      className="tg-btn"
                      title="在默认浏览器中下载"
                    >
                      <ExternalLink size={12} />
                      <span>浏览器下载</span>
                    </button>
                    <button
                      type="button"
                      data-testid="update-download-primary"
                      onClick={() => void handleStartDownload()}
                      className="tg-btn-primary"
                    >
                      <Download size={12} />
                      <span>立即下载更新</span>
                    </button>
                  </div>
                </div>
              )}

              {/* All assets collapsible */}
              <div
                className="rounded-[10px] border overflow-hidden"
                style={{
                  background: 'var(--bg-panel)',
                  borderColor: 'var(--border)',
                }}
              >
                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="update-toggle-all-assets"
                    onClick={() => setShowAllAssets((v) => !v)}
                    className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] cursor-pointer"
                  >
                    {showAllAssets ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span>查看全部平台安装包 ({updateInfo.assets.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void backend.openExternalUrl(updateInfo.releaseUrl || repoReleasesUrl)
                    }
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)] cursor-pointer hover:underline"
                  >
                    <span>打开 Release 页面</span>
                    <ExternalLink size={11} />
                  </button>
                </div>

                {showAllAssets && (
                  <div
                    className="border-t divide-y max-h-[180px] overflow-y-auto"
                    style={{ borderColor: 'var(--border-light)' }}
                  >
                    {updateInfo.assets.length === 0 ? (
                      <div className="px-3 py-2.5 text-[11.5px] text-[var(--text-tertiary)]">
                        该版本暂未上传安装包附件，请点击「打开 Release 页面」查看。
                      </div>
                    ) : (
                      updateInfo.assets.map((asset) => (
                        <button
                          key={asset.name}
                          type="button"
                          onClick={() => void handleStartDownload(asset)}
                          className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-toolbar-hover)] cursor-pointer transition-colors"
                          style={{ borderColor: 'var(--border-light)' }}
                        >
                          <div className="min-w-0">
                            <div className="text-[12px] font-medium truncate">
                              {asset.label}
                              {asset.recommended ? '（推荐）' : ''}
                            </div>
                            <div className="font-mono text-[10.5px] truncate text-[var(--text-tertiary)]">
                              {asset.name}
                            </div>
                          </div>
                          <span className="font-mono text-[11px] shrink-0 text-[var(--text-secondary)]">
                            {formatBytes(asset.size)}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {!isTransferActive && isUpToDate && updateInfo && (
            <div className="space-y-3">
              <div
                className="p-4 rounded-[10px] border flex flex-col items-center text-center gap-2"
                style={{
                  background: 'var(--bg-panel)',
                  borderColor: 'var(--border)',
                }}
              >
                <CheckCircle2 size={28} className="text-[var(--sys-green)]" />
                <div className="text-[13.5px] font-semibold">当前已是最新版本</div>
                <div className="text-[12px] text-[var(--text-secondary)]">
                  TermGod v{updateInfo.currentVersion}
                  {checkedAtLabel ? ` · 上次检查：${checkedAtLabel}` : ''}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void backend.openExternalUrl(updateInfo.releaseUrl || repoReleasesUrl)
                  }
                  className="tg-btn mt-1"
                >
                  <ExternalLink size={12} />
                  <span>查看 GitHub Releases</span>
                </button>
              </div>

              {updateInfo.releaseNotes.trim() && (
                <div
                  className="rounded-[10px] border overflow-hidden"
                  style={{
                    background: 'var(--bg-panel)',
                    borderColor: 'var(--border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setShowCurrentNotes((v) => !v)}
                    className="w-full px-3 py-2 flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] cursor-pointer"
                  >
                    {showCurrentNotes ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    <span>查看当前版本更新说明</span>
                  </button>
                  {showCurrentNotes && (
                    <div
                      className="px-3 pb-3 pt-1.5 border-t max-h-[200px] overflow-y-auto"
                      style={{ borderColor: 'var(--border-light)' }}
                    >
                      <ReleaseNotesView notes={updateInfo.releaseNotes} />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {!isTransferActive && !updateChecking && !updateError && !updateInfo && (
            <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-center">
              <div className="text-[13px] font-medium">尚未检查更新</div>
              <div className="text-[11.5px] text-[var(--text-tertiary)]">
                点击下方「重新检查」获取最新版本信息
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0"
          style={{
            background: 'var(--bg-toolbar)',
            borderTop: '1px solid var(--border)',
          }}
        >
          <label className="inline-flex items-center gap-1.5 text-[11.5px] cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="update-auto-check-toggle"
              checked={autoCheckUpdates}
              onChange={(e) => setAutoCheckUpdates(e.target.checked)}
              className="accent-[var(--accent)] cursor-pointer"
            />
            <span className="text-[var(--text-secondary)]">启动时自动检查更新</span>
          </label>

          <div className="flex items-center gap-2">
            {phase === 'downloaded' ? (
              <>
                <button type="button" onClick={() => setOpen(false)} className="tg-btn">
                  稍后重启
                </button>
                <button
                  type="button"
                  disabled={installing}
                  data-testid="update-install-restart-btn"
                  onClick={() => void handleInstall()}
                  className="tg-btn-primary"
                >
                  <RefreshCw size={12} className={installing ? 'animate-spin' : ''} />
                  <span>{installing ? '正在退出并更新...' : '立即重启并更新'}</span>
                </button>
              </>
            ) : phase === 'downloading' ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleCancelDownload()}
                  className="tg-btn"
                >
                  取消下载
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="tg-btn-primary"
                >
                  后台下载
                </button>
              </>
            ) : phase === 'checking' ? (
              <button
                type="button"
                onClick={() => void handleCancelDownload()}
                className="tg-btn"
              >
                取消
              </button>
            ) : hasUpdate && updateInfo ? (
              <>
                <button
                  type="button"
                  data-testid="update-skip-btn"
                  onClick={() => skipUpdateVersion(updateInfo.latestVersion)}
                  className="tg-btn"
                >
                  跳过此版本
                </button>
                <button
                  type="button"
                  disabled={updateChecking}
                  data-testid="update-recheck-btn"
                  onClick={() => void checkForUpdates(true, false)}
                  className="tg-btn"
                >
                  <RefreshCw size={12} />
                  <span>重新检查</span>
                </button>
                <button
                  type="button"
                  data-testid="update-close-btn"
                  onClick={() => setOpen(false)}
                  className="tg-btn"
                >
                  关闭
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  data-testid="update-recheck-btn"
                  disabled={updateChecking}
                  onClick={() => void checkForUpdates(true, false)}
                  className="tg-btn"
                >
                  <RefreshCw size={12} className={updateChecking ? 'animate-spin' : ''} />
                  <span>重新检查</span>
                </button>
                <button
                  type="button"
                  data-testid="update-close-btn"
                  onClick={() => setOpen(false)}
                  className="tg-btn-primary"
                >
                  关闭
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
