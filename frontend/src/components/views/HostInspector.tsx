import { useEffect, useState } from 'react';
import { Eye, EyeOff, FolderSync, Pencil, Server, Terminal, Trash2, X } from 'lucide-react';
import { TERMINAL_THEMES } from '@/lib/terminalThemes';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { AuthType, Host, HostProtocol } from '@/types';

const HOST_COLORS = [
  '#007aff',
  '#28cd41',
  '#ff9500',
  '#ff3b30',
  '#af52de',
  '#0097a7',
  '#6e6e73',
];

const OS_HINTS = ['linux', 'ubuntu', 'debian', 'alpine', 'centos', 'macos', 'windows'];

export function HostInspector() {
  const inspector = useUIStore((s) => s.inspector);
  const showInfoPane = useUIStore((s) => s.showInfoPane);
  const selectedHostId = useUIStore((s) => s.selectedHostId);
  const openInspector = useUIStore((s) => s.openInspector);
  const closeInspector = useUIStore((s) => s.closeInspector);
  const setShowInfoPane = useUIStore((s) => s.setShowInfoPane);
  const setActiveSection = useUIStore((s) => s.setActiveSection);
  const addToast = useUIStore((s) => s.addToast);

  const hosts = useVaultStore((s) => s.hosts);
  const groups = useVaultStore((s) => s.groups);
  const keys = useVaultStore((s) => s.keys);
  const saveHost = useVaultStore((s) => s.saveHost);
  const deleteHost = useVaultStore((s) => s.deleteHost);

  const openSSHTab = useWorkspaceStore((s) => s.openSSHTab);
  const openSFTPTab = useWorkspaceStore((s) => s.openSFTPTab);

  const isHostEditMode = inspector?.type === 'host';
  const existingHost =
    isHostEditMode && inspector.id ? hosts.find((h) => h.id === inspector.id) : undefined;
  const inspectedSummaryHost =
    !isHostEditMode && showInfoPane && selectedHostId
      ? hosts.find((h) => h.id === selectedHostId)
      : undefined;

  const isVisible = isHostEditMode || showInfoPane;

  const [label, setLabel] = useState('');
  const [protocol, setProtocol] = useState<HostProtocol>('ssh');
  const [address, setAddress] = useState('');
  const [port, setPort] = useState(22);
  const [username, setUsername] = useState('root');
  const [authType, setAuthType] = useState<AuthType>('key');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [keyId, setKeyId] = useState('');
  const [jumpHostId, setJumpHostId] = useState('');
  const [groupId, setGroupId] = useState('');
  const [tagsRaw, setTagsRaw] = useState('');
  const [color, setColor] = useState('#007aff');
  const [osHint, setOsHint] = useState('linux');
  const [themeOverride, setThemeOverride] = useState('');
  const [startupCommand, setStartupCommand] = useState('');
  const [keepAliveSec, setKeepAliveSec] = useState(30);
  const [autoReconnect, setAutoReconnect] = useState(false);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const inspectorKey = isHostEditMode ? `${inspector.id ?? 'new'}:${Boolean(inspector.isNew)}` : '';

  useEffect(() => {
    if (!isHostEditMode) return;
    if (existingHost) {
      setLabel(existingHost.label);
      setProtocol(existingHost.protocol ?? 'ssh');
      setAddress(existingHost.address);
      setPort(existingHost.port || (existingHost.protocol === 'telnet' ? 23 : 22));
      setUsername(existingHost.username);
      setAuthType(existingHost.authType);
      setPassword(existingHost.password ?? '');
      setKeyId(existingHost.keyId ?? '');
      setJumpHostId(existingHost.jumpHostId ?? '');
      setGroupId(existingHost.groupId ?? '');
      setTagsRaw(existingHost.tags.join(', '));
      setColor(existingHost.color ?? '#007aff');
      setOsHint(existingHost.osHint ?? 'linux');
      setThemeOverride(existingHost.themeOverride ?? '');
      setStartupCommand(existingHost.startupCommand ?? '');
      setKeepAliveSec(existingHost.keepAliveSec ?? 30);
      setAutoReconnect(Boolean(existingHost.autoReconnect));
      setNotes(existingHost.notes ?? '');
    } else {
      setLabel('');
      setProtocol('ssh');
      setAddress('');
      setPort(22);
      setUsername('root');
      const currentKeys = useVaultStore.getState().keys;
      setAuthType(currentKeys.length > 0 ? 'key' : 'password');
      setPassword('');
      setKeyId(currentKeys[0]?.id ?? '');
      setJumpHostId('');
      setGroupId('');
      setTagsRaw('');
      setColor('#007aff');
      setOsHint('linux');
      setThemeOverride('');
      setStartupCommand('');
      setKeepAliveSec(30);
      setAutoReconnect(false);
      setNotes('');
    }
    setShowPass(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inspectorKey]);

  if (!isVisible) return null;

  const buildPayload = (): Partial<Host> => ({
    ...(existingHost ? { id: existingHost.id } : {}),
    label: label.trim() || address.trim() || '未命名主机',
    protocol,
    address: address.trim(),
    port: Number(port) || (protocol === 'telnet' ? 23 : 22),
    username: username.trim() || 'root',
    authType,
    password: authType === 'password' ? password : undefined,
    keyId: authType === 'key' && keyId ? keyId : undefined,
    jumpHostId: protocol === 'ssh' && jumpHostId ? jumpHostId : undefined,
    groupId: groupId || undefined,
    tags: tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
    color,
    osHint,
    themeOverride: themeOverride || undefined,
    startupCommand: startupCommand.trim() || undefined,
    keepAliveSec: Number(keepAliveSec) || 30,
    autoReconnect,
    notes: notes.trim() || undefined,
  });

  const handleSave = async (andConnect: boolean) => {
    if (!address.trim()) {
      addToast({
        title: '请填写主机地址',
        message: '请输入 IP 地址或域名。',
        variant: 'warning',
      });
      return;
    }
    setSaving(true);
    try {
      const saved = await saveHost(buildPayload());
      closeInspector();
      if (andConnect) {
        void openSSHTab(saved.id);
      } else {
        addToast({
          title: existingHost ? '主机已更新' : '主机已创建',
          message: saved.label,
          variant: 'success',
        });
      }
    } catch (err) {
      addToast({
        title: '保存失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!existingHost) return;
    await deleteHost(existingHost.id);
    closeInspector();
    addToast({ title: '主机已删除', message: existingHost.label, variant: 'info' });
  };

  const availableJumpHosts = hosts.filter((h) => h.id !== existingHost?.id);

  // Read-only InfoPane summary mode when opened via toolbar "信息" button
  if (!isHostEditMode) {
    const grp = inspectedSummaryHost?.groupId
      ? groups.find((g) => g.id === inspectedSummaryHost.groupId)
      : undefined;
    const keyObj = inspectedSummaryHost?.keyId
      ? keys.find((k) => k.id === inspectedSummaryHost.keyId)
      : undefined;
    const jumpObj = inspectedSummaryHost?.jumpHostId
      ? hosts.find((h) => h.id === inspectedSummaryHost.jumpHostId)
      : undefined;

    return (
      <aside
        data-testid="info-pane"
        style={{
          background: 'var(--bg-sidebar)',
          borderLeft: '1px solid var(--border)',
        }}
        className="w-[320px] shrink-0 h-full flex flex-col animate-apple-drawer z-20"
      >
        <div
          className="h-[38px] px-3 flex items-center justify-between shrink-0"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <span className="text-[12px] font-semibold text-[var(--text-primary)]">主机属性检查器</span>
          <button
            type="button"
            onClick={() => setShowInfoPane(false)}
            className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-toolbar-hover)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {!inspectedSummaryHost ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6">
            <Server className="w-8 h-8 text-[var(--text-tertiary)] mb-2" />
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">未选择主机</div>
            <p className="text-[11.5px] text-[var(--text-secondary)] mt-1">
              单击左侧主机树或表格中的任意主机，即可在此查看详细信息。
            </p>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div
                className="w-9 h-9 rounded-[9px] flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: `${inspectedSummaryHost.color || '#007aff'}18`,
                  color: inspectedSummaryHost.color || '#007aff',
                }}
              >
                <Server className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                  {inspectedSummaryHost.label}
                </div>
                <div className="text-[11.5px] font-mono text-[var(--text-secondary)] truncate">
                  {inspectedSummaryHost.username}@{inspectedSummaryHost.address}:
                  {inspectedSummaryHost.port}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void openSSHTab(inspectedSummaryHost.id)}
                className="tg-btn-primary flex-1"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>
                  {inspectedSummaryHost.protocol === 'telnet' ? '连接 Telnet' : '连接 SSH'}
                </span>
              </button>
              {inspectedSummaryHost.protocol !== 'telnet' && (
                <button
                  type="button"
                  onClick={() => openSFTPTab(inspectedSummaryHost.id)}
                  className="tg-btn"
                >
                  <FolderSync className="w-3.5 h-3.5" />
                  <span>SFTP</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => openInspector({ type: 'host', id: inspectedSummaryHost.id })}
                className="tg-btn"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>编辑</span>
              </button>
            </div>

            <div className="apple-inset-group text-[12px]">
              <div className="apple-inset-row px-3 py-2 flex justify-between gap-2">
                <span className="text-[var(--text-secondary)]">连接协议</span>
                <span className="font-mono font-medium text-[var(--text-primary)] uppercase">
                  {inspectedSummaryHost.protocol === 'telnet' ? 'Telnet' : 'SSH'}
                </span>
              </div>
              <div className="apple-inset-row px-3 py-2 flex justify-between gap-2">
                <span className="text-[var(--text-secondary)]">认证方式</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {inspectedSummaryHost.protocol === 'telnet'
                    ? '终端交互认证'
                    : inspectedSummaryHost.authType === 'key'
                      ? `密钥 (${keyObj?.name ?? '未指定'})`
                      : inspectedSummaryHost.authType === 'agent'
                        ? 'SSH Agent'
                        : '密码认证'}
                </span>
              </div>
              <div className="apple-inset-row px-3 py-2 flex justify-between gap-2">
                <span className="text-[var(--text-secondary)]">断线重连</span>
                <span className="text-[var(--text-primary)]">
                  {inspectedSummaryHost.autoReconnect ? '自动重连' : '手动重连'}
                </span>
              </div>
              <div className="apple-inset-row px-3 py-2 flex justify-between gap-2">
                <span className="text-[var(--text-secondary)]">所属分组</span>
                <span className="text-[var(--text-primary)]">{grp?.name ?? '未分组'}</span>
              </div>
              <div className="apple-inset-row px-3 py-2 flex justify-between gap-2">
                <span className="text-[var(--text-secondary)]">跳板机</span>
                <span className="text-[var(--text-primary)]">{jumpObj?.label ?? '直连'}</span>
              </div>
              <div className="apple-inset-row px-3 py-2 flex justify-between gap-2">
                <span className="text-[var(--text-secondary)]">心跳保活</span>
                <span className="font-mono text-[var(--text-primary)]">
                  {inspectedSummaryHost.keepAliveSec ?? 30}s
                </span>
              </div>
              {inspectedSummaryHost.startupCommand && (
                <div className="apple-inset-row px-3 py-2 space-y-1">
                  <div className="text-[var(--text-secondary)]">登录后自动命令</div>
                  <div className="font-mono text-[11px] text-[var(--text-primary)] break-all">
                    {inspectedSummaryHost.startupCommand}
                  </div>
                </div>
              )}
              {inspectedSummaryHost.notes && (
                <div className="apple-inset-row px-3 py-2 space-y-1">
                  <div className="text-[var(--text-secondary)]">备注说明</div>
                  <div className="text-[11.5px] text-[var(--text-primary)] whitespace-pre-wrap">
                    {inspectedSummaryHost.notes}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </aside>
    );
  }

  return (
    <aside
      data-testid="host-inspector"
      style={{
        background: 'var(--bg-sidebar)',
        borderLeft: '1px solid var(--border)',
      }}
      className="w-[368px] shrink-0 h-full flex flex-col animate-apple-drawer z-20"
    >
      <div
        className="h-[38px] px-3.5 flex items-center justify-between shrink-0"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <h2 className="text-[12.5px] font-semibold text-apple-text">
          {existingHost
            ? `编辑主机 · ${existingHost.label}`
            : protocol === 'telnet'
              ? '新建 Telnet 主机'
              : '新建 SSH 主机'}
        </h2>
        <button
          type="button"
          onClick={closeInspector}
          className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-secondary hover:text-apple-text hover:bg-apple-hover"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* 基本信息 */}
        <section className="space-y-1.5">
          <h3 className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-apple-tertiary">
            基本信息
          </h3>
          <div className="apple-inset-group">
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">连接协议</label>
              <div className="tg-segmented flex-1">
                <button
                  type="button"
                  onClick={() => {
                    setProtocol('ssh');
                    if (port === 23) setPort(22);
                  }}
                  className={`tg-segmented-btn flex-1 ${protocol === 'ssh' ? 'active' : ''}`}
                >
                  SSH
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProtocol('telnet');
                    if (port === 22) setPort(23);
                  }}
                  className={`tg-segmented-btn flex-1 ${protocol === 'telnet' ? 'active' : ''}`}
                >
                  Telnet
                </button>
              </div>
            </div>
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">名称</label>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="prod-api-01"
                className="flex-1 bg-transparent text-[12.5px] text-apple-text outline-none"
              />
            </div>
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">地址</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="10.0.1.24 或域名"
                className="flex-1 bg-transparent text-[12.5px] font-mono text-apple-text outline-none"
              />
            </div>
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">端口</label>
              <input
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className="w-24 bg-transparent text-[12.5px] font-mono text-apple-text outline-none"
              />
            </div>
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">用户名</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="root"
                className="flex-1 bg-transparent text-[12.5px] font-mono text-apple-text outline-none"
              />
            </div>
          </div>
        </section>

        {/* 身份验证 */}
        {protocol === 'ssh' ? (
          <section className="space-y-1.5">
            <h3 className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-apple-tertiary">
              身份验证与跳板机
            </h3>
            <div className="apple-inset-group p-3 space-y-3">
            <div className="tg-segmented w-full">
              {(
                [
                  { id: 'key', label: 'SSH 密钥' },
                  { id: 'password', label: '密码' },
                  { id: 'agent', label: 'SSH Agent' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setAuthType(mode.id)}
                  className={`tg-segmented-btn flex-1 ${authType === mode.id ? 'active' : ''}`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {authType === 'key' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11.5px] text-apple-secondary">选择密钥</label>
                  <button
                    type="button"
                    onClick={() => setActiveSection('keychain')}
                    className="text-[11px] text-apple-accent hover:underline"
                  >
                    管理密钥库
                  </button>
                </div>
                <select
                  value={keyId}
                  onChange={(e) => setKeyId(e.target.value)}
                  className="tg-select w-full"
                >
                  <option value="">请选择 SSH 密钥...</option>
                  {keys.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name} ({k.keyType})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {authType === 'password' && (
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="输入 SSH 登录密码（加密保存）"
                  className="tg-input w-full !pr-8"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-apple-tertiary hover:text-apple-text"
                >
                  {showPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}

            {authType === 'agent' && (
              <p className="text-[11.5px] text-apple-secondary leading-relaxed">
                将使用系统 SSH Agent（如 OpenSSH Agent / Pageant /{' '}
                <code className="font-mono">SSH_AUTH_SOCK</code>）自动完成身份认证。
              </p>
            )}

            <div className="pt-2 border-t border-[var(--border-light)] space-y-1.5">
              <label className="text-[11.5px] text-apple-secondary block">
                跳板机 (ProxyJump)
              </label>
              <select
                value={jumpHostId}
                onChange={(e) => setJumpHostId(e.target.value)}
                className="tg-select w-full"
              >
                <option value="">直连目标主机（不使用跳板机）</option>
                {availableJumpHosts.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label} ({h.username}@{h.address})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>
        ) : (
          <section className="space-y-1.5">
            <h3 className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-apple-tertiary">
              Telnet 连接说明
            </h3>
            <div className="apple-inset-group p-3 text-[11.5px] text-apple-secondary leading-relaxed">
              Telnet 为明文 TCP 交互终端协议（默认端口 23），建立会话后将直接在终端内进行账号与密码交互认证，无需配置 SSH 密钥或跳板机。
            </div>
          </section>
        )}

        {/* 分组与标签 */}
        <section className="space-y-1.5">
          <h3 className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-apple-tertiary">
            分组、标签与标识色
          </h3>
          <div className="apple-inset-group">
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">分组</label>
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="flex-1 bg-transparent text-[12.5px] text-apple-text outline-none"
              >
                <option value="">未分组</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">标签</label>
              <input
                type="text"
                value={tagsRaw}
                onChange={(e) => setTagsRaw(e.target.value)}
                placeholder="prod, aws, k8s"
                className="flex-1 bg-transparent text-[12.5px] text-apple-text outline-none"
              />
            </div>
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">系统</label>
              <select
                value={osHint}
                onChange={(e) => setOsHint(e.target.value)}
                className="flex-1 bg-transparent text-[12.5px] text-apple-text outline-none capitalize"
              >
                {OS_HINTS.map((os) => (
                  <option key={os} value={os}>
                    {os}
                  </option>
                ))}
              </select>
            </div>
            <div className="apple-inset-row px-3 py-2.5 flex items-center justify-between gap-3">
              <label className="text-[12px] text-apple-secondary shrink-0">标识颜色</label>
              <div className="flex items-center gap-2">
                {HOST_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-4 h-4 rounded-full transition-transform ${
                      color === c ? 'ring-2 ring-offset-1 ring-apple-text scale-110' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 终端与启动 */}
        <section className="space-y-1.5">
          <h3 className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-apple-tertiary">
            终端与启动命令
          </h3>
          <div className="apple-inset-group">
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">配色方案</label>
              <select
                value={themeOverride}
                onChange={(e) => setThemeOverride(e.target.value)}
                className="flex-1 bg-transparent text-[12.5px] text-apple-text outline-none"
              >
                <option value="">跟随全局终端配色</option>
                {Object.values(TERMINAL_THEMES).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">启动命令</label>
              <input
                type="text"
                value={startupCommand}
                onChange={(e) => setStartupCommand(e.target.value)}
                placeholder="tmux attach || tmux"
                className="flex-1 bg-transparent text-[12px] font-mono text-apple-text outline-none"
              />
            </div>
            <div className="apple-inset-row px-3 py-2 flex items-center gap-3">
              <label className="w-[82px] text-[12px] text-apple-secondary shrink-0">保活间隔</label>
              <input
                type="number"
                min={0}
                max={600}
                value={keepAliveSec}
                onChange={(e) => setKeepAliveSec(Number(e.target.value))}
                className="w-20 bg-transparent text-[12.5px] font-mono text-apple-text outline-none"
              />
              <span className="text-[11.5px] text-apple-tertiary">秒</span>
            </div>
            <div className="apple-inset-row px-3 py-2 flex items-center justify-between gap-3">
              <div>
                <div className="text-[12px] text-apple-text">断线自动重连</div>
                <div className="text-[10.5px] text-apple-tertiary">
                  会话意外断开后自动重连恢复
                </div>
              </div>
              <input
                type="checkbox"
                checked={autoReconnect}
                onChange={(e) => setAutoReconnect(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
              />
            </div>
            <div className="apple-inset-row px-3 py-2">
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="备注信息、运维说明或注意事项..."
                className="w-full bg-transparent text-[12px] text-apple-text placeholder:text-apple-tertiary resize-none outline-none"
              />
            </div>
          </div>
        </section>
      </div>

      <div
        className="px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0"
        style={{
          background: 'var(--bg-panel)',
          borderTop: '1px solid var(--border)',
        }}
      >
        {existingHost ? (
          <button
            type="button"
            onClick={() => void handleDelete()}
            className="h-[26px] px-2.5 rounded-[6px] text-[12px] text-apple-red hover:bg-apple-red/10 inline-flex items-center gap-1 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>删除</span>
          </button>
        ) : (
          <div />
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(false)}
            className="tg-btn"
          >
            保存
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(true)}
            className="tg-btn-primary"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>保存并连接</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
