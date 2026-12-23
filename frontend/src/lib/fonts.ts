import type { AppSettings } from '@/types';

export interface FontPresetOption {
  id: string;
  label: string;
  value: string;
}

export const DEFAULT_UI_FONT_FAMILY =
  '"Microsoft YaHei UI", "PingFang SC", "Segoe UI Variable Text", -apple-system, BlinkMacSystemFont, sans-serif';

export const DEFAULT_UI_FONT_SIZE = 13;

export const DEFAULT_MONO_FONT_FAMILY =
  '"SF Mono", "JetBrains Mono", "Cascadia Code", Consolas, monospace';

export const UI_FONT_PRESETS: FontPresetOption[] = [
  {
    id: 'yahei-default',
    label: '微软雅黑 UI (默认)',
    value: DEFAULT_UI_FONT_FAMILY,
  },
  {
    id: 'pingfang-noto',
    label: '苹方 / 思源黑体',
    value: '"PingFang SC", "Noto Sans SC", "Source Han Sans SC", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: 'harmony',
    label: 'HarmonyOS Sans',
    value: '"HarmonyOS Sans SC", "HarmonyOS Sans", "PingFang SC", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: 'misans',
    label: 'MiSans',
    value: '"MiSans", "PingFang SC", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: 'segoe',
    label: 'Segoe UI Variable',
    value: '"Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: 'inter',
    label: 'Inter (现代无衬线)',
    value: '"Inter", "PingFang SC", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: 'sarasa',
    label: '更纱黑体 (Sarasa Gothic)',
    value: '"Sarasa UI SC", "Sarasa Gothic SC", "PingFang SC", "Microsoft YaHei UI", sans-serif',
  },
  {
    id: 'system-native',
    label: '系统原生默认',
    value: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Segoe UI Variable Text", "Microsoft YaHei UI", system-ui, sans-serif',
  },
];

export const MONO_FONT_PRESETS: FontPresetOption[] = [
  {
    id: 'cascadia',
    label: 'Cascadia Code',
    value: '"Cascadia Code", "Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace',
  },
  {
    id: 'jetbrains',
    label: 'JetBrains Mono',
    value: '"JetBrains Mono", "Cascadia Code", Consolas, "Microsoft YaHei UI", monospace',
  },
  {
    id: 'sf-mono',
    label: 'SF Mono',
    value: '"SF Mono", "JetBrains Mono", Menlo, Consolas, monospace',
  },
  {
    id: 'maple',
    label: 'Maple Mono',
    value: '"Maple Mono SC NF", "Maple Mono", "JetBrains Mono", Consolas, monospace',
  },
  {
    id: 'fira',
    label: 'Fira Code',
    value: '"Fira Code", "JetBrains Mono", Consolas, "Microsoft YaHei UI", monospace',
  },
  {
    id: 'sarasa-mono',
    label: '更纱等宽 (Sarasa Mono SC)',
    value: '"Sarasa Mono SC", "Sarasa Term SC", "JetBrains Mono", Consolas, monospace',
  },
  {
    id: 'consolas-menlo',
    label: 'Consolas / Menlo',
    value: 'Consolas, Menlo, Monaco, "Courier New", monospace',
  },
];

export function formatFontOptionValue(fontName: string, kind: 'ui' | 'mono'): string {
  const clean = fontName.trim();
  if (!clean) {
    return kind === 'ui' ? DEFAULT_UI_FONT_FAMILY : DEFAULT_MONO_FONT_FAMILY;
  }
  if (clean.includes(',')) {
    return clean;
  }
  const safeName = clean.replace(/"/g, '');
  const quoted = /^[a-zA-Z0-9_-]+$/.test(safeName) ? safeName : `"${safeName}"`;
  return kind === 'ui'
    ? `${quoted}, "PingFang SC", "Microsoft YaHei UI", sans-serif`
    : `${quoted}, Consolas, "Courier New", monospace`;
}

export function clampUIFontSize(size?: number): number {
  if (!Number.isFinite(size)) return DEFAULT_UI_FONT_SIZE;
  return Math.min(16, Math.max(11, Math.round(size as number)));
}

export function applyTypographySettings(
  settings: Partial<Pick<AppSettings, 'uiFontFamily' | 'uiFontSize' | 'fontFamily'>>
): void {
  if (typeof document === 'undefined') return;
  const rootStyle = document.documentElement.style;
  const uiFont = settings.uiFontFamily?.trim() || DEFAULT_UI_FONT_FAMILY;
  const uiSize = clampUIFontSize(settings.uiFontSize);
  const monoFont = settings.fontFamily?.trim() || DEFAULT_MONO_FONT_FAMILY;

  rootStyle.setProperty('--font-ui', uiFont);
  rootStyle.setProperty('--font-ui-size', `${uiSize}px`);
  rootStyle.setProperty('--font-mono', monoFont);
}
