import type { HighlightRule } from '@/types';

export interface CompiledHighlightRule {
  id: string;
  regex: RegExp;
  prefix: string;
  suffix: string;
}

function parseHexColor(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  return null;
}

export function compileHighlightRules(rules?: HighlightRule[]): CompiledHighlightRule[] {
  if (!rules || rules.length === 0) return [];
  const compiled: CompiledHighlightRule[] = [];

  for (const rule of rules) {
    if (!rule.enabled || !rule.pattern.trim()) continue;
    const rgb = parseHexColor(rule.color);
    if (!rgb) continue;
    try {
      const regex = new RegExp(rule.pattern, 'g');
      const [r, g, b] = rgb;
      const prefix = rule.bold
        ? `\x1b[1;38;2;${r};${g};${b}m`
        : `\x1b[38;2;${r};${g};${b}m`;
      const suffix = rule.bold ? '\x1b[39;22m' : '\x1b[39m';
      compiled.push({ id: rule.id, regex, prefix, suffix });
    } catch {
      // Skip invalid user regex without crashing terminal rendering
    }
  }

  return compiled;
}

const ANSI_TOKEN_RE =
  /\x1b(?:\[[0-9;:<=>?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[()][A-Za-z0-9]|[@-Z\\-_])/g;

function splitTrailingPartialEsc(input: string): { complete: string; partial: string } {
  const escIdx = input.lastIndexOf('\x1b');
  if (escIdx === -1) return { complete: input, partial: '' };
  const tail = input.slice(escIdx);
  // Check if tail is already a complete ANSI token
  ANSI_TOKEN_RE.lastIndex = 0;
  const m = ANSI_TOKEN_RE.exec(tail);
  if (m && m.index === 0 && m[0].length === tail.length) {
    return { complete: input, partial: '' };
  }
  // If tail starts with incomplete CSI or OSC (no terminator yet and reasonably short), hold back
  if (
    tail.length < 256 &&
    (tail === '\x1b' ||
      (tail.startsWith('\x1b[') && !/^[\x1b]\[[0-9;:<=>?]*[ -/]*[@-~]/.test(tail)) ||
      (tail.startsWith('\x1b]') && !/(\x07|\x1b\\)/.test(tail)) ||
      tail === '\x1b(' ||
      tail === '\x1b)')
  ) {
    return { complete: input.slice(0, escIdx), partial: tail };
  }
  return { complete: input, partial: '' };
}

function highlightPlainSegment(text: string, rules: CompiledHighlightRule[]): string {
  if (!text || rules.length === 0) return text;

  const matches: Array<{ start: number; end: number; prefix: string; suffix: string }> = [];

  for (const rule of rules) {
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(text)) !== null) {
      if (m[0].length === 0) {
        rule.regex.lastIndex++;
        continue;
      }
      matches.push({
        start: m.index,
        end: m.index + m[0].length,
        prefix: rule.prefix,
        suffix: rule.suffix,
      });
    }
  }

  if (matches.length === 0) return text;

  matches.sort((a, b) => a.start - b.start || b.end - a.end);

  let out = '';
  let cursor = 0;
  for (const m of matches) {
    if (m.start < cursor) continue; // skip overlapping match
    if (m.start > cursor) {
      out += text.slice(cursor, m.start);
    }
    out += m.prefix + text.slice(m.start, m.end) + m.suffix;
    cursor = m.end;
  }
  if (cursor < text.length) {
    out += text.slice(cursor);
  }
  return out;
}

export class AnsiStreamHighlighter {
  private pendingEsc = '';

  reset(): void {
    this.pendingEsc = '';
  }

  flushPending(): string {
    const p = this.pendingEsc;
    this.pendingEsc = '';
    return p;
  }

  transform(chunk: string, rules: CompiledHighlightRule[]): string {
    if (!chunk && !this.pendingEsc) return '';
    const combined = this.pendingEsc + chunk;
    const { complete, partial } = splitTrailingPartialEsc(combined);
    this.pendingEsc = partial;

    if (!complete) return '';
    if (rules.length === 0) return complete;

    let out = '';
    let last = 0;
    ANSI_TOKEN_RE.lastIndex = 0;
    let m: RegExpExecArray | null;

    while ((m = ANSI_TOKEN_RE.exec(complete)) !== null) {
      if (m.index > last) {
        out += highlightPlainSegment(complete.slice(last, m.index), rules);
      }
      out += m[0]; // preserve existing ANSI escape sequence untouched
      last = m.index + m[0].length;
    }

    if (last < complete.length) {
      out += highlightPlainSegment(complete.slice(last), rules);
    }

    return out;
  }
}

export function stripAnsi(text: string): string {
  return text.replace(ANSI_TOKEN_RE, '');
}

const OSC7_RE = /\x1b\]7;file:\/\/[^/]*(\/[^\x07\x1b]+)(?:\x07|\x1b\\)/g;
const WIN_PROMPT_RE = /^(?:PS\s+)?([A-Za-z]:\\[^\r\n>]*?)>\s*$/;
const UNIX_PROMPT_RE = /^[^\s@]+@[^\s:]+:([~/][^\r\n$#]*?)[$#]\s*$/;

export function detectCwdFromChunk(
  rawChunk: string,
  tailState: { value: string }
): string | null {
  let detected: string | null = null;

  // 1. Check standard OSC 7 terminal CWD reporting
  OSC7_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = OSC7_RE.exec(rawChunk)) !== null) {
    try {
      let decoded = decodeURIComponent(m[1]);
      if (/^\/[A-Za-z]:\//.test(decoded)) {
        decoded = decoded.slice(1);
      }
      detected = decoded;
    } catch {
      detected = m[1];
    }
  }
  if (detected) return detected;

  // 2. Fallback: inspect clean prompt lines
  const clean = stripAnsi(rawChunk).replace(/\r/g, '');
  tailState.value = (tailState.value + clean).slice(-500);
  const lines = tailState.value.split('\n');
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 2); i--) {
    const line = lines[i].trim();
    if (!line) continue;
    const winMatch = line.match(WIN_PROMPT_RE);
    if (winMatch) return winMatch[1];
    const unixMatch = line.match(UNIX_PROMPT_RE);
    if (unixMatch) {
      return unixMatch[1] === '~' ? '~/' : unixMatch[1];
    }
  }

  return null;
}

