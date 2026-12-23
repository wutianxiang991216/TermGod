import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';

const GROUP_COLORS = [
  '#007aff',
  '#28cd41',
  '#ff9500',
  '#ff3b30',
  '#af52de',
  '#ff2d55',
  '#0097a7',
  '#6e6e73',
];

export function GroupModal() {
  const inspector = useUIStore((s) => s.inspector);
  const closeInspector = useUIStore((s) => s.closeInspector);
  const addToast = useUIStore((s) => s.addToast);

  const groups = useVaultStore((s) => s.groups);
  const saveGroup = useVaultStore((s) => s.saveGroup);
  const deleteGroup = useVaultStore((s) => s.deleteGroup);

  const isOpen = inspector?.type === 'group';
  const existing = isOpen && inspector.id ? groups.find((g) => g.id === inspector.id) : undefined;

  const [name, setName] = useState('');
  const [color, setColor] = useState('#007aff');

  useEffect(() => {
    if (!isOpen) return;
    setName(existing?.name ?? '');
    setColor(existing?.color ?? '#007aff');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeInspector();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, existing, closeInspector]);

  if (!isOpen) return null;

  const handleSave = async () => {
    if (!name.trim()) return;
    await saveGroup({ ...(existing ? { id: existing.id } : {}), name: name.trim(), color });
    closeInspector();
    addToast({
      title: existing ? '分组已更新' : '分组已创建',
      message: name.trim(),
      variant: 'success',
    });
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-[var(--bg-backdrop)] flex items-center justify-center p-4"
      onMouseDown={closeInspector}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-[360px] tg-glass rounded-[12px] p-5 animate-apple-sheet space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-apple-text">
            {existing ? '编辑主机分组' : '新建主机分组'}
          </h2>
          <button
            type="button"
            onClick={closeInspector}
            className="w-6 h-6 rounded-[6px] flex items-center justify-center text-apple-secondary hover:bg-apple-hover"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="text-[12px] text-apple-secondary block mb-1">分组名称</label>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSave();
              }}
              placeholder="例如：生产环境集群"
              className="tg-input w-full !h-[30px]"
            />
          </div>

          <div>
            <label className="text-[12px] text-apple-secondary block mb-1.5">分组标识色</label>
            <div className="flex items-center gap-2.5">
              {GROUP_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-5 h-5 rounded-full transition-transform ${
                    color === c ? 'ring-2 ring-offset-2 ring-apple-text scale-110' : ''
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="pt-2 flex items-center justify-between">
          {existing ? (
            <button
              type="button"
              onClick={() => {
                void deleteGroup(existing.id);
                closeInspector();
              }}
              className="h-[26px] px-2.5 rounded-[6px] text-[12px] text-apple-red hover:bg-apple-red/10 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>删除分组</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button type="button" onClick={closeInspector} className="tg-btn">
              取消
            </button>
            <button type="button" onClick={() => void handleSave()} className="tg-btn-primary">
              {existing ? '保存' : '创建分组'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
