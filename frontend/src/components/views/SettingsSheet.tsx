import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Download,
  Eye,
  EyeOff,
  Highlighter,
  Keyboard,
  Lock,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  backend,
  DEFAULT_AI_CONFIG,
  DEFAULT_CLOUD_SYNC,
  DEFAULT_HIGHLIGHT_RULES,
} from '@/lib/backend';
import {
  clampUIFontSize,
  DEFAULT_MONO_FONT_FAMILY,
  DEFAULT_UI_FONT_FAMILY,
  DEFAULT_UI_FONT_SIZE,
  formatFontOptionValue,
  MONO_FONT_PRESETS,
  UI_FONT_PRESETS,
} from '@/lib/fonts';
import { formatShortcut, getAppShortcuts } from '@/lib/shortcuts';
import { TERMINAL_THEMES } from '@/lib/terminalThemes';
import { useUIStore, type SettingsTabId } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type {
  AccentColorName,
  AIConfig,
  AIProvider,
  AppearanceMode,
  CloudSyncConfig,
  CloudSyncProvider,
  CursorStyle,
  HighlightRule,
  LayoutMode,
  ShellOption,
  TerminalThemeName,
} from '@/types';

type SettingsTab = SettingsTabId;

const AI_PROVIDER_PRESETS: Record<
  AIProvider,
  { label: string; baseUrl: string; model: string }
> = {
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  ollama: {
    label: '本地 Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5-coder:7b',
  },
  custom: {
    label: '自定义 OpenAI 兼容',
    baseUrl: 'https://api.example.com/v1',
    model: 'gpt-4o-mini',
  },
};

const ACCENT_SWATCHES: Array<{ id: AccentColorName; label: string; hex: string }> = [
  { id: 'blue', label: '默认蓝', hex: '#007aff' },
  { id: 'purple', label: '星辰紫', hex: '#af52de' },
  { id: 'pink', label: '玫瑰粉', hex: '#ff2d55' },
  { id: 'orange', label: '活力橙', hex: '#ff9500' },
  { id: 'green', label: '翡翠绿', hex: '#28cd41' },
  { id: 'teal', label: '青碧色', hex: '#0097a7' },
  { id: 'graphite', label: '石墨灰', hex: '#6e6e73' },
];

