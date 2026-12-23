import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useUIStore } from '@/store/uiStore';

export function ToastContainer() {
  const toasts = useUIStore((s) => s.toasts);
  const removeToast = useUIStore((s) => s.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-9 right-4 z-[90] flex flex-col gap-2 max-w-[340px] w-full pointer-events-none">
      {toasts.map((toast) => {
        const Icon =
          toast.variant === 'success'
            ? CheckCircle2
            : toast.variant === 'error'
              ? AlertCircle
              : toast.variant === 'warning'
                ? TriangleAlert
                : Info;

        const iconColor =
          toast.variant === 'success'
            ? 'text-apple-green'
            : toast.variant === 'error'
              ? 'text-apple-red'
              : toast.variant === 'warning'
                ? 'text-apple-orange'
                : 'text-apple-accent';

        return (
          <div
            key={toast.id}
            className="pointer-events-auto animate-apple-toast apple-vibrancy-sheet rounded-[11px] border border-[var(--border-glass)] shadow-apple-lg px-3.5 py-2.5 flex items-start gap-2.5"
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${iconColor}`} />
            <div className="flex-1 min-w-0">
              <div className="text-[12.5px] font-semibold text-apple-text leading-snug">
                {toast.title}
              </div>
              {toast.message && (
                <div className="text-[11.5px] text-apple-secondary mt-0.5 break-words leading-snug">
                  {toast.message}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => removeToast(toast.id)}
              className="w-5 h-5 rounded-[5px] flex items-center justify-center text-apple-tertiary hover:text-apple-text hover:bg-apple-hover shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
