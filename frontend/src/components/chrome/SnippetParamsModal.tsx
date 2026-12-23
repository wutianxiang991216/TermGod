import { useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Play, Terminal, X } from 'lucide-react';
import { extractTemplateVars, resolveTemplateCommand } from '@/lib/snippetTemplate';
import { useUIStore } from '@/store/uiStore';

export function SnippetParamsModal() {
  const dialog = useUIStore((s) => s.snippetParamDialog);
  const closeDialog = useUIStore((s) => s.closeSnippetParamDialog);

  const vars = useMemo(
    () => (dialog ? extractTemplateVars(dialog.command) : []),
    [dialog]
  );

  const [values, setValues] = useState<Record<string, string>>({});
  const firstInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!dialog) return;
    const init: Record<string, string> = {};
    for (const v of extractTemplateVars(dialog.command)) {
      init[v.name] = v.defaultValue;
    }
    setValues(init);
    window.setTimeout(() => firstInputRef.current?.focus(), 30);
  }, [dialog]);

  const resolvedCommand = useMemo(
    () => (dialog ? resolveTemplateCommand(dialog.command, values) : ''),
    [dialog, values]
  );

  useEffect(() => {
    if (!dialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDialog();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dialog, closeDialog]);

  if (!dialog) return null;

  const handleConfirm = () => {
    const cmd = resolvedCommand;
    const cb = dialog.onConfirm;
    closeDialog();
    cb(cmd);
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-[var(--bg-backdrop)] flex items-center justify-center p-4"
      onMouseDown={closeDialog}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-[520px] tg-glass rounded-[12px] overflow-hidden animate-apple-sheet bg-[var(--bg-surface)]"
      >
        <div
          className="h-[42px] px-4 flex items-center justify-between"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Code2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <h2 className="text-[13px] font-semibold text-[var(--text-primary)] truncate">
              填写参数 · {dialog.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeDialog}
            className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-toolbar-hover)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleConfirm();
          }}
          className="p-4 space-y-4"
        >
          <div className="apple-inset-group">
            {vars.map((v, idx) => (
              <div key={v.name} className="apple-inset-row px-3 py-2 flex items-center gap-3">
                <label className="w-[128px] text-[12px] font-medium text-[var(--text-secondary)] font-mono truncate shrink-0">
                  {v.name}
                </label>
                <input
                  ref={idx === 0 ? firstInputRef : undefined}
                  type="text"
                  value={values[v.name] ?? ''}
                  onChange={(e) =>
                    setValues((prev) => ({
                      ...prev,
                      [v.name]: e.target.value,
                    }))
                  }
                  placeholder={v.defaultValue ? `默认: ${v.defaultValue}` : `输入 ${v.name}`}
                  className="flex-1 bg-transparent text-[12.5px] font-mono text-[var(--text-primary)] outline-none"
                />
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)] px-0.5">
              实时命令预览
            </div>
            <pre
              className="p-2.5 rounded-[7px] font-mono text-[12px] text-[var(--text-primary)] overflow-x-auto whitespace-pre-wrap break-all"
              style={{
                background: 'var(--bg-panel)',
                border: '1px solid var(--border-light)',
              }}
            >
              {resolvedCommand}
            </pre>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={closeDialog} className="tg-btn">
              取消
            </button>
            <button type="submit" className="tg-btn-primary">
              {dialog.autoExecute ? (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>填入参数并执行</span>
                </>
              ) : (
                <>
                  <Terminal className="w-3.5 h-3.5" />
                  <span>填入终端输入框</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
