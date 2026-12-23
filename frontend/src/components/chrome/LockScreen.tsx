import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Unlock } from 'lucide-react';
import { useVaultStore } from '@/store/vaultStore';

export function LockScreen() {
  const vaultState = useVaultStore((s) => s.vaultState);
  const unlock = useVaultStore((s) => s.unlock);
  const loading = useVaultStore((s) => s.loading);

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await unlock(password);
      setPassword('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '无法解锁保险库');
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center bg-[var(--bg-panel)] p-6 select-none">
      <div className="w-full max-w-[380px] apple-card rounded-[14px] p-7 text-center animate-apple-sheet">
        <div className="mx-auto w-14 h-14 relative mb-4">
          <img
            src="./favicon.png"
            alt="TermGod"
            className="w-14 h-14 rounded-[14px] object-contain shadow-apple-md"
          />
          <div className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-apple-elevated border border-[var(--border)] shadow-apple-sm flex items-center justify-center">
            <Lock className="w-3 h-3 text-apple-text" />
          </div>
        </div>

        <h1 className="text-[16px] font-semibold tracking-tight text-apple-text">
          TermGod 保险库已锁定
        </h1>
        <p className="text-[12px] text-apple-secondary mt-1">
          {vaultState.hasMasterPassword
            ? '请输入主密码以解密主机列表、SSH 密钥与转发隧道配置。'
            : '点击下方解锁按钮打开本地加密保险库。'}
        </p>

        {vaultState.vaultPath && (
          <div className="mt-3 px-2.5 py-1 rounded-[6px] bg-apple-control text-[11px] font-mono text-apple-tertiary truncate">
            {vaultState.vaultPath}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3 text-left">
          {vaultState.hasMasterPassword && (
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入主密码"
                autoFocus
                className="apple-input w-full !h-[34px] !pl-3 !pr-9 text-[12.5px]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-apple-tertiary hover:text-apple-text"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="text-[12px] text-apple-red bg-apple-red/10 border border-apple-red/20 rounded-[7px] px-3 py-1.5">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="apple-btn-primary w-full !h-[34px] text-[12.5px] flex items-center justify-center gap-2"
          >
            <Unlock className="w-3.5 h-3.5" />
            <span>{loading ? '正在解锁...' : '解锁保险库'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
