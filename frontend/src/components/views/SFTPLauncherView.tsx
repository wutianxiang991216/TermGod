import { FolderSync, Server } from 'lucide-react';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';

export function SFTPLauncherView() {
  const hosts = useVaultStore((s) => s.hosts);
  const openSFTPTab = useWorkspaceStore((s) => s.openSFTPTab);

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
      <div className="px-6 py-4 border-b border-apple-separator shrink-0">
        <h1 className="text-[19px] font-semibold tracking-tight text-apple-text">
          SFTP File Browser
        </h1>
        <p className="text-[12px] text-apple-secondary">
          Select any SSH host to launch a dual-pane Local & Remote SFTP transfer workspace
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {hosts.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-[360px] mx-auto">
            <div className="w-12 h-12 rounded-[14px] bg-apple-accentSoft text-apple-accent flex items-center justify-center mb-3">
              <FolderSync className="w-6 h-6" />
            </div>
            <h3 className="text-[15px] font-semibold text-apple-text">No SSH Hosts Configured</h3>
            <p className="text-[12.5px] text-apple-secondary mt-1">
              Add a host under Vault → Hosts first, then browse and transfer files over SFTP.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(285px,1fr))] gap-3.5">
            {hosts.map((host) => (
              <button
                key={host.id}
                type="button"
                onClick={() => openSFTPTab(host.id)}
                className="apple-card rounded-[12px] p-4 text-left flex items-center justify-between gap-3 group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-[9px] flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: `${host.color || '#30B0C7'}20`,
                      color: host.color || '#30B0C7',
                    }}
                  >
                    <Server className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14px] font-semibold text-apple-text truncate">
                      {host.label}
                    </div>
                    <div className="text-[12px] font-mono text-apple-secondary truncate">
                      {host.username}@{host.address}
                    </div>
                  </div>
                </div>
                <span className="apple-btn-secondary px-2.5 h-[28px] text-[12px] inline-flex items-center gap-1 shrink-0 group-hover:bg-[var(--accent)] group-hover:text-white group-hover:border-transparent transition-colors">
                  <FolderSync className="w-3.5 h-3.5" />
                  <span>Browse</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
