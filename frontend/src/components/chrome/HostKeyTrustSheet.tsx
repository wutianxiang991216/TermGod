import { useState } from 'react';
import { ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { backend } from '@/lib/backend';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';

export function HostKeyTrustSheet() {
  const challenge = useUIStore((s) => s.hostKeyChallenge);
  const setHostKeyChallenge = useUIStore((s) => s.setHostKeyChallenge);
  const addToast = useUIStore((s) => s.addToast);
  const refreshKnownHosts = useVaultStore((s) => s.refreshKnownHosts);
  const [submitting, setSubmitting] = useState(false);

  if (!challenge) return null;

  const isMismatch = challenge.status === 'mismatch';

  const handleDecision = async (accept: boolean, remember: boolean) => {
    setSubmitting(true);
    try {
      await backend.respondHostKeyChallenge(challenge.challengeId, accept, remember);
      if (accept && remember) {
        await refreshKnownHosts().catch(() => {});
        addToast({
          title: '已信任主机指纹',
          message: `${challenge.hostPort} 已添加到已知主机`,
          variant: 'success',
        });
      }
      setHostKeyChallenge(null);
    } catch (err) {
      addToast({
        title: '验证失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-[var(--bg-backdrop)] backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-[460px] tg-glass rounded-[12px] p-5 animate-apple-sheet">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0 ${
              isMismatch ? 'bg-apple-red/15 text-apple-red' : 'bg-apple-accentSoft text-apple-accent'
            }`}
          >
            {isMismatch ? (
              <ShieldAlert className="w-5 h-5" />
            ) : (
              <ShieldQuestion className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-[14.5px] font-semibold text-apple-text">
              {isMismatch ? '警告：SSH 主机密钥已变更！' : '验证未知 SSH 主机指纹'}
            </h2>
            <p className="text-[12px] text-apple-secondary mt-1 leading-relaxed">
              {isMismatch
                ? `主机 ${challenge.hostPort} 返回的密钥指纹与先前保存的记录不一致。这可能是服务器重装，也可能是中间人攻击风险。`
                : `首次连接 ${challenge.hostPort}，请核对下方 ${challenge.keyType} 指纹后再决定是否信任。`}
            </p>
          </div>
        </div>

        <div className="mt-4 apple-inset-group p-3 space-y-2 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-apple-secondary">目标主机</span>
            <span className="font-mono text-apple-text">{challenge.hostPort}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-apple-secondary">密钥算法</span>
            <span className="font-mono text-apple-text">{challenge.keyType}</span>
          </div>
          <div>
            <div className="text-apple-secondary mb-1">
              {isMismatch ? '当前收到的新指纹' : '主机指纹'}
            </div>
            <div className="font-mono text-[11.5px] break-all px-2.5 py-1.5 rounded-[6px] bg-apple-control text-apple-text">
              {challenge.fingerprint}
            </div>
          </div>
          {isMismatch && challenge.previousFingerprint && (
            <div>
              <div className="text-apple-red mb-1">先前已信任的指纹</div>
              <div className="font-mono text-[11.5px] break-all px-2.5 py-1.5 rounded-[6px] bg-apple-red/10 text-apple-red">
                {challenge.previousFingerprint}
              </div>
            </div>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleDecision(false, false)}
            className="apple-btn-secondary h-[30px] px-3.5 text-[12px]"
          >
            取消连接
          </button>
          {!isMismatch && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleDecision(true, false)}
              className="apple-btn-secondary h-[30px] px-3.5 text-[12px]"
            >
              仅本次信任
            </button>
          )}
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleDecision(true, true)}
            className={`h-[30px] px-3.5 rounded-[6px] text-[12px] font-medium inline-flex items-center gap-1.5 text-white transition-opacity ${
              isMismatch ? 'bg-apple-red hover:opacity-90' : 'apple-btn-primary'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{isMismatch ? '覆盖并信任新密钥' : '信任并连接'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
