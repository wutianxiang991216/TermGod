import type { PlatformOS } from '@/types';

export interface ShortcutKeyDef {
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  key: string;
}

export type ActionShortcutId =
  | 'command-palette'
  | 'toggle-sidebar'
  | 'open-settings'
  | 'new-local-terminal'
  | 'close-tab'
  | 'split-vertical'
  | 'split-horizontal'
  | 'find-terminal'
  | 'copy-terminal'
  | 'paste-terminal'
  | 'toggle-broadcast'
  | 'new-host'
  | 'lock-vault';

export function detectPlatform(): PlatformOS {
  if (typeof navigator === 'undefined') return 'linux';
  const ua = navigator.userAgent.toLowerCase();
  const plat = (
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    ''
  ).toLowerCase();
  if (plat.includes('mac') || ua.includes('macintosh') || ua.includes('mac os')) {
    return 'darwin';
  }
  if (plat.includes('win') || ua.includes('windows')) {
    return 'windows';
  }
  return 'linux';
}

export function isMacPlatform(platform?: PlatformOS): boolean {
  return (platform ?? detectPlatform()) === 'darwin';
}

export function formatShortcut(keys: ShortcutKeyDef, platform?: PlatformOS): string {
  const mac = isMacPlatform(platform);
  const parts: string[] = [];
  if (keys.mod) parts.push(mac ? '⌘' : 'Ctrl');
  if (keys.alt) parts.push(mac ? '⌥' : 'Alt');
  if (keys.shift) parts.push(mac ? '⇧' : 'Shift');
  parts.push(keys.key.toUpperCase());
  return mac ? parts.join('') : parts.join('+');
}

export function getShortcutForPlatform(
  id: ActionShortcutId,
  platform?: PlatformOS
): ShortcutKeyDef {
  const mac = isMacPlatform(platform);

  if (mac) {
    switch (id) {
      case 'command-palette':
        return { mod: true, key: 'k' };
      case 'toggle-sidebar':
        return { mod: true, shift: true, key: 's' };
      case 'open-settings':
        return { mod: true, key: ',' };
      case 'new-local-terminal':
        return { mod: true, key: 't' };
      case 'close-tab':
        return { mod: true, key: 'w' };
      case 'split-vertical':
        return { mod: true, key: 'd' };
      case 'split-horizontal':
        return { mod: true, shift: true, key: 'd' };
      case 'find-terminal':
        return { mod: true, key: 'f' };
      case 'copy-terminal':
        return { mod: true, key: 'c' };
      case 'paste-terminal':
        return { mod: true, key: 'v' };
      case 'toggle-broadcast':
        return { mod: true, shift: true, key: 'b' };
      case 'new-host':
        return { mod: true, key: 'n' };
      case 'lock-vault':
        return { mod: true, key: 'l' };
    }
  }

  switch (id) {
    case 'command-palette':
      return { mod: true, shift: true, key: 'p' };
    case 'toggle-sidebar':
      return { mod: true, shift: true, key: 's' };
    case 'open-settings':
      return { mod: true, key: ',' };
    case 'new-local-terminal':
      return { mod: true, shift: true, key: 't' };
    case 'close-tab':
      return { mod: true, shift: true, key: 'w' };
    case 'split-vertical':
      return { mod: true, shift: true, key: 'd' };
    case 'split-horizontal':
      return { mod: true, shift: true, key: 'e' };
    case 'find-terminal':
      return { mod: true, shift: true, key: 'f' };
    case 'copy-terminal':
      return { mod: true, key: 'c' };
    case 'paste-terminal':
      return { mod: true, key: 'v' };
    case 'toggle-broadcast':
      return { mod: true, shift: true, key: 'b' };
    case 'new-host':
      return { mod: true, key: 'n' };
    case 'lock-vault':
      return { mod: true, alt: true, key: 'l' };
  }
}

