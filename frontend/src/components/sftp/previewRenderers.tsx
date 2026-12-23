import React, { useMemo } from 'react';

// ============================================================================
// Lightweight Safe Syntax Highlighter
// ============================================================================

type TokenKind = 'plain' | 'comment' | 'string' | 'keyword' | 'number' | 'type' | 'key';

interface Token {
  text: string;
  kind: TokenKind;
}

const KEYWORD_SETS: Record<string, Set<string>> = {
  common: new Set([
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'default', 'break', 'continue',
    'return', 'try', 'catch', 'finally', 'throw', 'new', 'import', 'export', 'from', 'as',
    'const', 'let', 'var', 'function', 'async', 'await', 'class', 'extends', 'implements',
    'interface', 'type', 'enum', 'struct', 'func', 'package', 'defer', 'go', 'chan', 'select',
    'range', 'def', 'elif', 'pass', 'with', 'yield', 'lambda', 'in', 'not', 'and', 'or', 'is',
    'pub', 'fn', 'mod', 'use', 'impl', 'trait', 'match', 'mut', 'where', 'true', 'false', 'null',
    'nil', 'None', 'True', 'False', 'undefined', 'this', 'self', 'super', 'public', 'private',
    'protected', 'static', 'readonly', 'void', 'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO',
    'VALUES', 'UPDATE', 'SET', 'DELETE', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'ON', 'GROUP', 'BY',
    'ORDER', 'LIMIT', 'CREATE', 'TABLE', 'INDEX', 'ALTER', 'DROP', 'AND', 'OR', 'NOT', 'NULL',
    'select', 'from', 'where', 'insert', 'into', 'values', 'update', 'set', 'delete', 'join',
    'create', 'table', 'order', 'group', 'limit',
  ]),
};

