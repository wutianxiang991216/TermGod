import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Globe,
  Network,
  Play,
  Radar,
  RefreshCw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import { backend } from '@/lib/backend';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import type {
  DNSLookupResult,
  LocalNetworkInterface,
  PingResult,
  PortScanResult,
} from '@/types';

type NetToolTab = 'ping' | 'portscan' | 'dns' | 'interfaces';

const PORT_PRESETS: Array<{ label: string; spec: string }> = [
  {
    label: '常用运维',
    spec: '21,22,23,25,53,80,110,143,443,445,3306,3389,5432,6379,8080,8443,27017',
  },
  {
    label: 'Web 服务',
    spec: '80,443,3000,5000,5173,8000,8080,8443,8888,9000',
  },
  {
    label: '数据库集群',
    spec: '1433,1521,3306,5432,6379,9042,9200,11211,27017',
  },
];

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('zh-CN', { hour12: false });
}

export function NetToolsView() {
  const hosts = useVaultStore((s) => s.hosts);
  const addToast = useUIStore((s) => s.addToast);

  const [tab, setTab] = useState<NetToolTab>('ping');
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // TCP Ping Monitor State
  const [pingHost, setPingHost] = useState('127.0.0.1');
  const [pingPort, setPingPort] = useState(22);
  const [pingIntervalMs, setPingIntervalMs] = useState(1000);
  const [pingRunning, setPingRunning] = useState(false);
  const [pingLogs, setPingLogs] = useState<PingResult[]>([]);
  const pingInFlightRef = useRef(false);

  // Port Scan State
  const [scanHost, setScanHost] = useState('127.0.0.1');
  const [scanPortsSpec, setScanPortsSpec] = useState(PORT_PRESETS[0].spec);
  const [scanTimeoutMs, setScanTimeoutMs] = useState(800);
  const [scanning, setScanning] = useState(false);
  const [scanResults, setScanResults] = useState<PortScanResult[]>([]);
  const [scanOnlyOpen, setScanOnlyOpen] = useState(false);

  // DNS Lookup State
  const [dnsHost, setDnsHost] = useState('github.com');
  const [dnsLoading, setDnsLoading] = useState(false);
  const [dnsResult, setDnsResult] = useState<DNSLookupResult | null>(null);
  const [dnsError, setDnsError] = useState<string | null>(null);

  // Local Network Interfaces State
  const [interfaces, setInterfaces] = useState<LocalNetworkInterface[]>([]);
  const [ifLoading, setIfLoading] = useState(false);

  const copyValue = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(text);
      setTimeout(() => setCopiedText((cur) => (cur === text ? null : cur)), 1400);
      addToast({ title: '已复制到剪贴板', message: text, variant: 'info' });
    } catch {
      // ignore clipboard errors
    }
  };

  const runSinglePing = useCallback(async () => {
    const target = pingHost.trim();
    if (!target || pingInFlightRef.current) return;
    pingInFlightRef.current = true;
    try {
      const res = await backend.netTCPPing(target, pingPort || 22, 2000);
      setPingLogs((prev) => [...prev.slice(-79), res]);
    } catch (err) {
      setPingLogs((prev) => [
        ...prev.slice(-79),
        {
          host: target,
          port: pingPort || 22,
          reachable: false,
          rttMs: 0,
          error: err instanceof Error ? err.message : String(err),
          timestamp: Date.now(),
        },
      ]);
    } finally {
      pingInFlightRef.current = false;
    }
  }, [pingHost, pingPort]);

  useEffect(() => {
    if (!pingRunning) return;
    void runSinglePing();
    const timer = window.setInterval(() => {
      void runSinglePing();
    }, pingIntervalMs);
    return () => {
      window.clearInterval(timer);
    };
  }, [pingRunning, pingIntervalMs, runSinglePing]);

  const pingStats = useMemo(() => {
    if (pingLogs.length === 0) {
      return { sent: 0, ok: 0, lossPct: 0, min: 0, avg: 0, max: 0, latest: null as PingResult | null };
    }
    const okLogs = pingLogs.filter((l) => l.reachable);
    const rtts = okLogs.map((l) => l.rttMs);
    const sum = rtts.reduce((a, b) => a + b, 0);
    return {
      sent: pingLogs.length,
      ok: okLogs.length,
      lossPct: Math.round(((pingLogs.length - okLogs.length) / pingLogs.length) * 100),
      min: rtts.length ? Math.min(...rtts) : 0,
      avg: rtts.length ? Number((sum / rtts.length).toFixed(1)) : 0,
      max: rtts.length ? Math.max(...rtts) : 0,
      latest: pingLogs[pingLogs.length - 1],
    };
  }, [pingLogs]);

  const pingChartGeometry = useMemo(() => {
    const width = 640;
    const height = 148;
    const padX = 14;
    const padY = 14;
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;
    if (pingLogs.length === 0) {
      return { width, height, padX, padY, linePoints: '', areaPoints: '', maxVal: 50, dots: [] as Array<{ x: number; y: number; ok: boolean; rtt: number }> };
    }
    const maxRtt = Math.max(20, ...pingLogs.map((p) => (p.reachable ? p.rttMs : 0))) * 1.15;
    const step = pingLogs.length > 1 ? innerW / (pingLogs.length - 1) : 0;
    const dots = pingLogs.map((item, idx) => {
      const x = pingLogs.length === 1 ? padX + innerW / 2 : padX + idx * step;
      const val = item.reachable ? item.rttMs : maxRtt;
      const y = padY + innerH - Math.min(1, Math.max(0, val / maxRtt)) * innerH;
      return { x, y, ok: item.reachable, rtt: item.rttMs };
    });
    const linePoints = dots.map((d) => `${d.x.toFixed(1)},${d.y.toFixed(1)}`).join(' ');
    const areaPoints =
      dots.length > 1
        ? `${dots[0].x.toFixed(1)},${padY + innerH} ${linePoints} ${dots[dots.length - 1].x.toFixed(1)},${padY + innerH}`
        : '';
    return { width, height, padX, padY, linePoints, areaPoints, maxVal: Math.round(maxRtt), dots };
  }, [pingLogs]);

  const handleRunScan = async () => {
    const host = scanHost.trim();
    const spec = scanPortsSpec.trim();
    if (!host || !spec) {
      addToast({ title: '请填写目标地址和端口表达式', variant: 'warning' });
      return;
    }
    setScanning(true);
    try {
      const list = await backend.netPortScan(host, spec, scanTimeoutMs);
      setScanResults(list ?? []);
    } catch (err) {
      addToast({
        title: '端口扫描失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setScanning(false);
    }
  };

  const handleRunDNS = async () => {
    const host = dnsHost.trim();
    if (!host) {
      addToast({ title: '请输入域名或主机名', variant: 'warning' });
      return;
    }
    setDnsLoading(true);
    setDnsError(null);
    try {
      const res = await backend.netDNSLookup(host);
      setDnsResult(res);
    } catch (err) {
      setDnsError(err instanceof Error ? err.message : String(err));
      setDnsResult(null);
    } finally {
      setDnsLoading(false);
    }
  };

  const loadInterfaces = useCallback(async () => {
    setIfLoading(true);
    try {
      const list = await backend.netLocalInterfaces();
      setInterfaces(list ?? []);
    } catch (err) {
      addToast({
        title: '读取网卡信息失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setIfLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    if (tab === 'interfaces' && interfaces.length === 0) {
      void loadInterfaces();
    }
  }, [tab, interfaces.length, loadInterfaces]);

  const visibleScanResults = useMemo(
    () => (scanOnlyOpen ? scanResults.filter((r) => r.open) : scanResults),
    [scanResults, scanOnlyOpen]
  );

  const openPortCount = useMemo(() => scanResults.filter((r) => r.open).length, [scanResults]);

  const applyHostTarget = (hostId: string, mode: 'ping' | 'scan' | 'dns') => {
    const h = hosts.find((item) => item.id === hostId);
    if (!h) return;
    if (mode === 'ping') {
      setPingHost(h.address);
      setPingPort(h.port || (h.protocol === 'telnet' ? 23 : 22));
    } else if (mode === 'scan') {
      setScanHost(h.address);
    } else {
      setDnsHost(h.address);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--bg-surface)]">
      {/* Header Toolbar */}
      <div
        className="h-[46px] px-4 flex items-center justify-between gap-3 shrink-0"
        style={{ background: 'var(--bg-panel)', borderBottom: '1px solid var(--border)' }}
      >
        <div className="flex items-center gap-2.5">
          <Radar className="w-4 h-4 text-[var(--accent)]" />
          <h1 className="text-[13px] font-semibold text-[var(--text-primary)]">网络诊断工具箱</h1>
          <span className="apple-badge apple-badge-neutral hidden md:inline-flex">
            TCP Ping · 端口扫描 · DNS · 网卡
          </span>
        </div>

        <div className="tg-segmented">
          <button
            type="button"
            className={`tg-segmented-btn ${tab === 'ping' ? 'active' : ''}`}
            onClick={() => setTab('ping')}
          >
            TCP Ping
          </button>
          <button
            type="button"
            className={`tg-segmented-btn ${tab === 'portscan' ? 'active' : ''}`}
            onClick={() => setTab('portscan')}
          >
            端口扫描
          </button>
          <button
            type="button"
            className={`tg-segmented-btn ${tab === 'dns' ? 'active' : ''}`}
            onClick={() => setTab('dns')}
          >
            DNS 查询
          </button>
          <button
            type="button"
            className={`tg-segmented-btn ${tab === 'interfaces' ? 'active' : ''}`}
            onClick={() => setTab('interfaces')}
          >
            本机网卡
          </button>
        </div>
      </div>

      {/* Main Workspace */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {tab === 'ping' && (
          <div className="max-w-5xl mx-auto space-y-4">
            {/* Controls */}
            <div className="apple-inset-group p-3 flex flex-wrap items-center gap-2">
              {hosts.length > 0 && (
                <select
                  value=""
                  onChange={(e) => applyHostTarget(e.target.value, 'ping')}
                  className="tg-input !h-[30px] text-[12px] max-w-[160px]"
                  title="从已保存主机导入目标"
                >
                  <option value="">从主机库选择...</option>
                  {hosts.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.label} ({h.address}:{h.port})
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                value={pingHost}
                onChange={(e) => setPingHost(e.target.value)}
                placeholder="目标 IP 或域名"
                className="tg-input flex-1 min-w-[180px] !h-[30px] font-mono"
              />
              <div className="flex items-center gap-1">
                <span className="text-[11.5px] text-[var(--text-secondary)]">端口</span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={pingPort}
                  onChange={(e) => setPingPort(Number(e.target.value) || 22)}
                  className="tg-input w-[76px] !h-[30px] font-mono"
                />
              </div>
              <select
                value={pingIntervalMs}
                onChange={(e) => setPingIntervalMs(Number(e.target.value))}
                className="tg-input !h-[30px] text-[12px]"
              >
                <option value={500}>每 500ms</option>
                <option value={1000}>每 1s</option>
                <option value={2000}>每 2s</option>
              </select>

              <button
                type="button"
                onClick={() => setPingRunning((v) => !v)}
                className={pingRunning ? 'tg-btn text-apple-red' : 'tg-btn-primary'}
              >
                {pingRunning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{pingRunning ? '停止监控' : '开始监控'}</span>
              </button>

              {!pingRunning && (
                <button
                  type="button"
                  onClick={() => void runSinglePing()}
                  className="tg-btn"
                  title="单次 TCP 探测"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>单次探测</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setPingLogs([])}
                className="tg-btn"
                title="清空日志"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* KPI Stats */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="apple-inset-group px-3 py-2.5">
                <div className="text-[11px] text-[var(--text-tertiary)]">当前状态</div>
                <div className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      pingStats.latest == null
                        ? 'bg-[var(--text-tertiary)]'
                        : pingStats.latest.reachable
                          ? 'bg-apple-green'
                          : 'bg-apple-red'
                    }`}
                  />
                  <span className="text-[var(--text-primary)]">
                    {pingStats.latest == null
                      ? '待测'
                      : pingStats.latest.reachable
                        ? `${pingStats.latest.rttMs} ms`
                        : '不可达'}
                  </span>
                </div>
              </div>
              <div className="apple-inset-group px-3 py-2.5">
                <div className="text-[11px] text-[var(--text-tertiary)]">发送 / 成功</div>
                <div className="mt-1 text-[13px] font-semibold font-mono text-[var(--text-primary)]">
                  {pingStats.sent} / {pingStats.ok}
                </div>
              </div>
              <div className="apple-inset-group px-3 py-2.5">
                <div className="text-[11px] text-[var(--text-tertiary)]">丢包率</div>
                <div
                  className={`mt-1 text-[13px] font-semibold font-mono ${
                    pingStats.lossPct > 0 ? 'text-apple-red' : 'text-apple-green'
                  }`}
                >
                  {pingStats.lossPct}%
                </div>
              </div>
              <div className="apple-inset-group px-3 py-2.5">
                <div className="text-[11px] text-[var(--text-tertiary)]">平均延迟</div>
                <div className="mt-1 text-[13px] font-semibold font-mono text-[var(--text-primary)]">
                  {pingStats.avg} ms
                </div>
              </div>
              <div className="apple-inset-group px-3 py-2.5">
                <div className="text-[11px] text-[var(--text-tertiary)]">最小 / 最大</div>
                <div className="mt-1 text-[13px] font-semibold font-mono text-[var(--text-primary)]">
                  {pingStats.min} / {pingStats.max} ms
                </div>
              </div>
            </div>

            {/* SVG Latency Chart */}
            <div className="apple-inset-group p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  实时延迟趋势图（最近 {pingLogs.length} 次 TCP 握手）
                </span>
                <span className="text-[11px] font-mono text-[var(--text-tertiary)]">
                  刻度上限 {pingChartGeometry.maxVal} ms
                </span>
              </div>
              {pingLogs.length === 0 ? (
                <div className="h-[148px] flex items-center justify-center text-[12px] text-[var(--text-tertiary)]">
                  点击“开始监控”或“单次探测”实时采集目标端口连通性与 RTT 延迟
                </div>
              ) : (
                <svg
                  viewBox={`0 0 ${pingChartGeometry.width} ${pingChartGeometry.height}`}
                  className="w-full h-[148px] overflow-visible"
                >
                  <defs>
                    <linearGradient id="tg-ping-area" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  {[0.25, 0.5, 0.75].map((ratio) => {
                    const y =
                      pingChartGeometry.padY +
                      (pingChartGeometry.height - pingChartGeometry.padY * 2) * ratio;
                    return (
                      <line
                        key={ratio}
                        x1={pingChartGeometry.padX}
                        x2={pingChartGeometry.width - pingChartGeometry.padX}
                        y1={y}
                        y2={y}
                        stroke="var(--border-light)"
                        strokeDasharray="3 3"
                      />
                    );
                  })}
                  {pingChartGeometry.areaPoints && (
                    <polygon points={pingChartGeometry.areaPoints} fill="url(#tg-ping-area)" />
                  )}
                  {pingChartGeometry.linePoints && (
                    <polyline
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      points={pingChartGeometry.linePoints}
                    />
                  )}
                  {pingChartGeometry.dots.map((d, i) => (
                    <circle
                      key={i}
                      cx={d.x}
                      cy={d.y}
                      r={d.ok ? 2.5 : 3.5}
                      fill={d.ok ? 'var(--accent)' : '#ff3b30'}
                    />
                  ))}
                </svg>
              )}
            </div>

            {/* Probe Log Table */}
            <div className="apple-inset-group overflow-hidden">
              <div
                className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] flex items-center justify-between"
                style={{ borderBottom: '1px solid var(--border-light)' }}
              >
                <span>探测日志</span>
                <span className="font-mono">{pingLogs.length} 条记录</span>
              </div>
              <div className="max-h-[240px] overflow-y-auto divide-y divide-[var(--border-light)]">
                {[...pingLogs].reverse().map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${idx}`}
                    className="px-3 py-1.5 flex items-center justify-between gap-3 text-[12px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-[11px] text-[var(--text-tertiary)] shrink-0">
                        {formatTime(entry.timestamp)}
                      </span>
                      <span className="font-mono text-[var(--text-primary)] truncate">
                        {entry.host}:{entry.port}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      {entry.error && (
                        <span className="text-[11px] text-apple-red truncate max-w-[260px]">
                          {entry.error}
                        </span>
                      )}
                      <span
                        className={`apple-badge ${
                          entry.reachable ? 'apple-badge-green' : 'apple-badge-red'
                        }`}
                      >
                        {entry.reachable ? `可达 ${entry.rttMs} ms` : '超时/拒绝'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'portscan' && (
          <div className="max-w-5xl mx-auto space-y-4">
            <div className="apple-inset-group p-3 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {hosts.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => applyHostTarget(e.target.value, 'scan')}
                    className="tg-input !h-[30px] text-[12px] max-w-[160px]"
                  >
                    <option value="">从主机库选择...</option>
                    {hosts.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.label} ({h.address})
                      </option>
                    ))}
                  </select>
                )}
                <input
                  type="text"
                  value={scanHost}
                  onChange={(e) => setScanHost(e.target.value)}
                  placeholder="目标 IP 或域名"
                  className="tg-input w-[210px] !h-[30px] font-mono"
                />
                <input
                  type="text"
                  value={scanPortsSpec}
                  onChange={(e) => setScanPortsSpec(e.target.value)}
                  placeholder="端口列表或范围，如 22,80,443,8000-8010"
                  className="tg-input flex-1 min-w-[220px] !h-[30px] font-mono"
                />
                <select
                  value={scanTimeoutMs}
                  onChange={(e) => setScanTimeoutMs(Number(e.target.value))}
                  className="tg-input !h-[30px] text-[12px]"
                >
                  <option value={400}>超时 400ms</option>
                  <option value={800}>超时 800ms</option>
                  <option value={1500}>超时 1500ms</option>
                </select>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={() => void handleRunScan()}
                  className="tg-btn-primary"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{scanning ? '扫描中...' : '开始扫描'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--text-tertiary)]">快捷预设：</span>
                  {PORT_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setScanPortsSpec(preset.spec)}
                      className="h-[22px] px-2.5 rounded-[5px] text-[11px] bg-[var(--bg-toolbar-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <label className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-secondary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scanOnlyOpen}
                    onChange={(e) => setScanOnlyOpen(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>仅显示开放端口</span>
                </label>
              </div>
            </div>

            {scanResults.length > 0 && (
              <div className="flex items-center justify-between px-1 text-[12px] text-[var(--text-secondary)]">
                <span>
                  扫描完成：共探测 <strong className="font-mono text-[var(--text-primary)]">{scanResults.length}</strong>{' '}
                  个端口，发现{' '}
                  <strong className="font-mono text-apple-green">{openPortCount}</strong> 个开放端口
                </span>
              </div>
            )}

            <div className="apple-inset-group overflow-hidden">
              {visibleScanResults.length === 0 ? (
                <div className="py-12 text-center text-[12px] text-[var(--text-tertiary)]">
                  {scanResults.length === 0
                    ? '输入目标主机和端口表达式后点击“开始扫描”'
                    : '没有符合过滤条件的开放端口'}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-px bg-[var(--border-light)]">
                  {visibleScanResults.map((item) => (
                    <div
                      key={item.port}
                      className="bg-[var(--bg-surface)] px-3 py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[13px] font-semibold text-[var(--text-primary)]">
                            {item.port}
                          </span>
                          <span className="text-[11.5px] text-[var(--text-secondary)] truncate">
                            {item.service || '未知服务'}
                          </span>
                        </div>
                        <div className="text-[10.5px] font-mono text-[var(--text-tertiary)]">
                          RTT {item.rttMs} ms
                        </div>
                      </div>
                      <span
                        className={`apple-badge ${
                          item.open ? 'apple-badge-green' : 'apple-badge-neutral'
                        }`}
                      >
                        {item.open ? 'OPEN' : 'CLOSED'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'dns' && (
          <div className="max-w-5xl mx-auto space-y-4">
            <div className="apple-inset-group p-3 flex flex-wrap items-center gap-2">
              <Globe className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <input
                type="text"
                value={dnsHost}
                onChange={(e) => setDnsHost(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleRunDNS();
                }}
                placeholder="输入域名，例如 github.com"
                className="tg-input flex-1 min-w-[220px] !h-[30px] font-mono"
              />
              <button
                type="button"
                disabled={dnsLoading}
                onClick={() => void handleRunDNS()}
                className="tg-btn-primary"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{dnsLoading ? '解析中...' : 'DNS 解析'}</span>
              </button>
              {dnsResult && (
                <span className="apple-badge apple-badge-blue font-mono">
                  耗时 {dnsResult.durationMs} ms
                </span>
              )}
            </div>

            {dnsError && (
              <div className="apple-inset-group p-3 border border-apple-red/30 text-[12px] text-apple-red">
                DNS 解析失败：{dnsError}
              </div>
            )}

            {!dnsResult && !dnsError ? (
              <div className="apple-inset-group py-12 text-center text-[12px] text-[var(--text-tertiary)]">
                支持一键查询 A / AAAA / CNAME / MX / TXT / NS 记录
              </div>
            ) : (
              dnsResult && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {(
                    [
                      ['A 记录 (IPv4)', dnsResult.a ?? []],
                      ['AAAA 记录 (IPv6)', dnsResult.aaaa ?? []],
                      [
                        'CNAME 别名',
                        Array.isArray(dnsResult.cname)
                          ? dnsResult.cname
                          : dnsResult.cname
                            ? [dnsResult.cname]
                            : [],
                      ],
                      ['MX 邮件交换', dnsResult.mx ?? []],
                      ['NS 权威域名服务器', dnsResult.ns ?? []],
                      ['TXT 文本记录', dnsResult.txt ?? []],
                    ] as Array<[string, string[]]>
                  ).map(([title, rows]) => (
                    <div key={title} className="apple-inset-group overflow-hidden">
                      <div
                        className="px-3 py-2 flex items-center justify-between text-[11.5px] font-semibold text-[var(--text-secondary)]"
                        style={{ borderBottom: '1px solid var(--border-light)' }}
                      >
                        <span>{title}</span>
                        <span className="apple-badge apple-badge-neutral font-mono">
                          {rows?.length ?? 0}
                        </span>
                      </div>
                      <div className="p-2.5 space-y-1">
                        {!rows || rows.length === 0 ? (
                          <div className="text-[11.5px] text-[var(--text-tertiary)] px-1 py-1">
                            无记录
                          </div>
                        ) : (
                          rows.map((val, idx) => (
                            <div
                              key={`${val}-${idx}`}
                              className="flex items-center justify-between gap-2 px-2 py-1 rounded-[5px] hover:bg-[var(--bg-toolbar-hover)] group"
                            >
                              <span className="font-mono text-[11.5px] text-[var(--text-primary)] break-all">
                                {val}
                              </span>
                              <button
                                type="button"
                                onClick={() => void copyValue(val)}
                                className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] shrink-0"
                                title="复制"
                              >
                                {copiedText === val ? (
                                  <Check className="w-3 h-3 text-apple-green" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        )}

        {tab === 'interfaces' && (
          <div className="max-w-5xl mx-auto space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[12px] text-[var(--text-secondary)]">
                列出当前操作系统全部网络接口、MAC 地址与 IPv4/IPv6 地址
              </div>
              <button
                type="button"
                disabled={ifLoading}
                onClick={() => void loadInterfaces()}
                className="tg-btn"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${ifLoading ? 'animate-spin' : ''}`} />
                <span>刷新网卡</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {interfaces.map((iface) => (
                <div key={iface.name} className="apple-inset-group p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Network className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <span className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
                        {iface.name}
                      </span>
                    </div>
                    <span
                      className={`apple-badge ${
                        iface.isUp ? 'apple-badge-green' : 'apple-badge-neutral'
                      }`}
                    >
                      {iface.isUp ? '已启用' : '未启用'}
                    </span>
                  </div>

                  <div className="text-[11.5px] space-y-1.5">
                    {iface.mac && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-tertiary)]">MAC</span>
                        <button
                          type="button"
                          onClick={() => void copyValue(iface.mac)}
                          className="font-mono text-[var(--text-primary)] hover:text-[var(--accent)]"
                        >
                          {iface.mac}
                        </button>
                      </div>
                    )}

                    {iface.ipv4 && iface.ipv4.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[var(--text-tertiary)]">IPv4</div>
                        <div className="flex flex-wrap gap-1.5">
                          {iface.ipv4.map((ip) => (
                            <button
                              key={ip}
                              type="button"
                              onClick={() => void copyValue(ip)}
                              className="px-2 py-0.5 rounded-[5px] bg-[var(--bg-toolbar-hover)] font-mono text-[11px] text-[var(--text-primary)] hover:text-[var(--accent)] inline-flex items-center gap-1"
                            >
                              <span>{ip}</span>
                              <Copy className="w-2.5 h-2.5 opacity-60" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {iface.ipv6 && iface.ipv6.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[var(--text-tertiary)]">IPv6</div>
                        <div className="flex flex-wrap gap-1.5">
                          {iface.ipv6.map((ip) => (
                            <button
                              key={ip}
                              type="button"
                              onClick={() => void copyValue(ip)}
                              className="px-2 py-0.5 rounded-[5px] bg-[var(--bg-toolbar-hover)] font-mono text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent)] inline-flex items-center gap-1 break-all text-left"
                            >
                              <span>{ip}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
