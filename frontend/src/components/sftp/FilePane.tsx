import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Eye,
  File,
  FileArchive,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderInput,
  FolderPlus,
  Home,
  Link2,
  Loader2,
  Pencil,
  RotateCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import type { ContextMenuItem, SFTPEntry } from '@/types';
import {
  formatBytes,
  formatModTime,
  getParentPath,
  sortEntries,
  splitBreadcrumbs,
  type SortDir,
  type SortKey,
} from './sftpUtils';

export interface FilePaneProps {
  paneKind: 'local' | 'remote';
  title: string;
  subtitle?: string;
  path: string;
  entries: SFTPEntry[];
  loading: boolean;
  error: string | null;
  connected: boolean;
  compact?: boolean;
  emptyConnectView?: React.ReactNode;
  selectedPaths: string[];
  onSelectPaths: (paths: string[]) => void;
  onSingleSelectFile?: (entry: SFTPEntry) => void;
  onNavigate: (targetPath: string) => void;
  onRefresh: () => void;
  onCreateFolder?: (folderName: string) => Promise<void>;
  onRename?: (entry: SFTPEntry, newName: string) => Promise<void>;
  onDelete?: (entries: SFTPEntry[]) => Promise<void>;
  onPreviewFile?: (entry: SFTPEntry) => void;
  onOpenPreviewTab?: (entry: SFTPEntry) => void;
  onTransferEntries?: (entries: SFTPEntry[]) => void;
  onChooseLocalFolder?: () => void;
  onDragStartEntries: (source: 'local' | 'remote', entries: SFTPEntry[]) => void;
  onDropFromOtherPane: (source: 'local' | 'remote') => void;
}

function renderEntryIcon(entry: SFTPEntry) {
  if (entry.isDir) {
    return (
      <span className="relative inline-flex items-center justify-center shrink-0">
        <Folder className="w-3.5 h-3.5 text-[#007aff] fill-[#007aff]/20" />
        {entry.isSymlink && (
          <Link2 className="w-2.5 h-2.5 text-apple-secondary absolute -bottom-0.5 -right-1" />
        )}
      </span>
    );
  }

  const ext = entry.name.includes('.') ? entry.name.split('.').pop()?.toLowerCase() ?? '' : '';
  if (['ts', 'tsx', 'js', 'jsx', 'go', 'py', 'rs', 'sh', 'yml', 'yaml', 'json', 'toml', 'conf', 'css', 'html'].includes(ext)) {
    return <FileCode2 className="w-3.5 h-3.5 text-apple-purple shrink-0" />;
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'bmp'].includes(ext)) {
    return <FileImage className="w-3.5 h-3.5 text-apple-teal shrink-0" />;
  }
  if (['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar'].includes(ext)) {
    return <FileArchive className="w-3.5 h-3.5 text-apple-orange shrink-0" />;
  }
  if (['md', 'markdown', 'txt', 'log', 'env', 'sql', 'csv', 'pdf'].includes(ext)) {
    return <FileText className="w-3.5 h-3.5 text-apple-blue shrink-0" />;
  }
  return <File className="w-3.5 h-3.5 text-apple-secondary shrink-0" />;
}

