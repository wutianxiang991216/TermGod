import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookmarkPlus,
  BookOpen,
  Check,
  Code2,
  Copy,
  Cpu,
  HardDrive,
  History,
  Loader2,
  MemoryStick,
  Network,
  Play,
  RefreshCw,
  Save,
  Search,
  Send,
  Server,
  Settings,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { backend } from '@/lib/backend';
import { extractTemplateVars } from '@/lib/snippetTemplate';
import type { SessionRightDrawer as DrawerTab } from '@/store/uiStore';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import type { AIRequest, CommandHistoryEntry, ServerMetrics, Snippet } from '@/types';
import { MarkdownRenderer } from '@/components/sftp/previewRenderers';
import { formatBytes, formatModTime } from '@/components/sftp/sftpUtils';

export interface SessionRightDrawerProps {
  activeTab: Exclude<DrawerTab, 'none'>;
  isTabActive: boolean;
  hostId?: string;
  broadcastEnabled: boolean;
  onSelectTab: (tab: Exclude<DrawerTab, 'none'>) => void;
  onClose: () => void;
  onSendCommand: (command: string, autoExecute?: boolean) => boolean;
  onGetTerminalContext?: () => string;
}

interface MetricSample {
  ts: number;
  cpuPct: number;
  rx: number;
  tx: number;
}

interface AIChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  suggestedCommand?: string;
  model?: string;
  isError?: boolean;
}

const LOCAL_NOTES_KEY = 'termgod:localNotes';

const AI_QUICK_PROMPTS = [
  { label: '查端口占用', prompt: '查看当前系统监听的所有 TCP/UDP 端口及占用进程', mode: 'generate' as const },
  { label: '分析磁盘空间', prompt: '检查磁盘各分区使用率并找出占用最大的前 10 个目录', mode: 'generate' as const },
  { label: '查看 Docker 日志', prompt: '查看正在运行的 Docker 容器并检查最近异常日志', mode: 'generate' as const },
  { label: '生成 Nginx 配置', prompt: '生成一个带 HTTPS 反向代理到 127.0.0.1:8080 的 Nginx server 配置片段', mode: 'chat' as const },
];

function formatRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 B/s';
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
}

