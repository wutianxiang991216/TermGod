import { useMemo, useState } from 'react';
import { Search, ShieldCheck, Trash2 } from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';

export function KnownHostsView() {
  const knownHosts = useVaultStore((s) => s.knownHosts);
  const deleteKnownHost = useVaultStore((s) => s.deleteKnownHost);
  const addToast = useUIStore((s) => s.addToast);
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return knownHosts;
    return knownHosts.filter((k) =>
      `${k.hostPort} ${k.keyType} ${k.fingerprint}`.toLowerCase().includes(q)
    );
  }, [knownHosts, query]);

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--bg-surface)]">
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0"
        style={{ background: 'var(--bg-panel)', borderBottom: '1px solid var(--border)' }}
      >
        <div>
          <h1 className="text-[14px] font-semibold tracking-tight text-apple-text">已知主机指纹</h1>
          <p className="text-[11.5px] text-apple-secondary">
            已通过首次信任 (TOFU) 验证的 SSH 服务器公钥指纹列表
          </p>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-apple-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="筛选主机或指纹..."
            className="tg-input !w-[220px] !pl-8 !pr-3"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {filtered.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-[380px] mx-auto">
            <div className="w-11 h-11 rounded-[12px] bg-apple-accentSoft text-apple-accent flex items-center justify-center mb-3">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h3 className="text-[14px] font-semibold text-apple-text">暂无已信任主机</h3>
            <p className="text-[12px] text-apple-secondary mt-1">
              首次连接并确认信任新 SSH 服务器后，其公钥指纹将记录于此。
            </p>
          </div>
        ) : (
          <div className="apple-inset-group">
            {filtered.map((kh) => (
              <div
                key={kh.id}
                className="apple-inset-row px-4 py-3 flex items-center justify-between gap-4 hover:bg-[var(--bg-grid-hover)] transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold font-mono text-apple-text">
                      {kh.hostPort}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-apple-control text-apple-secondary">
                      {kh.keyType}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-apple-secondary truncate mt-0.5">
                    {kh.fingerprint}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    void deleteKnownHost(kh.id);
                    addToast({
                      title: '已撤销主机信任',
                      message: kh.hostPort,
                      variant: 'info',
                    });
                  }}
                  className="tg-btn text-apple-red shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>撤销信任</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
