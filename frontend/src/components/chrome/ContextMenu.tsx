import { useEffect, useRef } from 'react';
import { useUIStore } from '@/store/uiStore';

export function ContextMenu() {
  const menu = useUIStore((s) => s.contextMenu);
  const hideContextMenu = useUIStore((s) => s.hideContextMenu);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        hideContextMenu();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideContextMenu();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('blur', hideContextMenu);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('blur', hideContextMenu);
    };
  }, [menu, hideContextMenu]);

  if (!menu) return null;

  const estimatedWidth = 210;
  const estimatedHeight = menu.items.length * 30 + 12;
  const clampedX = Math.min(menu.x, window.innerWidth - estimatedWidth - 8);
  const clampedY = Math.min(menu.y, window.innerHeight - estimatedHeight - 8);

  return (
    <div
      ref={ref}
      role="menu"
      style={{ left: Math.max(8, clampedX), top: Math.max(8, clampedY) }}
      className="fixed z-[100] min-w-[196px] p-1 tg-menu-glass rounded-[10px] animate-apple-sheet select-none"
    >
      {menu.items.map((item) =>
        item.separator ? (
          <div key={item.id} className="my-1 border-t border-apple-separator" />
        ) : (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            onClick={() => {
              hideContextMenu();
              item.onSelect();
            }}
            className={`w-full px-2.5 py-1.5 rounded-[5px] flex items-center justify-between gap-4 text-[12.5px] text-left transition-colors ${
              item.disabled
                ? 'opacity-40 cursor-not-allowed text-apple-tertiary'
                : item.danger
                  ? 'text-apple-red hover:bg-apple-red hover:text-white'
                  : 'text-apple-text hover:bg-[var(--accent)] hover:text-white'
            }`}
          >
            <span>{item.label}</span>
            {item.shortcut && (
              <span className="text-[11px] font-mono opacity-70">{item.shortcut}</span>
            )}
          </button>
        )
      )}
    </div>
  );
}