function SparklineChart({
  values,
  maxVal = 100,
  color = 'var(--accent)',
  secondaryValues,
  secondaryColor = '#af52de',
  height = 42,
}: {
  values: number[];
  maxVal?: number;
  color?: string;
  secondaryValues?: number[];
  secondaryColor?: string;
  height?: number;
}) {
  const width = 220;
  const gradId = useId();
  const effectiveMax = useMemo(() => {
    const all = secondaryValues ? [...values, ...secondaryValues] : values;
    return Math.max(maxVal, ...all, 1);
  }, [values, secondaryValues, maxVal]);

  const buildPath = (pts: number[]) => {
    if (pts.length === 0) return { line: '', area: '' };
    if (pts.length === 1) {
      const y = height - (pts[0] / effectiveMax) * (height - 6) - 3;
      return {
        line: `M 0 ${y.toFixed(1)} L ${width} ${y.toFixed(1)}`,
        area: `M 0 ${height} L 0 ${y.toFixed(1)} L ${width} ${y.toFixed(1)} L ${width} ${height} Z`,
      };
    }
    const step = width / (pts.length - 1);
    const coords = pts.map((v, i) => {
      const x = i * step;
      const clamped = Math.max(0, Math.min(effectiveMax, v));
      const y = height - (clamped / effectiveMax) * (height - 6) - 3;
      return [x, y] as const;
    });
    const line = coords
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
      .join(' ');
    const area = `${line} L ${width} ${height} L 0 ${height} Z`;
    return { line, area };
  };

  const primary = buildPath(values);
  const secondary = secondaryValues ? buildPath(secondaryValues) : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full overflow-visible"
      style={{ height: `${height}px` }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {primary.area && <path d={primary.area} fill={`url(#${gradId})`} />}
      {primary.line && (
        <path
          d={primary.line}
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {secondary?.line && (
        <path
          d={secondary.line}
          fill="none"
          stroke={secondaryColor}
          strokeWidth="1.35"
          strokeDasharray="3 2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export function SessionRightDrawer({
  activeTab,
  isTabActive,
  hostId,
  broadcastEnabled,
  onSelectTab,
  onClose,
  onSendCommand,
  onGetTerminalContext,
}: SessionRightDrawerProps) {
  const hosts = useVaultStore((s) => s.hosts);
  const snippets = useVaultStore((s) => s.snippets);
  const commandHistory = useVaultStore((s) => s.commandHistory);
  const settings = useVaultStore((s) => s.settings);
  const saveHostNotes = useVaultStore((s) => s.saveHostNotes);
  const saveSnippet = useVaultStore((s) => s.saveSnippet);
  const clearCommandHistory = useVaultStore((s) => s.clearCommandHistory);

  const addToast = useUIStore((s) => s.addToast);
  const openSettingsTab = useUIStore((s) => s.openSettingsTab);
  const openSnippetParamDialog = useUIStore((s) => s.openSnippetParamDialog);

  const activeHost = useMemo(
    () => (hostId ? hosts.find((h) => h.id === hostId) : undefined),
    [hosts, hostId]
  );

  // -------------------------------------------------------------------------
  // 1. Live Server Monitor state & 2500ms polling
  // -------------------------------------------------------------------------
  const monitorTargetId = hostId || '__local__';
  const [metrics, setMetrics] = useState<ServerMetrics | null>(null);
  const [history, setHistory] = useState<MetricSample[]>([]);
  const [monitorLoading, setMonitorLoading] = useState<boolean>(false);
  const [monitorError, setMonitorError] = useState<string | null>(null);

  const fetchMetrics = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setMonitorLoading(true);
      try {
        const res = await backend.getServerMetrics(monitorTargetId);
        setMetrics(res);
        setMonitorError(null);
        setHistory((prev) =>
          [
            ...prev,
            {
              ts: res.timestamp || Date.now(),
              cpuPct: res.cpuPct,
              rx: res.netRxBytesPerS,
              tx: res.netTxBytesPerS,
            },
          ].slice(-24)
        );
      } catch (err) {
        setMonitorError(err instanceof Error ? err.message : String(err));
      } finally {
        setMonitorLoading(false);
      }
    },
    [monitorTargetId]
  );

  useEffect(() => {
    setMetrics(null);
    setHistory([]);
    setMonitorError(null);
  }, [monitorTargetId]);

  useEffect(() => {
    if (activeTab !== 'monitor' || !isTabActive) return;
    let cancelled = false;

    const run = async (first: boolean) => {
      if (cancelled) return;
      await fetchMetrics(first);
    };

    void run(true);
    const timer = window.setInterval(() => {
      void run(false);
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeTab, isTabActive, fetchMetrics]);

  // -------------------------------------------------------------------------
  // 2. AI Assistant state
  // -------------------------------------------------------------------------
  const [aiMode, setAiMode] = useState<AIRequest['mode']>('generate');
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMessages, setAiMessages] = useState<AIChatMessage[]>([]);
  const aiScrollRef = useRef<HTMLDivElement>(null);

  const aiConfig = settings.aiConfig;
  const aiNeedsKey = Boolean(
    aiConfig && aiConfig.provider !== 'ollama' && !aiConfig.apiKey?.trim()
  );

  useEffect(() => {
    if (activeTab === 'ai' && aiScrollRef.current) {
      aiScrollRef.current.scrollTop = aiScrollRef.current.scrollHeight;
    }
  }, [aiMessages.length, aiLoading, activeTab]);

  const submitAIQuery = useCallback(
    async (
      promptText: string,
      modeOverride?: AIRequest['mode'],
      withTerminalContext = false
    ) => {
      const clean = promptText.trim();
      if (!clean || aiLoading) return;
      const mode = modeOverride ?? aiMode;
      const termCtx = withTerminalContext ? onGetTerminalContext?.() ?? '' : '';

      const userMsg: AIChatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: withTerminalContext ? `${clean}（已附带最近终端输出）` : clean,
      };
      const priorHistory = aiMessages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setAiMessages((prev) => [...prev, userMsg]);
      setAiInput('');
      setAiLoading(true);

      try {
        const res = await backend.aiQuery({
          prompt: clean,
          terminalContext: termCtx || undefined,
          mode,
          history: priorHistory,
        });
        setAiMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            content: res.content,
            suggestedCommand: res.suggestedCommand,
            model: res.model,
          },
        ]);
      } catch (err) {
        setAiMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            content: err instanceof Error ? err.message : String(err),
            isError: true,
          },
        ]);
      } finally {
        setAiLoading(false);
      }
    },
    [aiLoading, aiMode, aiMessages, onGetTerminalContext]
  );

  // -------------------------------------------------------------------------
  // 3. Quick Snippets (with Warp Parameterized Variables!)
  // -------------------------------------------------------------------------
  const [snippetQuery, setSnippetQuery] = useState('');
  const filteredSnippets = useMemo(() => {
    const q = snippetQuery.trim().toLowerCase();
    const list = q
      ? snippets.filter((s) =>
          `${s.name} ${s.command} ${s.group} ${s.description ?? ''}`.toLowerCase().includes(q)
        )
      : snippets;
    const grouped = new Map<string, Snippet[]>();
    for (const s of list) {
      const grp = s.group || '通用';
      const arr = grouped.get(grp) ?? [];
      arr.push(s);
      grouped.set(grp, arr);
    }
    return Array.from(grouped.entries());
  }, [snippets, snippetQuery]);

  const handleSnippetClick = (snip: Snippet, shiftKey: boolean) => {
    const execute = !shiftKey && snip.autoExecute;
    const vars = extractTemplateVars(snip.command);
    if (vars.length > 0) {
      openSnippetParamDialog({
        command: snip.command,
        title: snip.name,
        autoExecute: execute,
        onConfirm: (resolved) => {
          onSendCommand(resolved, execute);
        },
      });
      return;
    }
    onSendCommand(snip.command, execute);
  };

  // -------------------------------------------------------------------------
  // 4. Command History state
  // -------------------------------------------------------------------------
  const [historyQuery, setHistoryQuery] = useState('');
  const [copiedHistId, setCopiedHistId] = useState<string | null>(null);

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    if (!q) return commandHistory;
    return commandHistory.filter((item) =>
      `${item.command} ${item.hostLabel ?? ''}`.toLowerCase().includes(q)
    );
  }, [commandHistory, historyQuery]);

  const handleSaveHistoryAsSnippet = async (entry: CommandHistoryEntry) => {
    try {
      const name = entry.command.length > 28 ? `${entry.command.slice(0, 28)}...` : entry.command;
      await saveSnippet({
        name,
        command: entry.command,
        group: '常用命令',
        autoExecute: true,
      });
      addToast({ title: '已存为快捷命令片段', message: name, variant: 'success' });
    } catch (err) {
      addToast({
        title: '保存失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  // -------------------------------------------------------------------------
  // 5. Host Markdown Notes state
  // -------------------------------------------------------------------------
  const [notesMode, setNotesMode] = useState<'edit' | 'preview'>('edit');
  const [notesDraft, setNotesDraft] = useState('');
  const [notesBaseline, setNotesBaseline] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);

  const readLocalScratchpad = () => {
    try {
      return (typeof localStorage !== 'undefined' ? localStorage.getItem(LOCAL_NOTES_KEY) : '') || '';
    } catch {
      return '';
    }
  };

  useEffect(() => {
    const initial = hostId ? activeHost?.notes ?? '' : readLocalScratchpad();
    setNotesDraft(initial);
    setNotesBaseline(initial);
  }, [hostId, activeHost?.notes]);

  const notesDirty = notesDraft !== notesBaseline;

  const handleSaveNotes = useCallback(
    async (silent = false) => {
      if (notesSaving || !notesDirty) return;
      setNotesSaving(true);
      try {
        if (hostId) {
          await saveHostNotes(hostId, notesDraft);
        } else if (typeof localStorage !== 'undefined') {
          localStorage.setItem(LOCAL_NOTES_KEY, notesDraft);
        }
        setNotesBaseline(notesDraft);
        if (!silent) {
          addToast({ title: '笔记已保存', variant: 'success' });
        }
      } catch (err) {
        addToast({
          title: '保存笔记失败',
          message: err instanceof Error ? err.message : String(err),
          variant: 'error',
        });
      } finally {
        setNotesSaving(false);
      }
    },
    [notesSaving, notesDirty, hostId, saveHostNotes, notesDraft, addToast]
  );

  const saveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!notesDirty || activeTab !== 'notes') return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void handleSaveNotes(true);
    }, 1400);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [notesDraft, notesDirty, activeTab, handleSaveNotes]);

  const cpuSeries = useMemo(() => history.map((h) => h.cpuPct), [history]);
  const rxSeries = useMemo(() => history.map((h) => h.rx), [history]);
  const txSeries = useMemo(() => history.map((h) => h.tx), [history]);

  const cpuColor =
    (metrics?.cpuPct ?? 0) > 85
      ? 'var(--sys-red)'
      : (metrics?.cpuPct ?? 0) > 65
        ? 'var(--sys-orange)'
        : 'var(--accent)';

  return (
    <aside className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-apple-sidebar border-l border-[var(--border)] select-none">
      {/* 5-Tab Drawer Header */}
      <div className="h-[34px] px-1.5 border-b border-[var(--border)] bg-apple-panel/80 flex items-center justify-between gap-1 shrink-0">
        <div className="tg-segmented flex-1 min-w-0" role="tablist">
          {(
            [
              ['monitor', '监控', '系统监控'],
              ['ai', 'AI', 'AI 运维助手'],
              ['snippets', '片段', '快捷命令'],
              ['history', '历史', '命令历史'],
              ['notes', '笔记', '主机笔记'],
            ] as const
          ).map(([id, label, tooltip]) => (
            <button
              key={id}
              type="button"
              role="tab"
              title={tooltip}
              aria-selected={activeTab === id}
              onClick={() => onSelectTab(id)}
              className={`tg-segmented-btn flex-1 !px-1 text-[10.5px] ${
                activeTab === id ? 'active' : ''
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-label="关闭侧栏"
          title="关闭右侧面板"
          onClick={onClose}
          className="w-[22px] h-[22px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2.5 flex flex-col">
        {/* 1. LIVE SERVER MONITOR */}
        {activeTab === 'monitor' && (
          <>
            {monitorLoading && !metrics ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-[12px] text-apple-secondary">
                <Loader2 className="w-5 h-5 animate-spin text-apple-accent" />
                <span>正在采集主机实时指标...</span>
              </div>
            ) : monitorError && !metrics ? (
              <div className="p-3 rounded-[8px] border border-[var(--border)] bg-apple-surface text-center space-y-2">
                <div className="text-[12px] font-semibold text-apple-red">监控采集失败</div>
                <div className="text-[11px] text-apple-secondary break-all">{monitorError}</div>
                <button
                  type="button"
                  onClick={() => void fetchMetrics(true)}
                  className="tg-btn !h-[24px] text-[11px]"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>重试</span>
                </button>
              </div>
            ) : metrics ? (
              <>
                <div className="p-2.5 rounded-[8px] border border-[var(--border)] bg-apple-surface space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Server className="w-3.5 h-3.5 text-apple-accent shrink-0" />
                      <span className="text-[12.5px] font-semibold text-apple-text truncate">
                        {metrics.hostname || activeHost?.label || '本机'}
                      </span>
                    </div>
                    <button
                      type="button"
                      title="立即刷新"
                      onClick={() => void fetchMetrics(false)}
                      className="w-5 h-5 rounded flex items-center justify-center text-apple-tertiary hover:text-apple-text hover:bg-apple-toolbarHover shrink-0"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="text-[11px] text-apple-secondary truncate">{metrics.osInfo}</div>
                  <div className="flex items-center justify-between text-[10.5px] text-apple-tertiary tabular-nums pt-0.5 border-t border-[var(--border-light)]">
                    <span>运行: {metrics.uptime || '—'}</span>
                    <span className="font-mono">
                      负载 {metrics.loadAvg.map((v) => v.toFixed(2)).join(' · ')}
                    </span>
                  </div>
                </div>

                <div className="p-2.5 rounded-[8px] border border-[var(--border)] bg-apple-surface space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-apple-secondary">
                      <Cpu className="w-3.5 h-3.5 text-apple-accent" />
                      <span>CPU 使用率</span>
                    </span>
                    <span className="text-[10.5px] text-apple-tertiary tabular-nums">
                      {metrics.cpuCores} 核心
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span
                      className="text-[18px] font-bold font-mono tabular-nums"
                      style={{ color: cpuColor }}
                    >
                      {metrics.cpuPct.toFixed(1)}%
                    </span>
                    <span className="text-[10px] text-apple-tertiary">2.5s 采样</span>
                  </div>
                  <SparklineChart values={cpuSeries} maxVal={100} color={cpuColor} height={40} />
                </div>

                <div className="p-2.5 rounded-[8px] border border-[var(--border)] bg-apple-surface space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-apple-secondary">
                      <MemoryStick className="w-3.5 h-3.5 text-apple-purple" />
                      <span>内存占用</span>
                    </span>
                    <span className="text-[12px] font-semibold font-mono tabular-nums text-apple-text">
                      {metrics.memUsedPct.toFixed(1)}%
                    </span>
                  </div>

                  <div className="h-[5px] rounded-full bg-apple-control overflow-hidden">
                    <div
                      className="h-full rounded-full transition-[width] duration-300 bg-apple-purple"
                      style={{ width: `${Math.min(100, Math.max(0, metrics.memUsedPct))}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-apple-secondary">
                    <span>已用 {formatBytes(metrics.memUsedBytes)}</span>
                    <span>总计 {formatBytes(metrics.memTotalBytes)}</span>
                  </div>

                  {metrics.swapTotalBytes > 0 && (
                    <div className="pt-1.5 border-t border-[var(--border-light)] flex items-center justify-between text-[10.5px] text-apple-tertiary tabular-nums">
                      <span>交换空间 (Swap)</span>
                      <span className="font-mono">
                        {formatBytes(metrics.swapUsedBytes)} / {formatBytes(metrics.swapTotalBytes)}
                      </span>
                    </div>
                  )}
                </div>

                <div className="p-2.5 rounded-[8px] border border-[var(--border)] bg-apple-surface space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-apple-secondary">
                      <Network className="w-3.5 h-3.5 text-apple-teal" />
                      <span>网络吞吐</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 font-mono text-[11.5px] tabular-nums">
                    <div className="px-2 py-1 rounded-[5px] bg-apple-panel border border-[var(--border-light)]">
                      <div className="text-[10px] text-apple-tertiary">↓ 接收 (RX)</div>
                      <div className="font-semibold text-apple-teal">
                        {formatRate(metrics.netRxBytesPerS)}
                      </div>
                    </div>
                    <div className="px-2 py-1 rounded-[5px] bg-apple-panel border border-[var(--border-light)]">
                      <div className="text-[10px] text-apple-tertiary">↑ 发送 (TX)</div>
                      <div className="font-semibold text-apple-purple">
                        {formatRate(metrics.netTxBytesPerS)}
                      </div>
                    </div>
                  </div>
                  <SparklineChart
                    values={rxSeries}
                    secondaryValues={txSeries}
                    maxVal={1024}
                    color="var(--sys-teal)"
                    secondaryColor="var(--sys-purple)"
                    height={32}
                  />
                </div>

                {metrics.disks && metrics.disks.length > 0 && (
                  <div className="p-2.5 rounded-[8px] border border-[var(--border)] bg-apple-surface space-y-2">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-apple-secondary">
                      <HardDrive className="w-3.5 h-3.5 text-apple-orange" />
                      <span>磁盘分区</span>
                    </div>
                    <div className="space-y-2">
                      {metrics.disks.map((d) => (
                        <div key={`${d.mount}-${d.filesystem}`} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-mono font-medium text-apple-text truncate max-w-[140px]">
                              {d.mount}
                            </span>
                            <span className="font-mono text-apple-secondary tabular-nums">
                              {d.usedPct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-[4px] rounded-full bg-apple-control overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-[width] duration-300 ${
                                d.usedPct > 88
                                  ? 'bg-apple-red'
                                  : d.usedPct > 72
                                    ? 'bg-apple-orange'
                                    : 'bg-[var(--accent)]'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, d.usedPct))}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-apple-tertiary tabular-nums">
                            <span className="truncate max-w-[110px]">{d.filesystem}</span>
                            <span className="font-mono">
                              {formatBytes(d.usedBytes)} / {formatBytes(d.totalBytes)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {metrics.topProcesses && metrics.topProcesses.length > 0 && (
                  <div className="p-2.5 rounded-[8px] border border-[var(--border)] bg-apple-surface space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-apple-secondary">
                      <Activity className="w-3.5 h-3.5 text-apple-green" />
                      <span>活跃进程 (Top CPU)</span>
                    </div>
                    <table className="w-full text-[11px] border-collapse tabular-nums">
                      <thead>
                        <tr className="text-apple-tertiary border-b border-[var(--border-light)] text-left">
                          <th className="py-1 font-medium">PID</th>
                          <th className="py-1 font-medium">进程</th>
                          <th className="py-1 text-right font-medium">CPU</th>
                          <th className="py-1 text-right font-medium">内存</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-light)] font-mono">
                        {metrics.topProcesses.slice(0, 8).map((p) => (
                          <tr key={p.pid} className="even:bg-apple-gridStripe">
                            <td className="py-1 text-apple-tertiary">{p.pid}</td>
                            <td className="py-1 text-apple-text truncate max-w-[100px]" title={p.command}>
                              {p.name}
                            </td>
                            <td className="py-1 text-right text-apple-accent">
                              {p.cpuPct.toFixed(1)}%
                            </td>
                            <td className="py-1 text-right text-apple-secondary">
                              {p.memPct.toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : null}
          </>
        )}

        {/* 2. AI ASSISTANT (Warp + Xterminal Style) */}
        {activeTab === 'ai' && (
          <div className="flex-1 flex flex-col min-h-0 gap-2">
            {/* Mode Switch + Quick Diagnose */}
            <div className="flex items-center justify-between gap-1.5 shrink-0">
              <div className="tg-segmented !p-[1px]">
                {(
                  [
                    ['generate', '生成命令'],
                    ['diagnose', '故障诊断'],
                    ['chat', '对话'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAiMode(m)}
                    className={`tg-segmented-btn !h-[20px] !px-2 text-[10.5px] ${
                      aiMode === m ? 'active' : ''
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={aiLoading}
                onClick={() => {
                  setAiMode('diagnose');
                  void submitAIQuery('请分析最近终端输出中的报错或异常并给出解决命令', 'diagnose', true);
                }}
                title="读取当前终端最近 45 行输出并智能诊断"
                className="tg-btn !h-[22px] !px-2 text-[10.5px] shrink-0"
              >
                <Wrench className="w-3 h-3 text-apple-orange" />
                <span>诊断输出</span>
              </button>
            </div>

            {aiNeedsKey && (
              <div className="p-2 rounded-[7px] border border-apple-orange/30 bg-apple-orange/15 text-[11px] text-apple-text flex items-center justify-between gap-2 shrink-0">
                <span className="text-apple-secondary">未配置 AI API Key</span>
                <button
                  type="button"
                  onClick={() => openSettingsTab('ai')}
                  className="text-apple-accent hover:underline font-medium inline-flex items-center gap-1 shrink-0"
                >
                  <Settings className="w-3 h-3" />
                  <span>配置 AI / Ollama</span>
                </button>
              </div>
            )}

            {/* Chat Messages */}
            <div
              ref={aiScrollRef}
              className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5 select-text"
            >
              {aiMessages.length === 0 ? (
                <div className="p-3 rounded-[8px] border border-[var(--border)] bg-apple-surface space-y-2.5">
                  <div className="flex items-center gap-2 text-[12px] font-semibold text-apple-text">
                    <Sparkles className="w-4 h-4 text-apple-accent" />
                    <span>TermGod AI 运维助手</span>
                  </div>
                  <p className="text-[11.5px] text-apple-secondary leading-relaxed">
                    描述你想执行的任务或一键诊断最近终端报错，AI 将自动生成安全命令并支持一键填入或执行。
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {AI_QUICK_PROMPTS.map((qp) => (
                      <button
                        key={qp.label}
                        type="button"
                        onClick={() => {
                          setAiMode(qp.mode);
                          void submitAIQuery(qp.prompt, qp.mode, false);
                        }}
                        className="px-2 py-1 rounded-[5px] border border-[var(--border)] bg-apple-panel hover:border-[var(--accent)] hover:text-apple-accent text-[11px] text-apple-text transition-colors"
                      >
                        {qp.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                aiMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-2.5 rounded-[8px] border text-[11.5px] space-y-2 ${
                      msg.role === 'user'
                        ? 'bg-apple-accentSoft/40 border-[var(--accent)]/30 ml-4'
                        : msg.isError
                          ? 'bg-apple-red/10 border-apple-red/30 text-apple-red'
                          : 'bg-apple-surface border-[var(--border)]'
                    }`}
                  >
                    <div className="text-[10.5px] font-medium text-apple-tertiary flex items-center justify-between">
                      <span>{msg.role === 'user' ? '你' : 'AI 助手'}</span>
                      {msg.model && <span className="font-mono">{msg.model}</span>}
                    </div>
                    <div className="whitespace-pre-wrap break-words leading-relaxed text-apple-text">
                      {msg.content}
                    </div>
                    {msg.suggestedCommand && (
                      <div className="rounded-[6px] border border-[var(--border)] bg-apple-panel overflow-hidden">
                        <pre className="p-2 font-mono text-[11px] text-apple-text overflow-x-auto whitespace-pre-wrap break-all">
                          {msg.suggestedCommand}
                        </pre>
                        <div className="px-2 py-1 border-t border-[var(--border-light)] flex items-center justify-end gap-1.5 bg-apple-surface/70">
                          <button
                            type="button"
                            onClick={() => onSendCommand(msg.suggestedCommand!, false)}
                            className="tg-btn !h-[21px] !px-2 text-[10.5px]"
                          >
                            <Terminal className="w-3 h-3" />
                            <span>填入终端</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSendCommand(msg.suggestedCommand!, true)}
                            className="tg-btn-primary !h-[21px] !px-2 text-[10.5px]"
                          >
                            <Play className="w-3 h-3" />
                            <span>立即执行</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}

              {aiLoading && (
                <div className="p-2.5 rounded-[8px] border border-[var(--border)] bg-apple-surface flex items-center gap-2 text-[11.5px] text-apple-secondary">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-apple-accent" />
                  <span>正在思考运维建议...</span>
                </div>
              )}
            </div>

            {/* Prompt Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitAIQuery(aiInput, aiMode, aiMode === 'diagnose');
              }}
              className="shrink-0 space-y-1.5 pt-1 border-t border-[var(--border-light)]"
            >
              <textarea
                rows={2}
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void submitAIQuery(aiInput, aiMode, aiMode === 'diagnose');
                  }
                }}
                placeholder="输入运维需求或问题... (Enter 发送)"
                className="w-full resize-none rounded-[7px] border border-[var(--border)] bg-[var(--bg-input)] p-2 text-[12px] text-apple-text outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)]"
              />
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAiMode('diagnose');
                    void submitAIQuery(
                      '请诊断当前终端最近输出的问题并给出解决命令',
                      'diagnose',
                      true
                    );
                  }}
                  className="text-[11px] text-apple-accent hover:underline"
                >
                  诊断最近终端输出
                </button>
                <button
                  type="submit"
                  disabled={!aiInput.trim() || aiLoading}
                  className="tg-btn-primary !h-[24px] !px-2.5 text-[11.5px]"
                >
                  <Send className="w-3 h-3" />
                  <span>发送</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* 3. QUICK SNIPPETS (with Warp Parameterized Variables) */}
        {activeTab === 'snippets' && (
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-apple-tertiary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={snippetQuery}
                onChange={(e) => setSnippetQuery(e.target.value)}
                placeholder="筛选命令片段..."
                className="tg-input w-full !pl-7 !pr-6 text-[12px]"
              />
              {snippetQuery && (
                <button
                  type="button"
                  onClick={() => setSnippetQuery('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-apple-tertiary hover:text-apple-text"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {broadcastEnabled && (
              <div className="px-2 py-1 rounded-[6px] bg-apple-orange/15 border border-apple-orange/30 text-[11px] text-apple-orange">
                广播已开启：命令将同时发送至所有广播目标
              </div>
            )}

            {filteredSnippets.length === 0 ? (
              <div className="py-10 text-center text-[12px] text-apple-secondary">
                <Code2 className="w-6 h-6 text-apple-tertiary mx-auto mb-1.5" />
                无匹配的命令片段
              </div>
            ) : (
              filteredSnippets.map(([group, list]) => (
                <div key={group} className="space-y-1">
                  <div className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-apple-tertiary">
                    {group} ({list.length})
                  </div>
                  {list.map((snip) => {
                    const hasParams = extractTemplateVars(snip.command).length > 0;
                    return (
                      <button
                        key={snip.id}
                        type="button"
                        onClick={(e) => handleSnippetClick(snip, e.shiftKey)}
                        title="点击发送（含 {{变量}} 将弹出参数填写框，Shift+点击仅粘贴）"
                        className="w-full text-left p-2 rounded-[7px] border border-[var(--border)] bg-apple-surface hover:border-[var(--accent)] hover:bg-apple-gridHover transition-colors group"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[12px] font-medium text-apple-text truncate">
                            {snip.name}
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            {hasParams && (
                              <span className="px-1 py-0.2 rounded text-[9.5px] bg-apple-accentSoft text-apple-accent">
                                参数化
                              </span>
                            )}
                            <span
                              className={`px-1 py-0.2 rounded text-[9.5px] ${
                                snip.autoExecute
                                  ? 'bg-apple-green/15 text-apple-green'
                                  : 'bg-apple-control text-apple-tertiary'
                              }`}
                            >
                              {snip.autoExecute ? '执行' : '粘贴'}
                            </span>
                            <Play className="w-3 h-3 text-apple-accent opacity-0 group-hover:opacity-100 transition-opacity" />
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] font-mono text-apple-secondary truncate">
                          {snip.command}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        )}

        {/* 4. WINDTERM COMMAND HISTORY */}
        {activeTab === 'history' && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-apple-tertiary absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={historyQuery}
                  onChange={(e) => setHistoryQuery(e.target.value)}
                  placeholder="筛选历史命令..."
                  className="tg-input w-full !pl-7 !pr-6 text-[12px]"
                />
                {historyQuery && (
                  <button
                    type="button"
                    onClick={() => setHistoryQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-apple-tertiary hover:text-apple-text"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
              <button
                type="button"
                disabled={commandHistory.length === 0}
                onClick={() => void clearCommandHistory()}
                title="清空历史记录"
                className="tg-btn !h-[26px] !px-2 text-[11px]"
              >
                <Trash2 className="w-3 h-3 text-apple-red" />
                <span>清空</span>
              </button>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="py-10 text-center text-[12px] text-apple-secondary">
                <History className="w-6 h-6 text-apple-tertiary mx-auto mb-1.5" />
                暂无命令执行历史
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredHistory.slice(0, 80).map((entry) => (
                  <div
                    key={entry.id}
                    className="p-2 rounded-[7px] border border-[var(--border)] bg-apple-surface space-y-1.5 group"
                  >
                    <div className="font-mono text-[11.5px] text-apple-text break-all select-text">
                      {entry.command}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-apple-tertiary">
                      <span className="flex items-center gap-1.5 truncate">
                        <span className="px-1 py-0.2 rounded bg-apple-control font-mono text-[10px] text-apple-secondary">
                          ×{entry.count}
                        </span>
                        {entry.hostLabel && <span className="truncate">{entry.hostLabel}</span>}
                        <span>{formatModTime(entry.executedAt)}</span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title="运行命令"
                          onClick={() => onSendCommand(entry.command, true)}
                          className="w-5 h-5 rounded flex items-center justify-center text-apple-accent hover:bg-apple-accentSoft"
                        >
                          <Play className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="复制命令"
                          onClick={() => {
                            void navigator.clipboard.writeText(entry.command);
                            setCopiedHistId(entry.id);
                            setTimeout(() => setCopiedHistId((c) => (c === entry.id ? null : c)), 1400);
                          }}
                          className="w-5 h-5 rounded flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-toolbarHover"
                        >
                          {copiedHistId === entry.id ? (
                            <Check className="w-3 h-3 text-apple-green" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                        <button
                          type="button"
                          title="存为片段"
                          onClick={() => void handleSaveHistoryAsSnippet(entry)}
                          className="w-5 h-5 rounded flex items-center justify-center text-apple-secondary hover:text-apple-purple hover:bg-apple-toolbarHover"
                        >
                          <BookmarkPlus className="w-3 h-3" />
                        </button>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 5. HOST MARKDOWN NOTES */}
        {activeTab === 'notes' && (
          <div className="h-full flex flex-col gap-2 min-h-[260px]">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <BookOpen className="w-3.5 h-3.5 text-apple-accent shrink-0" />
                <span className="text-[11.5px] font-medium text-apple-text truncate">
                  {activeHost ? `${activeHost.label} 笔记` : '本地工作笔记'}
                </span>
                {notesDirty && (
                  <span className="w-1.5 h-1.5 rounded-full bg-apple-orange shrink-0" title="未保存" />
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <div className="tg-segmented !p-[1px]">
                  <button
                    type="button"
                    onClick={() => setNotesMode('edit')}
                    className={`tg-segmented-btn !h-[19px] !px-1.5 text-[10.5px] ${
                      notesMode === 'edit' ? 'active' : ''
                    }`}
                  >
                    编辑
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotesMode('preview')}
                    className={`tg-segmented-btn !h-[19px] !px-1.5 text-[10.5px] ${
                      notesMode === 'preview' ? 'active' : ''
                    }`}
                  >
                    预览
                  </button>
                </div>

                <button
                  type="button"
                  disabled={!notesDirty || notesSaving}
                  onClick={() => void handleSaveNotes(false)}
                  className="tg-btn-primary !h-[22px] !px-2 text-[11px]"
                >
                  {notesSaving ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Save className="w-3 h-3" />
                  )}
                  <span>保存</span>
                </button>
              </div>
            </div>

            {notesMode === 'edit' ? (
              <textarea
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                onBlur={() => {
                  if (notesDirty) void handleSaveNotes(true);
                }}
                onKeyDown={(e) => {
                  const mod = e.ctrlKey || e.metaKey;
                  if (mod && e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    void handleSaveNotes(false);
                  }
                }}
                placeholder="在此记录常用运维命令、端口说明、故障排查 Markdown 笔记..."
                spellCheck={false}
                className="flex-1 w-full resize-none rounded-[8px] border border-[var(--border)] bg-apple-surface p-2.5 font-mono text-[12px] leading-[1.55] text-apple-text outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)] select-text"
              />
            ) : (
              <div className="flex-1 overflow-y-auto rounded-[8px] border border-[var(--border)] bg-apple-surface">
                <MarkdownRenderer content={notesDraft} />
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