function getCommentPrefix(lang: string): string | null {
  const l = lang.toLowerCase();
  if (['py', 'python', 'sh', 'bash', 'zsh', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'env', 'rb', 'ruby', 'dockerfile', 'makefile'].includes(l)) {
    return '#';
  }
  if (['sql'].includes(l)) {
    return '--';
  }
  if (['go', 'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'java', 'kt', 'rs', 'rust', 'c', 'cpp', 'h', 'hpp', 'cs', 'php', 'css', 'scss'].includes(l)) {
    return '//';
  }
  return null;
}

export function tokenizeCodeLine(line: string, language: string): Token[] {
  if (!line) return [{ text: '', kind: 'plain' }];
  const lang = language.toLowerCase();
  const commentPrefix = getCommentPrefix(lang);

  // Highlight log levels cleanly
  if (lang === 'log' || lang === 'txt' || lang === 'plaintext') {
    const tokens: Token[] = [];
    const logRe = /\b(ERROR|FATAL|CRITICAL|WARN|WARNING|INFO|DEBUG|TRACE)\b|(\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)|("[^"]*")/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = logRe.exec(line)) !== null) {
      if (m.index > last) {
        tokens.push({ text: line.slice(last, m.index), kind: 'plain' });
      }
      if (m[1]) {
        const lvl = m[1];
        const kind: TokenKind =
          lvl === 'ERROR' || lvl === 'FATAL' || lvl === 'CRITICAL'
            ? 'keyword'
            : lvl === 'WARN' || lvl === 'WARNING'
              ? 'number'
              : 'type';
        tokens.push({ text: m[0], kind });
      } else if (m[2]) {
        tokens.push({ text: m[0], kind: 'comment' });
      } else {
        tokens.push({ text: m[0], kind: 'string' });
      }
      last = m.index + m[0].length;
    }
    if (last < line.length) {
      tokens.push({ text: line.slice(last), kind: 'plain' });
    }
    return tokens.length > 0 ? tokens : [{ text: line, kind: 'plain' }];
  }

  // Highlight YAML / INI / Conf key-value lines
  if (['yml', 'yaml', 'ini', 'conf', 'cfg', 'env', 'toml'].includes(lang)) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith('#') || trimmed.startsWith(';')) {
      return [{ text: line, kind: 'comment' }];
    }
    const kvMatch = line.match(/^(\s*[- ]*)([A-Za-z0-9_.-]+)(\s*[:=]\s*)(.*)$/);
    if (kvMatch) {
      return [
        { text: kvMatch[1], kind: 'plain' },
        { text: kvMatch[2], kind: 'key' },
        { text: kvMatch[3], kind: 'plain' },
        ...tokenizeCodeLine(kvMatch[4], 'common'),
      ];
    }
  }

  // Highlight XML / HTML / SVG tags cleanly
  if (['html', 'htm', 'xml', 'svg'].includes(lang)) {
    const tokens: Token[] = [];
    const xmlRe = /(<!--[\s\S]*?-->)|(<\/?[A-Za-z0-9:_-]+|\s*\/?>)|([A-Za-z0-9:_-]+)(=)|("[^"]*"|'[^']*')/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = xmlRe.exec(line)) !== null) {
      if (m.index > last) {
        tokens.push({ text: line.slice(last, m.index), kind: 'plain' });
      }
      if (m[1]) {
        tokens.push({ text: m[0], kind: 'comment' });
      } else if (m[2]) {
        tokens.push({ text: m[0], kind: 'keyword' });
      } else if (m[3]) {
        tokens.push({ text: m[3], kind: 'key' });
        tokens.push({ text: m[4], kind: 'plain' });
      } else if (m[5]) {
        tokens.push({ text: m[0], kind: 'string' });
      }
      last = m.index + m[0].length;
    }
    if (last < line.length) {
      tokens.push({ text: line.slice(last), kind: 'plain' });
    }
    return tokens.length > 0 ? tokens : [{ text: line, kind: 'plain' }];
  }

  const tokens: Token[] = [];
  let i = 0;
  const len = line.length;

  while (i < len) {
    if (commentPrefix && line.startsWith(commentPrefix, i)) {
      tokens.push({ text: line.slice(i), kind: 'comment' });
      break;
    }
    if (commentPrefix === '//' && line.startsWith('/*', i)) {
      const end = line.indexOf('*/', i + 2);
      if (end >= 0) {
        tokens.push({ text: line.slice(i, end + 2), kind: 'comment' });
        i = end + 2;
        continue;
      }
      tokens.push({ text: line.slice(i), kind: 'comment' });
      break;
    }

    const ch = line[i];

    // Strings
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < len) {
        if (line[j] === '\\') {
          j += 2;
          continue;
        }
        if (line[j] === ch) {
          j++;
          break;
        }
        j++;
      }
      tokens.push({ text: line.slice(i, j), kind: 'string' });
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_]/.test(line[i - 1]))) {
      let j = i;
      while (j < len && /[0-9a-fA-FxXbBoO._]/.test(line[j])) j++;
      tokens.push({ text: line.slice(i, j), kind: 'number' });
      i = j;
      continue;
    }

    // Identifiers / Keywords / Types
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[A-Za-z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (KEYWORD_SETS.common.has(word)) {
        tokens.push({ text: word, kind: 'keyword' });
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        tokens.push({ text: word, kind: 'type' });
      } else {
        tokens.push({ text: word, kind: 'plain' });
      }
      i = j;
      continue;
    }

    // Plain span
    let j = i + 1;
    while (
      j < len &&
      !/[A-Za-z0-9_$"'\x60]/.test(line[j]) &&
      !(commentPrefix && line.startsWith(commentPrefix, j))
    ) {
      j++;
    }
    tokens.push({ text: line.slice(i, j), kind: 'plain' });
    i = j;
  }

  return tokens;
}

export function tokenizeJsonLine(line: string): Token[] {
  const tokens: Token[] = [];
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) {
      tokens.push({ text: line.slice(last, m.index), kind: 'plain' });
    }
    if (m[1]) {
      tokens.push({ text: m[1], kind: m[2] ? 'key' : 'string' });
      if (m[2]) tokens.push({ text: m[2], kind: 'plain' });
    } else if (m[3]) {
      tokens.push({ text: m[3], kind: 'keyword' });
    } else if (m[4]) {
      tokens.push({ text: m[4], kind: 'number' });
    }
    last = m.index + m[0].length;
  }
  if (last < line.length) {
    tokens.push({ text: line.slice(last), kind: 'plain' });
  }
  return tokens.length > 0 ? tokens : [{ text: line, kind: 'plain' }];
}

function tokenClass(kind: TokenKind): string {
  switch (kind) {
    case 'comment':
      return 'text-apple-tertiary italic';
    case 'string':
      return 'text-[#1c8a31] dark:text-[#6bd07b]';
    case 'keyword':
      return 'text-[#af52de] dark:text-[#cf88ff] font-medium';
    case 'number':
      return 'text-[#d96b00] dark:text-[#ffb340]';
    case 'type':
      return 'text-[#007aff] dark:text-[#54a8ff]';
    case 'key':
      return 'text-[#0066cc] dark:text-[#64d2ff] font-medium';
    default:
      return 'text-apple-text';
  }
}

