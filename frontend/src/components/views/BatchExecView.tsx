import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Play,
  Search,
  Server,
  SquareTerminal,
  XCircle,
} from 'lucide-react';
import { backend } from '@/lib/backend';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import type { BatchExecResult } from '@/types';

export function BatchExecView() {
  const hosts = useVaultStore((s) => s.hosts);
  const groups = useVaultStore((s) => s.groups);
  const snippets = useVaultStore((s) => s.snippets);
  const addToast = useUIStore((s) => s.addToast);

  const [hostQuery, setHostQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    hosts.slice(0, 2).map((h) => h.id)
  );
  const [command, setCommand] = useState('uname -a && uptime');
  const [timeoutSec, setTimeoutSec] = useState(30);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<BatchExecResult[]>([]);
  const [copiedHostId, setCopiedHostId] = useState<string | null>(null);

  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);

  const filteredHosts = useMemo(() => {
    const q = hostQuery.trim().toLowerCase();
    return hosts.filter((h) => {
      if (groupFilter === 'favorites' && !h.favorite) return false;
      if (groupFilter !== 'all' && groupFilter !== 'favorites' && h.groupId !== groupFilter) {
        return false;
      }
      if (!q) return true;
      return `${h.label} ${h.username}@${h.address} ${h.tags.join(' ')}`.toLowerCase().includes(q);
    });
  }, [hosts, hostQuery, groupFilter]);

  const toggleHost = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllVisible = () => {
    const visibleIds = filteredHosts.map((h) => h.id);
    setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
  };

  const clearSelection = () => setSelectedIds([]);

  const handleRunBatch = async () => {
    if (selectedIds.length === 0) {
      addToast({ title: '请先选择至少一台主机', variant: 'warning' });
      return;
    }
    if (!command.trim()) {
      addToast({ title: '请输入要执行的命令', variant: 'warning' });
      return;
    }
    setRunning(true);
    try {
      const res = await backend.batchExecCommand(selectedIds, command, timeoutSec);
      setResults(res);
      const okCount = res.filter((r) => !r.error && r.exitCode === 0).length;
      const failCount = res.length - okCount;
      addToast({
        title: '批量命令执行完成',
        message: `成功 ${okCount} 台 · 失败 ${failCount} 台`,
        variant: failCount === 0 ? 'success' : 'warning',
      });
    } catch (err) {
      addToast({
        title: '批量执行出错',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setRunning(false);
    }
  };

  const handleCopyResult = async (res: BatchExecResult) => {
    const combined = [res.stdout, res.stderr, res.error].filter(Boolean).join('\n');
    await navigator.clipboard.writeText(combined || '');
    setCopiedHostId(res.hostId);
    setTimeout(() => setCopiedHostId((cur) => (cur === res.hostId ? null : cur)), 1600);
  };

  const okTotal = results.filter((r) => !r.error && r.exitCode === 0).length;
  const failTotal = results.length - okTotal;

  return (
    <div
      data-testid="batch-exec-view"
      className="flex-1 flex min-w-0 h-full overflow-hidden bg-[var(--bg-surface)]"
    >
      {/* Left Host Checkbox Picker */}
      <aside
        className="w-[258px] shrink-0 h-full flex flex-col overflow-hidden"
        style={{
          background: 'var(--bg-sidebar)',
          borderRight: '1px solid var(--border)',
        }}
      >
        <div
          className="px-3 py-2.5 space-y-2 shrink-0"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-apple-text">目标主机列表</span>
            <span className="text-[11px] font-mono text-apple-accent tabular-nums">
              已选 {selectedIds.length} / {hosts.length}
            </span>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-apple-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={hostQuery}
              onChange={(e) => setHostQuery(e.target.value)}
              placeholder="筛选主机..."
              className="tg-input w-full !pl-7"
            />
          </div>

          <div className="flex items-center justify-between gap-1.5">
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="tg-select flex-1 !h-[24px] text-[11.5px]"
            >
              <option value="all">全部分组</option>
              <option value="favorites">仅收藏主机 ★</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <button type="button" onClick={selectAllVisible} className="tg-btn !h-[24px] !px-2 text-[11px]">
              全选
            </button>
            <button type="button" onClick={clearSelection} className="tg-btn !h-[24px] !px-2 text-[11px]">
              清空
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {filteredHosts.length === 0 ? (
            <div className="py-8 text-center text-[11.5px] text-apple-tertiary">
              没有匹配的主机
            </div>
          ) : (
            filteredHosts.map((host) => {
              const checked = selectedIds.includes(host.id);
              const grp = host.groupId ? groupMap.get(host.groupId) : undefined;
              return (
                <label
                  key={host.id}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded-[6px] cursor-pointer transition-colors ${
                    checked
                      ? 'bg-[var(--bg-selected)]'
                      : 'hover:bg-[var(--bg-grid-hover)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleHost(host.id)}
                    className="w-3.5 h-3.5 accent-[var(--accent)] shrink-0"
                  />
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: host.color || grp?.color || 'var(--accent)' }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[12px] font-medium text-apple-text truncate">
                      {host.label}
                    </div>
                    <div className="text-[10.5px] font-mono text-apple-tertiary truncate">
                      {host.username}@{host.address}
                    </div>
                  </div>
                </label>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Command & Results Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Command Composer */}
        <div
          className="p-3.5 space-y-2.5 shrink-0"
          style={{
            background: 'var(--bg-panel)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SquareTerminal className="w-4 h-4 text-apple-accent" />
              <h1 className="text-[13.5px] font-semibold text-apple-text">
                多主机并发批量执行
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value=""
                onChange={(e) => {
                  const snip = snippets.find((s) => s.id === e.target.value);
                  if (snip) setCommand(snip.command);
                }}
                className="tg-select !w-[180px]"
              >
                <option value="">从命令片段填充...</option>
                {snippets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-apple-tertiary" />
                <select
                  value={timeoutSec}
                  onChange={(e) => setTimeoutSec(Number(e.target.value))}
                  className="tg-select !w-[86px]"
                >
                  <option value={10}>10 秒</option>
                  <option value={30}>30 秒</option>
                  <option value={60}>60 秒</option>
                  <option value={120}>120 秒</option>
                </select>
              </div>

              <button
                type="button"
                data-testid="batch-run-btn"
                disabled={running || selectedIds.length === 0 || !command.trim()}
                onClick={() => void handleRunBatch()}
                className="tg-btn-primary"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{running ? '并发执行中...' : `并发执行 (${selectedIds.length})`}</span>
              </button>
            </div>
          </div>

          <textarea
            rows={3}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleRunBatch();
              }
            }}
            placeholder="输入要在多台服务器上同时执行的 Shell 命令（支持多行，按 Ctrl+Enter 立即执行）..."
            className="apple-input w-full !h-auto p-2.5 text-[12px] font-mono resize-y"
          />
        </div>

        {/* Results Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {results.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center max-w-[380px] mx-auto">
              <div className="w-11 h-11 rounded-[12px] bg-apple-accentSoft text-apple-accent flex items-center justify-center mb-3">
                <Server className="w-5 h-5" />
              </div>
              <h3 className="text-[14px] font-semibold text-apple-text">就绪，等待执行批量命令</h3>
              <p className="text-[12px] text-apple-secondary mt-1">
                在左侧勾选目标主机，输入 Shell 指令并点击「并发执行」，各主机 stdout / stderr 将实时汇总展示于此。
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 text-[12px]">
                  <span className="font-semibold text-apple-text">执行结果汇总</span>
                  <span className="px-2 py-0.5 rounded-full bg-apple-green/15 text-apple-green text-[11px] font-medium">
                    成功 {okTotal}
                  </span>
                  {failTotal > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-apple-red/10 text-apple-red text-[11px] font-medium">
                      失败 {failTotal}
                    </span>
                  )}
                </div>
                <button type="button" onClick={() => setResults([])} className="tg-btn">
                  清空结果
                </button>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {results.map((res) => {
                  const ok = !res.error && res.exitCode === 0;
                  return (
                    <div
                      key={res.hostId}
                      className="apple-card rounded-[10px] overflow-hidden flex flex-col"
                    >
                      <div
                        className="px-3 py-2 flex items-center justify-between gap-2 shrink-0"
                        style={{
                          background: 'var(--bg-panel)',
                          borderBottom: '1px solid var(--border-light)',
                        }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {ok ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-apple-green shrink-0" />
                          ) : (
                            <XCircle className="w-3.5 h-3.5 text-apple-red shrink-0" />
                          )}
                          <span className="text-[12.5px] font-semibold text-apple-text truncate">
                            {res.hostLabel}
                          </span>
                          <span className="text-[11px] font-mono text-apple-tertiary truncate">
                            {res.address}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10.5px] font-mono ${
                              ok
                                ? 'bg-apple-green/15 text-apple-green'
                                : 'bg-apple-red/10 text-apple-red'
                            }`}
                          >
                            {res.error ? '连接错误' : `exit ${res.exitCode}`}
                          </span>
                          <span className="text-[11px] font-mono text-apple-tertiary tabular-nums">
                            {res.durationMs}ms
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopyResult(res)}
                            title="复制输出"
                            className="w-6 h-6 rounded-[5px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-hover"
                          >
                            {copiedHostId === res.hostId ? (
                              <Check className="w-3 h-3 text-apple-green" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="p-3 bg-[var(--bg-surface)] max-h-[240px] overflow-y-auto space-y-2">
                        {res.error && (
                          <pre className="font-mono text-[11.5px] text-apple-red whitespace-pre-wrap break-all">
                            {res.error}
                          </pre>
                        )}
                        {res.stdout && (
                          <pre className="font-mono text-[11.5px] text-apple-text whitespace-pre-wrap break-all">
                            {res.stdout}
                          </pre>
                        )}
                        {res.stderr && (
                          <pre className="font-mono text-[11.5px] text-apple-red whitespace-pre-wrap break-all">
                            {res.stderr}
                          </pre>
                        )}
                        {!res.error && !res.stdout && !res.stderr && (
                          <div className="text-[11.5px] text-apple-tertiary italic">
                            （命令执行完成，无标准输出）
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