export function SettingsSheet() {
  const open = useUIStore((s) => s.settingsOpen);
  const setOpen = useUIStore((s) => s.setSettingsOpen);
  const previewPosition = useUIStore((s) => s.previewPosition);
  const setPreviewPosition = useUIStore((s) => s.setPreviewPosition);
  const sessionFilesPosition = useUIStore((s) => s.sessionFilesPosition);
  const setSessionFilesPosition = useUIStore((s) => s.setSessionFilesPosition);
  const appVersionInfo = useUIStore((s) => s.appVersionInfo);
  const autoCheckUpdates = useUIStore((s) => s.autoCheckUpdates);
  const setAutoCheckUpdates = useUIStore((s) => s.setAutoCheckUpdates);
  const updateInfo = useUIStore((s) => s.updateInfo);
  const updateChecking = useUIStore((s) => s.updateChecking);
  const setUpdateModalOpen = useUIStore((s) => s.setUpdateModalOpen);
  const checkForUpdates = useUIStore((s) => s.checkForUpdates);
  const addToast = useUIStore((s) => s.addToast);

  const settings = useVaultStore((s) => s.settings);
  const vaultState = useVaultStore((s) => s.vaultState);
  const updateSettings = useVaultStore((s) => s.updateSettings);
  const refreshSnapshot = useVaultStore((s) => s.refreshSnapshot);
  const setMasterPassword = useVaultStore((s) => s.setMasterPassword);
  const exportVault = useVaultStore((s) => s.exportVault);
  const importVault = useVaultStore((s) => s.importVault);

  const platform = useWorkspaceStore((s) => s.platform);

  const tab = useUIStore((s) => s.settingsTab);
  const setTab = useUIStore((s) => s.setSettingsTab);
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [exportPass, setExportPass] = useState('');
  const [shells, setShells] = useState<ShellOption[]>([]);
  const [customShellMode, setCustomShellMode] = useState(false);
  const importFileRef = useRef<HTMLInputElement>(null);

  // Cloud Sync Form State
  const [syncDraft, setSyncDraft] = useState<CloudSyncConfig>(DEFAULT_CLOUD_SYNC);
  const [syncBusy, setSyncBusy] = useState<'test' | 'push' | 'pull' | null>(null);
  const [showSyncToken, setShowSyncToken] = useState(false);
  const [showSyncPass, setShowSyncPass] = useState(false);

  // AI Assistant Form State
  const [aiDraft, setAiDraft] = useState<AIConfig>(DEFAULT_AI_CONFIG);
  const [showAiKey, setShowAiKey] = useState(false);

  // Highlight Rules Draft State
  const [rulesDraft, setRulesDraft] = useState<HighlightRule[]>(DEFAULT_HIGHLIGHT_RULES);

  // Installed System Fonts & Custom Inputs
  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [customUIFontInput, setCustomUIFontInput] = useState('');
  const [customMonoFontInput, setCustomMonoFontInput] = useState('');

  useEffect(() => {
    if (!open) return;
    setSyncDraft(settings.cloudSync ?? DEFAULT_CLOUD_SYNC);
    setAiDraft(settings.aiConfig ?? DEFAULT_AI_CONFIG);
    setRulesDraft(
      settings.highlightRules && settings.highlightRules.length > 0
        ? settings.highlightRules
        : DEFAULT_HIGHLIGHT_RULES
    );
    setCustomUIFontInput(settings.uiFontFamily || DEFAULT_UI_FONT_FAMILY);
    setCustomMonoFontInput(settings.fontFamily || DEFAULT_MONO_FONT_FAMILY);
  }, [
    open,
    settings.cloudSync,
    settings.aiConfig,
    settings.highlightRules,
    settings.uiFontFamily,
    settings.fontFamily,
  ]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    void backend
      .listSystemFonts()
      .then((list) => {
        if (active) setSystemFonts(list ?? []);
      })
      .catch(() => {});
    void backend
      .listAvailableShells()
      .then((list) => {
        if (!active) return;
        setShells(list);
        const cur = settings.defaultShell;
        setCustomShellMode(Boolean(cur) && !list.some((s) => s.path === cur));
      })
      .catch(() => {});
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !useUIStore.getState().updateModalOpen) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, setOpen, settings.defaultShell]);

  if (!open) return null;

  const activeThemeDef =
    TERMINAL_THEMES[settings.terminalTheme] ?? TERMINAL_THEMES['apple-dark'];

  const handleSaveMasterPassword = async () => {
    if (newPass !== confirmPass) {
      addToast({ title: '两次输入的密码不一致', variant: 'warning' });
      return;
    }
    try {
      await setMasterPassword(curPass, newPass);
      setCurPass('');
      setNewPass('');
      setConfirmPass('');
      addToast({
        title: newPass ? '主密码已更新' : '已关闭主密码锁定',
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: '安全设置更新失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleExport = async () => {
    try {
      const payload = await exportVault(exportPass);
      if (payload.length > 0) {
        const blob = new Blob([payload], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `termgod-backup-${new Date().toISOString().slice(0, 10)}.tgod`;
        a.click();
        URL.revokeObjectURL(url);
      }
      addToast({ title: '加密备份已导出', message: '已生成 .tgod 备份文件。', variant: 'success' });
    } catch (err) {
      addToast({
        title: '导出失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleImportFile = async (file: File) => {
    try {
      const text = await file.text();
      await importVault(text, exportPass);
      addToast({ title: '备份已恢复', message: file.name, variant: 'success' });
    } catch (err) {
      addToast({
        title: '导入失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleSaveSyncConfig = async () => {
    await updateSettings({ cloudSync: syncDraft });
    addToast({ title: '云同步配置已保存', variant: 'success' });
  };

  const handleSyncTest = async () => {
    setSyncBusy('test');
    try {
      await updateSettings({ cloudSync: syncDraft });
      const status = await backend.cloudSyncTest(syncDraft);
      addToast({
        title: status.ok ? '连接测试成功' : '连接测试失败',
        message: status.message,
        variant: status.ok ? 'success' : 'error',
      });
    } catch (err) {
      addToast({
        title: '测试失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setSyncBusy(null);
    }
  };

  const handleSyncPush = async () => {
    if (!syncDraft.syncPassphrase?.trim()) {
      addToast({ title: '请先填写端到端加密口令', variant: 'warning' });
      return;
    }
    setSyncBusy('push');
    try {
      await updateSettings({ cloudSync: syncDraft });
      const status = await backend.cloudSyncPush(syncDraft);
      await refreshSnapshot();
      addToast({
        title: status.ok ? '推送云端成功' : '推送云端失败',
        message: status.message,
        variant: status.ok ? 'success' : 'error',
      });
    } catch (err) {
      addToast({
        title: '推送失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setSyncBusy(null);
    }
  };

  const handleSyncPull = async () => {
    if (!syncDraft.syncPassphrase?.trim()) {
      addToast({ title: '请先填写端到端加密口令', variant: 'warning' });
      return;
    }
    setSyncBusy('pull');
    try {
      await updateSettings({ cloudSync: syncDraft });
      const status = await backend.cloudSyncPull(syncDraft);
      await refreshSnapshot();
      addToast({
        title: status.ok ? '云端拉取已恢复' : '云端拉取失败',
        message: status.message,
        variant: status.ok ? 'success' : 'error',
      });
    } catch (err) {
      addToast({
        title: '拉取失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setSyncBusy(null);
    }
  };

  const handleSaveAI = async () => {
    await updateSettings({ aiConfig: aiDraft });
    addToast({ title: 'AI 助手配置已保存', message: `${aiDraft.provider} · ${aiDraft.model}`, variant: 'success' });
  };

  const handleSaveHighlightRules = async (nextRules: HighlightRule[]) => {
    setRulesDraft(nextRules);
    await updateSettings({ highlightRules: nextRules });
  };

  const navItems: Array<{ id: SettingsTab; label: string; icon: typeof Sliders }> = [
    { id: 'general', label: '常规', icon: Sliders },
    { id: 'appearance', label: '外观与布局', icon: Palette },
    { id: 'terminal', label: '终端仿真', icon: Terminal },
    { id: 'highlight', label: '高亮规则', icon: Highlighter },
    { id: 'ai', label: 'AI 助手', icon: Sparkles },
    { id: 'sync', label: '云同步', icon: Cloud },
    { id: 'shortcuts', label: '快捷键', icon: Keyboard },
    { id: 'security', label: '安全与加密库', icon: Lock },
  ];

  return (
    <div
      className="fixed inset-0 z-[75] bg-[var(--bg-backdrop)] flex items-center justify-center p-4"
      onMouseDown={() => setOpen(false)}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-[760px] h-[540px] tg-glass rounded-[12px] overflow-hidden flex animate-apple-sheet"
      >
        {/* Left Settings Sidebar */}
        <aside
          className="w-[190px] shrink-0 p-3 flex flex-col justify-between"
          style={{
            background: 'var(--bg-sidebar)',
            borderRight: '1px solid var(--border)',
          }}
        >
          <div>
            <div className="px-2.5 pt-1 pb-3 text-[12.5px] font-semibold text-apple-text flex items-center gap-2">
              <Monitor className="w-4 h-4 text-apple-accent" />
              <span>偏好设置</span>
            </div>
            <nav className="space-y-0.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`w-full h-[29px] px-2.5 rounded-[7px] flex items-center gap-2 text-[12px] transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-white font-medium'
                        : 'text-apple-text hover:bg-[var(--bg-toolbar-hover)]'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${active ? 'text-white' : 'text-apple-accent'}`} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="px-2.5 py-2 text-[11px] text-apple-tertiary">
            TermGod v{appVersionInfo?.version || '0.1.0'}
          </div>
        </aside>

        {/* Right Detail Panel */}
        <div className="flex-1 flex flex-col min-w-0 bg-[var(--bg-surface)]">
          <div
            className="h-[44px] px-5 flex items-center justify-between shrink-0"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <h2 className="text-[13.5px] font-semibold text-apple-text">
              {navItems.find((n) => n.id === tab)?.label}
            </h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-secondary hover:bg-apple-hover"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {tab === 'general' && (
              <div className="space-y-4">
                <div className="apple-inset-group">
                  <div className="apple-inset-row px-4 py-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[12.5px] font-medium text-apple-text">默认本地 Shell</div>
                        <div className="text-[11px] text-apple-secondary">
                          新建本地终端标签页时默认启动的命令行环境
                        </div>
                      </div>
                      <select
                        value={
                          customShellMode
                            ? '__custom__'
                            : settings.defaultShell === '' ||
                                shells.some((s) => s.path === settings.defaultShell)
                              ? settings.defaultShell
                              : '__custom__'
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__custom__') {
                            setCustomShellMode(true);
                          } else {
                            setCustomShellMode(false);
                            void updateSettings({ defaultShell: val });
                          }
                        }}
                        className="tg-select !w-[215px]"
                      >
                        <option value="">自动（系统默认）</option>
                        {shells.map((sh) => (
                          <option key={sh.id} value={sh.path}>
                            {sh.name} ({sh.path})
                          </option>
                        ))}
                        <option value="__custom__">自定义可执行路径...</option>
                      </select>
                    </div>
                    {customShellMode && (
                      <input
                        type="text"
                        value={settings.defaultShell}
                        onChange={(e) => void updateSettings({ defaultShell: e.target.value })}
                        placeholder="输入完整可执行文件路径（例如 C:\Tools\nu.exe）"
                        className="tg-input w-full font-mono"
                      />
                    )}
                  </div>

                  <div className="apple-inset-row px-4 py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[12.5px] font-medium text-apple-text">终端回滚缓冲区</div>
                      <div className="text-[11px] text-apple-secondary">
                        每个终端窗格保留的历史输出行数
                      </div>
                    </div>
                    <select
                      value={settings.scrollback}
                      onChange={(e) => void updateSettings({ scrollback: Number(e.target.value) })}
                      className="tg-select !w-[130px]"
                    >
                      <option value={2000}>2,000 行</option>
                      <option value={5000}>5,000 行</option>
                      <option value={10000}>10,000 行</option>
                      <option value={25000}>25,000 行</option>
                      <option value={50000}>50,000 行</option>
                    </select>
                  </div>

                  <div className="apple-inset-row px-4 py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[12.5px] font-medium text-apple-text">会话内嵌文件面板位置</div>
                      <div className="text-[11px] text-apple-secondary">
                        在终端会话标签页中，设置内嵌文件管理面板默认停靠在底部或右侧
                      </div>
                    </div>
                    <div className="tg-segmented shrink-0">
                      <button
                        type="button"
                        data-testid="settings-session-files-bottom"
                        onClick={() => setSessionFilesPosition('bottom')}
                        className={`tg-segmented-btn ${sessionFilesPosition === 'bottom' ? 'active' : ''}`}
                      >
                        底部停靠
                      </button>
                      <button
                        type="button"
                        data-testid="settings-session-files-right"
                        onClick={() => setSessionFilesPosition('right')}
                        className={`tg-segmented-btn ${sessionFilesPosition === 'right' ? 'active' : ''}`}
                      >
                        右侧停靠
                      </button>
                    </div>
                  </div>

                  <div className="apple-inset-row px-4 py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[12.5px] font-medium text-apple-text">SFTP 预览面板位置</div>
                      <div className="text-[11px] text-apple-secondary">
                        在独立 SFTP 文件浏览器中，设置实时预览面板默认停靠在底部或右侧
                      </div>
                    </div>
                    <div className="tg-segmented shrink-0">
                      <button
                        type="button"
                        data-testid="settings-preview-bottom"
                        onClick={() => setPreviewPosition('bottom')}
                        className={`tg-segmented-btn ${previewPosition === 'bottom' ? 'active' : ''}`}
                      >
                        底部停靠
                      </button>
                      <button
                        type="button"
                        data-testid="settings-preview-right"
                        onClick={() => setPreviewPosition('right')}
                        className={`tg-segmented-btn ${previewPosition === 'right' ? 'active' : ''}`}
                      >
                        右侧停靠
                      </button>
                    </div>
                  </div>

                  <div className="apple-inset-row px-4 py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[12.5px] font-medium text-apple-text">毛玻璃半透明材质</div>
                      <div className="text-[11px] text-apple-secondary">
                        在工具栏、命令面板与悬浮弹窗上启用亚克力模糊效果
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.vibrancy}
                      onClick={() => void updateSettings({ vibrancy: !settings.vibrancy })}
                      className={`relative w-[38px] h-[22px] rounded-full transition-colors ${
                        settings.vibrancy ? 'bg-apple-green' : 'bg-[var(--bg-control-strong)]'
                      }`}
                    >
                      <span
                        className={`absolute top-[2px] left-[2px] w-[18px] h-[18px] rounded-full bg-white shadow-apple-sm transition-transform ${
                          settings.vibrancy ? 'translate-x-[16px]' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="apple-inset-group">
                  <div className="apple-inset-row px-4 py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[12.5px] font-medium text-apple-text flex items-center gap-2">
                        <span>软件更新</span>
                        <span className="apple-badge apple-badge-neutral font-mono">
                          v{appVersionInfo?.version || '0.1.0'}
                        </span>
                        {updateInfo?.hasUpdate && (
                          <span className="apple-badge apple-badge-blue font-mono">
                            发现 v{updateInfo.latestVersion}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-apple-secondary mt-0.5">
                        自动检查 GitHub Releases 新版本与校验安装包
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <label className="inline-flex items-center gap-1.5 text-[11.5px] text-apple-secondary cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={autoCheckUpdates}
                          onChange={(e) => setAutoCheckUpdates(e.target.checked)}
                          className="accent-[var(--accent)] cursor-pointer"
                        />
                        <span>自动检查</span>
                      </label>
                      <button
                        type="button"
                        data-testid="settings-check-updates-btn"
                        disabled={updateChecking}
                        onClick={() => {
                          setUpdateModalOpen(true);
                          void checkForUpdates(true, false);
                        }}
                        className="tg-btn-primary"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${updateChecking ? 'animate-spin' : ''}`} />
                        <span>{updateChecking ? '检查中...' : '检查更新'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === 'appearance' && (
              <div className="space-y-5">
                {/* 布局风格双卡片 */}
                <div className="space-y-2">
                  <div className="text-[12px] font-medium text-apple-secondary">顶栏与导航布局</div>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        {
                          id: 'unified',
                          title: '简洁苹果风 · 统一顶栏',
                          badge: '默认推荐',
                          desc: '40px 单行融合菜单、标签页与控制按钮，释放 +84px 内容高度',
                        },
                        {
                          id: 'classic',
                          title: '经典工作台 · 双行图标栏',
                          badge: '',
                          desc: '传统菜单栏 + 大图标工具栏 + 独立标签栏，高频动作一眼直达',
                        },
                      ] as Array<{ id: LayoutMode; title: string; badge: string; desc: string }>
                    ).map((opt) => {
                      const active = (settings.layoutMode ?? 'unified') === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`settings-layout-${opt.id}`}
                          onClick={() => void updateSettings({ layoutMode: opt.id })}
                          className={`p-3 rounded-[9px] border text-left transition-all ${
                            active
                              ? 'border-[var(--accent)] ring-2 ring-[var(--accent-ring)] bg-[var(--bg-surface)]'
                              : 'border-[var(--border)] bg-[var(--bg-panel)] hover:border-apple-separatorStrong'
                          }`}
                        >
                          <div className="h-11 rounded-[6px] mb-2 border border-black/10 overflow-hidden bg-[var(--bg-chrome)] p-1.5 flex flex-col justify-between">
                            {opt.id === 'unified' ? (
                              <>
                                <div className="h-2.5 rounded-[3px] bg-[var(--bg-tab-active)] border border-[var(--border-light)] flex items-center gap-1 px-1">
                                  <span className="w-2 h-1 rounded-full bg-[var(--accent)]" />
                                  <span className="w-6 h-1 rounded-full bg-[var(--text-tertiary)] opacity-40" />
                                  <span className="w-6 h-1 rounded-full bg-[var(--text-tertiary)] opacity-25" />
                                </div>
                                <div className="flex-1 mt-1 rounded-[3px] bg-[var(--bg-surface)] border border-[var(--border-light)]" />
                              </>
                            ) : (
                              <>
                                <div className="h-1.5 rounded-[2px] bg-[var(--bg-menubar)] border border-[var(--border-light)]" />
                                <div className="h-2.5 rounded-[2px] bg-[var(--bg-toolbar)] border border-[var(--border-light)]" />
                                <div className="h-2 rounded-[2px] bg-[var(--bg-tab-inactive)] border border-[var(--border-light)]" />
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[12px] font-medium text-apple-text">
                              {opt.title}
                            </span>
                            {opt.badge && (
                              <span className="apple-badge apple-badge-blue text-[10px]">
                                {opt.badge}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-apple-secondary mt-0.5 leading-snug">
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[12px] font-medium text-apple-secondary">界面主题外观</div>
                  <div className="grid grid-cols-3 gap-3">
                    {(
                      [
                        { id: 'light', label: '浅色 (默认)' },
                        { id: 'dark', label: '深色' },
                        { id: 'system', label: '跟随系统' },
                      ] as Array<{ id: AppearanceMode; label: string }>
                    ).map((mode) => {
                      const active = settings.appearance === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => void updateSettings({ appearance: mode.id })}
                          className={`p-3 rounded-[9px] border text-left transition-all ${
                            active
                              ? 'border-[var(--accent)] ring-2 ring-[var(--accent-ring)] bg-[var(--bg-surface)]'
                              : 'border-[var(--border)] bg-[var(--bg-panel)] hover:border-apple-separatorStrong'
                          }`}
                        >
                          <div
                            className={`h-10 rounded-[6px] mb-2 border border-black/10 overflow-hidden flex ${
                              mode.id === 'dark'
                                ? 'bg-[#1e1e20]'
                                : mode.id === 'light'
                                  ? 'bg-[#f3f4f6]'
                                  : 'bg-gradient-to-r from-[#f3f4f6] via-[#f3f4f6] to-[#1e1e20]'
                            }`}
                          >
                            <div className="w-1/3 h-full bg-black/10" />
                          </div>
                          <div className="text-[12px] font-medium text-apple-text">
                            {mode.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[12px] font-medium text-apple-secondary">系统强调色</div>
                  <div className="apple-inset-group p-3.5 flex flex-wrap items-center gap-4">
                    {ACCENT_SWATCHES.map((swatch) => {
                      const active = settings.accentColor === swatch.id;
                      return (
                        <button
                          key={swatch.id}
                          type="button"
                          onClick={() => void updateSettings({ accentColor: swatch.id })}
                          className="flex flex-col items-center gap-1.5 group"
                        >
                          <span
                            className={`w-6 h-6 rounded-full transition-transform ${
                              active
                                ? 'ring-2 ring-offset-2 ring-apple-text scale-110'
                                : 'group-hover:scale-105'
                            }`}
                            style={{ backgroundColor: swatch.hex }}
                          />
                          <span className="text-[11px] text-apple-secondary">{swatch.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 自定义界面字体与字号 */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[12px] font-medium text-apple-secondary">
                      软件界面字体与字号（仅影响菜单、侧栏与表单，与终端字体独立）
                    </div>
                    <button
                      type="button"
                      data-testid="settings-jump-terminal-fonts"
                      onClick={() => setTab('terminal')}
                      className="text-[11.5px] text-apple-accent hover:underline cursor-pointer shrink-0"
                    >
                      去改终端字体 →
                    </button>
                  </div>
                  <div className="apple-inset-group">
                    <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4">
                      <span className="text-[12.5px] text-apple-text">预设界面字体</span>
                      <select
                        data-testid="settings-ui-font-preset"
                        value={
                          UI_FONT_PRESETS.some((p) => p.value === settings.uiFontFamily)
                            ? settings.uiFontFamily
                            : '__custom__'
                        }
                        onChange={(e) => {
                          if (e.target.value !== '__custom__') {
                            setCustomUIFontInput(e.target.value);
                            void updateSettings({ uiFontFamily: e.target.value });
                          }
                        }}
                        className="tg-select !w-[240px]"
                      >
                        {UI_FONT_PRESETS.map((p) => (
                          <option key={p.id} value={p.value}>
                            {p.label}
                          </option>
                        ))}
                        {!UI_FONT_PRESETS.some((p) => p.value === settings.uiFontFamily) && (
                          <option value="__custom__">
                            自定义：{settings.uiFontFamily?.split(',')[0] || '已配置'}
                          </option>
                        )}
                      </select>
                    </div>

                    <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4">
                      <span className="text-[12.5px] text-apple-text">
                        选择本机已安装字体 ({systemFonts.length})
                      </span>
                      <select
                        data-testid="settings-ui-system-font"
                        value=""
                        onChange={(e) => {
                          if (!e.target.value) return;
                          const nextVal = formatFontOptionValue(e.target.value, 'ui');
                          setCustomUIFontInput(nextVal);
                          void updateSettings({ uiFontFamily: nextVal });
                        }}
                        className="tg-select !w-[240px]"
                      >
                        <option value="">从本机已安装字体挑选...</option>
                        {systemFonts.map((fontName) => (
                          <option key={fontName} value={fontName}>
                            {fontName}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-3">
                      <span className="text-[12.5px] text-apple-text shrink-0">自定义字体名</span>
                      <div className="flex items-center gap-1.5 flex-1 max-w-[300px]">
                        <input
                          type="text"
                          data-testid="settings-ui-custom-font"
                          value={customUIFontInput}
                          onChange={(e) => setCustomUIFontInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const nextVal = formatFontOptionValue(customUIFontInput, 'ui');
                              setCustomUIFontInput(nextVal);
                              void updateSettings({ uiFontFamily: nextVal });
                            }
                          }}
                          placeholder="输入字体名，如 PingFang SC 或 HarmonyOS Sans SC"
                          className="tg-input flex-1 !h-[26px] text-[12px]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const nextVal = formatFontOptionValue(customUIFontInput, 'ui');
                            setCustomUIFontInput(nextVal);
                            void updateSettings({ uiFontFamily: nextVal });
                          }}
                          className="tg-btn !h-[26px]"
                        >
                          应用
                        </button>
                      </div>
                    </div>

                    <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4">
                      <span className="text-[12.5px] text-apple-text">界面基准字号</span>
                      <div className="flex items-center gap-2.5">
                        <input
                          type="range"
                          data-testid="settings-ui-font-size"
                          min={11}
                          max={16}
                          step={1}
                          value={clampUIFontSize(settings.uiFontSize)}
                          onChange={(e) =>
                            void updateSettings({ uiFontSize: Number(e.target.value) })
                          }
                          className="accent-[var(--accent)]"
                        />
                        <span className="w-10 text-right font-mono text-[12px] tabular-nums">
                          {clampUIFontSize(settings.uiFontSize)}px
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void updateSettings({
                              uiFontFamily: DEFAULT_UI_FONT_FAMILY,
                              uiFontSize: DEFAULT_UI_FONT_SIZE,
                            })
                          }
                          className="tg-btn !h-[22px] !px-2 text-[11px]"
                        >
                          重置
                        </button>
                      </div>
                    </div>

                    <div className="apple-inset-row px-4 py-3">
                      <div className="text-[11px] text-apple-tertiary mb-1">
                        实时界面字体效果预览
                      </div>
                      <div
                        className="p-2.5 rounded-[7px] border border-[var(--border-light)] bg-[var(--bg-panel)] text-apple-text"
                        style={{
                          fontFamily: settings.uiFontFamily || DEFAULT_UI_FONT_FAMILY,
                          fontSize: `${clampUIFontSize(settings.uiFontSize)}px`,
                        }}
                      >
                        <div className="font-semibold">
                          TermGod 轻量级 SSH / SFTP 桌面工作台 · Production Cluster #01
                        </div>
                        <div className="opacity-80 mt-0.5">
                          已加密同步 12 台主机 · 实时延迟 11.4 ms · 0123456789 AaBbCcZz
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === 'terminal' && (
              <div className="space-y-4">
                <div
                  className="rounded-[9px] border border-[var(--border)] p-3.5 shadow-apple-sm"
                  style={{
                    backgroundColor: activeThemeDef.theme.background,
                    color: activeThemeDef.theme.foreground,
                    fontFamily: settings.fontFamily,
                    fontSize: `${settings.fontSize}px`,
                    lineHeight: settings.lineHeight,
                  }}
                >
                  <div>
                    <span style={{ color: activeThemeDef.theme.green }}>ops@bastion</span>:
                    <span style={{ color: activeThemeDef.theme.blue }}>~/deploy</span>$ ssh
                    api-edge-01
                  </div>
                  <div>
                    <span style={{ color: activeThemeDef.theme.cyan }}>TermGod</span> · WebGL
                    高速渲染 PTY ·{' '}
                    <span style={{ color: activeThemeDef.theme.yellow }}>延迟 11ms</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span style={{ color: activeThemeDef.theme.green }}>deploy@api</span>:~$
                    <span
                      className="inline-block ml-1 align-middle"
                      style={{
                        backgroundColor: activeThemeDef.theme.cursor,
                        width: settings.cursorStyle === 'bar' ? '2px' : '8px',
                        height: settings.cursorStyle === 'underline' ? '2px' : '15px',
                        marginTop: settings.cursorStyle === 'underline' ? '12px' : '0px',
                      }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {Object.values(TERMINAL_THEMES).map((th) => {
                    const selected = settings.terminalTheme === th.id;
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() =>
                          void updateSettings({ terminalTheme: th.id as TerminalThemeName })
                        }
                        className={`px-3 py-2 rounded-[8px] border text-left flex items-center gap-2 transition-all ${
                          selected
                            ? 'border-[var(--accent)] bg-apple-accentSoft'
                            : 'border-[var(--border)] bg-[var(--bg-panel)] hover:border-apple-separatorStrong'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0"
                          style={{ backgroundColor: th.theme.background }}
                        />
                        <span className="text-[11.5px] font-medium text-apple-text truncate">
                          {th.name}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[12px] font-medium text-apple-secondary">
                      终端命令行字体与字号（仅作用于终端窗口，与软件界面字体独立）
                    </div>
                    <button
                      type="button"
                      data-testid="settings-jump-ui-fonts"
                      onClick={() => setTab('appearance')}
                      className="text-[11.5px] text-apple-accent hover:underline cursor-pointer shrink-0"
                    >
                      去改界面字体 →
                    </button>
                  </div>
                  <div className="apple-inset-group">
                    <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4">
                      <span className="text-[12.5px] text-apple-text">预设终端字体</span>
                    <select
                      data-testid="settings-mono-font-preset"
                      value={
                        MONO_FONT_PRESETS.some((f) => f.value === settings.fontFamily)
                          ? settings.fontFamily
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          setCustomMonoFontInput(e.target.value);
                          void updateSettings({ fontFamily: e.target.value });
                        }
                      }}
                      className="tg-select !w-[240px]"
                    >
                      {MONO_FONT_PRESETS.map((f) => (
                        <option key={f.id} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                      {!MONO_FONT_PRESETS.some((f) => f.value === settings.fontFamily) && (
                        <option value="__custom__">
                          自定义：{settings.fontFamily.split(',')[0]}
                        </option>
                      )}
                    </select>
                  </div>

                  <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[12.5px] text-apple-text">
                      本机已安装字体 ({systemFonts.length})
                    </span>
                    <select
                      data-testid="settings-mono-system-font"
                      value=""
                      onChange={(e) => {
                        if (!e.target.value) return;
                        const nextVal = formatFontOptionValue(e.target.value, 'mono');
                        setCustomMonoFontInput(nextVal);
                        void updateSettings({ fontFamily: nextVal });
                      }}
                      className="tg-select !w-[240px]"
                    >
                      <option value="">从本机已安装字体挑选...</option>
                      {systemFonts.map((fontName) => (
                        <option key={fontName} value={fontName}>
                          {fontName}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[12.5px] text-apple-text shrink-0">自定义终端字体</span>
                    <div className="flex items-center gap-1.5 flex-1 max-w-[300px]">
                      <input
                        type="text"
                        data-testid="settings-mono-custom-font"
                        value={customMonoFontInput}
                        onChange={(e) => setCustomMonoFontInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const nextVal = formatFontOptionValue(customMonoFontInput, 'mono');
                            setCustomMonoFontInput(nextVal);
                            void updateSettings({ fontFamily: nextVal });
                          }
                        }}
                        placeholder="输入等宽字体名，如 JetBrainsMono Nerd Font"
                        className="tg-input flex-1 !h-[26px] font-mono text-[11.5px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const nextVal = formatFontOptionValue(customMonoFontInput, 'mono');
                          setCustomMonoFontInput(nextVal);
                          void updateSettings({ fontFamily: nextVal });
                        }}
                        className="tg-btn !h-[26px]"
                      >
                        应用
                      </button>
                    </div>
                  </div>

                  <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[12.5px] text-apple-text">字号大小</span>
                    <div className="flex items-center gap-2.5">
                      <input
                        type="range"
                        min={11}
                        max={20}
                        step={1}
                        value={settings.fontSize}
                        onChange={(e) => void updateSettings({ fontSize: Number(e.target.value) })}
                        className="accent-[var(--accent)]"
                      />
                      <span className="w-10 text-right font-mono text-[12px] tabular-nums">
                        {settings.fontSize}px
                      </span>
                    </div>
                  </div>

                  <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[12.5px] text-apple-text">行高倍数</span>
                    <div className="flex items-center gap-2.5">
                      <input
                        type="range"
                        min={1.1}
                        max={1.7}
                        step={0.05}
                        value={settings.lineHeight}
                        onChange={(e) =>
                          void updateSettings({ lineHeight: Number(e.target.value) })
                        }
                        className="accent-[var(--accent)]"
                      />
                      <span className="w-10 text-right font-mono text-[12px] tabular-nums">
                        {settings.lineHeight.toFixed(2)}
                      </span>
                    </div>
                  </div>

                  <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[12.5px] text-apple-text">光标样式</span>
                    <div className="tg-segmented">
                      {(
                        [
                          { id: 'bar', label: '竖线' },
                          { id: 'block', label: '方块' },
                          { id: 'underline', label: '下划线' },
                        ] as Array<{ id: CursorStyle; label: string }>
                      ).map((style) => (
                        <button
                          key={style.id}
                          type="button"
                          onClick={() => void updateSettings({ cursorStyle: style.id })}
                          className={`tg-segmented-btn ${
                            settings.cursorStyle === style.id ? 'active' : ''
                          }`}
                        >
                          {style.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4">
                    <span className="text-[12.5px] text-apple-text">光标闪烁</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.cursorBlink}
                      onClick={() => void updateSettings({ cursorBlink: !settings.cursorBlink })}
                      className={`relative w-[38px] h-[22px] rounded-full transition-colors ${
                        settings.cursorBlink ? 'bg-apple-green' : 'bg-[var(--bg-control-strong)]'
                      }`}
                    >
                      <span
                        className={`absolute top-[2px] left-[2px] w-[18px] h-[18px] rounded-full bg-white shadow-apple-sm transition-transform ${
                          settings.cursorBlink ? 'translate-x-[16px]' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
                </div>
              </div>
            )}

            {tab === 'highlight' && (
              <div className="space-y-4">
                <div className="apple-inset-group p-3.5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[12.5px] font-medium text-apple-text">
                      启用终端语义高亮（WindTerm 风格）
                    </div>
                    <div className="text-[11px] text-apple-secondary">
                      自动识别并着色终端输出中的 ERROR、WARN、SUCCESS、IPv4 地址与 URL
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.highlightEnabled ?? true}
                    onChange={(e) =>
                      void updateSettings({ highlightEnabled: e.target.checked })
                    }
                    className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-apple-secondary">
                    自定义正则高亮规则（{rulesDraft.length} 条）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void handleSaveHighlightRules(DEFAULT_HIGHLIGHT_RULES);
                        addToast({ title: '已恢复默认高亮规则', variant: 'info' });
                      }}
                      className="tg-btn !h-[26px]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>恢复默认</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const created: HighlightRule = {
                          id: `hl_${Date.now()}`,
                          name: '新规则',
                          pattern: '\\bTODO\\b',
                          color: '#0A84FF',
                          bold: true,
                          enabled: true,
                        };
                        void handleSaveHighlightRules([...rulesDraft, created]);
                      }}
                      className="tg-btn-primary !h-[26px]"
                    >
                      <Plus className="w-3 h-3" />
                      <span>新增规则</span>
                    </button>
                  </div>
                </div>

                <div className="apple-inset-group divide-y divide-[var(--border-light)]">
                  {rulesDraft.map((rule, idx) => (
                    <div key={rule.id} className="p-3 space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) => {
                            const next = rulesDraft.map((r, i) =>
                              i === idx ? { ...r, enabled: e.target.checked } : r
                            );
                            void handleSaveHighlightRules(next);
                          }}
                          className="w-3.5 h-3.5 accent-[var(--accent)] cursor-pointer shrink-0"
                        />
                        <input
                          type="text"
                          value={rule.name}
                          onChange={(e) =>
                            setRulesDraft((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                            )
                          }
                          onBlur={() => void updateSettings({ highlightRules: rulesDraft })}
                          placeholder="规则名称"
                          className="tg-input !h-[26px] w-[140px] text-[12px]"
                        />
                        <input
                          type="text"
                          value={rule.pattern}
                          onChange={(e) =>
                            setRulesDraft((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, pattern: e.target.value } : r
                              )
                            )
                          }
                          onBlur={() => void updateSettings({ highlightRules: rulesDraft })}
                          placeholder="正则表达式"
                          className="tg-input !h-[26px] flex-1 font-mono text-[11.5px]"
                        />
                        <input
                          type="color"
                          value={rule.color}
                          onChange={(e) => {
                            const next = rulesDraft.map((r, i) =>
                              i === idx ? { ...r, color: e.target.value } : r
                            );
                            void handleSaveHighlightRules(next);
                          }}
                          className="w-7 h-[26px] rounded-[5px] border border-[var(--border)] bg-transparent cursor-pointer shrink-0"
                          title="高亮颜色"
                        />
                        <label className="flex items-center gap-1 text-[11.5px] text-apple-secondary shrink-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rule.bold}
                            onChange={(e) => {
                              const next = rulesDraft.map((r, i) =>
                                i === idx ? { ...r, bold: e.target.checked } : r
                              );
                              void handleSaveHighlightRules(next);
                            }}
                            className="accent-[var(--accent)]"
                          />
                          <span>加粗</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const next = rulesDraft.filter((_, i) => i !== idx);
                            void handleSaveHighlightRules(next);
                          }}
                          className="p-1.5 rounded-[5px] text-apple-tertiary hover:text-apple-red hover:bg-apple-red/10 shrink-0"
                          title="删除规则"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      void handleSaveHighlightRules(rulesDraft);
                      addToast({ title: '高亮规则已应用', variant: 'success' });
                    }}
                    className="tg-btn-primary"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>保存并应用规则</span>
                  </button>
                </div>
              </div>
            )}

            {tab === 'ai' && (
              <div className="space-y-4">
                <div className="apple-inset-group p-3.5 space-y-3">
                  <div>
                    <div className="text-[12.5px] font-semibold text-apple-text">
                      Warp 风格 AI 命令生成与报错诊断
                    </div>
                    <div className="text-[11px] text-apple-secondary mt-0.5">
                      支持 DeepSeek、OpenAI、本地 Ollama 及任意 OpenAI 兼容接口
                    </div>
                  </div>

                  <div className="tg-segmented w-full">
                    {(Object.keys(AI_PROVIDER_PRESETS) as AIProvider[]).map((prov) => (
                      <button
                        key={prov}
                        type="button"
                        onClick={() => {
                          const p = AI_PROVIDER_PRESETS[prov];
                          setAiDraft((prev) => ({
                            ...prev,
                            provider: prov,
                            baseUrl: prov === 'custom' ? prev.baseUrl : p.baseUrl,
                            model: prov === 'custom' ? prev.model : p.model,
                          }));
                        }}
                        className={`tg-segmented-btn flex-1 ${
                          aiDraft.provider === prov ? 'active' : ''
                        }`}
                      >
                        {AI_PROVIDER_PRESETS[prov].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="apple-inset-group">
                  <div className="apple-inset-row px-3.5 py-2.5 flex items-center gap-3">
                    <label className="w-[96px] text-[12px] text-apple-secondary shrink-0">
                      Base URL
                    </label>
                    <input
                      type="text"
                      value={aiDraft.baseUrl}
                      onChange={(e) => setAiDraft((p) => ({ ...p, baseUrl: e.target.value }))}
                      placeholder="https://api.deepseek.com/v1"
                      className="flex-1 bg-transparent text-[12px] font-mono text-apple-text outline-none"
                    />
                  </div>
                  <div className="apple-inset-row px-3.5 py-2.5 flex items-center gap-3">
                    <label className="w-[96px] text-[12px] text-apple-secondary shrink-0">
                      API Key
                    </label>
                    <input
                      type={showAiKey ? 'text' : 'password'}
                      value={aiDraft.apiKey}
                      onChange={(e) => setAiDraft((p) => ({ ...p, apiKey: e.target.value }))}
                      placeholder={
                        aiDraft.provider === 'ollama' ? '本地 Ollama 可留空' : 'sk-...'
                      }
                      className="flex-1 bg-transparent text-[12px] font-mono text-apple-text outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAiKey((v) => !v)}
                      className="text-apple-tertiary hover:text-apple-text"
                    >
                      {showAiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <div className="apple-inset-row px-3.5 py-2.5 flex items-center gap-3">
                    <label className="w-[96px] text-[12px] text-apple-secondary shrink-0">
                      模型名称
                    </label>
                    <input
                      type="text"
                      value={aiDraft.model}
                      onChange={(e) => setAiDraft((p) => ({ ...p, model: e.target.value }))}
                      placeholder="deepseek-chat"
                      className="flex-1 bg-transparent text-[12px] font-mono text-apple-text outline-none"
                    />
                  </div>
                  <div className="apple-inset-row px-3.5 py-2.5 space-y-1.5">
                    <label className="text-[12px] text-apple-secondary block">
                      自定义系统提示词（可选）
                    </label>
                    <textarea
                      rows={3}
                      value={aiDraft.systemPrompt ?? ''}
                      onChange={(e) => setAiDraft((p) => ({ ...p, systemPrompt: e.target.value }))}
                      placeholder="例如：优先给出适用于 Ubuntu/Debian 的安全幂等命令..."
                      className="w-full bg-transparent text-[12px] text-apple-text placeholder:text-apple-tertiary resize-none outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => void handleSaveAI()}
                    className="tg-btn-primary"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>保存 AI 配置</span>
                  </button>
                </div>
              </div>
            )}

            {tab === 'sync' && (
              <div className="space-y-4">
                <div className="apple-inset-group p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[12.5px] font-semibold text-apple-text">
                        启用端到端加密云同步（Electerm / Termora 风格）
                      </div>
                      <div className="text-[11px] text-apple-secondary mt-0.5">
                        同步数据在本地经 AES-256-GCM 加密后上传，支持免费 GitHub/Gitee 私有 Gist 或自建 WebDAV
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={syncDraft.enabled}
                      onChange={(e) =>
                        setSyncDraft((p) => ({ ...p, enabled: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
                    />
                  </div>

                  <div className="tg-segmented w-full">
                    {(
                      [
                        { id: 'github_gist', label: 'GitHub 私有 Gist' },
                        { id: 'gitee_gist', label: 'Gitee 私有代码片段' },
                        { id: 'webdav', label: 'WebDAV 网盘' },
                      ] as Array<{ id: CloudSyncProvider; label: string }>
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSyncDraft((p) => ({ ...p, provider: item.id }))}
                        className={`tg-segmented-btn flex-1 ${
                          syncDraft.provider === item.id ? 'active' : ''
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="apple-inset-group">
                  {syncDraft.provider === 'webdav' ? (
                    <>
                      <div className="apple-inset-row px-3.5 py-2.5 flex items-center gap-3">
                        <label className="w-[100px] text-[12px] text-apple-secondary shrink-0">
                          WebDAV 地址
                        </label>
                        <input
                          type="text"
                          value={syncDraft.endpoint ?? ''}
                          onChange={(e) =>
                            setSyncDraft((p) => ({ ...p, endpoint: e.target.value }))
                          }
                          placeholder="https://dav.jianguoyun.com/dav/TermGod/"
                          className="flex-1 bg-transparent text-[12px] font-mono text-apple-text outline-none"
                        />
                      </div>
                      <div className="apple-inset-row px-3.5 py-2.5 flex items-center gap-3">
                        <label className="w-[100px] text-[12px] text-apple-secondary shrink-0">
                          账号
                        </label>
                        <input
                          type="text"
                          value={syncDraft.username ?? ''}
                          onChange={(e) =>
                            setSyncDraft((p) => ({ ...p, username: e.target.value }))
                          }
                          placeholder="WebDAV 用户名"
                          className="flex-1 bg-transparent text-[12px] text-apple-text outline-none"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="apple-inset-row px-3.5 py-2.5 flex items-center gap-3">
                        <label className="w-[100px] text-[12px] text-apple-secondary shrink-0">
                          Gist ID
                        </label>
                        <input
                          type="text"
                          value={syncDraft.gistId ?? ''}
                          onChange={(e) =>
                            setSyncDraft((p) => ({ ...p, gistId: e.target.value }))
                          }
                          placeholder="留空则在首次推送时自动创建私有 Gist"
                          className="flex-1 bg-transparent text-[12px] font-mono text-apple-text outline-none"
                        />
                      </div>
                    </>
                  )}

                  <div className="apple-inset-row px-3.5 py-2.5 flex items-center gap-3">
                    <label className="w-[100px] text-[12px] text-apple-secondary shrink-0">
                      {syncDraft.provider === 'webdav' ? '应用密码' : '访问令牌'}
                    </label>
                    <input
                      type={showSyncToken ? 'text' : 'password'}
                      value={syncDraft.token ?? ''}
                      onChange={(e) => setSyncDraft((p) => ({ ...p, token: e.target.value }))}
                      placeholder={
                        syncDraft.provider === 'webdav'
                          ? 'WebDAV 密码或应用专用密码'
                          : '需要 gist 权限的 Personal Access Token'
                      }
                      className="flex-1 bg-transparent text-[12px] font-mono text-apple-text outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSyncToken((v) => !v)}
                      className="text-apple-tertiary hover:text-apple-text"
                    >
                      {showSyncToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="apple-inset-row px-3.5 py-2.5 flex items-center gap-3">
                    <label className="w-[100px] text-[12px] text-apple-secondary shrink-0">
                      加密口令
                    </label>
                    <input
                      type={showSyncPass ? 'text' : 'password'}
                      value={syncDraft.syncPassphrase ?? ''}
                      onChange={(e) =>
                        setSyncDraft((p) => ({ ...p, syncPassphrase: e.target.value }))
                      }
                      placeholder="用于端到端加密 .tgod 同步载荷（必填）"
                      className="flex-1 bg-transparent text-[12px] text-apple-text outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSyncPass((v) => !v)}
                      className="text-apple-tertiary hover:text-apple-text"
                    >
                      {showSyncPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {(settings.cloudSync?.lastSyncedAt || settings.cloudSync?.lastError) && (
                  <div className="apple-inset-group px-3.5 py-2.5 text-[11.5px] space-y-1">
                    {settings.cloudSync?.lastSyncedAt && (
                      <div className="text-apple-secondary">
                        最近同步时间：
                        <span className="font-mono text-apple-text ml-1">
                          {new Date(settings.cloudSync.lastSyncedAt).toLocaleString('zh-CN')}
                        </span>
                      </div>
                    )}
                    {settings.cloudSync?.lastError && (
                      <div className="text-apple-red">
                        最近同步错误：{settings.cloudSync.lastError}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={syncBusy !== null}
                    onClick={() => void handleSyncTest()}
                    className="tg-btn"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncBusy === 'test' ? 'animate-spin' : ''}`} />
                    <span>{syncBusy === 'test' ? '测试中...' : '测试连接'}</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSaveSyncConfig()}
                      className="tg-btn"
                    >
                      <span>保存配置</span>
                    </button>
                    <button
                      type="button"
                      disabled={syncBusy !== null}
                      onClick={() => void handleSyncPull()}
                      className="tg-btn"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{syncBusy === 'pull' ? '拉取中...' : '从云端拉取'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={syncBusy !== null}
                      onClick={() => void handleSyncPush()}
                      className="tg-btn-primary"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>{syncBusy === 'push' ? '推送中...' : '推送到云端'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {tab === 'shortcuts' && (
              <div className="space-y-3">
                <div className="apple-inset-group">
                  {getAppShortcuts(platform).map((item) => (
                    <div
                      key={item.id}
                      className="apple-inset-row px-4 py-2.5 flex items-center justify-between gap-4"
                    >
                      <div>
                        <div className="text-[12.5px] text-apple-text">{item.label}</div>
                        <div className="text-[11px] text-apple-tertiary">
                          {item.category}
                          {item.hint ? ` · ${item.hint}` : ''}
                        </div>
                      </div>
                      <kbd className="px-2 py-1 rounded-[5px] bg-apple-control border border-[var(--border)] font-mono text-[11px] text-apple-text shrink-0">
                        {formatShortcut(item.keys, platform)}
                      </kbd>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'security' && (
              <div className="space-y-5">
                <div className="apple-inset-group p-4 space-y-3">
                  <div>
                    <div className="text-[13px] font-semibold text-apple-text">
                      主密码保护 (AES-256-GCM + Argon2id)
                    </div>
                    <div className="text-[11.5px] text-apple-secondary mt-0.5">
                      {vaultState.hasMasterPassword
                        ? '当前保险库已启用主密码加密锁定。'
                        : '设置主密码后，启动应用或锁定后需要验证密码才能解密凭据。'}
                    </div>
                  </div>

                  {vaultState.hasMasterPassword && (
                    <input
                      type="password"
                      value={curPass}
                      onChange={(e) => setCurPass(e.target.value)}
                      placeholder="当前主密码"
                      className="tg-input w-full !h-[30px]"
                    />
                  )}
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="password"
                      value={newPass}
                      onChange={(e) => setNewPass(e.target.value)}
                      placeholder="新主密码（留空可取消）"
                      className="tg-input !h-[30px]"
                    />
                    <input
                      type="password"
                      value={confirmPass}
                      onChange={(e) => setConfirmPass(e.target.value)}
                      placeholder="确认新密码"
                      className="tg-input !h-[30px]"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleSaveMasterPassword()}
                      className="tg-btn-primary"
                    >
                      {vaultState.hasMasterPassword ? '更新主密码' : '启用主密码保护'}
                    </button>
                  </div>
                </div>

                <div className="apple-inset-group p-4 space-y-3">
                  <div>
                    <div className="text-[13px] font-semibold text-apple-text">
                      加密保险库备份与恢复 (.tgod)
                    </div>
                    <div className="text-[11.5px] text-apple-secondary mt-0.5">
                      本地存储路径：
                      <span className="font-mono">{vaultState.vaultPath || '~/.termgod'}</span>
                    </div>
                  </div>

                  <input
                    type="password"
                    value={exportPass}
                    onChange={(e) => setExportPass(e.target.value)}
                    placeholder="备份文件加密口令"
                    className="tg-input w-full !h-[30px]"
                  />

                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => void handleExport()} className="tg-btn">
                      <Download className="w-3.5 h-3.5" />
                      <span>导出加密 .tgod 备份</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => importFileRef.current?.click()}
                      className="tg-btn"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>导入 .tgod 备份</span>
                    </button>
                    <input
                      ref={importFileRef}
                      type="file"
                      accept=".tgod,.json"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleImportFile(file);
                        e.target.value = '';
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
