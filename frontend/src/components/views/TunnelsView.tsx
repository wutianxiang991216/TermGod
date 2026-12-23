import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Network, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import type { PortForward, PortForwardType } from '@/types';

export function TunnelsView() {
  const portForwards = useVaultStore((s) => s.portForwards);
  const hosts = useVaultStore((s) => s.hosts);
  const savePortForward = useVaultStore((s) => s.savePortForward);
  const deletePortForward = useVaultStore((s) => s.deletePortForward);
  const startPortForward = useVaultStore((s) => s.startPortForward);
  const stopPortForward = useVaultStore((s) => s.stopPortForward);

  const inspector = useUIStore((s) => s.inspector);
  const openInspector = useUIStore((s) => s.openInspector);
  const closeInspector = useUIStore((s) => s.closeInspector);
  const addToast = useUIStore((s) => s.addToast);

  const [busyId, setBusyId] = useState<string | null>(null);

  const hostMap = useMemo(() => new Map(hosts.map((h) => [h.id, h])), [hosts]);

  const isEditing = inspector?.type === 'tunnel';
  const existing =
    isEditing && inspector.id ? portForwards.find((p) => p.id === inspector.id) : undefined;

  const [name, setName] = useState('');
  const [type, setType] = useState<PortForwardType>('local');
  const [hostId, setHostId] = useState('');
  const [bindAddress, setBindAddress] = useState('127.0.0.1');
  const [bindPort, setBindPort] = useState(8080);
  const [targetAddress, setTargetAddress] = useState('127.0.0.1');
  const [targetPort, setTargetPort] = useState(80);

  useEffect(() => {
    if (!isEditing) return;
    setName(existing?.name ?? '');
    setType(existing?.type ?? 'local');
    setHostId(existing?.hostId ?? hosts[0]?.id ?? '');
    setBindAddress(existing?.bindAddress ?? '127.0.0.1');
    setBindPort(existing?.bindPort ?? 8080);
    setTargetAddress(existing?.targetAddress ?? '127.0.0.1');
    setTargetPort(existing?.targetPort ?? 80);
  }, [isEditing, existing, hosts]);

  const handleToggle = async (pf: PortForward) => {
    setBusyId(pf.id);
    try {
      if (pf.active) {
        await stopPortForward(pf.id);
      } else {
        await startPortForward(pf.id);
      }
    } catch (err) {
      addToast({
        title: '隧道操作失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSave = async () => {
    if (!name.trim() || !hostId) {
      addToast({
        title: '请填写完整配置',
        message: '请输入隧道名称并选择关联的 SSH 主机。',
        variant: 'warning',
      });
      return;
    }
    await savePortForward({
      ...(existing ? { id: existing.id } : {}),
      name: name.trim(),
      type,
      hostId,
      bindAddress: bindAddress.trim() || '127.0.0.1',
      bindPort: Number(bindPort) || 8080,
      targetAddress: type === 'dynamic' ? undefined : targetAddress.trim() || '127.0.0.1',
      targetPort: type === 'dynamic' ? undefined : Number(targetPort) || 80,
    });
    closeInspector();
    addToast({ title: existing ? '隧道已更新' : '隧道已创建', variant: 'success' });
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--bg-surface)]">
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0"
        style={{ background: 'var(--bg-panel)', borderBottom: '1px solid var(--border)' }}
      >
        <div>
          <h1 className="text-[14px] font-semibold tracking-tight text-apple-text">
            端口转发隧道
          </h1>
          <p className="text-[11.5px] text-apple-secondary">
            通过 SSH 建立本地 (-L)、远程 (-R) 与动态 SOCKS5 (-D) 加密代理隧道
          </p>
        </div>

        <button
          type="button"
          onClick={() => openInspector({ type: 'tunnel', isNew: true })}
          className="tg-btn-primary"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>新建隧道</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {portForwards.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-[380px] mx-auto">
            <div className="w-11 h-11 rounded-[12px] bg-apple-accentSoft text-apple-accent flex items-center justify-center mb-3">
              <Network className="w-5 h-5" />
            </div>
            <h3 className="text-[14px] font-semibold text-apple-text">暂无端口转发规则</h3>
            <p className="text-[12px] text-apple-secondary mt-1">
              创建 SSH 加密隧道，安全访问内网数据库、管理控制台或开启 SOCKS5 动态代理。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {portForwards.map((pf) => {
              const host = hostMap.get(pf.hostId);
              const isBusy = busyId === pf.id;
              const isDynamic = pf.type === 'dynamic';

              return (
                <div
                  key={pf.id}
                  className="apple-card rounded-[10px] p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            pf.error
                              ? 'bg-apple-red'
                              : pf.active
                                ? 'bg-apple-green animate-pulse'
                                : 'bg-apple-tertiary/50'
                          }`}
                        />
                        <h3 className="text-[13px] font-semibold text-apple-text truncate">
                          {pf.name}
                        </h3>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-apple-control text-apple-secondary">
                          {pf.type === 'dynamic'
                            ? 'SOCKS5'
                            : pf.type === 'local'
                              ? '本地 -L'
                              : '远程 -R'}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-apple-secondary mt-0.5">
                        经由 {host ? `${host.label} (${host.address})` : '未知主机'}
                      </p>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(pf.active)}
                      disabled={isBusy}
                      onClick={() => void handleToggle(pf)}
                      className={`relative w-[40px] h-[22px] rounded-full transition-colors duration-200 shrink-0 ${
                        pf.active ? 'bg-apple-green' : 'bg-[var(--bg-control-strong)]'
                      } ${isBusy ? 'opacity-60' : ''}`}
                    >
                      <span
                        className={`absolute top-[2px] left-[2px] w-[18px] h-[18px] rounded-full bg-white shadow-apple-sm transition-transform duration-200 ${
                          pf.active ? 'translate-x-[18px]' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="px-3 py-2 rounded-[7px] bg-[var(--bg-panel)] border border-[var(--border-light)] flex items-center justify-between gap-2 text-[11.5px] font-mono overflow-x-auto">
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-light)] text-apple-text shrink-0">
                      {pf.bindAddress}:{pf.bindPort}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-apple-tertiary shrink-0" />
                    <span className="px-2 py-0.5 rounded bg-apple-accentSoft text-apple-accent shrink-0">
                      {host?.label ?? 'SSH 主机'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-apple-tertiary shrink-0" />
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-light)] text-apple-text shrink-0">
                      {isDynamic
                        ? '动态 SOCKS5 出口'
                        : `${pf.targetAddress ?? '127.0.0.1'}:${pf.targetPort ?? 80}`}
                    </span>
                  </div>

                  {pf.error && (
                    <div className="text-[11.5px] text-apple-red bg-apple-red/10 rounded-[7px] px-2.5 py-1.5">
                      {pf.error}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1.5 border-t border-[var(--border-light)] text-[11.5px] text-apple-secondary">
                    <span className="tabular-nums">
                      {pf.active ? `运行中 · ${pf.connections ?? 0} 个连接` : '未启用'}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openInspector({ type: 'tunnel', id: pf.id })}
                        className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-tertiary hover:text-apple-text hover:bg-apple-hover"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deletePortForward(pf.id)}
                        className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-tertiary hover:text-apple-red hover:bg-apple-red/10"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {isEditing && (
        <div
          className="fixed inset-0 z-[75] bg-[var(--bg-backdrop)] flex items-center justify-center p-4"
          onMouseDown={closeInspector}
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] tg-glass rounded-[12px] p-5 animate-apple-sheet space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-apple-text">
                {existing ? '编辑端口转发规则' : '新建端口转发规则'}
              </h2>
              <button
                type="button"
                onClick={closeInspector}
                className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-secondary hover:bg-apple-hover"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div>
              <label className="text-[12px] text-apple-secondary block mb-1">规则名称</label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：生产环境 Postgres 隧道"
                className="tg-input w-full !h-[30px]"
              />
            </div>

            <div>
              <label className="text-[12px] text-apple-secondary block mb-1">转发模式</label>
              <div className="tg-segmented w-full">
                {(['local', 'remote', 'dynamic'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setType(t)}
                    className={`tg-segmented-btn flex-1 ${type === t ? 'active' : ''}`}
                  >
                    {t === 'dynamic' ? 'SOCKS5 (-D)' : t === 'local' ? '本地转发 (-L)' : '远程转发 (-R)'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[12px] text-apple-secondary block mb-1">SSH 跳板主机</label>
              <select
                value={hostId}
                onChange={(e) => setHostId(e.target.value)}
                className="tg-select w-full !h-[30px]"
              >
                <option value="">请选择主机...</option>
                {hosts.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label} ({h.username}@{h.address})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label className="text-[12px] text-apple-secondary block mb-1">监听地址</label>
                <input
                  type="text"
                  value={bindAddress}
                  onChange={(e) => setBindAddress(e.target.value)}
                  className="tg-input w-full !h-[30px] font-mono"
                />
              </div>
              <div>
                <label className="text-[12px] text-apple-secondary block mb-1">监听端口</label>
                <input
                  type="number"
                  value={bindPort}
                  onChange={(e) => setBindPort(Number(e.target.value))}
                  className="tg-input w-full !h-[30px] font-mono"
                />
              </div>
            </div>

            {type !== 'dynamic' && (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="text-[12px] text-apple-secondary block mb-1">目标地址</label>
                  <input
                    type="text"
                    value={targetAddress}
                    onChange={(e) => setTargetAddress(e.target.value)}
                    className="tg-input w-full !h-[30px] font-mono"
                  />
                </div>
                <div>
                  <label className="text-[12px] text-apple-secondary block mb-1">目标端口</label>
                  <input
                    type="number"
                    value={targetPort}
                    onChange={(e) => setTargetPort(Number(e.target.value))}
                    className="tg-input w-full !h-[30px] font-mono"
                  />
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={closeInspector} className="tg-btn">
                取消
              </button>
              <button type="button" onClick={() => void handleSave()} className="tg-btn-primary">
                保存规则
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
