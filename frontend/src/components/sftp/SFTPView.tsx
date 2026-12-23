import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  Eye,
  FolderSync,
  Loader2,
  PanelBottom,
  PanelRight,
  RefreshCw,
  Server,
  Upload,
} from 'lucide-react';
import { backend } from '@/lib/backend';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { PreviewTarget, SFTPEntry, TransferProgress, WorkspaceTab } from '@/types';
import { FilePane } from './FilePane';
import { FilePreviewPanel } from './FilePreviewPanel';
import { TransfersPopover } from './TransfersPopover';
import { baseName, getParentPath, joinPanePath } from './sftpUtils';

const PREVIEW_HEIGHT_KEY = 'termgod:previewHeight';

function readStoredPreviewHeight(): number {
  try {
    if (typeof localStorage === 'undefined') return 320;
    const raw = localStorage.getItem(PREVIEW_HEIGHT_KEY);
    if (!raw) return 320;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(180, Math.min(800, n)) : 320;
  } catch {
    return 320;
  }
}

function writeStoredPreviewHeight(height: number): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PREVIEW_HEIGHT_KEY, String(height));
    }
  } catch {
    // ignore
  }
}

export interface SFTPViewProps {
  hostId?: string;
  tab?: WorkspaceTab;
  isActive?: boolean;
}