function renderTextWithSearch(
  text: string,
  kind: TokenKind,
  searchQuery: string,
  lineIdx: number,
  activeLine: number
): React.ReactNode {
  const cls = tokenClass(kind);
  if (!searchQuery) {
    return <span className={cls}>{text}</span>;
  }
  const qLower = searchQuery.toLowerCase();
  const tLower = text.toLowerCase();
  if (!tLower.includes(qLower)) {
    return <span className={cls}>{text}</span>;
  }

  const parts: React.ReactNode[] = [];
  let idx = 0;
  let matchIdx = tLower.indexOf(qLower, idx);
  let k = 0;
  while (matchIdx !== -1) {
    if (matchIdx > idx) {
      parts.push(<span key={`t-${k++}`}>{text.slice(idx, matchIdx)}</span>);
    }
    const isLineActive = lineIdx === activeLine;
    parts.push(
      <mark
        key={`m-${k++}`}
        className={`rounded-[2px] px-[1px] ${
          isLineActive
            ? 'bg-apple-orange text-white'
            : 'bg-apple-yellow/45 text-apple-text'
        }`}
      >
        {text.slice(matchIdx, matchIdx + searchQuery.length)}
      </mark>
    );
    idx = matchIdx + searchQuery.length;
    matchIdx = tLower.indexOf(qLower, idx);
  }
  if (idx < text.length) {
    parts.push(<span key={`t-${k++}`}>{text.slice(idx)}</span>);
  }
  return <span className={cls}>{parts}</span>;
}

export interface CodeLinesViewerProps {
  text: string;
  language: string;
  isJson?: boolean;
  wrapLines: boolean;
  searchQuery: string;
  activeMatchLine: number;
  lineRefs?: React.MutableRefObject<Record<number, HTMLDivElement | null>>;
}

export const CodeLinesViewer = React.memo(function CodeLinesViewer({
  text,
  language,
  isJson = false,
  wrapLines,
  searchQuery,
  activeMatchLine,
  lineRefs,
}: CodeLinesViewerProps) {
  const lines = useMemo(() => text.split(/\r?\n/), [text]);

  return (
    <div className="font-mono text-[12px] leading-[1.6] py-2 min-w-full w-fit select-text">
      {lines.map((line, idx) => {
        const tokens = isJson ? tokenizeJsonLine(line) : tokenizeCodeLine(line, language);
        const isMatchedLine =
          Boolean(searchQuery) && line.toLowerCase().includes(searchQuery.toLowerCase());
        const isActive = idx === activeMatchLine && isMatchedLine;

        return (
          <div
            key={idx}
            ref={(el) => {
              if (lineRefs) lineRefs.current[idx] = el;
            }}
            className={`flex items-start px-3 hover:bg-apple-gridHover transition-colors ${
              isActive
                ? 'bg-apple-orange/15'
                : isMatchedLine
                  ? 'bg-apple-yellow/10'
                  : ''
            }`}
          >
            <span className="w-[46px] pr-3 text-right text-[11px] text-apple-tertiary select-none shrink-0 tabular-nums">
              {idx + 1}
            </span>
            <span
              className={`flex-1 min-w-0 ${
                wrapLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
              }`}
            >
              {line.length === 0 ? (
                '\u00a0'
              ) : (
                tokens.map((tok, ti) => (
                  <React.Fragment key={ti}>
                    {renderTextWithSearch(tok.text, tok.kind, searchQuery, idx, activeMatchLine)}
                  </React.Fragment>
                ))
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
});

// ============================================================================
// Safe Pure-React Markdown Renderer
// ============================================================================

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const re = /(!\[([^\]]*)\]\(([^)]+)\))|(\[([^\]]+)\]\(([^)]+)\))|(`([^`]+)`)|(\*\*([^*]+)\*\*|__([^_]+)__)|(~~([^~]+)~~)|(\*([^*]+)\*|_([^_]+)_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;

  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      nodes.push(text.slice(last, m.index));
    }
    if (m[1]) {
      const alt = m[2];
      const src = m[3].trim();
      if (/^(https?:\/\/|data:image\/)/i.test(src)) {
        nodes.push(
          <img
            key={`img-${key++}`}
            src={src}
            alt={alt}
            className="inline-block max-w-full max-h-[260px] rounded-[6px] border border-[var(--border)] my-1"
          />
        );
      } else {
        nodes.push(`[图片: ${alt || src}]`);
      }
    } else if (m[4]) {
      const label = m[5];
      const href = m[6].trim();
      if (/^(https?:\/\/|mailto:)/i.test(href)) {
        nodes.push(
          <a
            key={`a-${key++}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-apple-accent hover:underline"
          >
            {label}
          </a>
        );
      } else {
        nodes.push(
          <span key={`a-${key++}`} className="text-apple-accent">
            {label}
          </span>
        );
      }
    } else if (m[7]) {
      nodes.push(
        <code
          key={`code-${key++}`}
          className="px-1.5 py-0.5 rounded-[4px] bg-apple-control font-mono text-[11.5px] text-apple-text border border-[var(--border-light)]"
        >
          {m[8]}
        </code>
      );
    } else if (m[9]) {
      nodes.push(
        <strong key={`b-${key++}`} className="font-semibold text-apple-text">
          {m[10] ?? m[11]}
        </strong>
      );
    } else if (m[12]) {
      nodes.push(
        <del key={`s-${key++}`} className="opacity-70">
          {m[13]}
        </del>
      );
    } else if (m[14]) {
      nodes.push(
        <em key={`i-${key++}`} className="italic">
          {m[15] ?? m[16]}
        </em>
      );
    }
    last = m.index + m[0].length;
  }

  if (last < text.length) {
    nodes.push(text.slice(last));
  }
  return nodes;
}

