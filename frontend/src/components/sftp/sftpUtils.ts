import type { SFTPEntry } from '@/types';

export type SortKey = 'name' | 'size' | 'mode' | 'modTime';
export type SortDir = 'asc' | 'desc';

export interface BreadcrumbSegment {
  label: string;
  path: string;
}

export function detectSeparator(p: string): '/' | '\\' {
  if (p.includes('\\') || /^[A-Za-z]:/.test(p)) {
    return '\\';
  }
  return '/';
}

export function splitBreadcrumbs(rawPath: string): BreadcrumbSegment[] {
  const path = rawPath.trim();
  if (!path) return [{ label: '~', path: '~/' }];

  if (path === '~' || path === '~/') {
    return [{ label: '~', path: '~/' }];
  }

  if (path.startsWith('~/')) {
    const rest = path.slice(2).split('/').filter(Boolean);
    const out: BreadcrumbSegment[] = [{ label: '~', path: '~/' }];
    let acc = '~';
    for (const seg of rest) {
      acc = `${acc}/${seg}`;
      out.push({ label: seg, path: acc });
    }
    return out;
  }

  const sep = detectSeparator(path);
  if (sep === '\\') {
    const normalized = path.replace(/\\+$/, '');
    const driveMatch = normalized.match(/^([A-Za-z]:)(?:\\(.*))?$/);
    if (driveMatch) {
      const drive = `${driveMatch[1]}\\`;
      const tail = (driveMatch[2] ?? '').split('\\').filter(Boolean);
      const out: BreadcrumbSegment[] = [{ label: drive, path: drive }];
      let acc = driveMatch[1];
      for (const seg of tail) {
        acc = `${acc}\\${seg}`;
        out.push({ label: seg, path: acc });
      }
      return out;
    }
  }

  const isRooted = path.startsWith('/');
  const parts = path.split('/').filter(Boolean);
  const out: BreadcrumbSegment[] = isRooted ? [{ label: '/', path: '/' }] : [];
  let acc = isRooted ? '' : '.';
  for (const seg of parts) {
    acc = acc === '' ? `/${seg}` : acc === '.' ? seg : `${acc}/${seg}`;
    out.push({ label: seg, path: acc });
  }
  return out.length > 0 ? out : [{ label: '/', path: '/' }];
}

export function getParentPath(rawPath: string): string {
  const path = rawPath.trim();
  if (!path || path === '/' || path === '~' || path === '~/') {
    return path || '/';
  }

  if (path.startsWith('~/')) {
    const trimmed = path.replace(/\/+$/, '');
    const idx = trimmed.lastIndexOf('/');
    if (idx <= 1) return '~/';
    return trimmed.slice(0, idx);
  }

  const sep = detectSeparator(path);
  if (sep === '\\') {
    const trimmed = path.replace(/\\+$/, '');
    if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}\\`;
    const idx = trimmed.lastIndexOf('\\');
    if (idx <= 2 && /^[A-Za-z]:/.test(trimmed)) {
      return `${trimmed.slice(0, 2)}\\`;
    }
    return idx > 0 ? trimmed.slice(0, idx) : trimmed;
  }

  const trimmed = path.replace(/\/+$/, '');
  const idx = trimmed.lastIndexOf('/');
  if (idx < 0) return '.';
  if (idx === 0) return '/';
  return trimmed.slice(0, idx);
}

export function joinPanePath(dirPath: string, name: string): string {
  const cleanName = name.replace(/^[\\/]+/, '');
  const dir = dirPath.trim();
  if (!dir || dir === '.') return cleanName;

  const sep = detectSeparator(dir);
  if (dir === '/' || dir === '~/' || /^[A-Za-z]:\\$/.test(dir)) {
    return `${dir}${cleanName}`;
  }
  const stripped = dir.replace(/[\\/]+$/, '');
  return `${stripped}${sep}${cleanName}`;
}

export function baseName(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? filePath;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exp;
  return `${exp === 0 ? value : value.toFixed(value >= 10 ? 1 : 2)} ${units[exp]}`;
}

export function formatModTime(iso: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const BINARY_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'ico',
  'tiff',
  'pdf',
  'zip',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'xz',
  '7z',
  'rar',
  'exe',
  'dll',
  'so',
  'dylib',
  'bin',
  'dmg',
  'pkg',
  'deb',
  'rpm',
  'wasm',
  'mp3',
  'wav',
  'flac',
  'mp4',
  'mov',
  'mkv',
  'avi',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'sqlite',
  'db',
  'o',
  'a',
]);

export function isLikelyTextFile(name: string, size: number): boolean {
  if (size > 2 * 1024 * 1024) return false;
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return true;
  const ext = name.slice(dot + 1).toLowerCase();
  return !BINARY_EXTENSIONS.has(ext);
}

export function sortEntries(
  entries: SFTPEntry[],
  key: SortKey,
  dir: SortDir
): SFTPEntry[] {
  const factor = dir === 'asc' ? 1 : -1;
  return [...entries].sort((a, b) => {
    if (a.isDir !== b.isDir) {
      return a.isDir ? -1 : 1;
    }
    switch (key) {
      case 'size':
        return (a.size - b.size) * factor;
      case 'mode':
        return a.mode.localeCompare(b.mode) * factor;
      case 'modTime': {
        const ta = new Date(a.modTime).getTime() || 0;
        const tb = new Date(b.modTime).getTime() || 0;
        return (ta - tb) * factor;
      }
      case 'name':
      default:
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) * factor;
    }
  });
}
