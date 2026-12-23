import { AlertCircle, ArrowDownToLine, ArrowUpFromLine, CheckCircle2, Trash2 } from 'lucide-react';
import type { TransferProgress } from '@/types';
import { formatBytes } from './sftpUtils';

export interface TransfersPopoverProps {
  transfers: TransferProgress[];
  onClearCompleted: () => void;
}

export function TransfersPopover({ transfers, onClearCompleted }: TransfersPopoverProps) {
  const hasCompleted = transfers.some((t) => t.done);

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      className="w-[340px] max-h-[380px] flex flex-col tg-glass rounded-[10px] overflow-hidden tg-sheet-in"
    >
      <div className="px-3.5 py-2 border-b border-[var(--border)] flex items-center justify-between bg-apple-panel/60">
        <span className="text-[12.5px] font-semibold text-apple-text">传输队列</span>
        {hasCompleted && (
          <button
            type="button"
            onClick={onClearCompleted}
            className="text-[11.5px] text-apple-accent hover:underline inline-flex items-center gap-1"
          >
            <Trash2 className="w-3 h-3" />
            <span>清空已完成</span>
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {transfers.length === 0 ? (
          <div className="py-8 text-center text-[12px] text-apple-secondary">
            暂无活动或历史文件传输
          </div>
        ) : (
          transfers.map((xfer) => {
            const pct =
              xfer.total > 0
                ? Math.min(100, Math.round((xfer.transferred / xfer.total) * 100))
                : xfer.done
                  ? 100
                  : 0;
            const isUpload = xfer.direction === 'upload';

            return (
              <div
                key={xfer.transferId}
                className="p-2.5 rounded-[7px] bg-apple-surface border border-[var(--border)] space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={`w-6 h-6 rounded-[5px] flex items-center justify-center shrink-0 ${
                        xfer.error
                          ? 'bg-apple-red/15 text-apple-red'
                          : xfer.done
                            ? 'bg-apple-green/15 text-apple-green'
                            : 'bg-apple-accentSoft text-apple-accent'
                      }`}
                    >
                      {isUpload ? (
                        <ArrowUpFromLine className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium text-apple-text truncate">
                        {xfer.fileName}
                      </div>
                      <div className="text-[10.5px] font-mono text-apple-tertiary truncate">
                        {isUpload ? `→ ${xfer.remotePath}` : `← ${xfer.localPath}`}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 flex items-center gap-1">
                    {xfer.error ? (
                      <AlertCircle className="w-3.5 h-3.5 text-apple-red" />
                    ) : xfer.done ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-apple-green" />
                    ) : (
                      <span className="text-[11px] font-mono tabular-nums text-apple-secondary">
                        {pct}%
                      </span>
                    )}
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-[4px] w-full rounded-full bg-apple-control overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-150 ${
                      xfer.error
                        ? 'bg-apple-red'
                        : xfer.done
                          ? 'bg-apple-green'
                          : 'bg-[var(--accent)]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[10.5px] text-apple-secondary tabular-nums">
                  <span>
                    {xfer.error
                      ? xfer.error
                      : xfer.done
                        ? `已完成 · ${formatBytes(xfer.total || xfer.transferred)}`
                        : `${formatBytes(xfer.transferred)} / ${formatBytes(xfer.total)}`}
                  </span>
                  <span>{isUpload ? '上传' : '下载'}</span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