export const MarkdownRenderer = React.memo(function MarkdownRenderer({
  content,
}: {
  content: string;
}) {
  const blocks = useMemo(() => {
    const lines = content.split(/\r?\n/);
    const out: React.ReactNode[] = [];
    let i = 0;
    let key = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      const fenceMatch = line.match(/^```(\S*)\s*$/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || 'plaintext';
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // skip closing ```
        out.push(
          <div
            key={`pre-${key++}`}
            className="my-2.5 rounded-[8px] border border-[var(--border)] bg-apple-panel overflow-hidden"
          >
            {lang && (
              <div className="px-3 py-1 border-b border-[var(--border-light)] text-[10.5px] font-mono uppercase text-apple-tertiary bg-apple-gridHeader">
                {lang}
              </div>
            )}
            <pre className="p-3 overflow-x-auto font-mono text-[12px] leading-[1.55]">
              {codeLines.map((cl, ci) => (
                <div key={ci}>
                  {cl.length === 0
                    ? '\u00a0'
                    : tokenizeCodeLine(cl, lang).map((tok, ti) => (
                        <span key={ti} className={tokenClass(tok.kind)}>
                          {tok.text}
                        </span>
                      ))}
                </div>
              ))}
            </pre>
          </div>
        );
        continue;
      }

      // Blank line
      if (!line.trim()) {
        i++;
        continue;
      }

      // Horizontal rule
      if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line.trim())) {
        out.push(<hr key={`hr-${key++}`} className="my-4 border-t border-[var(--border)]" />);
        i++;
        continue;
      }

      // Heading
      const hMatch = line.match(/^(#{1,6})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const sizeCls =
          level === 1
            ? 'text-[20px] font-bold pb-1.5 border-b border-[var(--border-light)] mt-4 mb-2.5'
            : level === 2
              ? 'text-[16px] font-semibold mt-4 mb-2'
              : level === 3
                ? 'text-[14px] font-semibold mt-3 mb-1.5'
                : 'text-[12.5px] font-semibold mt-2.5 mb-1';
        out.push(
          <div key={`h-${key++}`} className={`${sizeCls} text-apple-text`}>
            {renderInlineMarkdown(hMatch[2])}
          </div>
        );
        i++;
        continue;
      }

      // Blockquote
      if (line.trimStart().startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trimStart().startsWith('>')) {
          quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
          i++;
        }
        out.push(
          <blockquote
            key={`bq-${key++}`}
            className="my-2.5 pl-3 border-l-[3px] border-[var(--accent)] text-apple-secondary space-y-1 bg-apple-accentSoft/30 py-1.5 pr-3 rounded-r-[6px]"
          >
            {quoteLines.map((ql, qi) => (
              <p key={qi} className="leading-relaxed">
                {renderInlineMarkdown(ql)}
              </p>
            ))}
          </blockquote>
        );
        continue;
      }

      // Table
      if (
        line.includes('|') &&
        i + 1 < lines.length &&
        /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(lines[i + 1])
      ) {
        const parseRow = (row: string) =>
          row
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((c) => c.trim());
        const headers = parseRow(line);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
          rows.push(parseRow(lines[i]));
          i++;
        }
        out.push(
          <div
            key={`tbl-${key++}`}
            className="my-2.5 overflow-x-auto rounded-[8px] border border-[var(--border)]"
          >
            <table className="w-full border-collapse text-[12px]">
              <thead className="bg-apple-gridHeader border-b border-[var(--border)]">
                <tr>
                  {headers.map((h, hi) => (
                    <th key={hi} className="px-3 py-1.5 text-left font-semibold text-apple-text">
                      {renderInlineMarkdown(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-light)]">
                {rows.map((r, ri) => (
                  <tr key={ri} className="even:bg-apple-gridStripe">
                    {headers.map((_, ci) => (
                      <td key={ci} className="px-3 py-1.5 text-apple-text">
                        {renderInlineMarkdown(r[ci] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      // Unordered list
      if (/^\s*[-*+]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i++;
        }
        out.push(
          <ul key={`ul-${key++}`} className="my-2 pl-5 list-disc space-y-1 text-apple-text">
            {items.map((item, ii) => {
              const taskMatch = item.match(/^\[( |x|X)\]\s+(.*)$/);
              if (taskMatch) {
                const checked = taskMatch[1].toLowerCase() === 'x';
                return (
                  <li key={ii} className="list-none -ml-4 flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      readOnly
                      className="mt-1 accent-[var(--accent)]"
                    />
                    <span>{renderInlineMarkdown(taskMatch[2])}</span>
                  </li>
                );
              }
              return <li key={ii}>{renderInlineMarkdown(item)}</li>;
            })}
          </ul>
        );
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
          i++;
        }
        out.push(
          <ol key={`ol-${key++}`} className="my-2 pl-5 list-decimal space-y-1 text-apple-text">
            {items.map((item, ii) => (
              <li key={ii}>{renderInlineMarkdown(item)}</li>
            ))}
          </ol>
        );
        continue;
      }

      // Paragraph
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].startsWith('```') &&
        !/^(#{1,6})\s+/.test(lines[i]) &&
        !lines[i].trimStart().startsWith('>') &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i]) &&
        !/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i].trim())
      ) {
        paraLines.push(lines[i]);
        i++;
      }
      out.push(
        <p key={`p-${key++}`} className="my-2 text-[12.5px] leading-[1.65] text-apple-text">
          {renderInlineMarkdown(paraLines.join(' '))}
        </p>
      );
    }

    return out;
  }, [content]);

  return (
    <div className="p-5 max-w-[840px] mx-auto select-text">
      {blocks.length > 0 ? (
        blocks
      ) : (
        <div className="text-center py-8 text-[12px] text-apple-tertiary">空 Markdown 文件</div>
      )}
    </div>
  );
});

// ============================================================================
// Binary Hex + ASCII Dump Viewer
// ============================================================================

export const HexDumpViewer = React.memo(function HexDumpViewer({
  hexPreview,
}: {
  hexPreview: string;
}) {
  const rows = useMemo(
    () => hexPreview.split(/\r?\n/).filter((l) => l.length > 0),
    [hexPreview]
  );

  return (
    <div className="font-mono text-[12px] leading-[1.65] p-3 select-text overflow-x-auto">
      <div className="inline-block min-w-full rounded-[8px] border border-[var(--border)] bg-apple-surface overflow-hidden">
        <div className="px-3 py-1.5 bg-apple-gridHeader border-b border-[var(--border)] text-[11px] text-apple-secondary flex items-center gap-4">
          <span className="w-[74px]">偏移地址</span>
          <span className="flex-1">十六进制字节 (Hex)</span>
          <span className="w-[152px]">ASCII 视图</span>
        </div>
        <div className="divide-y divide-[var(--border-light)]">
          {rows.map((row, idx) => {
            const match = row.match(/^([0-9a-fA-F]+)\s+(.*?)\s+\|(.*)\|\s*$/);
            if (!match) {
              return (
                <div key={idx} className="px-3 py-1 whitespace-pre text-apple-text">
                  {row}
                </div>
              );
            }
            return (
              <div
                key={idx}
                className="px-3 py-1 flex items-center gap-4 even:bg-apple-gridStripe hover:bg-apple-gridHover"
              >
                <span className="w-[74px] text-apple-tertiary shrink-0 tabular-nums">
                  {match[1]}
                </span>
                <span className="flex-1 whitespace-pre text-apple-text tabular-nums">
                  {match[2]}
                </span>
                <span className="w-[152px] whitespace-pre text-apple-accent shrink-0">
                  |{match[3]}|
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
