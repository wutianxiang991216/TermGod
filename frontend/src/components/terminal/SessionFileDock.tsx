import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Compass,
  Eye,
  FolderOpen,
  HardDrive,
  Loader2,
  MoreHorizontal,
  PanelBottom,
  PanelRight,
  RefreshCw,
  Server,
  Upload,
  X,
} from 'lucide-react';
import { backend } from '@/lib/backend';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { PreviewTarget, SFTPEntry } from '@/types';
import { FilePane } from '@/components/sftp/FilePane';
import { FilePreviewPanel } from '@/components/sftp/FilePreviewPanel';
import { baseName, getParentPath, joinPanePath } from '@/components/sftp/sftpUtils';

export interface SessionFileDockProps {
  hostId?: string;
  detectedCwd?: string;
  dockPosition: 'bottom' | 'right';
  onChangeDockPosition: (pos: 'bottom' | 'right') => void;
  onClose: () => void;
}

export function SessionFileDock({
  hostId,
  detectedCwd,
  dockPosition,
  onChangeDockPosition,
  onClose,
}: SessionFileDockProps) {
  const hosts = useVaultStore((s) => s.hosts);
  const openFilePreviewTab = useWorkspaceStore((s) => s.openFilePreviewTab);
  const addToast = useUIStore((s) => s.addToast);

  const isRemote = Boolean(hostId);
  const activeHost = useMemo(
    () => (hostId ? hosts.find((h) => h.id === hostId) : undefined),
    [hosts, hostId]
  );

  // SFTP session state (when hostId is defined)
  const [sftpId, setSftpId] = useState<string>('');
  const [connecting, setConnecting] = useState<boolean>(false);
  const [connectTick, setConnectTick] = useState<number>(0);

  // Directory listing state (shared cleanly for remote or local)
  const [currentPath, setCurrentPath] = useState<string>('');
  const [entries, setEntries] = useState<SFTPEntry[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);

  // Terminal CWD follow toggle
  const [followCwd, setFollowCwd] = useState<boolean>(true);
  const lastFollowedCwdRef = useRef<string>('');

  // Inline preview split inside dock
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [previewSplitSize, setPreviewSplitSize] = useState<number>(420);
  const dockSplitRef = useRef<HTMLDivElement>(null);

  // Responsive header width observer & overflow menu for narrow right-dock widths
  const dockRootRef = useRef<HTMLDivElement>(null);
  const [dockWidth, setDockWidth] = useState<number>(() => (dockPosition === 'bottom' ? 800 : 420));
  const [dockMenuOpen, setDockMenuOpen] = useState<boolean>(false);
  const dockMenuRef = useRef<HTMLDivElement>(null);
  const dockMenuBtnRef = useRef<HTMLButtonElement>(null);

  // Active transfer badge
  const [activeTransfers, setActiveTransfers] = useState<number>(0);

  const currentPathRef = useRef(currentPath);
  currentPathRef.current = currentPath;
  const sftpIdRef = useRef(sftpId);
  sftpIdRef.current = sftpId;

  useEffect(() => {
    const el = dockRootRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        if (w > 0) setDockWidth(w);
      }
    });
    ro.observe(el);
    const initialW = Math.round(el.getBoundingClientRect().width);
    if (initialW > 0) setDockWidth(initialW);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!dockMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (dockMenuRef.current?.contains(target) || dockMenuBtnRef.current?.contains(target)) {
        return;
      }
      setDockMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDockMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [dockMenuOpen]);

  const loadDirectory = useCallback(
    async (targetPath: string, overrideSftpId?: string) => {
      if (isRemote) {
        const id = overrideSftpId ?? sftpIdRef.current;
        if (!id) return;
        setLoading(true);
        setError(null);
        try {
          const res = await backend.sftpListDir(id, targetPath);
          setCurrentPath(res.path);
          setEntries(res.entries ?? []);
          setSelectedPaths([]);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setLoading(false);
        }
      } else {
        setLoading(true);
        setError(null);
        try {
          const res = await backend.localListDir(targetPath);
          setCurrentPath(res.path);
          setEntries(res.entries ?? []);
          setSelectedPaths([]);
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err));
        } finally {
          setLoading(false);
        }
      }
    },
    [isRemote]
  );

  // Open SFTP or load Local directory whenever hostId changes
  useEffect(() => {
    setPreviewTarget(null);
    setSelectedPaths([]);
    setCurrentPath('');
    setEntries([]);
    setError(null);
    lastFollowedCwdRef.current = '';

    if (!hostId) {
      setSftpId('');
      sftpIdRef.current = '';
      setConnecting(false);
      void loadDirectory('');
      return;
    }

    let cancelled = false;
    let openedId = '';
    setConnecting(true);
    setSftpId('');
    sftpIdRef.current = '';

    void backend
      .sftpOpen(hostId)
      .then(async (id) => {
        if (cancelled) {
          await backend.sftpClose(id).catch(() => {});
          return;
        }
        openedId = id;
        setSftpId(id);
        sftpIdRef.current = id;
        setConnecting(false);
        await loadDirectory('', id);
      })
      .catch((err) => {
        if (cancelled) return;
        setConnecting(false);
        setSftpId('');
        sftpIdRef.current = '';
        setError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
      if (openedId) {
        void backend.sftpClose(openedId).catch(() => {});
      }
    };
  }, [hostId, connectTick, loadDirectory]);

  // Terminal CWD Follow: auto-navigate when terminal detects a new directory
  useEffect(() => {
    if (!followCwd || !detectedCwd) return;
    if (isRemote && !sftpId) return;
    if (lastFollowedCwdRef.current === detectedCwd) return;
    if (detectedCwd === currentPathRef.current) return;

    // Avoid sending Windows drive path to remote Linux SFTP or Unix path to Windows local
    if (isRemote && /^[A-Za-z]:\\/.test(detectedCwd)) return;

    lastFollowedCwdRef.current = detectedCwd;
    void loadDirectory(detectedCwd);
  }, [followCwd, detectedCwd, isRemote, sftpId, loadDirectory]);

  // Listen for SFTP transfer completion to refresh remote directory
  useEffect(() => {
    if (!isRemote) return;
    return backend.onSftpProgress((progress) => {
      if (progress.done) {
        setActiveTransfers((n) => Math.max(0, n - 1));
        if (progress.error) {
          addToast({
            title: progress.direction === 'upload' ? '上传失败' : '下载失败',
            message: `${progress.fileName}: ${progress.error}`,
            variant: 'error',
          });
        } else {
          if (progress.direction === 'upload' && sftpIdRef.current) {
            void loadDirectory(currentPathRef.current, sftpIdRef.current);
          }
          addToast({
            title: progress.direction === 'upload' ? '上传完成' : '下载完成',
            message: progress.fileName,
            variant: 'success',
          });
        }
      }
    });
  }, [isRemote, addToast, loadDirectory]);

  const handleUploadLocalFiles = async () => {
    if (!isRemote || !sftpId) return;
    try {
      const files = await backend.pickLocalFiles();
      if (files.length === 0) {
        const isWails = await backend.isWails();
        if (!isWails) {
          addToast({
            title: '桌面端支持本地文件选择器',
            message: '也可在独立 SFTP 标签页中拖拽本地文件上传。',
            variant: 'info',
          });
        }
        return;
      }
      for (const localPath of files) {
        const fileName = baseName(localPath);
        const remoteDest = joinPanePath(currentPath || '.', fileName);
        setActiveTransfers((n) => n + 1);
        try {
          await backend.sftpUpload(sftpId, localPath, remoteDest);
        } catch (err) {
          setActiveTransfers((n) => Math.max(0, n - 1));
          addToast({
            title: '上传失败',
            message: `${fileName}: ${err instanceof Error ? err.message : String(err)}`,
            variant: 'error',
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

  const handleDownloadRemoteFiles = async (items: SFTPEntry[]) => {
    if (!isRemote || !sftpId) return;
    const files = items.filter((e) => !e.isDir);
    if (files.length === 0) return;

    let destDir = '';
    try {
      destDir = await backend.pickLocalDirectory();
    } catch {
      destDir = '';
    }
    if (!destDir) {
      const isWails = await backend.isWails();
      if (isWails) return;
      destDir = '~/Downloads';
    }

    for (const entry of files) {
      const localDest = joinPanePath(destDir, entry.name);
      setActiveTransfers((n) => n + 1);
      try {
        await backend.sftpDownload(sftpId, entry.path, localDest);
      } catch (err) {
        setActiveTransfers((n) => Math.max(0, n - 1));
        addToast({
          title: '下载失败',
          message: `${entry.name}: ${err instanceof Error ? err.message : String(err)}`,
          variant: 'error',
        });
      }
    }
  };

  const handleChooseLocalFolder = async () => {
    if (isRemote) return;
    try {
      const dir = await backend.pickLocalDirectory();
      if (dir) void loadDirectory(dir);
    } catch (err) {
      addToast({
        title: '目录选择失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleCreateFolder = async (folderName: string) => {
    if (!isRemote || !sftpId) return;
    try {
      await backend.sftpMkdir(sftpId, joinPanePath(currentPath || '.', folderName));
      await loadDirectory(currentPath, sftpId);
      addToast({ title: '文件夹已创建', message: folderName, variant: 'success' });
    } catch (err) {
      addToast({
        title: '创建文件夹失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleRename = async (entry: SFTPEntry, newName: string) => {
    if (!isRemote || !sftpId) return;
    try {
      const nextPath = joinPanePath(getParentPath(entry.path), newName);
      await backend.sftpRename(sftpId, entry.path, nextPath);
      await loadDirectory(currentPath, sftpId);
      addToast({ title: '重命名成功', message: `${entry.name} → ${newName}`, variant: 'success' });
    } catch (err) {
      addToast({
        title: '重命名失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleDelete = async (items: SFTPEntry[]) => {
    if (!isRemote || !sftpId) return;
    try {
      for (const item of items) {
        await backend.sftpRemove(sftpId, item.path, item.isDir);
      }
      await loadDirectory(currentPath, sftpId);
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
    (entry: SFTPEntry) => {
      if (entry.isDir) return;
      setPreviewTarget({
        source: isRemote ? 'remote' : 'local',
        hostId: isRemote ? hostId : undefined,
        path: entry.path,
        name: entry.name,
      });
      setPreviewOpen(true);
    },
    [isRemote, hostId]
  );

  const openTabPreview = useCallback(
    (entry: SFTPEntry) => {
      if (entry.isDir) return;
      openFilePreviewTab({
        source: isRemote ? 'remote' : 'local',
        hostId: isRemote ? hostId : undefined,
        path: entry.path,
        name: entry.name,
      });
    },
    [isRemote, hostId, openFilePreviewTab]
  );

  const handlePreviewSplitDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const el = dockSplitRef.current;
      if (!el) return;

      const isBottomDock = dockPosition === 'bottom';

      const onMove = (moveEvent: PointerEvent) => {
        const rect = el.getBoundingClientRect();
        if (isBottomDock) {
          const nextW = rect.right - moveEvent.clientX;
          setPreviewSplitSize(Math.round(Math.max(280, Math.min(rect.width - 260, nextW))));
        } else {
          const nextH = rect.bottom - moveEvent.clientY;
          setPreviewSplitSize(Math.round(Math.max(180, Math.min(rect.height - 160, nextH))));
        }
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };

      document.body.style.cursor = isBottomDock ? 'col-resize' : 'row-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [dockPosition]
  );

  const isConnected = isRemote ? Boolean(sftpId) && !connecting : true;
  const isWideDock = dockWidth >= 680;
  const isCompactDock = dockWidth >= 340 && dockWidth < 680;
  const isUltraNarrowDock = dockWidth < 340;
  const statusText = connecting ? '连接中' : isConnected ? '已连接' : '未连接';
  const hostTitle = isRemote ? activeHost?.label || '远程 SFTP' : '本机文件系统';

  return (
    <div
      ref={dockRootRef}
      className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-apple-surface relative"
    >
      {/* Container-Responsive Integrated File Dock Header */}
      <div className="h-[32px] px-2.5 border-b border-[var(--border)] bg-apple-panel/85 flex items-center justify-between gap-2 shrink-0 select-none relative z-20">
        <div className="flex-1 flex items-center gap-1.5 min-w-0 overflow-hidden">
          <FolderOpen className="w-3.5 h-3.5 text-apple-accent shrink-0" />
          <span className="text-[12px] font-semibold text-apple-text shrink-0">文件管理</span>

          {(isWideDock || dockWidth >= 500) && (
            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded-[4px] text-[10.5px] font-medium truncate ${
                isWideDock ? 'max-w-[160px]' : 'max-w-[110px]'
              } ${
                isRemote
                  ? 'bg-apple-teal/15 text-apple-teal'
                  : 'bg-apple-accentSoft text-apple-accent'
              }`}
              title={hostTitle}
            >
              {isRemote ? (
                <Server className="w-2.5 h-2.5 shrink-0" />
              ) : (
                <HardDrive className="w-2.5 h-2.5 shrink-0" />
              )}
              <span className="truncate">{hostTitle}</span>
            </span>
          )}

          {isRemote && (
            <span
              className="inline-flex items-center gap-1 text-[10.5px] text-apple-secondary shrink-0"
              title={`${hostTitle} · ${statusText}`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  connecting
                    ? 'bg-apple-orange animate-pulse'
                    : isConnected
                      ? 'bg-apple-green'
                      : 'bg-apple-red'
                }`}
              />
              {isWideDock && <span>{statusText}</span>}
              {!connecting && !isConnected && (
                <button
                  type="button"
                  onClick={() => setConnectTick((t) => t + 1)}
                  title="重连 SFTP"
                  className="text-apple-accent hover:underline ml-0.5 inline-flex items-center gap-0.5 shrink-0"
                >
                  <RefreshCw className="w-2.5 h-2.5" />
                  <span>重连</span>
                </button>
              )}
            </span>
          )}

          {activeTransfers > 0 && (
            <span
              title={`正在传输 ${activeTransfers} 个文件`}
              className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[10.5px] bg-apple-accentSoft text-apple-accent shrink-0"
            >
              <Loader2 className="w-2.5 h-2.5 animate-spin" />
              <span>{isWideDock ? `传输中 (${activeTransfers})` : `(${activeTransfers})`}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isWideDock && (
            <>
              {isRemote && (
                <button
                  type="button"
                  disabled={!isConnected}
                  onClick={() => void handleUploadLocalFiles()}
                  title="选择本地文件上传到当前远程目录"
                  className="tg-btn !h-[22px] !px-2 text-[11px]"
                >
                  <Upload className="w-3 h-3 text-apple-accent" />
                  <span>上传</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setFollowCwd((v) => !v)}
                title="跟随终端当前工作目录 (CWD)"
                aria-pressed={followCwd}
                className={`tg-btn !h-[22px] !px-2 text-[11px] ${
                  followCwd
                    ? '!bg-apple-accentSoft !border-[var(--accent)] !text-apple-accent'
                    : ''
                }`}
              >
                <Compass className="w-3 h-3" />
                <span>跟随目录</span>
              </button>

              <button
                type="button"
                onClick={() => setPreviewOpen((v) => !v)}
                title="切换内嵌文件预览分栏"
                aria-pressed={previewOpen}
                className={`tg-btn !h-[22px] !px-2 text-[11px] ${
                  previewOpen
                    ? '!bg-apple-accentSoft !border-[var(--accent)] !text-apple-accent'
                    : ''
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>预览分栏</span>
              </button>
            </>
          )}

          {isCompactDock && (
            <>
              {isRemote && (
                <button
                  type="button"
                  disabled={!isConnected}
                  onClick={() => void handleUploadLocalFiles()}
                  title="上传本地文件到当前远程目录"
                  className="tg-btn !h-[24px] !w-[24px] !p-0"
                >
                  <Upload className="w-3.5 h-3.5 text-apple-accent" />
                </button>
              )}

              <button
                type="button"
                onClick={() => setFollowCwd((v) => !v)}
                title={followCwd ? '跟随终端当前工作目录：已开启' : '跟随终端当前工作目录：已关闭'}
                aria-pressed={followCwd}
                className={`tg-btn !h-[24px] !w-[24px] !p-0 ${
                  followCwd
                    ? '!bg-apple-accentSoft !border-[var(--accent)] !text-apple-accent'
                    : ''
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setPreviewOpen((v) => !v)}
                title={previewOpen ? '收起内嵌文件预览分栏' : '打开内嵌文件预览分栏'}
                aria-pressed={previewOpen}
                className={`tg-btn !h-[24px] !w-[24px] !p-0 ${
                  previewOpen
                    ? '!bg-apple-accentSoft !border-[var(--accent)] !text-apple-accent'
                    : ''
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {isUltraNarrowDock && (
            <button
              ref={dockMenuBtnRef}
              type="button"
              data-testid="dock-overflow-btn"
              onClick={() => setDockMenuOpen((v) => !v)}
              title="更多文件面板操作"
              aria-expanded={dockMenuOpen}
              className={`tg-btn !h-[24px] !w-[24px] !p-0 ${
                dockMenuOpen
                  ? '!bg-apple-accentSoft !border-[var(--accent)] !text-apple-accent'
                  : ''
              }`}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          )}

          <div className="tg-segmented !p-[1px]" role="group" aria-label="文件面板停靠位置">
            <button
              type="button"
              title="文件面板停靠底部"
              onClick={() => onChangeDockPosition('bottom')}
              className={`tg-segmented-btn !h-[18px] !px-1.5 text-[10.5px] ${
                dockPosition === 'bottom' ? 'active' : ''
              }`}
            >
              <PanelBottom className="w-3 h-3" />
            </button>
            <button
              type="button"
              title="文件面板停靠右侧"
              onClick={() => onChangeDockPosition('right')}
              className={`tg-segmented-btn !h-[18px] !px-1.5 text-[10.5px] ${
                dockPosition === 'right' ? 'active' : ''
              }`}
            >
              <PanelRight className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            aria-label="收起文件面板"
            title="收起文件面板"
            onClick={onClose}
            className="w-[22px] h-[22px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Ultra-Narrow Dock Overflow Popover (<340px) */}
      {dockMenuOpen && isUltraNarrowDock && (
        <div
          ref={dockMenuRef}
          data-testid="dock-overflow-menu"
          className="absolute top-[36px] right-2 z-30 w-[204px] tg-menu-glass rounded-[9px] p-1 space-y-0.5 tg-sheet-in"
        >
          {isRemote && (
            <button
              type="button"
              disabled={!isConnected}
              onClick={() => {
                setDockMenuOpen(false);
                void handleUploadLocalFiles();
              }}
              className="tg-menu-item"
            >
              <span className="inline-flex items-center gap-2">
                <Upload className="w-3.5 h-3.5 text-apple-accent" />
                <span>上传本地文件</span>
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setFollowCwd((v) => !v);
              setDockMenuOpen(false);
            }}
            className="tg-menu-item"
          >
            <span className="inline-flex items-center gap-2">
              <Compass className="w-3.5 h-3.5 text-apple-accent" />
              <span>跟随终端目录</span>
            </span>
            {followCwd && <Check className="w-3.5 h-3.5 text-apple-accent" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setPreviewOpen((v) => !v);
              setDockMenuOpen(false);
            }}
            className="tg-menu-item"
          >
            <span className="inline-flex items-center gap-2">
              <Eye className="w-3.5 h-3.5 text-apple-accent" />
              <span>内嵌文件预览分栏</span>
            </span>
            {previewOpen && <Check className="w-3.5 h-3.5 text-apple-accent" />}
          </button>
        </div>
      )}

      {/* File List + Optional Inline File Preview Split */}
      <div
        ref={dockSplitRef}
        className={`flex-1 flex min-w-0 min-h-0 overflow-hidden ${
          dockPosition === 'bottom' ? 'flex-row' : 'flex-col'
        }`}
      >
        <div className="flex-1 flex min-w-0 min-h-0 overflow-hidden">
          <FilePane
            paneKind={isRemote ? 'remote' : 'local'}
            title={isRemote ? '远程目录' : '本地目录'}
            path={currentPath}
            entries={entries}
            loading={loading || connecting}
            error={error}
            connected={isConnected}
            compact={dockPosition === 'right' || previewOpen}
            selectedPaths={selectedPaths}
            onSelectPaths={setSelectedPaths}
            onSingleSelectFile={(entry) => {
              if (previewOpen) openInlinePreview(entry);
            }}
            onNavigate={(target) => void loadDirectory(target)}
            onRefresh={() => void loadDirectory(currentPath)}
            onCreateFolder={isRemote ? handleCreateFolder : undefined}
            onRename={isRemote ? handleRename : undefined}
            onDelete={isRemote ? handleDelete : undefined}
            onChooseLocalFolder={!isRemote ? () => void handleChooseLocalFolder() : undefined}
            onPreviewFile={openInlinePreview}
            onOpenPreviewTab={openTabPreview}
            onTransferEntries={isRemote ? (items) => void handleDownloadRemoteFiles(items) : undefined}
            onDragStartEntries={() => {}}
            onDropFromOtherPane={() => {}}
          />
        </div>

        {previewOpen && (
          <>
            <div
              role="separator"
              aria-orientation={dockPosition === 'bottom' ? 'vertical' : 'horizontal'}
              aria-label="调整内嵌预览尺寸"
              onPointerDown={handlePreviewSplitDrag}
              onDoubleClick={() => setPreviewSplitSize(dockPosition === 'bottom' ? 420 : 280)}
              className={`group relative shrink-0 z-20 flex items-center justify-center select-none ${
                dockPosition === 'bottom'
                  ? 'w-[5px] -mx-[2px] cursor-col-resize'
                  : 'h-[5px] -my-[2px] cursor-row-resize'
              }`}
            >
              <div
                className={`bg-[var(--border)] group-hover:bg-[var(--accent)] transition-colors ${
                  dockPosition === 'bottom' ? 'w-[1px] h-full' : 'h-[1px] w-full'
                }`}
              />
            </div>

            <div
              style={
                dockPosition === 'bottom'
                  ? { width: `${Math.min(previewSplitSize, 620)}px` }
                  : { height: `${Math.min(previewSplitSize, 420)}px` }
              }
              className={`shrink-0 flex flex-col overflow-hidden bg-apple-surface ${
                dockPosition === 'bottom'
                  ? 'min-w-[280px] max-w-[58%] min-h-0'
                  : 'min-h-[180px] max-h-[60%] min-w-0'
              }`}
            >
              <FilePreviewPanel
                target={previewTarget}
                sftpId={sftpId || undefined}
                onClose={() => setPreviewOpen(false)}
                onOpenInTab={(t) => openFilePreviewTab(t)}
                onSaved={() => void loadDirectory(currentPathRef.current)}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