export function SFTPView({ hostId, tab }: SFTPViewProps) {
  const hosts = useVaultStore((s) => s.hosts);
  const openFilePreviewTab = useWorkspaceStore((s) => s.openFilePreviewTab);
  const addToast = useUIStore((s) => s.addToast);
  const previewPosition = useUIStore((s) => s.previewPosition);
  const setPreviewPosition = useUIStore((s) => s.setPreviewPosition);

  const boundHostId = hostId ?? tab?.hostId ?? '';
  const [selectedHostId, setSelectedHostId] = useState<string>(boundHostId);

  useEffect(() => {
    if (boundHostId) {
      setSelectedHostId(boundHostId);
    }
  }, [boundHostId]);

  useEffect(() => {
    setPreviewTarget((prev) => {
      if (prev && prev.source === 'remote' && prev.hostId !== selectedHostId) {
        return null;
      }
      return prev;
    });
  }, [selectedHostId]);

  const activeHost = useMemo(
    () => hosts.find((h) => h.id === selectedHostId),
    [hosts, selectedHostId]
  );

  // Local pane state
  const [localPath, setLocalPath] = useState<string>('');
  const [localEntries, setLocalEntries] = useState<SFTPEntry[]>([]);
  const [localLoading, setLocalLoading] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localSelected, setLocalSelected] = useState<string[]>([]);

  // Remote SFTP session & pane state
  const [sftpId, setSftpId] = useState<string>('');
  const [connecting, setConnecting] = useState<boolean>(false);
  const [connectTick, setConnectTick] = useState<number>(0);
  const [remotePath, setRemotePath] = useState<string>('');
  const [remoteEntries, setRemoteEntries] = useState<SFTPEntry[]>([]);
  const [remoteLoading, setRemoteLoading] = useState<boolean>(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [remoteSelected, setRemoteSelected] = useState<string[]>([]);

  // Transfers & popover
  const [transfers, setTransfers] = useState<TransferProgress[]>([]);
  const [transfersOpen, setTransfersOpen] = useState<boolean>(false);
  const transfersPopoverRef = useRef<HTMLDivElement>(null);
  const transfersButtonRef = useRef<HTMLButtonElement>(null);

  // Live File Preview split pane (bottom or right dockable)
  const [previewPaneOpen, setPreviewPaneOpen] = useState<boolean>(false);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [previewWidth, setPreviewWidth] = useState<number>(410);
  const [previewHeight, setPreviewHeight] = useState<number>(readStoredPreviewHeight);
  const previewHeightRef = useRef(previewHeight);
  previewHeightRef.current = previewHeight;
  const previewContainerRef = useRef<HTMLDivElement>(null);

  // Drag payload across panes
  const dragRef = useRef<{ source: 'local' | 'remote'; entries: SFTPEntry[] } | null>(null);

  // Latest paths for auto-refresh after transfer completion
  const localPathRef = useRef(localPath);
  localPathRef.current = localPath;
  const remotePathRef = useRef(remotePath);
  remotePathRef.current = remotePath;
  const sftpIdRef = useRef(sftpId);
  sftpIdRef.current = sftpId;

  const loadLocalDir = useCallback(async (targetPath: string) => {
    setLocalLoading(true);
    setLocalError(null);
    try {
      const res = await backend.localListDir(targetPath);
      setLocalPath(res.path);
      setLocalEntries(res.entries ?? []);
      setLocalSelected([]);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLocalLoading(false);
    }
  }, []);

  const loadRemoteDir = useCallback(async (id: string, targetPath: string) => {
    if (!id) return;
    setRemoteLoading(true);
    setRemoteError(null);
    try {
      const res = await backend.sftpListDir(id, targetPath);
      setRemotePath(res.path);
      setRemoteEntries(res.entries ?? []);
      setRemoteSelected([]);
    } catch (err) {
      setRemoteError(err instanceof Error ? err.message : String(err));
    } finally {
      setRemoteLoading(false);
    }
  }, []);

  // Load initial local directory
  useEffect(() => {
    void loadLocalDir('');
  }, [loadLocalDir]);

  // Open & manage SFTP session for selected host
  useEffect(() => {
    if (!selectedHostId) {
      setSftpId('');
      setRemotePath('');
      setRemoteEntries([]);
      setRemoteError(null);
      return;
    }

    let cancelled = false;
    let openedId = '';

    setConnecting(true);
    setRemoteError(null);
    setRemoteEntries([]);
    setRemoteSelected([]);

    void backend
      .sftpOpen(selectedHostId)
      .then(async (id) => {
        if (cancelled) {
          await backend.sftpClose(id).catch(() => {});
          return;
        }
        openedId = id;
        setSftpId(id);
        setConnecting(false);
        await loadRemoteDir(id, '');
      })
      .catch((err) => {
        if (cancelled) return;
        setConnecting(false);
        setSftpId('');
        setRemoteError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
      if (openedId) {
        void backend.sftpClose(openedId).catch(() => {});
      }
    };
  }, [selectedHostId, connectTick, loadRemoteDir]);

  // Subscribe to real-time SFTP transfer progress events
  useEffect(() => {
    return backend.onSftpProgress((progress) => {
      setTransfers((prev) => {
        const exists = prev.some((t) => t.transferId === progress.transferId);
        if (exists) {
          return prev.map((t) => (t.transferId === progress.transferId ? progress : t));
        }
        return [progress, ...prev].slice(0, 40);
      });

      if (progress.done) {
        if (progress.error) {
          addToast({
            title: progress.direction === 'upload' ? '上传失败' : '下载失败',
            message: `${progress.fileName}: ${progress.error}`,
            variant: 'error',
          });
        } else {
          if (progress.direction === 'upload' && sftpIdRef.current) {
            void loadRemoteDir(sftpIdRef.current, remotePathRef.current);
          } else if (progress.direction === 'download') {
            void loadLocalDir(localPathRef.current);
          }
        }
      }
    });
  }, [addToast, loadLocalDir, loadRemoteDir]);

  // Close Transfers popover on outside click
  useEffect(() => {
    if (!transfersOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        transfersPopoverRef.current?.contains(target) ||
        transfersButtonRef.current?.contains(target)
      ) {
        return;
      }
      setTransfersOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTransfersOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [transfersOpen]);

  const registerPendingTransfer = useCallback((item: TransferProgress) => {
    setTransfers((prev) => {
      if (prev.some((t) => t.transferId === item.transferId)) return prev;
      return [item, ...prev].slice(0, 40);
    });
  }, []);

  const queueUploadFiles = useCallback(
    async (localFilePaths: string[]) => {
      if (!sftpId) {
        addToast({ title: '请先连接远程主机', variant: 'warning' });
        return;
      }
      if (localFilePaths.length === 0) return;

      setTransfersOpen(true);
      for (const srcPath of localFilePaths) {
        const fileName = baseName(srcPath);
        const destRemotePath = joinPanePath(remotePath || '.', fileName);
        try {
          const transferId = await backend.sftpUpload(sftpId, srcPath, destRemotePath);
          registerPendingTransfer({
            transferId,
            direction: 'upload',
            fileName,
            localPath: srcPath,
            remotePath: destRemotePath,
            transferred: 0,
            total: 0,
            done: false,
          });
        } catch (err) {
          addToast({
            title: '上传失败',
            message: `${fileName}: ${err instanceof Error ? err.message : String(err)}`,
            variant: 'error',
          });
        }
      }
    },
    [sftpId, remotePath, addToast, registerPendingTransfer]
  );

  const queueDownloadFiles = useCallback(
    async (remoteFiles: SFTPEntry[]) => {
      if (!sftpId) return;
      const files = remoteFiles.filter((e) => !e.isDir);
      if (files.length === 0) {
        addToast({
          title: '请选择要下载的文件',
          message: '请选择至少一个文件（暂不支持直接下载文件夹）。',
          variant: 'info',
        });
        return;
      }

      setTransfersOpen(true);
      for (const entry of files) {
        const destLocalPath = joinPanePath(localPath || '~/', entry.name);
        try {
          const transferId = await backend.sftpDownload(sftpId, entry.path, destLocalPath);
          registerPendingTransfer({
            transferId,
            direction: 'download',
            fileName: entry.name,
            localPath: destLocalPath,
            remotePath: entry.path,
            transferred: 0,
            total: entry.size,
            done: false,
          });
        } catch (err) {
          addToast({
            title: '下载失败',
            message: `${entry.name}: ${err instanceof Error ? err.message : String(err)}`,
            variant: 'error',
          });
        }
      }
    },
    [sftpId, localPath, addToast, registerPendingTransfer]
  );

  const handleUploadEntries = useCallback(
    async (entriesToUpload: SFTPEntry[]) => {
      const files = entriesToUpload.filter((e) => !e.isDir);
      if (files.length === 0) {
        addToast({
          title: '请选择要上传的文件',
          message: '请选择至少一个本地文件进行 SFTP 上传。',
          variant: 'info',
        });
        return;
      }
      await queueUploadFiles(files.map((f) => f.path));
    },
    [queueUploadFiles, addToast]
  );

  const handlePickLocalFiles = async () => {
    if (!sftpId) {
      addToast({ title: '请先连接远程主机', variant: 'warning' });
      return;
    }
    try {
      const paths = await backend.pickLocalFiles();
      if (paths.length > 0) {
        await queueUploadFiles(paths);
      } else {
        const isWails = await backend.isWails();
        if (!isWails) {
          addToast({
            title: '请从左侧本地面板选择',
            message: '原生文件选择器在桌面端可用；您也可直接拖拽左侧本地文件到右侧上传。',
            variant: 'info',
          });
        }
      }
    } catch (err) {
      addToast({
        title: '文件选择失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleChooseLocalDirectory = async () => {
    try {
      const dir = await backend.pickLocalDirectory();
      if (dir) {
        await loadLocalDir(dir);
      }
    } catch (err) {
      addToast({
        title: '目录选择失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleRemoteCreateFolder = async (folderName: string) => {
    if (!sftpId) return;
    try {
      const target = joinPanePath(remotePath || '.', folderName);
      await backend.sftpMkdir(sftpId, target);
      await loadRemoteDir(sftpId, remotePath);
      addToast({ title: '文件夹已创建', message: folderName, variant: 'success' });
    } catch (err) {
      addToast({
        title: '创建文件夹失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleRemoteRename = async (entry: SFTPEntry, newName: string) => {
    if (!sftpId) return;
    try {
      const nextPath = joinPanePath(getParentPath(entry.path), newName);
      await backend.sftpRename(sftpId, entry.path, nextPath);
      await loadRemoteDir(sftpId, remotePath);
      addToast({ title: '重命名成功', message: `${entry.name} → ${newName}`, variant: 'success' });
    } catch (err) {
      addToast({
        title: '重命名失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleRemoteDelete = async (items: SFTPEntry[]) => {
    if (!sftpId) return;
    try {
      for (const item of items) {
        await backend.sftpRemove(sftpId, item.path, item.isDir);
      }
      await loadRemoteDir(sftpId, remotePath);
      addToast({
        title: '已删除',
        message: items.length === 1 ? items[0].name : `已删除 ${items.length} 个项目`,
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: '删除失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const openInlinePreview = useCallback(
    (source: 'local' | 'remote', entry: SFTPEntry) => {
      if (entry.isDir) return;
      if (source === 'remote' && !selectedHostId) return;
      setPreviewTarget({
        source,
        hostId: source === 'remote' ? selectedHostId : undefined,
        path: entry.path,
        name: entry.name,
      });
      setPreviewPaneOpen(true);
    },
    [selectedHostId]
  );

  const openTabPreview = useCallback(
    (source: 'local' | 'remote', entry: SFTPEntry) => {
      if (entry.isDir) return;
      if (source === 'remote' && !selectedHostId) return;
      openFilePreviewTab({
        source,
        hostId: source === 'remote' ? selectedHostId : undefined,
        path: entry.path,
        name: entry.name,
      });
    },
    [selectedHostId, openFilePreviewTab]
  );

  // Resize sash for live preview panel (bottom or right)
  const handlePreviewResizeStart = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const container = previewContainerRef.current;
      if (!container) return;

      const isBottom = previewPosition === 'bottom';

      const onMove = (moveEvent: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        if (isBottom) {
          const nextHeight = rect.bottom - moveEvent.clientY;
          const maxHeight = Math.max(180, Math.floor(rect.height * 0.68));
          const clamped = Math.round(Math.max(180, Math.min(maxHeight, nextHeight)));
          previewHeightRef.current = clamped;
          setPreviewHeight(clamped);
        } else {
          const nextWidth = rect.right - moveEvent.clientX;
          const maxWidth = Math.max(320, Math.floor(rect.width * 0.52));
          const clamped = Math.round(Math.max(320, Math.min(maxWidth, nextWidth)));
          setPreviewWidth(clamped);
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        if (isBottom) {
          writeStoredPreviewHeight(previewHeightRef.current);
        }
      };

      document.body.style.cursor = isBottom ? 'row-resize' : 'col-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [previewPosition]
  );

  const selectedLocalEntries = useMemo(
    () => localEntries.filter((e) => localSelected.includes(e.path) && !e.isDir),
    [localEntries, localSelected]
  );

  const selectedRemoteEntries = useMemo(
    () => remoteEntries.filter((e) => remoteSelected.includes(e.path) && !e.isDir),
    [remoteEntries, remoteSelected]
  );

  const activeTransferCount = transfers.filter((t) => !t.done).length;
  const isRemoteConnected = Boolean(sftpId) && !connecting;

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden bg-apple-surface">
      {/* Top SFTP Studio Toolbar */}
      <div className="h-[42px] px-3.5 border-b border-[var(--border)] bg-apple-panel/80 flex items-center justify-between gap-3 shrink-0 relative z-20">
        {/* Left: Host selector + connection badge */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-[6px] bg-apple-teal/15 text-apple-teal flex items-center justify-center shrink-0">
            <FolderSync className="w-3.5 h-3.5" />
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <select
              value={selectedHostId}
              onChange={(e) => setSelectedHostId(e.target.value)}
              aria-label="选择 SSH 主机"
              className="tg-select max-w-[230px] font-medium"
            >
              <option value="">选择 SSH 主机...</option>
              {hosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.label} ({h.username}@{h.address})
                </option>
              ))}
            </select>

            {selectedHostId && (
              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                    connecting
                      ? 'bg-apple-orange/15 text-apple-orange'
                      : remoteError
                        ? 'bg-apple-red/15 text-apple-red'
                        : isRemoteConnected
                          ? 'bg-apple-green/15 text-apple-green'
                          : 'bg-apple-control text-apple-secondary'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      connecting
                        ? 'bg-apple-orange animate-pulse'
                        : remoteError
                          ? 'bg-apple-red'
                          : isRemoteConnected
                            ? 'bg-apple-green'
                            : 'bg-apple-tertiary'
                    }`}
                  />
                  <span>
                    {connecting
                      ? '连接中...'
                      : remoteError
                        ? '已断开'
                        : isRemoteConnected
                          ? '已连接'
                          : '未连接'}
                  </span>
                </span>

                <button
                  type="button"
                  onClick={() => setConnectTick((t) => t + 1)}
                  title="重新连接 SFTP 会话"
                  className="w-[24px] h-[24px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${connecting ? 'animate-spin' : ''}`} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Transfer Actions + Live Preview Toggle + Transfers Popover */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!isRemoteConnected || selectedLocalEntries.length === 0}
            onClick={() => void handleUploadEntries(selectedLocalEntries)}
            className="tg-btn"
          >
            <span>上传</span>
            <ArrowRight className="w-3.5 h-3.5 text-apple-accent" />
          </button>

          <button
            type="button"
            disabled={!isRemoteConnected || selectedRemoteEntries.length === 0}
            onClick={() => void queueDownloadFiles(selectedRemoteEntries)}
            className="tg-btn"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-apple-teal" />
            <span>下载</span>
          </button>

          <button
            type="button"
            disabled={!isRemoteConnected}
            onClick={() => void handlePickLocalFiles()}
            className="tg-btn-primary"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">上传本地文件...</span>
          </button>

          <button
            type="button"
            onClick={() => setPreviewPaneOpen((v) => !v)}
            title="切换实时文件预览面板"
            className={`tg-btn ${
              previewPaneOpen
                ? '!bg-apple-accentSoft !border-[var(--accent)] !text-apple-accent'
                : ''
            }`}
          >
            {previewPaneOpen ? (
              previewPosition === 'bottom' ? (
                <PanelBottom className="w-3.5 h-3.5" />
              ) : (
                <PanelRight className="w-3.5 h-3.5" />
              )
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
            <span className="hidden md:inline">预览面板</span>
          </button>

          <div className="tg-segmented" role="group" aria-label="预览面板停靠位置">
            <button
              type="button"
              title="预览面板停靠底部"
              onClick={() => setPreviewPosition('bottom')}
              className={`tg-segmented-btn !px-2 ${
                previewPosition === 'bottom' ? 'active' : ''
              }`}
            >
              <PanelBottom className="w-3 h-3" />
              <span className="hidden xl:inline">底部</span>
            </button>
            <button
              type="button"
              title="预览面板停靠右侧"
              onClick={() => setPreviewPosition('right')}
              className={`tg-segmented-btn !px-2 ${
                previewPosition === 'right' ? 'active' : ''
              }`}
            >
              <PanelRight className="w-3 h-3" />
              <span className="hidden xl:inline">右侧</span>
            </button>
          </div>

          <div className="relative">
            <button
              ref={transfersButtonRef}
              type="button"
              onClick={() => setTransfersOpen((v) => !v)}
              title="传输队列"
              className={`tg-btn ${
                transfersOpen
                  ? '!bg-[var(--accent)] !text-white !border-[var(--accent)]'
                  : ''
              }`}
            >
              {activeTransferCount > 0 ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowDownToLine className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">传输队列</span>
              {transfers.length > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10.5px] tabular-nums ${
                    transfersOpen
                      ? 'bg-white/25 text-white'
                      : activeTransferCount > 0
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-control-strong)] text-apple-secondary'
                  }`}
                >
                  {activeTransferCount > 0 ? activeTransferCount : transfers.length}
                </span>
              )}
            </button>

            {transfersOpen && (
              <div ref={transfersPopoverRef} className="absolute right-0 top-[32px] z-40">
                <TransfersPopover
                  transfers={transfers}
                  onClearCompleted={() =>
                    setTransfers((prev) => prev.filter((t) => !t.done))
                  }
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Split: Dual-Pane File Browser + Configurable Bottom/Right Live Preview */}
      <div
        ref={previewContainerRef}
        className={`flex-1 flex min-w-0 min-h-0 overflow-hidden ${
          previewPaneOpen && previewPosition === 'bottom' ? 'flex-col' : 'flex-row'
        }`}
      >
        {/* Dual-Pane Local & Remote Browser */}
        <div className="flex-1 flex flex-col lg:flex-row min-w-0 min-h-0 overflow-hidden">
          {/* Left: Local Filesystem */}
          <FilePane
            paneKind="local"
            title="本地文件"
            subtitle="本机文件系统"
            path={localPath}
            entries={localEntries}
            loading={localLoading}
            error={localError}
            connected={true}
            compact={previewPaneOpen && previewPosition === 'right'}
            selectedPaths={localSelected}
            onSelectPaths={setLocalSelected}
            onSingleSelectFile={(entry) => {
              if (previewPaneOpen) openInlinePreview('local', entry);
            }}
            onNavigate={(target) => void loadLocalDir(target)}
            onRefresh={() => void loadLocalDir(localPath)}
            onChooseLocalFolder={() => void handleChooseLocalDirectory()}
            onPreviewFile={(entry) => openInlinePreview('local', entry)}
            onOpenPreviewTab={(entry) => openTabPreview('local', entry)}
            onTransferEntries={(items) => void handleUploadEntries(items)}
            onDragStartEntries={(source, items) => {
              dragRef.current = { source, entries: items };
            }}
            onDropFromOtherPane={(source) => {
              if (source === 'remote' && dragRef.current?.source === 'remote') {
                void queueDownloadFiles(dragRef.current.entries);
              }
              dragRef.current = null;
            }}
          />

          {/* Hairline Divider */}
          <div className="h-[1px] lg:h-full lg:w-[1px] bg-[var(--border)] shrink-0" />

          {/* Right: Remote SFTP Host */}
          <FilePane
            paneKind="remote"
            title={activeHost ? activeHost.label : '远程 SFTP'}
            subtitle={
              activeHost
                ? `${activeHost.username}@${activeHost.address}:${activeHost.port}`
                : undefined
            }
            path={remotePath}
            entries={remoteEntries}
            loading={remoteLoading || connecting}
            error={remoteError}
            connected={isRemoteConnected}
            compact={previewPaneOpen && previewPosition === 'right'}
            emptyConnectView={
              !selectedHostId ? (
                <div className="text-center max-w-[340px] space-y-3">
                  <div className="w-10 h-10 rounded-[10px] bg-apple-teal/15 text-apple-teal flex items-center justify-center mx-auto">
                    <Server className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-[13px] font-semibold text-apple-text">
                      选择远程 SSH 主机
                    </div>
                    <p className="text-[12px] text-apple-secondary mt-1">
                      从上方下拉框选择已保存的 SSH 主机即可浏览远程目录并拖拽传输；左侧本地文件可直接预览。
                    </p>
                  </div>
                  {hosts.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                      {hosts.slice(0, 4).map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => setSelectedHostId(h.id)}
                          className="tg-btn"
                        >
                          {h.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : connecting ? (
                <div className="flex flex-col items-center gap-2 text-[12px] text-apple-secondary">
                  <Loader2 className="w-5 h-5 animate-spin text-apple-accent" />
                  <span>正在建立 SFTP 通道...</span>
                </div>
              ) : undefined
            }
            selectedPaths={remoteSelected}
            onSelectPaths={setRemoteSelected}
            onSingleSelectFile={(entry) => {
              if (previewPaneOpen) openInlinePreview('remote', entry);
            }}
            onNavigate={(target) => void loadRemoteDir(sftpId, target)}
            onRefresh={() => void loadRemoteDir(sftpId, remotePath)}
            onCreateFolder={handleRemoteCreateFolder}
            onRename={handleRemoteRename}
            onDelete={handleRemoteDelete}
            onPreviewFile={(entry) => openInlinePreview('remote', entry)}
            onOpenPreviewTab={(entry) => openTabPreview('remote', entry)}
            onTransferEntries={(items) => void queueDownloadFiles(items)}
            onDragStartEntries={(source, items) => {
              dragRef.current = { source, entries: items };
            }}
            onDropFromOtherPane={(source) => {
              if (source === 'local' && dragRef.current?.source === 'local') {
                void handleUploadEntries(dragRef.current.entries);
              }
              dragRef.current = null;
            }}
          />
        </div>

        {/* Resizable Bottom/Right Live Preview Pane */}
        {previewPaneOpen && (
          <>
            <div
              role="separator"
              aria-orientation={previewPosition === 'bottom' ? 'horizontal' : 'vertical'}
              aria-label={previewPosition === 'bottom' ? '调整预览面板高度' : '调整预览面板宽度'}
              onPointerDown={handlePreviewResizeStart}
              onDoubleClick={() => {
                if (previewPosition === 'bottom') {
                  setPreviewHeight(320);
                  writeStoredPreviewHeight(320);
                } else {
                  setPreviewWidth(410);
                }
              }}
              className={`group relative shrink-0 z-20 flex items-center justify-center select-none ${
                previewPosition === 'bottom'
                  ? 'h-[5px] -my-[2px] cursor-row-resize'
                  : 'w-[5px] -mx-[2px] cursor-col-resize'
              }`}
            >
              <div
                className={`bg-[var(--border)] group-hover:bg-[var(--accent)] transition-colors ${
                  previewPosition === 'bottom' ? 'h-[1px] w-full' : 'w-[1px] h-full'
                }`}
              />
            </div>

            <div
              style={
                previewPosition === 'bottom'
                  ? { height: `${previewHeight}px` }
                  : { width: `${previewWidth}px` }
              }
              className={`shrink-0 flex flex-col overflow-hidden bg-apple-surface ${
                previewPosition === 'bottom'
                  ? 'min-h-[180px] max-h-[68%] min-w-0'
                  : 'min-w-[320px] max-w-[52%] min-h-0'
              }`}
            >
              <FilePreviewPanel
                target={previewTarget}
                sftpId={sftpId || undefined}
                dockPosition={previewPosition}
                onChangeDockPosition={setPreviewPosition}
                onClose={() => setPreviewPaneOpen(false)}
                onOpenInTab={(t) => openFilePreviewTab(t)}
                onSaved={(t) => {
                  if (t.source === 'local') {
                    void loadLocalDir(localPathRef.current);
                  } else if (sftpIdRef.current) {
                    void loadRemoteDir(sftpIdRef.current, remotePathRef.current);
                  }
                }}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default SFTPView;
