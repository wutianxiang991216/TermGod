import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Binary,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  HardDrive,
  Loader2,
  Maximize2,
  PanelBottom,
  PanelRight,
  RefreshCw,
  Save,
  Search,
  Server,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { backend } from '@/lib/backend';
import { formatShortcut } from '@/lib/shortcuts';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { FilePreviewResult, PreviewTarget } from '@/types';
import {
  CodeLinesViewer,
  HexDumpViewer,
  MarkdownRenderer,
} from './previewRenderers';
import { formatBytes, formatModTime } from './sftpUtils';

export interface FilePreviewPanelProps {
  target: PreviewTarget | null;
  sftpId?: string;
  dockPosition?: 'right' | 'bottom';
  onChangeDockPosition?: (pos: 'right' | 'bottom') => void;
  onClose?: () => void;
  onOpenInTab?: (target: PreviewTarget) => void;
  onSaved?: (target: PreviewTarget) => void;
}

type CodeViewMode = 'preview' | 'edit';
type MarkdownViewMode = 'render' | 'source' | 'split';
type JsonViewMode = 'formatted' | 'compact' | 'edit';
type SvgViewMode = 'image' | 'source';

function getPreviewIcon(kind?: FilePreviewResult['kind']) {
  switch (kind) {
    case 'image':
      return <FileImage className="w-3.5 h-3.5 text-apple-teal shrink-0" />;
    case 'pdf':
      return <FileSpreadsheet className="w-3.5 h-3.5 text-apple-red shrink-0" />;
    case 'binary':
      return <Binary className="w-3.5 h-3.5 text-apple-orange shrink-0" />;
    case 'code':
    case 'json':
      return <FileCode2 className="w-3.5 h-3.5 text-apple-purple shrink-0" />;
    default:
      return <FileText className="w-3.5 h-3.5 text-apple-accent shrink-0" />;
  }
}

