import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import type { KeyType } from '@/types';

export function KeychainView() {
  const keys = useVaultStore((s) => s.keys);
  const generateKey = useVaultStore((s) => s.generateKey);
  const saveKey = useVaultStore((s) => s.saveKey);
  const importLocalSSHKeys = useVaultStore((s) => s.importLocalSSHKeys);
  const deleteKey = useVaultStore((s) => s.deleteKey);

  const addToast = useUIStore((s) => s.addToast);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importingLocal, setImportingLocal] = useState(false);

  const [genName, setGenName] = useState('');
  const [genType, setGenType] = useState<'ed25519' | 'rsa'>('ed25519');
  const [genPass, setGenPass] = useState('');
  const [generating, setGenerating] = useState(false);

  const [impName, setImpName] = useState('');
  const [impType, setImpType] = useState<KeyType>('ed25519');
  const [impPrivate, setImpPrivate] = useState('');
  const [impPublic, setImpPublic] = useState('');
  const [impPass, setImpPass] = useState('');

  const handleCopy = async (id: string, pub: string) => {
    try {
      await navigator.clipboard.writeText(pub);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      addToast({ title: '复制失败', message: '无法访问系统剪贴板。', variant: 'error' });
    }
  };

  const handleGenerate = async () => {
    if (!genName.trim()) {
      addToast({ title: '请填写密钥名称', variant: 'warning' });
      return;
    }
    setGenerating(true);
    try {
      const created = await generateKey(genName.trim(), genType, genPass);
      setGenerateOpen(false);
      setGenName('');
      setGenPass('');
      addToast({
        title: 'SSH 密钥已生成',
        message: `${created.name} (${created.keyType.toUpperCase()})`,
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: '生成失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleManualImport = async () => {
    if (!impName.trim() || !impPrivate.trim()) {
      addToast({
        title: '信息不完整',
        message: '请同时填写密钥名称和私钥内容。',
        variant: 'warning',
      });
      return;
    }
    try {
      await saveKey({
        name: impName.trim(),
        keyType: impType,
        privateKey: impPrivate.trim(),
        publicKey: impPublic.trim(),
        passphrase: impPass || undefined,
      });
      setImportOpen(false);
      setImpName('');
      setImpPrivate('');
      setImpPublic('');
      setImpPass('');
      addToast({ title: '密钥已添加到密钥库', variant: 'success' });
    } catch (err) {
      addToast({
        title: '保存失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleImportLocal = async () => {
    setImportingLocal(true);
    try {
      const imported = await importLocalSSHKeys();
      addToast({
        title: '本地密钥扫描完成',
        message:
          imported.length > 0
            ? `已从 ~/.ssh/ 导入 ${imported.length} 个密钥`
            : '~/.ssh/ 中未发现新的密钥文件',
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: '导入失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setImportingLocal(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--bg-surface)]">
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0"
        style={{ background: 'var(--bg-panel)', borderBottom: '1px solid var(--border)' }}
      >
        <div>
          <h1 className="text-[14px] font-semibold tracking-tight text-apple-text">SSH 密钥库</h1>
          <p className="text-[11.5px] text-apple-secondary">
            加密存储 {keys.length} 个 SSH 身份密钥对
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={importingLocal}
            onClick={() => void handleImportLocal()}
            className="tg-btn"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{importingLocal ? '正在扫描...' : '导入 ~/.ssh/'}</span>
          </button>
          <button type="button" onClick={() => setImportOpen(true)} className="tg-btn">
            <Plus className="w-3.5 h-3.5" />
            <span>粘贴导入</span>
          </button>
          <button type="button" onClick={() => setGenerateOpen(true)} className="tg-btn-primary">
            <Sparkles className="w-3.5 h-3.5" />
            <span>生成密钥</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {keys.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-[380px] mx-auto">
            <div className="w-11 h-11 rounded-[12px] bg-apple-accentSoft text-apple-accent flex items-center justify-center mb-3">
              <KeyRound className="w-5 h-5" />
            </div>
            <h3 className="text-[14px] font-semibold text-apple-text">暂无 SSH 密钥</h3>
            <p className="text-[12px] text-apple-secondary mt-1">
              可立即生成安全的 Ed25519 / RSA-4096 密钥对，或扫描导入本机 ~/.ssh 目录。
            </p>
          </div>
        ) : (
          <div className="apple-inset-group">
            {keys.map((k) => (
              <div
                key={k.id}
                className="apple-inset-row px-4 py-3 flex items-center justify-between gap-4 hover:bg-[var(--bg-grid-hover)] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-[8px] bg-apple-accentSoft text-apple-accent flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-apple-text truncate">
                        {k.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono uppercase bg-apple-control text-apple-secondary">
                        {k.keyType}
                      </span>
                      {k.passphrase && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-apple-green/15 text-apple-green">
                          口令保护
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-apple-secondary truncate mt-0.5">
                      {k.fingerprint}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {k.publicKey && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(k.id, k.publicKey)}
                      className="tg-btn"
                    >
                      {copiedId === k.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-apple-green" />
                          <span>已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>复制公钥</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteKey(k.id)}
                    title="删除密钥"
                    className="h-[26px] w-[26px] rounded-[6px] flex items-center justify-center text-apple-tertiary hover:text-apple-red hover:bg-apple-red/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 生成密钥弹窗 */}
      {generateOpen && (
        <div
          className="fixed inset-0 z-[75] bg-[var(--bg-backdrop)] flex items-center justify-center p-4"
          onMouseDown={() => setGenerateOpen(false)}
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] tg-glass rounded-[12px] p-5 animate-apple-sheet space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-apple-text">生成 SSH 密钥对</h2>
              <button
                type="button"
                onClick={() => setGenerateOpen(false)}
                className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-secondary hover:bg-apple-hover"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-[12px] text-apple-secondary block mb-1">密钥名称</label>
                <input
                  type="text"
                  autoFocus
                  value={genName}
                  onChange={(e) => setGenName(e.target.value)}
                  placeholder="例如：生产跳板机密钥"
                  className="tg-input w-full !h-[30px]"
                />
              </div>

              <div>
                <label className="text-[12px] text-apple-secondary block mb-1">加密算法</label>
                <div className="tg-segmented w-full">
                  <button
                    type="button"
                    onClick={() => setGenType('ed25519')}
                    className={`tg-segmented-btn flex-1 ${genType === 'ed25519' ? 'active' : ''}`}
                  >
                    Ed25519 (推荐)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGenType('rsa')}
                    className={`tg-segmented-btn flex-1 ${genType === 'rsa' ? 'active' : ''}`}
                  >
                    RSA-4096
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[12px] text-apple-secondary block mb-1">
                  私钥保护口令（可选）
                </label>
                <input
                  type="password"
                  value={genPass}
                  onChange={(e) => setGenPass(e.target.value)}
                  placeholder="留空则生成无口令密钥"
                  className="tg-input w-full !h-[30px]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={() => setGenerateOpen(false)} className="tg-btn">
                取消
              </button>
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerate()}
                className="tg-btn-primary"
              >
                {generating ? '生成中...' : '生成密钥'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 手动粘贴导入弹窗 */}
      {importOpen && (
        <div
          className="fixed inset-0 z-[75] bg-[var(--bg-backdrop)] flex items-center justify-center p-4"
          onMouseDown={() => setImportOpen(false)}
        >
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] tg-glass rounded-[12px] p-5 animate-apple-sheet space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-apple-text">粘贴导入 SSH 密钥</h2>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-secondary hover:bg-apple-hover"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] text-apple-secondary block mb-1">名称</label>
                <input
                  type="text"
                  value={impName}
                  onChange={(e) => setImpName(e.target.value)}
                  placeholder="我的私钥"
                  className="tg-input w-full !h-[30px]"
                />
              </div>
              <div>
                <label className="text-[12px] text-apple-secondary block mb-1">类型</label>
                <select
                  value={impType}
                  onChange={(e) => setImpType(e.target.value as KeyType)}
                  className="tg-select w-full !h-[30px]"
                >
                  <option value="ed25519">Ed25519</option>
                  <option value="rsa">RSA</option>
                  <option value="ecdsa">ECDSA</option>
                  <option value="other">其他</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-[12px] text-apple-secondary block mb-1">
                私钥内容 (PEM / OpenSSH)
              </label>
              <textarea
                rows={4}
                value={impPrivate}
                onChange={(e) => setImpPrivate(e.target.value)}
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                className="apple-input w-full !h-auto p-2.5 text-[11.5px] font-mono"
              />
            </div>

            <div>
              <label className="text-[12px] text-apple-secondary block mb-1">公钥（可选）</label>
              <input
                type="text"
                value={impPublic}
                onChange={(e) => setImpPublic(e.target.value)}
                placeholder="ssh-ed25519 AAAA..."
                className="tg-input w-full !h-[30px] text-[11.5px] font-mono"
              />
            </div>

            <div>
              <label className="text-[12px] text-apple-secondary block mb-1">口令（可选）</label>
              <input
                type="password"
                value={impPass}
                onChange={(e) => setImpPass(e.target.value)}
                className="tg-input w-full !h-[30px]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={() => setImportOpen(false)} className="tg-btn">
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleManualImport()}
                className="tg-btn-primary"
              >
                保存到密钥库
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