export function FilePane({
  paneKind,
  title,
  subtitle,
  path,
  entries,
  loading,
  error,
  connected,
  compact = false,
  emptyConnectView,
  selectedPaths,
  onSelectPaths,
  onSingleSelectFile,
  onNavigate,
  onRefresh,
  onCreateFolder,
  onRename,
  onDelete,
  onPreviewFile,
  onOpenPreviewTab,
  onTransferEntries,
  onChooseLocalFolder,
  onDragStartEntries,
  onDropFromOtherPane,
}: FilePaneProps) {
  const showContextMenu = useUIStore((s) => s.showContextMenu);

  const [filter, setFilter] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');

  // Editable path bar toggle
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState(path);
  const pathInputRef = useRef<HTMLInputElement>(null);

  // New folder inline form
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const newFolderInputRef = useRef<HTMLInputElement>(null);

  // Inline rename
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);

  // Delete confirmation sheet/modal
  const [pendingDelete, setPendingDelete] = useState<SFTPEntry[] | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Drag-and-drop highlight
  const [dragOver, setDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    if (!editingPath) {
      setPathDraft(path);
    }
  }, [path, editingPath]);

  const breadcrumbs = useMemo(() => splitBreadcrumbs(path), [path]);

  const visibleEntries = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const filtered = q
      ? entries.filter((e) => e.name.toLowerCase().includes(q))
      : entries;
    return sortEntries(filtered, sortKey, sortDir);
  }, [entries, filter, sortKey, sortDir]);

  const selectedSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);

  const selectedEntries = useMemo(
    () => visibleEntries.filter((e) => selectedSet.has(e.path)),
    [visibleEntries, selectedSet]
  );

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const handleRowClick = (e: React.MouseEvent, entry: SFTPEntry, idx: number) => {
    if (renamingPath === entry.path) return;
    if (e.metaKey || e.ctrlKey) {
      if (selectedSet.has(entry.path)) {
        onSelectPaths(selectedPaths.filter((p) => p !== entry.path));
      } else {
        onSelectPaths([...selectedPaths, entry.path]);
      }
      return;
    }
    if (e.shiftKey && selectedPaths.length > 0) {
      const anchorPath = selectedPaths[selectedPaths.length - 1];
      const anchorIdx = visibleEntries.findIndex((x) => x.path === anchorPath);
      if (anchorIdx >= 0) {
        const start = Math.min(anchorIdx, idx);
        const end = Math.max(anchorIdx, idx);
        onSelectPaths(visibleEntries.slice(start, end + 1).map((x) => x.path));
        return;
      }
    }
    onSelectPaths([entry.path]);
    if (!entry.isDir && onSingleSelectFile) {
      onSingleSelectFile(entry);
    }
  };

  const handleRowDoubleClick = (e: React.MouseEvent, entry: SFTPEntry) => {
    if (entry.isDir) {
      onNavigate(entry.path);
      return;
    }
    if (e.shiftKey && onOpenPreviewTab) {
      onOpenPreviewTab(entry);
      return;
    }
    if (onPreviewFile) {
      onPreviewFile(entry);
    }
  };

  const startRename = (entry: SFTPEntry) => {
    if (!onRename) return;
    setRenamingPath(entry.path);
    setRenameDraft(entry.name);
    requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
  };

  const commitRename = async (entry: SFTPEntry) => {
    const trimmed = renameDraft.trim();
    setRenamingPath(null);
    if (!trimmed || trimmed === entry.name || !onRename) return;
    await onRename(entry, trimmed);
  };

  const commitCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    setCreatingFolder(false);
    setNewFolderName('');
    if (!trimmed || !onCreateFolder) return;
    await onCreateFolder(trimmed);
  };

  const handleRowContextMenu = (e: React.MouseEvent, entry: SFTPEntry) => {
    e.preventDefault();
    const activeTargets =
      selectedSet.has(entry.path) && selectedEntries.length > 0
        ? selectedEntries
        : [entry];

    if (!selectedSet.has(entry.path)) {
      onSelectPaths([entry.path]);
    }

    const items: ContextMenuItem[] = [];

    if (entry.isDir && activeTargets.length === 1) {
      items.push({
        id: 'open-dir',
        label: '打开文件夹',
        onSelect: () => onNavigate(entry.path),
      });
    }

    if (!entry.isDir && onPreviewFile && activeTargets.length === 1) {
      items.push({
        id: 'preview-inline',
        label: '预览文件',
        shortcut: 'Space',
        onSelect: () => onPreviewFile(entry),
      });
    }

    if (!entry.isDir && onOpenPreviewTab && activeTargets.length === 1) {
      items.push({
        id: 'preview-tab',
        label: '在新标签页预览',
        onSelect: () => onOpenPreviewTab(entry),
      });
    }

    if (onTransferEntries) {
      const transferable = activeTargets.filter((x) => !x.isDir);
      items.push({
        id: 'transfer',
        label:
          paneKind === 'local'
            ? `上传到远程 (${transferable.length || 1})`
            : `下载到本地 (${transferable.length || 1})`,
        disabled: transferable.length === 0,
        onSelect: () => onTransferEntries(transferable),
      });
    }

    items.push({
      id: 'copy-path',
      label: '复制路径',
      onSelect: () => void navigator.clipboard.writeText(entry.path),
    });

    if (onCreateFolder || onRename || onDelete) {
      items.push({ id: 'sep-1', label: '', separator: true, onSelect: () => {} });
    }

    if (onCreateFolder) {
      items.push({
        id: 'new-folder',
        label: '新建文件夹',
        onSelect: () => {
          setCreatingFolder(true);
          setNewFolderName('');
          requestAnimationFrame(() => newFolderInputRef.current?.focus());
        },
      });
    }

    if (onRename && activeTargets.length === 1) {
      items.push({
        id: 'rename',
        label: '重命名',
        shortcut: 'F2',
        onSelect: () => startRename(entry),
      });
    }

    if (onDelete) {
      items.push({
        id: 'delete',
        label: activeTargets.length > 1 ? `删除 (${activeTargets.length} 项)` : '删除',
        danger: true,
        onSelect: () => setPendingDelete(activeTargets),
      });
    }

    showContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortDir === 'asc' ? (
      <ChevronUp className="w-3 h-3 inline ml-0.5 text-apple-accent" />
    ) : (
      <ChevronDown className="w-3 h-3 inline ml-0.5 text-apple-accent" />
    );
  };

  return (
    <section
      onDragEnter={(e) => {
        if (!connected) return;
        if (e.dataTransfer.types.includes('application/x-termgod-sftp')) {
          dragDepthRef.current += 1;
          setDragOver(true);
        }
      }}
      onDragOver={(e) => {
        if (!connected) return;
        if (e.dataTransfer.types.includes('application/x-termgod-sftp')) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragOver(false);
      }}
      onDrop={(e) => {
        dragDepthRef.current = 0;
        setDragOver(false);
        if (!connected) return;
        e.preventDefault();
        const raw = e.dataTransfer.getData('application/x-termgod-sftp');
        if (raw) {
          try {
            const parsed = JSON.parse(raw) as { source?: 'local' | 'remote' };
            if (parsed.source && parsed.source !== paneKind) {
              onDropFromOtherPane(parsed.source);
              return;
            }
          } catch {
            // fallback to opposite source
          }
        }
        onDropFromOtherPane(paneKind === 'local' ? 'remote' : 'local');
      }}
      className={`flex-1 flex flex-col min-w-0 min-h-0 bg-apple-surface relative transition-all ${
        dragOver ? 'ring-2 ring-inset ring-[var(--accent)] bg-apple-accentSoft/25' : ''
      }`}
    >
      {/* Pane Header */}
      <div className="h-[34px] px-3 border-b border-[var(--border)] bg-apple-panel/75 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0 flex items-center gap-2">
          <span className="text-[12.5px] font-semibold text-apple-text shrink-0">{title}</span>
          {subtitle && (
            <span className="text-[11px] font-mono text-apple-tertiary truncate">
              {subtitle}
            </span>
          )}
        </div>

        {/* Pane Toolbar Actions */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={!connected}
            onClick={() => onNavigate(getParentPath(path))}
            title="上级目录"
            className="w-[24px] h-[24px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover disabled:opacity-35 transition-colors"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!connected}
            onClick={() => onNavigate('')}
            title="主目录"
            className="w-[24px] h-[24px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover disabled:opacity-35 transition-colors"
          >
            <Home className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!connected || loading}
            onClick={onRefresh}
            title="刷新"
            className="w-[24px] h-[24px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover disabled:opacity-35 transition-colors"
          >
            <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-apple-accent' : ''}`} />
          </button>

          {onChooseLocalFolder && (
            <button
              type="button"
              onClick={onChooseLocalFolder}
              title="选择本地目录..."
              className="w-[24px] h-[24px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover transition-colors"
            >
              <FolderInput className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            disabled={!connected || !onCreateFolder}
            onClick={() => {
              if (!onCreateFolder) return;
              setCreatingFolder(true);
              setNewFolderName('');
              requestAnimationFrame(() => newFolderInputRef.current?.focus());
            }}
            title={onCreateFolder ? '新建文件夹' : '仅远程 SFTP 支持新建文件夹'}
            className="w-[24px] h-[24px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover disabled:opacity-35 transition-colors"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Breadcrumb Path Bar + Search */}
      <div className="px-2.5 py-1.5 border-b border-[var(--border)] flex items-center gap-2 bg-apple-panel/40 shrink-0">
        {editingPath ? (
          <form
            className="flex-1 flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              setEditingPath(false);
              if (pathDraft.trim()) onNavigate(pathDraft.trim());
            }}
          >
            <input
              ref={pathInputRef}
              type="text"
              value={pathDraft}
              onChange={(e) => setPathDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setEditingPath(false);
                  setPathDraft(path);
                }
              }}
              onBlur={() => setEditingPath(false)}
              className="tg-input flex-1 !h-[25px] font-mono text-[11.5px]"
            />
          </form>
        ) : (
          <div
            onDoubleClick={() => {
              if (!connected) return;
              setPathDraft(path);
              setEditingPath(true);
              requestAnimationFrame(() => {
                pathInputRef.current?.focus();
                pathInputRef.current?.select();
              });
            }}
            className="flex-1 min-w-0 h-[25px] px-2 rounded-[6px] bg-[var(--bg-input)] border border-[var(--border)] flex items-center gap-0.5 overflow-x-auto tg-no-scrollbar"
          >
            {breadcrumbs.map((seg, i) => (
              <div key={`${seg.path}-${i}`} className="flex items-center shrink-0">
                {i > 0 && <ChevronRight className="w-3 h-3 text-apple-tertiary mx-0.5" />}
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => onNavigate(seg.path)}
                  className="px-1 py-0.5 rounded text-[11.5px] font-mono text-apple-text hover:bg-apple-toolbarHover transition-colors truncate max-w-[130px]"
                >
                  {seg.label}
                </button>
              </div>
            ))}
            <button
              type="button"
              disabled={!connected}
              onClick={() => {
                setPathDraft(path);
                setEditingPath(true);
                requestAnimationFrame(() => {
                  pathInputRef.current?.focus();
                  pathInputRef.current?.select();
                });
              }}
              title="编辑路径"
              className="ml-auto pl-2 text-apple-tertiary hover:text-apple-text shrink-0"
            >
              <Pencil className="w-3 h-3" />
            </button>
          </div>
        )}

        <div className={`relative shrink-0 ${compact ? 'w-[104px]' : 'w-[130px] sm:w-[148px]'}`}>
          <Search className="w-3 h-3 text-apple-tertiary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            disabled={!connected}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="过滤文件..."
            className="tg-input w-full !h-[25px] !pl-6 !pr-6 text-[11.5px]"
          />
          {filter && (
            <button
              type="button"
              onClick={() => setFilter('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-apple-tertiary hover:text-apple-text"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Inline New Folder Row */}
      {creatingFolder && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void commitCreateFolder();
          }}
          className="px-3 py-1.5 border-b border-[var(--border)] bg-apple-accentSoft/40 flex items-center gap-2 shrink-0"
        >
          <FolderPlus className="w-3.5 h-3.5 text-apple-accent shrink-0" />
          <input
            ref={newFolderInputRef}
            type="text"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setCreatingFolder(false);
                setNewFolderName('');
              }
            }}
            placeholder="输入新建文件夹名称..."
            className="tg-input flex-1 !h-[25px] text-[12px]"
          />
          <button type="submit" className="tg-btn-primary !h-[25px] !px-2.5 text-[11.5px]">
            创建
          </button>
          <button
            type="button"
            onClick={() => {
              setCreatingFolder(false);
              setNewFolderName('');
            }}
            className="tg-btn !h-[25px] !px-2 text-[11.5px]"
          >
            取消
          </button>
        </form>
      )}

      {/* Content Table or Empty/Error State */}
      {!connected && emptyConnectView ? (
        <div className="flex-1 flex items-center justify-center p-6">{emptyConnectView}</div>
      ) : error ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-2">
          <div className="text-[12.5px] font-semibold text-apple-red">加载目录失败</div>
          <div className="text-[11.5px] text-apple-secondary max-w-[320px]">{error}</div>
          <button type="button" onClick={onRefresh} className="tg-btn mt-1">
            重试
          </button>
        </div>
      ) : (
        <div
          className="flex-1 overflow-auto min-h-0 outline-none"
          onKeyDown={(e) => {
            if (e.key === ' ' && selectedEntries.length === 1 && !selectedEntries[0].isDir && onPreviewFile) {
              e.preventDefault();
              onPreviewFile(selectedEntries[0]);
              return;
            }
            if (e.key === 'Enter' && selectedEntries.length === 1) {
              e.preventDefault();
              const target = selectedEntries[0];
              if (target.isDir) {
                onNavigate(target.path);
              } else if (onPreviewFile) {
                onPreviewFile(target);
              }
              return;
            }
            if (e.key === 'F2' && selectedEntries.length === 1 && onRename) {
              e.preventDefault();
              startRename(selectedEntries[0]);
            }
          }}
          tabIndex={0}
        >
          <table className="w-full border-collapse text-left select-none">
            <thead className="sticky top-0 z-10 bg-apple-gridHeader border-b border-[var(--border)] text-[11px] font-medium text-apple-secondary">
              <tr>
                <th className="py-1.5 pl-3 pr-2 min-w-[130px]">
                  <button
                    type="button"
                    onClick={() => toggleSort('name')}
                    className="hover:text-apple-text inline-flex items-center"
                  >
                    名称 {renderSortIcon('name')}
                  </button>
                </th>
                <th className="py-1.5 px-2 w-[70px] text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => toggleSort('size')}
                    className="hover:text-apple-text inline-flex items-center justify-end"
                  >
                    大小 {renderSortIcon('size')}
                  </button>
                </th>
                {!compact && (
                  <th className="py-1.5 px-2 w-[88px] hidden md:table-cell whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('mode')}
                      className="hover:text-apple-text inline-flex items-center"
                    >
                      权限 {renderSortIcon('mode')}
                    </button>
                  </th>
                )}
                {!compact && (
                  <th className="py-1.5 px-2 w-[104px] hidden xl:table-cell whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('modTime')}
                      className="hover:text-apple-text inline-flex items-center"
                    >
                      修改时间 {renderSortIcon('modTime')}
                    </button>
                  </th>
                )}
                <th className="py-1.5 pr-2 w-[56px]" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-light)] text-[12px]">
              {loading && visibleEntries.length === 0 ? (
                <tr>
                  <td colSpan={compact ? 3 : 5} className="py-12 text-center text-apple-secondary">
                    <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-apple-accent" />
                    正在加载目录...
                  </td>
                </tr>
              ) : visibleEntries.length === 0 ? (
                <tr>
                  <td colSpan={compact ? 3 : 5} className="py-12 text-center text-[12px] text-apple-tertiary">
                    {filter ? '暂无匹配的文件或文件夹' : '文件夹为空'}
                  </td>
                </tr>
              ) : (
                visibleEntries.map((entry, idx) => {
                  const isSelected = selectedSet.has(entry.path);
                  const isRenaming = renamingPath === entry.path;

                  return (
                    <tr
                      key={entry.path}
                      draggable={connected && !isRenaming}
                      onDragStart={(e) => {
                        const dragItems =
                          isSelected && selectedEntries.length > 0 ? selectedEntries : [entry];
                        e.dataTransfer.effectAllowed = 'copy';
                        e.dataTransfer.setData(
                          'application/x-termgod-sftp',
                          JSON.stringify({ source: paneKind, paths: dragItems.map((x) => x.path) })
                        );
                        onDragStartEntries(paneKind, dragItems);
                      }}
                      onClick={(e) => handleRowClick(e, entry, idx)}
                      onDoubleClick={(e) => handleRowDoubleClick(e, entry)}
                      onContextMenu={(e) => handleRowContextMenu(e, entry)}
                      className={`group cursor-default transition-colors ${
                        isSelected
                          ? 'bg-[var(--accent)] text-white'
                          : 'even:bg-apple-gridStripe hover:bg-apple-gridHover text-apple-text'
                      }`}
                    >
                      <td className="py-1 pl-3 pr-2 min-w-[130px] max-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          {renderEntryIcon(entry)}
                          {isRenaming ? (
                            <input
                              ref={renameInputRef}
                              type="text"
                              value={renameDraft}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void commitRename(entry);
                                } else if (e.key === 'Escape') {
                                  setRenamingPath(null);
                                }
                              }}
                              onBlur={() => void commitRename(entry)}
                              className="tg-input !h-[21px] !px-1.5 text-[12px] text-apple-text flex-1 min-w-0"
                            />
                          ) : (
                            <span className="truncate font-medium">{entry.name}</span>
                          )}
                        </div>
                      </td>

                      <td
                        className={`py-1 px-2 text-right font-mono text-[11px] tabular-nums whitespace-nowrap ${
                          isSelected ? 'text-white/85' : 'text-apple-secondary'
                        }`}
                      >
                        {entry.isDir ? '—' : formatBytes(entry.size)}
                      </td>

                      {!compact && (
                        <td
                          className={`py-1 px-2 font-mono text-[11px] whitespace-nowrap hidden md:table-cell ${
                            isSelected ? 'text-white/80' : 'text-apple-tertiary'
                          }`}
                        >
                          {entry.mode || '—'}
                        </td>
                      )}

                      {!compact && (
                        <td
                          className={`py-1 px-2 text-[11px] whitespace-nowrap hidden xl:table-cell ${
                            isSelected ? 'text-white/80' : 'text-apple-secondary'
                          }`}
                        >
                          {formatModTime(entry.modTime)}
                        </td>
                      )}

                      <td className="py-1 pr-2 text-right whitespace-nowrap">
                        <div
                          className={`inline-flex items-center gap-0.5 ${
                            isSelected
                              ? 'opacity-100'
                              : 'opacity-0 group-hover:opacity-100 transition-opacity'
                          }`}
                        >
                          {!entry.isDir && onPreviewFile && (
                            <button
                              type="button"
                              title="预览文件"
                              onClick={(e) => {
                                e.stopPropagation();
                                onPreviewFile(entry);
                              }}
                              className={`w-5 h-5 rounded flex items-center justify-center ${
                                isSelected
                                  ? 'hover:bg-white/20 text-white'
                                  : 'hover:bg-apple-toolbarHover text-apple-secondary hover:text-apple-text'
                              }`}
                            >
                              <Eye className="w-3 h-3" />
                            </button>
                          )}
                          {!entry.isDir && onTransferEntries && (
                            <button
                              type="button"
                              title={paneKind === 'local' ? '上传到远程' : '下载到本地'}
                              onClick={(e) => {
                                e.stopPropagation();
                                onTransferEntries([entry]);
                              }}
                              className={`w-5 h-5 rounded flex items-center justify-center ${
                                isSelected
                                  ? 'hover:bg-white/20 text-white'
                                  : 'hover:bg-apple-toolbarHover text-apple-secondary hover:text-apple-text'
                              }`}
                            >
                              {paneKind === 'local' ? (
                                <ArrowRight className="w-3 h-3" />
                              ) : (
                                <ArrowLeft className="w-3 h-3" />
                              )}
                            </button>
                          )}
                          {onDelete && (
                            <button
                              type="button"
                              title="删除"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPendingDelete([entry]);
                              }}
                              className={`w-5 h-5 rounded flex items-center justify-center ${
                                isSelected
                                  ? 'hover:bg-white/20 text-white'
                                  : 'hover:bg-apple-red/15 text-apple-tertiary hover:text-apple-red'
                              }`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Pane Footer Status */}
      <div className="h-[25px] px-3 border-t border-[var(--border)] flex items-center justify-between text-[11px] text-apple-tertiary bg-apple-statusbar shrink-0">
        <span className="tabular-nums">
          共 {visibleEntries.length} 项
          {selectedEntries.length > 0 && ` · 已选 ${selectedEntries.length} 项`}
        </span>
        {dragOver ? (
          <span className="text-apple-accent font-medium flex items-center gap-1">
            <ArrowDown className="w-3 h-3" />
            {paneKind === 'remote' ? '拖放到此处即可上传' : '拖放到此处即可下载'}
          </span>
        ) : (
          <span className="hidden sm:inline">双击文件或按空格即可预览</span>
        )}
      </div>

      {/* Delete Confirmation Sheet */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-[80] bg-[var(--bg-backdrop)] flex items-center justify-center p-4"
          onMouseDown={() => !deleting && setPendingDelete(null)}
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-[380px] tg-glass rounded-[10px] p-5 tg-sheet-in space-y-3"
          >
            <div className="text-[14px] font-semibold text-apple-text">
              {pendingDelete.length === 1
                ? `确认删除 “${pendingDelete[0].name}”？`
                : `确认删除选中的 ${pendingDelete.length} 个远程项目？`}
            </div>
            <p className="text-[12px] text-apple-secondary leading-relaxed">
              此操作将永久从远程主机删除所选项目，无法撤销。
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="tg-btn"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  if (!onDelete) return;
                  setDeleting(true);
                  try {
                    await onDelete(pendingDelete);
                  } finally {
                    setDeleting(false);
                    setPendingDelete(null);
                  }
                }}
                className="h-[26px] px-3 rounded-[6px] bg-apple-red text-white text-[12px] font-medium hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {deleting && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>确认删除</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
