import { useEffect, useMemo, useState } from 'react';
import { Check, Code2, Copy, Pencil, Play, Plus, Search, Trash2, X } from 'lucide-react';
import { extractTemplateVars } from '@/lib/snippetTemplate';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { Snippet } from '@/types';

export function SnippetsView() {
  const snippets = useVaultStore((s) => s.snippets);
  const saveSnippet = useVaultStore((s) => s.saveSnippet);
  const deleteSnippet = useVaultStore((s) => s.deleteSnippet);

  const inspector = useUIStore((s) => s.inspector);
  const openInspector = useUIStore((s) => s.openInspector);
  const closeInspector = useUIStore((s) => s.closeInspector);
  const openSnippetParamDialog = useUIStore((s) => s.openSnippetParamDialog);
  const addToast = useUIStore((s) => s.addToast);

  const sendSnippetToActivePane = useWorkspaceStore((s) => s.sendSnippetToActivePane);
  const tabs = useWorkspaceStore((s) => s.tabs);

  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isEditing = inspector?.type === 'snippet';
  const existing =
    isEditing && inspector.id ? snippets.find((s) => s.id === inspector.id) : undefined;

  const [name, setName] = useState('');
  const [group, setGroup] = useState('通用');
  const [command, setCommand] = useState('');
  const [description, setDescription] = useState('');
  const [autoExecute, setAutoExecute] = useState(true);

  useEffect(() => {
    if (!isEditing) return;
    setName(existing?.name ?? '');
    setGroup(existing?.group ?? '通用');
    setCommand(existing?.command ?? '');
    setDescription(existing?.description ?? '');
    setAutoExecute(existing?.autoExecute ?? true);
  }, [isEditing, existing]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = snippets.filter((s) => {
      if (!q) return true;
      return `${s.name} ${s.command} ${s.group} ${s.description ?? ''}`.toLowerCase().includes(q);
    });
    const map = new Map<string, Snippet[]>();
    for (const s of filtered) {
      const grp = s.group || '通用';
      const arr = map.get(grp) ?? [];
      arr.push(s);
      map.set(grp, arr);
    }
    return Array.from(map.entries());
  }, [snippets, query]);

  const dispatchSnippetCommand = (snip: Snippet, cmd: string) => {
    const sent = sendSnippetToActivePane(cmd, snip.autoExecute);
    if (sent) {
      addToast({
        title: snip.autoExecute ? '已执行命令片段' : '已粘贴到终端',
        message: snip.name,
        variant: 'success',
      });
    } else {
      addToast({
        title: '未打开活跃终端',
        message:
          tabs.some((t) => t.kind === 'terminal')
            ? '请先选中一个终端窗格。'
            : '请先打开本地终端或 SSH 会话再执行命令片段。',
        variant: 'warning',
      });
    }
  };

  const handleRun = (snip: Snippet) => {
    const vars = extractTemplateVars(snip.command);
    if (vars.length > 0) {
      openSnippetParamDialog({
        command: snip.command,
        title: snip.name,
        autoExecute: snip.autoExecute,
        onConfirm: (resolvedCommand) => {
          dispatchSnippetCommand(snip, resolvedCommand);
        },
      });
      return;
    }
    dispatchSnippetCommand(snip, snip.command);
  };

  const handleCopy = async (snip: Snippet) => {
    await navigator.clipboard.writeText(snip.command);
    setCopiedId(snip.id);
    setTimeout(() => setCopiedId((cur) => (cur === snip.id ? null : cur)), 1600);
  };

  const handleSave = async () => {
    if (!name.trim() || !command.trim()) {
      addToast({ title: '请填写片段名称和命令内容', variant: 'warning' });
      return;
    }
    await saveSnippet({
      ...(existing ? { id: existing.id } : {}),
      name: name.trim(),
      group: group.trim() || '通用',
      command: command.trim(),
      description: description.trim() || undefined,
      autoExecute,
    });
    closeInspector();
    addToast({ title: existing ? '命令片段已更新' : '命令片段已保存', variant: 'success' });
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--bg-surface)]">
      <div
        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0"
        style={{ background: 'var(--bg-panel)', borderBottom: '1px solid var(--border)' }}
      >
        <div>
          <h1 className="text-[14px] font-semibold tracking-tight text-apple-text">命令片段库</h1>
          <p className="text-[11.5px] text-apple-secondary">
            一键发送或广播常用运维脚本到当前终端窗格
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-apple-tertiary absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="过滤命令片段..."
              className="tg-input !w-[210px] !pl-8 !pr-3"
            />
          </div>
          <button
            type="button"
            onClick={() => openInspector({ type: 'snippet', isNew: true })}
            className="tg-btn-primary"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建片段</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {grouped.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center max-w-[360px] mx-auto">
            <div className="w-11 h-11 rounded-[12px] bg-apple-accentSoft text-apple-accent flex items-center justify-center mb-3">
              <Code2 className="w-5 h-5" />
            </div>
            <h3 className="text-[14px] font-semibold text-apple-text">暂无命令片段</h3>
            <p className="text-[12px] text-apple-secondary mt-1">
              保存高频使用的磁盘检查、Docker 排查或部署命令，随时一键执行。
            </p>
          </div>
        ) : (
          grouped.map(([groupName, list]) => (
            <section key={groupName} className="space-y-2">
              <h2 className="text-[11.5px] font-semibold uppercase tracking-wider text-apple-secondary">
                {groupName} ({list.length})
              </h2>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {list.map((snip) => (
                  <div
                    key={snip.id}
                    className="apple-card rounded-[10px] p-3.5 flex flex-col justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-[13px] font-semibold text-apple-text">
                              {snip.name}
                            </h3>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                                snip.autoExecute
                                  ? 'bg-apple-green/15 text-apple-green'
                                  : 'bg-apple-control text-apple-secondary'
                              }`}
                            >
                              {snip.autoExecute ? '自动执行' : '仅粘贴'}
                            </span>
                          </div>
                          {snip.description && (
                            <p className="text-[11.5px] text-apple-secondary mt-0.5">
                              {snip.description}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openInspector({ type: 'snippet', id: snip.id })}
                            className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-tertiary hover:text-apple-text hover:bg-apple-hover"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteSnippet(snip.id)}
                            className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-tertiary hover:text-apple-red hover:bg-apple-red/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <pre className="mt-2 p-2.5 rounded-[7px] bg-[var(--bg-panel)] border border-[var(--border-light)] font-mono text-[11.5px] text-apple-text overflow-x-auto whitespace-pre-wrap break-all">
                        {snip.command}
                      </pre>
                    </div>

                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopy(snip)}
                        className="tg-btn"
                      >
                        {copiedId === snip.id ? (
                          <>
                            <Check className="w-3 h-3 text-apple-green" />
                            <span>已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>复制</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRun(snip)}
                        className="tg-btn-primary"
                      >
                        <Play className="w-3 h-3" />
                        <span>在终端执行</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))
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
                {existing ? '编辑命令片段' : '新建命令片段'}
              </h2>
              <button
                type="button"
                onClick={closeInspector}
                className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-secondary hover:bg-apple-hover"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[12px] text-apple-secondary block mb-1">片段名称</label>
                <input
                  type="text"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="检查磁盘占用"
                  className="tg-input w-full !h-[30px]"
                />
              </div>
              <div>
                <label className="text-[12px] text-apple-secondary block mb-1">分类</label>
                <input
                  type="text"
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  placeholder="系统诊断"
                  className="tg-input w-full !h-[30px]"
                />
              </div>
            </div>

            <div>
              <label className="text-[12px] text-apple-secondary block mb-1">命令内容</label>
              <textarea
                rows={4}
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="df -h && lsblk"
                className="apple-input w-full !h-auto p-2.5 text-[12px] font-mono"
              />
            </div>

            <div>
              <label className="text-[12px] text-apple-secondary block mb-1">说明（可选）</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="简要用途说明..."
                className="tg-input w-full !h-[30px]"
              />
            </div>

            <label className="flex items-center justify-between py-1 cursor-pointer">
              <span className="text-[12px] text-apple-text">自动执行（发送后自动追加回车）</span>
              <input
                type="checkbox"
                checked={autoExecute}
                onChange={(e) => setAutoExecute(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)]"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={closeInspector} className="tg-btn">
                取消
              </button>
              <button type="button" onClick={() => void handleSave()} className="tg-btn-primary">
                保存片段
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