export function FilePreviewPanel({
  target,
  sftpId,
  dockPosition,
  onChangeDockPosition,
  onClose,
  onOpenInTab,
  onSaved,
}: FilePreviewPanelProps) {
  const hosts = useVaultStore((s) => s.hosts);
  const platform = useWorkspaceStore((s) => s.platform);
  const addToast = useUIStore((s) => s.addToast);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<FilePreviewResult | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Editable text state
  const [draft, setDraft] = useState('');
  const [baseline, setBaseline] = useState('');

  // Mode toggles
  const [codeMode, setCodeMode] = useState<CodeViewMode>('preview');
  const [mdMode, setMdMode] = useState<MarkdownViewMode>('render');
  const [jsonMode, setJsonMode] = useState<JsonViewMode>('formatted');
  const [svgMode, setSvgMode] = useState<SvgViewMode>('image');
  const [wrapLines, setWrapLines] = useState(false);

  // Image zoom state
  const [imgZoom, setImgZoom] = useState<'fit' | number>('fit');
  const [imgDimensions, setImgDimensions] = useState<{ w: number; h: number } | null>(null);

  // In-file search state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lineRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // Copied feedback
  const [copied, setCopied] = useState(false);

  // PDF Blob URL lifecycle
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);

  const hostLabel = useMemo(() => {
    if (!target || target.source !== 'remote') return '';
    const h = hosts.find((item) => item.id === target.hostId);
    return h ? h.label : target.hostId || '远程主机';
  }, [hosts, target]);

  // Fetch file preview on target or reloadTick change
  useEffect(() => {
    if (!target) {
      setResult(null);
      setError(null);
      setDraft('');
      setBaseline('');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setImgDimensions(null);
    setImgZoom('fit');
    setSearchQuery('');
    setActiveMatchIdx(0);
    setCodeMode('preview');
    setMdMode('render');
    setJsonMode('formatted');
    setSvgMode('image');

    const load = async () => {
      try {
        const res =
          target.source === 'local'
            ? await backend.previewLocalFile(target.path)
            : await backend.previewRemoteFile(target.hostId || '', target.path);
        if (cancelled) return;
        setResult(res);
        const text = res.content ?? '';
        setDraft(text);
        setBaseline(text);
      } catch (err) {
        if (cancelled) return;
        setResult(null);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [target, reloadTick]);

  // Convert PDF base64 -> Blob URL safely with cleanup
  useEffect(() => {
    if (!result || result.kind !== 'pdf' || !result.base64Data) {
      setPdfBlobUrl(null);
      return;
    }

    let url: string | null = null;
    try {
      const binary = atob(result.base64Data);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'application/pdf' });
      url = URL.createObjectURL(blob);
      setPdfBlobUrl(url);
    } catch {
      setPdfBlobUrl(null);
    }

    return () => {
      if (url) {
        URL.revokeObjectURL(url);
      }
    };
  }, [result]);

  const isSvg = Boolean(
    result &&
      result.kind === 'image' &&
      (result.mimeType === 'image/svg+xml' || result.name.toLowerCase().endsWith('.svg'))
  );

  const isEditable = Boolean(result?.editable) && (!result || result.kind !== 'image' || isSvg);
  const isDirty = isEditable && draft !== baseline;

  // JSON formatting / validation
  const jsonComputed = useMemo(() => {
    if (!result || result.kind !== 'json') {
      return { formatted: '', compact: '', parseError: null as string | null };
    }
    try {
      const parsed = JSON.parse(draft);
      return {
        formatted: JSON.stringify(parsed, null, 2),
        compact: JSON.stringify(parsed),
        parseError: null,
      };
    } catch (err) {
      return {
        formatted: draft,
        compact: draft,
        parseError: err instanceof Error ? err.message : '无效 JSON 语法',
      };
    }
  }, [result, draft]);

  const displayedCodeText = useMemo(() => {
    if (!result) return '';
    if (result.kind === 'json') {
      if (jsonMode === 'formatted') return jsonComputed.formatted;
      if (jsonMode === 'compact') return jsonComputed.compact;
    }
    return draft;
  }, [result, jsonMode, jsonComputed.formatted, jsonComputed.compact, draft]);

  // Search matching line indices
  const matchedLines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !displayedCodeText) return [];
    const lines = displayedCodeText.split(/\r?\n/);
    const hits: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].toLowerCase().includes(q)) {
        hits.push(i);
      }
    }
    return hits;
  }, [displayedCodeText, searchQuery]);

  const activeMatchLine =
    matchedLines.length > 0 ? matchedLines[activeMatchIdx % matchedLines.length] : -1;

  useEffect(() => {
    if (activeMatchLine >= 0) {
      lineRefs.current[activeMatchLine]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeMatchLine, activeMatchIdx]);

  const handleSave = useCallback(async () => {
    if (!target || !result || !isEditable || !isDirty || saving || loading) return;
    setSaving(true);
    try {
      if (target.source === 'local') {
        await backend.writeLocalTextFile(target.path, draft);
      } else if (sftpId) {
        await backend.sftpWriteFile(sftpId, target.path, draft);
      } else if (target.hostId) {
        const tempId = await backend.sftpOpen(target.hostId);
        try {
          await backend.sftpWriteFile(tempId, target.path, draft);
        } finally {
          await backend.sftpClose(tempId).catch(() => {});
        }
      } else {
        throw new Error('缺少远程主机标识，无法保存');
      }

      setBaseline(draft);
      if (isSvg && typeof btoa === 'function') {
        try {
          const utf8Bytes = new TextEncoder().encode(draft);
          let bin = '';
          for (let i = 0; i < utf8Bytes.length; i++) bin += String.fromCharCode(utf8Bytes[i]);
          const nextB64 = btoa(bin);
          setResult((prev) =>
            prev ? { ...prev, content: draft, base64Data: nextB64, size: utf8Bytes.length } : prev
          );
        } catch {
          // ignore svg re-encode errors
        }
      } else {
        setResult((prev) =>
          prev ? { ...prev, content: draft, lineCount: draft.split(/\r?\n/).length } : prev
        );
      }

      addToast({ title: '已保存文件', message: target.name, variant: 'success' });
      onSaved?.(target);
    } catch (err) {
      addToast({
        title: '保存失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  }, [target, result, isEditable, isDirty, saving, loading, draft, sftpId, isSvg, addToast, onSaved]);

  const handleCopyContent = async () => {
    if (!result) return;
    const textToCopy =
      result.kind === 'binary'
        ? result.hexPreview ?? ''
        : result.kind === 'json' && jsonMode === 'formatted'
          ? jsonComputed.formatted
          : result.kind === 'json' && jsonMode === 'compact'
            ? jsonComputed.compact
            : draft || result.content || '';
    if (!textToCopy) return;
    await navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  // Keyboard shortcuts scoped to preview panel (Ctrl+S save, Ctrl+F search)
  const handleKeyDown = (e: React.KeyboardEvent) => {
    const mod = platform === 'darwin' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopPropagation();
      void handleSave();
      return;
    }
    if (mod && e.key.toLowerCase() === 'f') {
      if (result && (['code', 'text', 'json', 'markdown'].includes(result.kind) || (isSvg && svgMode === 'source'))) {
        e.preventDefault();
        e.stopPropagation();
        setSearchOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      }
    }
  };

  const imageSrc = useMemo(() => {
    if (!result || result.kind !== 'image') return '';
    if (result.base64Data) {
      return `data:${result.mimeType || 'image/png'};base64,${result.base64Data}`;
    }
    if (isSvg && result.content) {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.content)}`;
    }
    return '';
  }, [result, isSvg]);

  if (!target) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-apple-surface text-apple-secondary">
        <FileText className="w-8 h-8 text-apple-tertiary mb-2" />
        <div className="text-[13px] font-medium text-apple-text">未选择预览文件</div>
        <p className="text-[11.5px] text-apple-tertiary mt-1">
          单击、双击或按空格键预览任意本地或远程文件
        </p>
      </div>
    );
  }

  const saveShortcutLabel = formatShortcut({ mod: true, key: 's' }, platform);

  const showTextSearchButton =
    Boolean(result) &&
    (((result?.kind === 'code' || result?.kind === 'text') && codeMode === 'preview') ||
      (result?.kind === 'json' && jsonMode !== 'edit') ||
      (isSvg && svgMode === 'source' && codeMode === 'preview'));

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-apple-surface outline-none"
    >
      {/* Top Studio Header Bar */}
      <div className="min-h-[38px] px-3 py-1.5 border-b border-[var(--border)] bg-apple-panel/80 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 shrink-0">
        {/* Left: File identity + metadata pills */}
        <div className="flex items-center gap-2 min-w-[160px] flex-1">
          {getPreviewIcon(result?.kind)}
          <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
            <span className="text-[12.5px] font-semibold text-apple-text truncate max-w-[220px]" title={target.path}>
              {target.name}
            </span>

            {isDirty && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[10.5px] font-medium bg-apple-orange/15 text-apple-orange">
                <span className="w-1.5 h-1.5 rounded-full bg-apple-orange" />
                未保存
              </span>
            )}

            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] text-[10.5px] font-medium shrink-0 ${
                target.source === 'local'
                  ? 'bg-apple-accentSoft text-apple-accent'
                  : 'bg-apple-teal/15 text-apple-teal'
              }`}
            >
              {target.source === 'local' ? (
                <HardDrive className="w-2.5 h-2.5" />
              ) : (
                <Server className="w-2.5 h-2.5" />
              )}
              <span>{target.source === 'local' ? '本地' : `远程: ${hostLabel}`}</span>
            </span>

            {result && (
              <>
                <span className="px-1.5 py-0.5 rounded-[4px] bg-apple-control text-[10.5px] font-mono uppercase text-apple-secondary shrink-0">
                  {result.language || result.mimeType || result.kind}
                </span>
                <span className="text-[11px] text-apple-tertiary tabular-nums shrink-0">
                  {formatBytes(result.size)}
                  {result.lineCount > 0 && ` · ${result.lineCount} 行`}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Right: View Switchers & Actions */}
        <div className="flex items-center gap-1 min-w-0 max-w-full flex-wrap">
          {/* Format-specific segmented switchers */}
          {result?.kind === 'markdown' && (
            <div className="tg-segmented">
              {(
                [
                  ['render', '渲染预览'],
                  ['source', '源码编辑'],
                  ['split', '分栏对照'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMdMode(id)}
                  className={`tg-segmented-btn ${mdMode === id ? 'active' : ''}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {result?.kind === 'json' && (
            <div className="tg-segmented">
              {(
                [
                  ['formatted', '格式化'],
                  ['compact', '压缩'],
                  ['edit', '编辑源码'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setJsonMode(id)}
                  className={`tg-segmented-btn ${jsonMode === id ? 'active' : ''}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {isSvg && (
            <div className="tg-segmented">
              <button
                type="button"
                onClick={() => setSvgMode('image')}
                className={`tg-segmented-btn ${svgMode === 'image' ? 'active' : ''}`}
              >
                图片视图
              </button>
              <button
                type="button"
                onClick={() => setSvgMode('source')}
                className={`tg-segmented-btn ${svgMode === 'source' ? 'active' : ''}`}
              >
                源码视图
              </button>
            </div>
          )}

          {(result?.kind === 'code' || result?.kind === 'text' || (isSvg && svgMode === 'source')) && (
            <div className="tg-segmented">
              <button
                type="button"
                onClick={() => setCodeMode('preview')}
                className={`tg-segmented-btn ${codeMode === 'preview' ? 'active' : ''}`}
              >
                预览
              </button>
              {isEditable && (
                <button
                  type="button"
                  onClick={() => setCodeMode('edit')}
                  className={`tg-segmented-btn ${codeMode === 'edit' ? 'active' : ''}`}
                >
                  编辑
                </button>
              )}
            </div>
          )}

          {result?.kind === 'image' && (!isSvg || svgMode === 'image') && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                title="缩小"
                onClick={() =>
                  setImgZoom((z) => {
                    const cur = z === 'fit' ? 1 : z;
                    return Math.max(0.2, Math.round((cur - 0.2) * 100) / 100);
                  })
                }
                className="tg-btn !w-[26px] !px-0"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setImgZoom(1)}
                className="tg-btn !px-2 font-mono text-[11px] tabular-nums"
              >
                {imgZoom === 'fit' ? '100%' : `${Math.round(imgZoom * 100)}%`}
              </button>
              <button
                type="button"
                onClick={() => setImgZoom('fit')}
                className={`tg-btn !px-2 text-[11px] ${
                  imgZoom === 'fit' ? '!border-[var(--accent)] !text-apple-accent' : ''
                }`}
              >
                <Maximize2 className="w-3 h-3" />
                <span>适应窗口</span>
              </button>
              <button
                type="button"
                title="放大"
                onClick={() =>
                  setImgZoom((z) => {
                    const cur = z === 'fit' ? 1 : z;
                    return Math.min(4, Math.round((cur + 0.2) * 100) / 100);
                  })
                }
                className="tg-btn !w-[26px] !px-0"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {showTextSearchButton && (
            <>
              <button
                type="button"
                title="在文件内查找 (Ctrl+F)"
                onClick={() => {
                  setSearchOpen((v) => !v);
                  requestAnimationFrame(() => searchInputRef.current?.focus());
                }}
                className={`tg-btn !w-[26px] !px-0 ${
                  searchOpen ? '!border-[var(--accent)] !text-apple-accent' : ''
                }`}
              >
                <Search className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="自动换行"
                onClick={() => setWrapLines((v) => !v)}
                className={`tg-btn !w-[26px] !px-0 ${
                  wrapLines ? '!border-[var(--accent)] !text-apple-accent' : ''
                }`}
              >
                <WrapText className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {dockPosition && onChangeDockPosition && (
            <div className="tg-segmented" role="group" aria-label="切换停靠位置">
              <button
                type="button"
                title="停靠到底部"
                onClick={() => onChangeDockPosition('bottom')}
                className={`tg-segmented-btn !px-1.5 ${
                  dockPosition === 'bottom' ? 'active' : ''
                }`}
              >
                <PanelBottom className="w-3 h-3" />
                <span className="hidden sm:inline">底部</span>
              </button>
              <button
                type="button"
                title="停靠到右侧"
                onClick={() => onChangeDockPosition('right')}
                className={`tg-segmented-btn !px-1.5 ${
                  dockPosition === 'right' ? 'active' : ''
                }`}
              >
                <PanelRight className="w-3 h-3" />
                <span className="hidden sm:inline">右侧</span>
              </button>
            </div>
          )}

          {onOpenInTab && (
            <button
              type="button"
              title="在新标签页打开"
              onClick={() => onOpenInTab(target)}
              className="tg-btn !px-2"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">新标签页</span>
            </button>
          )}

          <button
            type="button"
            title="刷新"
            disabled={loading}
            onClick={() => setReloadTick((t) => t + 1)}
            className="tg-btn !w-[26px] !px-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-apple-accent' : ''}`} />
          </button>

          {result && (result.kind !== 'image' || isSvg) && result.kind !== 'pdf' && (
            <button
              type="button"
              title="复制内容"
              onClick={() => void handleCopyContent()}
              className="tg-btn !px-2"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-apple-green" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span className="hidden xl:inline">{copied ? '已复制' : '复制'}</span>
            </button>
          )}

          {isEditable && (
            <button
              type="button"
              disabled={!isDirty || saving || loading}
              onClick={() => void handleSave()}
              title={`保存 (${saveShortcutLabel})`}
              className="tg-btn-primary !px-2.5"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>保存</span>
            </button>
          )}

          {onClose && (
            <button
              type="button"
              aria-label="关闭预览"
              title="关闭预览"
              onClick={onClose}
              className="tg-btn !w-[26px] !px-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Truncation Warning Banner */}
      {result?.truncated && (
        <div className="px-3 py-1.5 bg-apple-orange/15 border-b border-apple-orange/30 flex items-center gap-2 text-[11.5px] text-apple-orange shrink-0">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>
            文件较大，已截断为局部预览（只读模式）。完整内容请下载或使用本地工具查看。
          </span>
        </div>
      )}

      {/* JSON Syntax Warning + Quick Format/Compact Bar */}
      {result?.kind === 'json' && jsonMode === 'edit' && (
        <div className="px-3 py-1.5 bg-apple-panel border-b border-[var(--border-light)] flex items-center justify-between gap-2 text-[11.5px] shrink-0">
          <span className={jsonComputed.parseError ? 'text-apple-red' : 'text-apple-secondary'}>
            {jsonComputed.parseError ? `JSON 语法提示: ${jsonComputed.parseError}` : 'JSON 语法有效'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={Boolean(jsonComputed.parseError)}
              onClick={() => setDraft(jsonComputed.formatted)}
              className="tg-btn !h-[22px] !px-2 text-[11px]"
            >
              格式化缩进
            </button>
            <button
              type="button"
              disabled={Boolean(jsonComputed.parseError)}
              onClick={() => setDraft(jsonComputed.compact)}
              className="tg-btn !h-[22px] !px-2 text-[11px]"
            >
              压缩单行
            </button>
          </div>
        </div>
      )}

      {/* In-File Search Bar */}
      {searchOpen && showTextSearchButton && (
        <div className="px-3 py-1.5 border-b border-[var(--border)] bg-apple-panel flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 flex-1 max-w-[340px]">
            <Search className="w-3.5 h-3.5 text-apple-tertiary shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setSearchOpen(false);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (matchedLines.length > 0) {
                    setActiveMatchIdx((i) =>
                      e.shiftKey
                        ? (i - 1 + matchedLines.length) % matchedLines.length
                        : (i + 1) % matchedLines.length
                    );
                  }
                }
              }}
              placeholder="在当前文件中查找..."
              className="tg-input flex-1 !h-[24px] text-[12px]"
            />
            {searchQuery && (
              <span className="text-[11px] font-mono tabular-nums text-apple-secondary px-1">
                {matchedLines.length > 0
                  ? `${(activeMatchIdx % matchedLines.length) + 1}/${matchedLines.length}`
                  : '0/0'}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={matchedLines.length === 0}
              onClick={() =>
                setActiveMatchIdx((i) => (i - 1 + matchedLines.length) % matchedLines.length)
              }
              className="tg-btn !h-[24px] !w-[24px] !px-0"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={matchedLines.length === 0}
              onClick={() => setActiveMatchIdx((i) => (i + 1) % matchedLines.length)}
              className="tg-btn !h-[24px] !w-[24px] !px-0"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchOpen(false);
                setSearchQuery('');
              }}
              className="tg-btn !h-[24px] !w-[24px] !px-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-h-0 overflow-auto relative bg-apple-surface">
        {loading ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-[12px] text-apple-secondary">
            <Loader2 className="w-5 h-5 animate-spin text-apple-accent" />
            <span>正在加载文件预览...</span>
          </div>
        ) : error ? (
          <div className="h-full flex flex-col items-center justify-center gap-2 p-6 text-center">
            <div className="text-[13px] font-semibold text-apple-red">无法预览此文件</div>
            <div className="text-[12px] text-apple-secondary max-w-[380px] break-all">{error}</div>
            <button
              type="button"
              onClick={() => setReloadTick((t) => t + 1)}
              className="tg-btn mt-1"
            >
              重试
            </button>
          </div>
        ) : !result ? null : result.kind === 'image' && (!isSvg || svgMode === 'image') ? (
          <div
            className="w-full h-full overflow-auto flex items-center justify-center p-6"
            style={{
              backgroundImage:
                'linear-gradient(45deg, rgba(128,128,128,0.09) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.09) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.09) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.09) 75%)',
              backgroundSize: '20px 20px',
              backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
            }}
          >
            {imageSrc ? (
              <img
                src={imageSrc}
                alt={result.name}
                onLoad={(e) =>
                  setImgDimensions({
                    w: e.currentTarget.naturalWidth,
                    h: e.currentTarget.naturalHeight,
                  })
                }
                style={
                  imgZoom === 'fit'
                    ? { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }
                    : {
                        width: imgDimensions ? `${imgDimensions.w * imgZoom}px` : undefined,
                        transform: imgDimensions ? undefined : `scale(${imgZoom})`,
                        transformOrigin: 'center center',
                      }
                }
                className="rounded-[6px] shadow-apple-md transition-all"
              />
            ) : (
              <div className="text-[12px] text-apple-secondary">图片数据为空</div>
            )}
          </div>
        ) : result.kind === 'pdf' ? (
          pdfBlobUrl ? (
            <iframe
              src={pdfBlobUrl}
              title={result.name}
              className="w-full h-full border-0 bg-white"
            />
          ) : (
            <div className="h-full flex items-center justify-center text-[12px] text-apple-secondary">
              无法解析 PDF 文档内容
            </div>
          )
        ) : result.kind === 'binary' ? (
          <div className="space-y-3 p-3">
            <div className="rounded-[8px] border border-[var(--border)] bg-apple-panel p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11.5px]">
              <div>
                <div className="text-apple-tertiary">文件名</div>
                <div className="font-medium text-apple-text truncate">{result.name}</div>
              </div>
              <div>
                <div className="text-apple-tertiary">大小</div>
                <div className="font-mono text-apple-text tabular-nums">{formatBytes(result.size)}</div>
              </div>
              <div>
                <div className="text-apple-tertiary">权限</div>
                <div className="font-mono text-apple-text">{result.mode || '—'}</div>
              </div>
              <div>
                <div className="text-apple-tertiary">MIME 类型</div>
                <div className="font-mono text-apple-text truncate">{result.mimeType || 'application/octet-stream'}</div>
              </div>
            </div>
            <HexDumpViewer hexPreview={result.hexPreview ?? ''} />
          </div>
        ) : result.kind === 'markdown' ? (
          mdMode === 'render' ? (
            <MarkdownRenderer content={draft} />
          ) : mdMode === 'source' ? (
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              readOnly={!isEditable}
              spellCheck={false}
              className="w-full h-full resize-none bg-apple-surface p-4 font-mono text-[12px] leading-[1.6] text-apple-text outline-none"
            />
          ) : (
            <div className="h-full flex flex-col md:flex-row min-h-0">
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                readOnly={!isEditable}
                spellCheck={false}
                className="flex-1 min-w-0 min-h-0 resize-none bg-apple-surface p-4 font-mono text-[12px] leading-[1.6] text-apple-text outline-none border-b md:border-b-0 md:border-r border-[var(--border)]"
              />
              <div className="flex-1 min-w-0 min-h-0 overflow-auto bg-apple-surface">
                <MarkdownRenderer content={draft} />
              </div>
            </div>
          )
        ) : result.kind === 'json' && jsonMode === 'edit' ? (
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            readOnly={!isEditable}
            spellCheck={false}
            className="w-full h-full resize-none bg-apple-surface p-4 font-mono text-[12px] leading-[1.6] text-apple-text outline-none"
          />
        ) : (result.kind === 'code' || result.kind === 'text' || isSvg) && codeMode === 'edit' ? (
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            readOnly={!isEditable}
            spellCheck={false}
            className="w-full h-full resize-none bg-apple-surface p-4 font-mono text-[12px] leading-[1.6] text-apple-text outline-none"
          />
        ) : (
          <CodeLinesViewer
            text={displayedCodeText}
            language={result.language || (isSvg ? 'xml' : 'plaintext')}
            isJson={result.kind === 'json'}
            wrapLines={wrapLines}
            searchQuery={searchQuery}
            activeMatchLine={activeMatchLine}
            lineRefs={lineRefs}
          />
        )}
      </div>

      {/* Bottom Metadata Bar */}
      <div className="h-[26px] px-3 border-t border-[var(--border)] bg-apple-statusbar flex items-center justify-between text-[11px] text-apple-tertiary shrink-0">
        <span className="font-mono truncate max-w-[65%]" title={target.path}>
          {target.path}
        </span>
        <span className="flex items-center gap-3 shrink-0 tabular-nums">
          {imgDimensions && (
            <span>
              {imgDimensions.w} × {imgDimensions.h} px
            </span>
          )}
          {result?.modTime && <span>修改于 {formatModTime(result.modTime)}</span>}
        </span>
      </div>
    </div>
  );
}

export default FilePreviewPanel;