export function formatActionShortcut(id: ActionShortcutId, platform?: PlatformOS): string {
  return formatShortcut(getShortcutForPlatform(id, platform), platform);
}

export function matchesModShortcut(
  e: KeyboardEvent,
  key: string,
  options?: { shift?: boolean; alt?: boolean; platform?: PlatformOS }
): boolean {
  const mac = isMacPlatform(options?.platform);
  const modPressed = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!modPressed) return false;
  if (Boolean(options?.shift) !== e.shiftKey) return false;
  if (Boolean(options?.alt) !== e.altKey) return false;
  return e.key.toLowerCase() === key.toLowerCase();
}

export interface ShortcutItem {
  id: ActionShortcutId;
  label: string;
  category: '导航' | '工作区' | '终端' | '保险库';
  keys: ShortcutKeyDef;
  hint?: string;
}

export function getAppShortcuts(platform?: PlatformOS): ShortcutItem[] {
  const mac = isMacPlatform(platform);
  return [
    {
      id: 'command-palette',
      label: '打开命令面板 / 快速搜索',
      category: '导航',
      keys: getShortcutForPlatform('command-palette', platform),
      hint: mac ? undefined : '工作区中也可按 Ctrl+K',
    },
    {
      id: 'toggle-sidebar',
      label: '显示 / 隐藏左侧边栏',
      category: '导航',
      keys: getShortcutForPlatform('toggle-sidebar', platform),
    },
    {
      id: 'open-settings',
      label: '打开偏好设置',
      category: '导航',
      keys: getShortcutForPlatform('open-settings', platform),
    },
    {
      id: 'new-local-terminal',
      label: '新建本地终端标签页',
      category: '工作区',
      keys: getShortcutForPlatform('new-local-terminal', platform),
      hint: mac ? undefined : '工作区中也可按 Ctrl+T',
    },
    {
      id: 'close-tab',
      label: '关闭当前标签页或分屏窗格',
      category: '工作区',
      keys: getShortcutForPlatform('close-tab', platform),
      hint: mac ? undefined : '工作区中也可按 Ctrl+W',
    },
    {
      id: 'split-vertical',
      label: '向右纵分屏（左右拆分）',
      category: '终端',
      keys: getShortcutForPlatform('split-vertical', platform),
      hint: mac ? undefined : '也可按 Alt+Shift+D',
    },
    {
      id: 'split-horizontal',
      label: '向下横分屏（上下拆分）',
      category: '终端',
      keys: getShortcutForPlatform('split-horizontal', platform),
      hint: mac ? undefined : '也可按 Alt+Shift+H',
    },
    {
      id: 'find-terminal',
      label: '在终端输出中查找',
      category: '终端',
      keys: getShortcutForPlatform('find-terminal', platform),
    },
    {
      id: 'copy-terminal',
      label: mac ? '复制选中内容' : '智能复制（有选区时复制 / 无选区发 ^C）',
      category: '终端',
      keys: getShortcutForPlatform('copy-terminal', platform),
      hint: mac ? undefined : '始终复制请按 Ctrl+Shift+C',
    },
    {
      id: 'paste-terminal',
      label: '粘贴到终端',
      category: '终端',
      keys: getShortcutForPlatform('paste-terminal', platform),
      hint: mac ? undefined : '也可按 Ctrl+Shift+V',
    },
    {
      id: 'toggle-broadcast',
      label: '切换广播输入到所有窗格',
      category: '终端',
      keys: getShortcutForPlatform('toggle-broadcast', platform),
    },
    {
      id: 'new-host',
      label: '新建 SSH 主机',
      category: '保险库',
      keys: getShortcutForPlatform('new-host', platform),
    },
    {
      id: 'lock-vault',
      label: '锁定保险库',
      category: '保险库',
      keys: getShortcutForPlatform('lock-vault', platform),
      hint: mac ? undefined : '工作区中也可按 Ctrl+L',
    },
  ];
}

export const APP_SHORTCUTS: ShortcutItem[] = getAppShortcuts();