export const BUILTIN_TERMINAL_COMMANDS: string[] = [
  'ls -la',
  'cd ',
  'pwd',
  'cat ',
  'tail -f ',
  'grep -rn ',
  'find . -name ',
  'df -h',
  'du -sh *',
  'free -h',
  'top',
  'htop',
  'ps aux | grep ',
  'kill -9 ',
  'ss -tulpn',
  'netstat -tulnp',
  'lsof -i :',
  'curl -I ',
  'curl -sSL ',
  'wget ',
  'ping ',
  'dig ',
  'systemctl status ',
  'systemctl restart ',
  'journalctl -xe -n 100 --no-pager',
  'docker ps -a',
  'docker logs -f --tail 100 ',
  'docker compose up -d',
  'docker compose down',
  'docker stats --no-stream',
  'kubectl get pods -A',
  'kubectl logs -f ',
  'kubectl describe pod ',
  'git status',
  'git pull --rebase',
  'git log --oneline -n 20',
  'git diff',
  'nginx -t && systemctl reload nginx',
  'tar -czvf archive.tar.gz ',
  'tar -xzvf ',
  'chmod +x ',
  'chown -R ',
  'ssh-keygen -t ed25519',
  'Get-Process | Sort-Object CPU -Descending | Select-Object -First 10',
  'Get-Service | Where-Object Status -eq Running',
  'ipconfig /all',
  'netstat -ano',
];
