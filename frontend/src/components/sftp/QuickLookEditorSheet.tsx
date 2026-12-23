import { useCallback, useEffect, useState } from 'react';
import { FileCode2, Loader2, Save, X } from 'lucide-react';
import { backend } from '@/lib/backend';
import { formatShortcut } from '@/lib/shortcuts';
import { useUIStore } from '@/store/uiStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { SFTPEntry } from '@/types';
import { formatBytes } from './sftpUtils';

export interface QuickLookEditorSheetProps {
  sftpId: string;
  entry: SFTPEntry | null;
  onClose: () => void;
  onSaved: () => void;
}

export function QuickLookEditorSheet({
  sftpId,
  entry,
  onClose,
  onSaved,
}: QuickLookEditorSheetProps) {
  const platform = useWorkspaceStore((s) => s.platform);
  const addToast = useUIStore((s) => s.addToast);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [savedContent, setSavedContent] = useState('');

  useEffect(() => {
    if (!entry) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setContent('');
    setSavedContent('');

    void backend
      .sftpReadFile(sftpId, entry.path)
      .then((text) => {
        if (cancelled) return;
        setContent(text);
        setSavedContent(text);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sftpId, entry]);

  const isDirty = content !== savedContent;

  const handleSave = useCallback(async () => {
    if (!entry || loading || saving || error || !isDirty) return;
    setSaving(true);
    try {
      await backend.sftpWriteFile(sftpId, entry.path, content);
      setSavedContent(content);
      addToast({
        title: 'File Saved',
        message: entry.name,
        variant: 'success',
      });
      onSaved();
    } catch (err) {
      addToast({
        title: 'Save Failed',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      setSaving(false);
    }
  }, [entry, loading, saving, error, isDirty, sftpId, content, addToast, onSaved]);

  useEffect(() => {
    if (!entry) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      const mod = platform === 'darwin' ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [entry, platform, handleSave, onClose]);

  if (!entry) return null;

  const lineCount = content ? content.split(/\r?\n/).length : 0;

  return (
    <div
      className="fixed inset-0 z-[75] bg-[var(--bg-backdrop)] backdrop-blur-sm flex items-center justify-center p-5"
      onMouseDown={onClose}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-[820px] h-[76vh] apple-vibrancy-sheet rounded-[14px] border border-[var(--border-glass)] shadow-apple-sheet flex flex-col overflow-hidden animate-apple-sheet"
      >
        {/* Header */}
        <div className="h-[46px] px-4 border-b border-apple-separator flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-[7px] bg-apple-accentSoft text-apple-accent flex items-center justify-center shrink-0">
              <FileCode2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[13.5px] font-semibold text-apple-text truncate">
                  {entry.name}
                </span>
                {isDirty && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full text-[10.5px] font-medium bg-apple-orange/15 text-apple-orange">
                    <span className="w-1.5 h-1.5 rounded-full bg-apple-orange" />
                    Edited
                  </span>
                )}
              </div>
              <div className="text-[11px] font-mono text-apple-secondary truncate">
                {entry.path}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading || saving || Boolean(error) || !isDirty}
              onClick={() => void handleSave()}
              className="apple-btn-primary h-[29px] px-3 text-[12px] inline-flex items-center gap-1.5"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Save</span>
              <kbd className="text-[10px] font-mono opacity-80">
                {formatShortcut({ mod: true, key: 's' }, platform)}
              </kbd>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Preview"
              className="w-7 h-7 rounded-[7px] flex items-center justify-center text-apple-secondary hover:bg-apple-hover hover:text-apple-text"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Editor Body */}
        <div className="flex-1 min-h-0 flex flex-col p-3">
          {loading ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-[12.5px] text-apple-secondary">
              <Loader2 className="w-5 h-5 animate-spin text-apple-accent" />
              <span>Loading remote file...</span>
            </div>
          ) : error ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center px-6">
              <div className="text-[13.5px] font-semibold text-apple-red">
                Unable to Open File
              </div>
              <div className="text-[12px] text-apple-secondary max-w-[420px]">{error}</div>
            </div>
          ) : (
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              spellCheck={false}
              autoFocus
              className="flex-1 w-full resize-none rounded-[10px] bg-apple-bg/80 border border-apple-separator p-3.5 font-mono text-[12.5px] leading-[1.55] text-apple-text outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-ring)]"
            />
          )}
        </div>

        {/* Footer */}
        <div className="h-[30px] px-4 border-t border-apple-separator flex items-center justify-between text-[11px] text-apple-tertiary bg-apple-control/30 shrink-0">
          <span>
            {lineCount} {lineCount === 1 ? 'line' : 'lines'} · {formatBytes(content.length)} (original{' '}
            {formatBytes(entry.size)})
          </span>
          <span>ESC to close · {formatShortcut({ mod: true, key: 's' }, platform)} to save</span>
        </div>
      </div>
    </div>
  );
}
