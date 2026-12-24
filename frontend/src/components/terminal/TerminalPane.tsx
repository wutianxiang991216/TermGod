import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Code2,
  Columns2,
  FileDown,
  FolderSync,
  Highlighter,
  MoreHorizontal,
  Play,
  Radio,
  RefreshCw,
  Rows2,
  Search,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  Upload,
  X,
} from 'lucide-react';
import { backend } from '@/lib/backend';
import { formatActionShortcut, isMacPlatform, matchesModShortcut } from '@/lib/shortcuts';
import { extractTemplateVars } from '@/lib/snippetTemplate';
import { resolveTerminalTheme } from '@/lib/terminalThemes';
import { useUIStore } from '@/store/uiStore';
import { useVaultStore } from '@/store/vaultStore';
import { useWorkspaceStore } from '@/store/workspaceStore';
import type { ContextMenuItem, PaneLeaf, Snippet } from '@/types';
import { baseName, joinPanePath } from '@/components/sftp/sftpUtils';
import {
  AnsiStreamHighlighter,
  BUILTIN_TERMINAL_COMMANDS,
  compileHighlightRules,
  detectCwdFromChunk,
  stripAnsi,
} from './termHighlighter';

export interface TerminalPaneProps {
  tabId: string;
  leaf: PaneLeaf;
  isActivePane: boolean;
  isTabActive: boolean;
  paneCount: number;
  broadcastEnabled: boolean;
  globalBroadcastActive?: boolean;
  onCwdDetected?: (paneId: string, cwd: string) => void;
  onRegisterBufferGetter?: (paneId: string, getter: () => string) => () => void;
}

interface SearchState {
  open: boolean;
  query: string;
  caseSensitive: boolean;
  regex: boolean;
  resultIndex: number;
  resultCount: number;
}

const SEARCH_DECORATIONS = {
  matchBackground: '#635217',
  matchBorder: '#B58900',
  matchOverviewRuler: '#FFD60A',
  activeMatchBackground: '#FF9F0A',
  activeMatchBorder: '#FFFFFF',
  activeMatchColorOverviewRuler: '#FF9F0A',
};

export function TerminalPane({
  tabId,
  leaf,
  isActivePane,
  isTabActive,
  paneCount,
  broadcastEnabled,
  globalBroadcastActive = false,
  onCwdDetected,
  onRegisterBufferGetter,
}: TerminalPaneProps) {
  const hosts = useVaultStore((s) => s.hosts);
  const snippets = useVaultStore((s) => s.snippets);
  const commandHistory = useVaultStore((s) => s.commandHistory);
  const settings = useVaultStore((s) => s.settings);
  const recordCommandHistory = useVaultStore((s) => s.recordCommandHistory);

  const platform = useWorkspaceStore((s) => s.platform);
  const setActivePane = useWorkspaceStore((s) => s.setActivePane);
  const splitPane = useWorkspaceStore((s) => s.splitPane);
  const closePane = useWorkspaceStore((s) => s.closePane);
  const toggleBroadcast = useWorkspaceStore((s) => s.toggleBroadcast);
  const openSFTPTab = useWorkspaceStore((s) => s.openSFTPTab);
  const openSSHTab = useWorkspaceStore((s) => s.openSSHTab);
  const openLocalTab = useWorkspaceStore((s) => s.openLocalTab);
  const updatePaneStatus = useWorkspaceStore((s) => s.updatePaneStatus);
  const subscribePaneWrite = useWorkspaceStore((s) => s.subscribePaneWrite);
  const dispatchToBroadcastTargets = useWorkspaceStore((s) => s.dispatchToBroadcastTargets);

  const showContextMenu = useUIStore((s) => s.showContextMenu);
  const addToast = useUIStore((s) => s.addToast);
  const openSnippetParamDialog = useUIStore((s) => s.openSnippetParamDialog);

  const host = useMemo(
    () => (leaf.hostId ? hosts.find((h) => h.id === leaf.hostId) : undefined),
    [hosts, leaf.hostId]
  );

  const resolvedTheme = useMemo(
    () => resolveTerminalTheme(settings.terminalTheme, host?.themeOverride),
    [settings.terminalTheme, host?.themeOverride]
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const paneHeaderRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const isDemoModeRef = useRef(false);
  const lastDimsRef = useRef<{ cols: number; rows: number }>({ cols: 0, rows: 0 });
  const rafFitRef = useRef<number | null>(null);

  // Responsive pane toolbar width & overflow popover
  const [paneWidth, setPaneWidth] = useState<number>(640);
  const [moreMenuOpen, setMoreMenuOpen] = useState<boolean>(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  // WindTerm Highlighter & Stream Decoder
  const [highlightOn, setHighlightOn] = useState<boolean>(settings.highlightEnabled ?? true);
  useEffect(() => {
    setHighlightOn(settings.highlightEnabled ?? true);
  }, [settings.highlightEnabled]);

  const compiledRules = useMemo(
    () => compileHighlightRules(settings.highlightRules),
    [settings.highlightRules]
  );
  const highlightOnRef = useRef(highlightOn);
  highlightOnRef.current = highlightOn;
  const compiledRulesRef = useRef(compiledRules);
  compiledRulesRef.current = compiledRules;
  const highlighterRef = useRef(new AnsiStreamHighlighter());
  const textDecoderRef = useRef<TextDecoder | null>(null);

  // CWD Detection
  const cwdTailRef = useRef<{ value: string }>({ value: '' });
  const lastCwdRef = useRef<string>('');
  const onCwdDetectedRef = useRef(onCwdDetected);
  onCwdDetectedRef.current = onCwdDetected;

  // Session Recording & Transcript
  const [recording, setRecording] = useState<boolean>(false);
  const recordingRef = useRef(recording);
  recordingRef.current = recording;
  const transcriptRef = useRef<string>('');

  // Command Tracking & Auto-Complete Strip
  const [autocompleteOpen, setAutocompleteOpen] = useState<boolean>(false);
  const [typedPrefix, setTypedPrefix] = useState<string>('');
  const cmdBufferRef = useRef<string>('');

  // Independent Font Zoom (Ctrl+= / Ctrl+- / Ctrl+0)
  const [localFontSize, setLocalFontSize] = useState<number | null>(null);
  const [fontZoomBadge, setFontZoomBadge] = useState<string | null>(null);
  const fontZoomTimerRef = useRef<number | null>(null);
  const localFontSizeRef = useRef(localFontSize);
  localFontSizeRef.current = localFontSize;
  const settingsFontSizeRef = useRef(settings.fontSize);
  settingsFontSizeRef.current = settings.fontSize;

  // Live RTT Latency Pill
  const [rttMs, setRttMs] = useState<number | null>(null);
  const pingSentAtRef = useRef<number>(0);

  // Auto-Reconnect Countdown
  const [reconnectTick, setReconnectTick] = useState(0);
  const [overlayDismissed, setOverlayDismissed] = useState(false);
  const [autoReconnectCancelled, setAutoReconnectCancelled] = useState(false);
  const [autoCountdown, setAutoCountdown] = useState<number | null>(null);

  // Drag-and-Drop File Upload onto SSH Terminal
  const [fileDragOver, setFileDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  const isActivePaneRef = useRef(isActivePane);
  isActivePaneRef.current = isActivePane;
  const isTabActiveRef = useRef(isTabActive);
  isTabActiveRef.current = isTabActive;
  const hostRef = useRef(host);
  hostRef.current = host;
  const leafTitleRef = useRef(leaf.title);
  leafTitleRef.current = leaf.title;

  // Floating Find Bar state
  const [search, setSearch] = useState<SearchState>({
    open: false,
    query: '',
    caseSensitive: false,
    regex: false,
    resultIndex: -1,
    resultCount: 0,
  });
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Snippets quick-pick popover state
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const [snippetFilter, setSnippetFilter] = useState('');
  const snippetsPopoverRef = useRef<HTMLDivElement>(null);
  const snippetsButtonRef = useRef<HTMLButtonElement>(null);
  const snippetFilterInputRef = useRef<HTMLInputElement>(null);

  const filteredSnippets = useMemo(() => {
    const q = snippetFilter.trim().toLowerCase();
    if (!q) return snippets;
    return snippets.filter((s) =>
      `${s.name} ${s.command} ${s.group} ${s.description ?? ''}`.toLowerCase().includes(q)
    );
  }, [snippets, snippetFilter]);

  const autocompleteSuggestions = useMemo(() => {
    if (!autocompleteOpen) return [];
    const seen = new Set<string>();
    const all: string[] = [];
    for (const h of commandHistory) {
      if (h.command && !seen.has(h.command)) {
        seen.add(h.command);
        all.push(h.command);
      }
    }
    for (const s of snippets) {
      if (s.command && !seen.has(s.command)) {
        seen.add(s.command);
        all.push(s.command);
      }
    }
    for (const b of BUILTIN_TERMINAL_COMMANDS) {
      if (!seen.has(b)) {
        seen.add(b);
        all.push(b);
      }
    }

    const prefix = typedPrefix.trim().toLowerCase();
    if (!prefix) {
      return all.slice(0, 6);
    }

    const starts: string[] = [];
    const contains: string[] = [];
    for (const item of all) {
      const lower = item.toLowerCase();
      if (lower === prefix) continue;
      if (lower.startsWith(prefix)) {
        starts.push(item);
      } else if (lower.includes(prefix)) {
        contains.push(item);
      }
    }
    return [...starts, ...contains].slice(0, 6);
  }, [autocompleteOpen, commandHistory, snippets, typedPrefix]);

  const showZoomBadge = useCallback((label: string) => {
    setFontZoomBadge(label);
    if (fontZoomTimerRef.current !== null) {
      clearTimeout(fontZoomTimerRef.current);
    }
    fontZoomTimerRef.current = window.setTimeout(() => {
      setFontZoomBadge(null);
      fontZoomTimerRef.current = null;
    }, 1100);
  }, []);

  // Track typed characters to record executed command history & power auto-complete bar
  const trackInputCharacters = useCallback(
    (data: string) => {
      if (!data) return;
      if (data.startsWith('\x1b')) {
        cmdBufferRef.current = '';
        setTypedPrefix('');
        return;
      }

      let buf = cmdBufferRef.current;
      for (let i = 0; i < data.length; i++) {
        const ch = data[i];
        const code = ch.charCodeAt(0);
        if (ch === '\r' || ch === '\n') {
          const cmd = buf.trim();
          if (cmd.length >= 2 && !buf.startsWith(' ') && !cmd.startsWith('\x1b')) {
            void recordCommandHistory(cmd, leaf.hostId ?? '', hostRef.current?.label || leafTitleRef.current);
          }
          buf = '';
        } else if (ch === '\x7f' || ch === '\b') {
          buf = buf.slice(0, -1);
        } else if (ch === '\x03' || ch === '\x15') {
          buf = '';
        } else if (code >= 32) {
          if (buf.length < 256) buf += ch;
        }
      }
      cmdBufferRef.current = buf;
      setTypedPrefix(buf);
    },
    [leaf.hostId, recordCommandHistory]
  );

  // Process incoming output: Transcript Recording + CWD Detection + WindTerm Highlighting
  const processIncomingChunk = useCallback(
    (raw: ArrayBuffer | string) => {
      const term = termRef.current;
      if (!term) return;

      let decoded: string;
      if (raw instanceof ArrayBuffer) {
        if (!textDecoderRef.current) {
          textDecoderRef.current = new TextDecoder('utf-8');
        }
        decoded = textDecoderRef.current.decode(new Uint8Array(raw), { stream: true });
      } else {
        decoded = raw;
      }

      if (!decoded) return;

      if (recordingRef.current) {
        const cleanText = stripAnsi(decoded);
        if (transcriptRef.current.length + cleanText.length <= 2_000_000) {
          transcriptRef.current += cleanText;
        }
      }

      const detected = detectCwdFromChunk(decoded, cwdTailRef.current);
      if (detected && detected !== lastCwdRef.current) {
        lastCwdRef.current = detected;
        onCwdDetectedRef.current?.(leaf.paneId, detected);
      }

      if (highlightOnRef.current && compiledRulesRef.current.length > 0) {
        const transformed = highlighterRef.current.transform(decoded, compiledRulesRef.current);
        if (transformed) term.write(transformed);
      } else {
        const leftover = highlighterRef.current.flushPending();
        if (leftover) term.write(leftover);
        if (decoded) term.write(decoded);
      }
    },
    [leaf.paneId]
  );

  // Sends raw terminal payload ONLY to this pane's active transport
  const sendToOwnTransport = useCallback(
    (data: string) => {
      if (!data) return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(new TextEncoder().encode(data));
      } else if (isDemoModeRef.current) {
        backend.writeDemoSessionInput(leaf.sessionId, data);
      }
    },
    [leaf.sessionId]
  );

  // Sends resize dimensions to WS or fallback RPC
  const sendResize = useCallback(
    (cols: number, rows: number) => {
      if (cols <= 0 || rows <= 0) return;
      const prev = lastDimsRef.current;
      if (prev.cols === cols && prev.rows === rows) return;
      lastDimsRef.current = { cols, rows };

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'resize', cols, rows }));
      } else if (!isDemoModeRef.current) {
        backend.resizeSession(leaf.sessionId, cols, rows).catch(() => {});
      }
    },
    [leaf.sessionId]
  );

  const scheduleFit = useCallback(() => {
    if (rafFitRef.current !== null) {
      cancelAnimationFrame(rafFitRef.current);
    }
    rafFitRef.current = requestAnimationFrame(() => {
      rafFitRef.current = null;
      const el = containerRef.current;
      const term = termRef.current;
      const fitAddon = fitAddonRef.current;
      if (!el || !term || !fitAddon) return;
      if (el.clientWidth < 16 || el.clientHeight < 16) return;

      try {
        fitAddon.fit();
        sendResize(term.cols, term.rows);
      } catch {
        // Ignore transient fit measurements during layout transitions
      }
    });
  }, [sendResize]);

  // Register terminal buffer snapshot getter for AI Diagnostics
  useEffect(() => {
    if (!onRegisterBufferGetter) return;
    return onRegisterBufferGetter(leaf.paneId, () => {
      const term = termRef.current;
      if (!term) return '';
      const buf = term.buffer.active;
      const total = buf.length;
      const start = Math.max(0, total - 80);
      const lines: string[] = [];
      for (let i = start; i < total; i++) {
        const line = buf.getLine(i)?.translateToString(true) ?? '';
        if (line.trim().length > 0) {
          lines.push(line);
        }
      }
      return lines.slice(-45).join('\n');
    });
  }, [leaf.paneId, onRegisterBufferGetter]);

  // Reset overlay & auto-reconnect cancel flags when connected
  useEffect(() => {
    if (leaf.status === 'connecting' || leaf.status === 'connected') {
      setOverlayDismissed(false);
      setAutoReconnectCancelled(false);
      setAutoCountdown(null);
    }
  }, [leaf.status]);

  // Auto-Reconnect 3s countdown when host.autoReconnect is enabled
  useEffect(() => {
    if (
      (leaf.status !== 'disconnected' && leaf.status !== 'error') ||
      overlayDismissed ||
      !host?.autoReconnect ||
      autoReconnectCancelled
    ) {
      setAutoCountdown(null);
      return;
    }

    setAutoCountdown(3);
    const timer = window.setInterval(() => {
      setAutoCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(timer);
          setReconnectTick((t) => t + 1);
          return null;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [leaf.status, overlayDismissed, host?.autoReconnect, autoReconnectCancelled]);

  // Subscribe to workspaceStore pane write bus (Snippets, AI, History, Broadcast)
  useEffect(() => {
    return subscribePaneWrite(leaf.paneId, (data) => {
      sendToOwnTransport(data);
      trackInputCharacters(data);
    });
  }, [leaf.paneId, subscribePaneWrite, sendToOwnTransport, trackInputCharacters]);

  // Initialize xterm.js + addons once per pane
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const initialTheme = resolveTerminalTheme(settings.terminalTheme, host?.themeOverride);

    const term = new Terminal({
      theme: { ...initialTheme.theme },
      fontFamily: settings.fontFamily,
      fontSize: localFontSizeRef.current ?? settings.fontSize,
      lineHeight: settings.lineHeight,
      cursorStyle: settings.cursorStyle,
      cursorBlink: settings.cursorBlink,
      scrollback: settings.scrollback,
      allowProposedApi: true,
      customGlyphs: true,
      rescaleOverlappingGlyphs: true,
      macOptionIsMeta: platform === 'darwin',
      rightClickSelectsWord: false,
      scrollSensitivity: 3,
      smoothScrollDuration: 0,
    });

    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon({ highlightLimit: 1000 });
    const webLinksAddon = new WebLinksAddon((_event, uri) => {
      window.open(uri, '_blank', 'noopener,noreferrer');
    });

    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.loadAddon(webLinksAddon);

    term.open(el);

    termRef.current = term;
    fitAddonRef.current = fitAddon;
    searchAddonRef.current = searchAddon;

    const searchResultDisposable = searchAddon.onDidChangeResults((res) => {
      setSearch((prev) => ({
        ...prev,
        resultIndex: res.resultIndex,
        resultCount: res.resultCount,
      }));
    });

    const mac = isMacPlatform(platform);
    term.attachCustomKeyEventHandler((e: KeyboardEvent) => {
      if (e.type !== 'keydown') return true;
      const lower = e.key.toLowerCase();
      const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;

      // Independent Terminal Font Zoom: Ctrl+= / Ctrl+- / Ctrl+0 (Cmd on macOS)
      if (mod && !e.altKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        const cur = localFontSizeRef.current ?? settingsFontSizeRef.current;
        const next = Math.min(24, cur + 1);
        setLocalFontSize(next);
        showZoomBadge(`${next}px`);
        return false;
      }
      if (mod && !e.altKey && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        const cur = localFontSizeRef.current ?? settingsFontSizeRef.current;
        const next = Math.max(10, cur - 1);
        setLocalFontSize(next);
        showZoomBadge(`${next}px`);
        return false;
      }
      if (mod && !e.altKey && !e.shiftKey && e.key === '0') {
        e.preventDefault();
        setLocalFontSize(null);
        showZoomBadge(`${settingsFontSizeRef.current}px (默认)`);
        return false;
      }

      if (mac) {
        if (e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && lower === 'c') {
          if (term.hasSelection()) {
            const text = term.getSelection();
            if (text) void navigator.clipboard.writeText(text);
            term.clearSelection();
            e.preventDefault();
            return false;
          }
          return true;
        }

        if (e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && lower === 'v') {
          e.preventDefault();
          void navigator.clipboard
            .readText()
            .then((text) => {
              if (text) term.paste(text);
            })
            .catch(() => {});
          return false;
        }

        if (matchesModShortcut(e, 'f', { platform })) {
          e.preventDefault();
          setSearch((prev) => ({ ...prev, open: true }));
          requestAnimationFrame(() => {
            searchInputRef.current?.focus();
            searchInputRef.current?.select();
          });
          return false;
        }

        if (
          e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          ['k', 't', 'w', 'd', 'n', 'l', ',', 's', 'b'].includes(lower)
        ) {
          return false;
        }
        return true;
      }

      // Windows / Linux smart Copy & Paste
      if (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && lower === 'c') {
        if (term.hasSelection()) {
          const text = term.getSelection();
          if (text) void navigator.clipboard.writeText(text);
          term.clearSelection();
          e.preventDefault();
          return false;
        }
        return true;
      }

      if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && lower === 'c') {
        if (term.hasSelection()) {
          const text = term.getSelection();
          if (text) void navigator.clipboard.writeText(text);
          term.clearSelection();
        }
        e.preventDefault();
        return false;
      }

      if (e.ctrlKey && !e.altKey && !e.metaKey && lower === 'v') {
        e.preventDefault();
        void navigator.clipboard
          .readText()
          .then((text) => {
            if (text) term.paste(text);
          })
          .catch(() => {});
        return false;
      }

      if (matchesModShortcut(e, 'f', { shift: true, platform })) {
        e.preventDefault();
        setSearch((prev) => ({ ...prev, open: true }));
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return false;
      }

      // Bubble non-conflicting Windows/Linux app shortcuts to App.tsx
      if (
        (e.ctrlKey &&
          e.shiftKey &&
          !e.altKey &&
          !e.metaKey &&
          ['p', 'd', 'e', 't', 'w', 'b', 's', 'k'].includes(lower)) ||
        (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && ['d', 'h'].includes(lower)) ||
        (e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && lower === 'l') ||
        (e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey && e.key === ',')
      ) {
        return false;
      }

      return true;
    });

    const dataDisposable = term.onData((data) => {
      sendToOwnTransport(data);
      trackInputCharacters(data);
      dispatchToBroadcastTargets(tabId, leaf.paneId, data);
    });

    const binaryDisposable = term.onBinary((data) => {
      const bytes = new Uint8Array(data.length);
      for (let i = 0; i < data.length; i++) {
        bytes[i] = data.charCodeAt(i) & 0xff;
      }
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(bytes);
      }
    });

    const ro = new ResizeObserver(() => {
      scheduleFit();
    });
    ro.observe(el);

    scheduleFit();
    if (isTabActiveRef.current && isActivePaneRef.current) {
      requestAnimationFrame(() => term.focus());
    }

    return () => {
      if (rafFitRef.current !== null) {
        cancelAnimationFrame(rafFitRef.current);
        rafFitRef.current = null;
      }
      if (fontZoomTimerRef.current !== null) {
        clearTimeout(fontZoomTimerRef.current);
        fontZoomTimerRef.current = null;
      }
      ro.disconnect();
      dataDisposable.dispose();
      binaryDisposable.dispose();
      searchResultDisposable.dispose();
      searchAddonRef.current = null;
      fitAddonRef.current = null;
      term.dispose();
      termRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaf.paneId, leaf.sessionId]);

  // Dynamically apply terminal theme, font, zoom, cursor & scrollback settings
  const effectiveFontSize = localFontSize ?? settings.fontSize;

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;

    term.options.theme = { ...resolvedTheme.theme };
    term.options.fontFamily = settings.fontFamily;
    term.options.fontSize = effectiveFontSize;
    term.options.lineHeight = settings.lineHeight;
    term.options.cursorStyle = settings.cursorStyle;
    term.options.cursorBlink = settings.cursorBlink;
    term.options.scrollback = settings.scrollback;
    term.options.macOptionIsMeta = platform === 'darwin';

    scheduleFit();
    const rafRefresh = requestAnimationFrame(() => {
      const t = termRef.current;
      if (t && t.rows > 0) {
        t.refresh(0, t.rows - 1);
      }
    });

    let fontCancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (fontCancelled) return;
        const t = termRef.current;
        if (!t) return;
        scheduleFit();
        if (t.rows > 0) {
          t.refresh(0, t.rows - 1);
        }
      });
    }

    return () => {
      fontCancelled = true;
      cancelAnimationFrame(rafRefresh);
    };
  }, [
    resolvedTheme,
    settings.fontFamily,
    effectiveFontSize,
    settings.lineHeight,
    settings.cursorStyle,
    settings.cursorBlink,
    settings.scrollback,
    platform,
    scheduleFit,
  ]);

  useEffect(() => {
    if (!isTabActive) return;
    scheduleFit();
    const rafRefresh = requestAnimationFrame(() => {
      const t = termRef.current;
      if (t && t.rows > 0) {
        t.refresh(0, t.rows - 1);
      }
      if (isActivePane && !search.open && !snippetsOpen) {
        t?.focus();
      }
    });
    return () => cancelAnimationFrame(rafRefresh);
  }, [isTabActive, isActivePane, search.open, snippetsOpen, scheduleFit]);

  // Measure actual pane header width so split panes collapse overflow icons cleanly
  useEffect(() => {
    const el = paneHeaderRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        if (w > 0) setPaneWidth(w);
      }
    });
    ro.observe(el);
    const initialW = Math.round(el.getBoundingClientRect().width);
    if (initialW > 0) setPaneWidth(initialW);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (moreMenuRef.current?.contains(target) || moreBtnRef.current?.contains(target)) {
        return;
      }
      setMoreMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreMenuOpen(false);
        termRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreMenuOpen]);

  // Transport connection: Authenticated WebSocket OR Demo Mode fallback
  useEffect(() => {
    let cancelled = false;
    let demoUnsub: (() => void) | null = null;
    let pingTimer: number | null = null;
    let initialPingTimer: number | null = null;
    let ws: WebSocket | null = null;

    textDecoderRef.current = new TextDecoder('utf-8');
    highlighterRef.current.reset();
    cwdTailRef.current.value = '';
    setRttMs(null);
    updatePaneStatus(leaf.sessionId, 'connecting');

    const sendPing = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        pingSentAtRef.current = performance.now();
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    };

    const connect = async () => {
      try {
        const ep = await backend.getStreamEndpoint();
        if (cancelled) return;

        if (!ep.wsUrl) {
          isDemoModeRef.current = true;
          demoUnsub = backend.subscribeDemoSessionOutput(leaf.sessionId, (text) => {
            processIncomingChunk(text);
          });
          updatePaneStatus(leaf.sessionId, 'connected');
          if (leaf.kind === 'ssh' || leaf.kind === 'telnet') {
            setRttMs(11);
          }
          return;
        }

        isDemoModeRef.current = false;
        const sep = ep.wsUrl.includes('?') ? '&' : '?';
        const url = `${ep.wsUrl}${sep}token=${encodeURIComponent(ep.token)}&sessionId=${encodeURIComponent(leaf.sessionId)}`;

        ws = new WebSocket(url);
        ws.binaryType = 'arraybuffer';
        wsRef.current = ws;

        let wasOpen = false;
        let receivedExit = false;
        let hadError = false;

        ws.onopen = () => {
          if (cancelled) {
            ws?.close();
            return;
          }
          wasOpen = true;
          updatePaneStatus(leaf.sessionId, 'connected');

          const term = termRef.current;
          if (term && term.cols > 0 && term.rows > 0) {
            lastDimsRef.current = { cols: term.cols, rows: term.rows };
            ws?.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
          }
          scheduleFit();

          initialPingTimer = window.setTimeout(sendPing, 600);
          pingTimer = window.setInterval(sendPing, 10000);
        };

        ws.onmessage = (event: MessageEvent) => {
          if (cancelled) return;
          if (event.data instanceof ArrayBuffer) {
            processIncomingChunk(event.data);
            return;
          }
          if (typeof event.data === 'string') {
            try {
              const msg = JSON.parse(event.data) as {
                type?: string;
                state?: string;
                status?: string;
                code?: number;
                error?: string;
                message?: string;
              };
              if (msg.type === 'status') {
                const st = msg.state ?? msg.status;
                if (
                  st === 'connected' ||
                  st === 'connecting' ||
                  st === 'disconnected' ||
                  st === 'error'
                ) {
                  updatePaneStatus(leaf.sessionId, st, msg.error ?? msg.message);
                }
              } else if (msg.type === 'exit') {
                receivedExit = true;
                const code = typeof msg.code === 'number' ? msg.code : 0;
                termRef.current?.write(`\r\n\x1b[90m[Process exited with code ${code}]\x1b[0m\r\n`);
                updatePaneStatus(leaf.sessionId, 'disconnected', `Process exited (code ${code})`);
              } else if (msg.type === 'error') {
                hadError = true;
                updatePaneStatus(leaf.sessionId, 'error', msg.error ?? msg.message ?? 'Stream error');
              } else if (msg.type === 'pong') {
                if (pingSentAtRef.current > 0) {
                  const elapsed = Math.max(1, Math.round(performance.now() - pingSentAtRef.current));
                  if (leaf.kind === 'ssh' || leaf.kind === 'telnet') {
                    setRttMs(elapsed);
                  }
                }
              }
            } catch {
              processIncomingChunk(event.data);
            }
          }
        };

        ws.onerror = () => {
          if (cancelled) return;
          hadError = true;
          updatePaneStatus(leaf.sessionId, 'error', 'WebSocket transport error');
        };

        ws.onclose = (ev) => {
          if (initialPingTimer !== null) {
            clearTimeout(initialPingTimer);
            initialPingTimer = null;
          }
          if (pingTimer !== null) {
            clearInterval(pingTimer);
            pingTimer = null;
          }
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (cancelled) return;
          if (!receivedExit) {
            if (hadError || !wasOpen) {
              updatePaneStatus(
                leaf.sessionId,
                'error',
                ev.reason || 'Unable to connect to terminal stream'
              );
            } else {
              updatePaneStatus(leaf.sessionId, 'disconnected', ev.reason || 'Connection closed');
            }
          }
        };
      } catch (err) {
        if (!cancelled) {
          updatePaneStatus(
            leaf.sessionId,
            'error',
            err instanceof Error ? err.message : 'Failed to resolve stream endpoint'
          );
        }
      }
    };

    void connect();

    return () => {
      cancelled = true;
      isDemoModeRef.current = false;
      if (initialPingTimer !== null) {
        clearTimeout(initialPingTimer);
        initialPingTimer = null;
      }
      if (pingTimer !== null) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      if (demoUnsub) {
        demoUnsub();
        demoUnsub = null;
      }
      if (ws) {
        try {
          ws.onopen = null;
          ws.onmessage = null;
          ws.onerror = null;
          ws.onclose = null;
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close();
          }
        } catch {
          // ignore
        }
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
      }
    };
  }, [leaf.sessionId, leaf.kind, reconnectTick, updatePaneStatus, scheduleFit, processIncomingChunk]);

  useEffect(() => {
    if (!isTabActive || !isActivePane) return;
    const mac = isMacPlatform(platform);
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        (mac && matchesModShortcut(e, 'f', { platform })) ||
        (!mac && matchesModShortcut(e, 'f', { shift: true, platform }))
      ) {
        e.preventDefault();
        setSearch((prev) => ({ ...prev, open: true }));
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isTabActive, isActivePane, platform]);

  useEffect(() => {
    if (!snippetsOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        snippetsPopoverRef.current?.contains(target) ||
        snippetsButtonRef.current?.contains(target)
      ) {
        return;
      }
      setSnippetsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSnippetsOpen(false);
        termRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [snippetsOpen]);

  const runSearch = useCallback(
    (direction: 'next' | 'prev', queryOverride?: string, caseOverride?: boolean, regexOverride?: boolean) => {
      const addon = searchAddonRef.current;
      if (!addon) return;
      const q = queryOverride ?? search.query;
      if (!q) {
        addon.clearDecorations();
        setSearch((prev) => ({ ...prev, resultIndex: -1, resultCount: 0 }));
        return;
      }
      const opts = {
        caseSensitive: caseOverride ?? search.caseSensitive,
        regex: regexOverride ?? search.regex,
        incremental: direction === 'next',
        decorations: SEARCH_DECORATIONS,
      };
      if (direction === 'next') {
        addon.findNext(q, opts);
      } else {
        addon.findPrevious(q, opts);
      }
    },
    [search.query, search.caseSensitive, search.regex]
  );

  const closeSearch = useCallback(() => {
    searchAddonRef.current?.clearDecorations();
    setSearch((prev) => ({ ...prev, open: false, resultIndex: -1, resultCount: 0 }));
    requestAnimationFrame(() => termRef.current?.focus());
  }, []);

  const handleOpenSearch = () => {
    setActivePane(tabId, leaf.paneId);
    setSnippetsOpen(false);
    setSearch((prev) => ({ ...prev, open: true }));
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  };

  const dispatchSnippetPayload = useCallback(
    (cmd: string, execute: boolean) => {
      const payload = execute ? `${cmd}\r` : cmd;
      sendToOwnTransport(payload);
      trackInputCharacters(payload);
      dispatchToBroadcastTargets(tabId, leaf.paneId, payload);
      requestAnimationFrame(() => termRef.current?.focus());
    },
    [sendToOwnTransport, trackInputCharacters, dispatchToBroadcastTargets, tabId, leaf.paneId]
  );

  const handleRunSnippet = (snip: Snippet, forcePasteOnly = false) => {
    const execute = !forcePasteOnly && snip.autoExecute;
    setSnippetsOpen(false);
    setSnippetFilter('');

    const vars = extractTemplateVars(snip.command);
    if (vars.length > 0) {
      openSnippetParamDialog({
        command: snip.command,
        title: snip.name,
        autoExecute: execute,
        onConfirm: (resolved) => {
          dispatchSnippetPayload(resolved, execute);
        },
      });
      return;
    }

    dispatchSnippetPayload(snip.command, execute);
  };

  const handleToggleRecording = () => {
    if (!recording) {
      transcriptRef.current = '';
      setRecording(true);
      addToast({ title: '开始录制会话日志', variant: 'info' });
    } else {
      setRecording(false);
      addToast({
        title: '已停止录制',
        message: '点击工具栏「导出日志」即可保存本次会话记录。',
        variant: 'success',
      });
    }
  };

  const handleExportTranscript = async () => {
    let text = transcriptRef.current;
    if (!text && termRef.current) {
      const buf = termRef.current.buffer.active;
      const lines: string[] = [];
      for (let i = 0; i < buf.length; i++) {
        lines.push(buf.getLine(i)?.translateToString(true) ?? '');
      }
      text = lines.join('\n').trimEnd();
    }
    if (!text) {
      addToast({ title: '暂无可导出的终端内容', variant: 'info' });
      return;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const safeName = (host?.label || leaf.title || 'session').replace(/[^a-zA-Z0-9._-]/g, '_');
    try {
      const savedPath = await backend.saveTerminalTranscript(`${safeName}-${stamp}.log`, text);
      addToast({
        title: '终端日志已导出',
        message: savedPath || `${safeName}-${stamp}.log`,
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: '导出日志失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    }
  };

  const handleDropUpload = async (e: React.DragEvent<HTMLDivElement>) => {
    dragDepthRef.current = 0;
    setFileDragOver(false);
    if (leaf.kind !== 'ssh' || !leaf.hostId) return;
    e.preventDefault();

    const localPaths: string[] = [];

    const raw = e.dataTransfer.getData('application/x-termgod-sftp');
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as { source?: string; paths?: string[] };
        if (parsed.source === 'local' && Array.isArray(parsed.paths)) {
          localPaths.push(...parsed.paths);
        }
      } catch {
        // ignore
      }
    }

    if (localPaths.length === 0 && e.dataTransfer.files.length > 0) {
      for (let i = 0; i < e.dataTransfer.files.length; i++) {
        const f = e.dataTransfer.files[i] as File & { path?: string };
        if (f.path) localPaths.push(f.path);
      }
      if (localPaths.length === 0) {
        const isWails = await backend.isWails();
        if (isWails) {
          const picked = await backend.pickLocalFiles();
          localPaths.push(...picked);
        } else {
          addToast({
            title: '请使用下方文件面板或桌面端上传',
            message: '浏览器安全限制无法直接读取拖入文件的本地磁盘路径。',
            variant: 'info',
          });
          return;
        }
      }
    }

    if (localPaths.length === 0) return;

    const targetDir = lastCwdRef.current && !/^[A-Za-z]:\\/.test(lastCwdRef.current)
      ? lastCwdRef.current
      : '.';
    let tempSftpId = '';
    try {
      tempSftpId = await backend.sftpOpen(leaf.hostId);
      for (const lp of localPaths) {
        const fname = baseName(lp);
        await backend.sftpUpload(tempSftpId, lp, joinPanePath(targetDir, fname));
      }
      addToast({
        title: '已通过 SFTP 发起上传',
        message: `${localPaths.length} 个文件 → ${targetDir}`,
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: '拖放上传失败',
        message: err instanceof Error ? err.message : String(err),
        variant: 'error',
      });
    } finally {
      if (tempSftpId) {
        void backend.sftpClose(tempSftpId).catch(() => {});
      }
    }
  };

  const handleApplySuggestion = (suggestion: string) => {
    const prefix = typedPrefix;
    if (prefix && suggestion.toLowerCase().startsWith(prefix.toLowerCase())) {
      const suffix = suggestion.slice(prefix.length);
      if (suffix) {
        sendToOwnTransport(suffix);
        trackInputCharacters(suffix);
        dispatchToBroadcastTargets(tabId, leaf.paneId, suffix);
      }
    } else if (!prefix) {
      sendToOwnTransport(suggestion);
      trackInputCharacters(suggestion);
      dispatchToBroadcastTargets(tabId, leaf.paneId, suggestion);
    } else {
      const backspaces = '\x7f'.repeat(prefix.length);
      sendToOwnTransport(backspaces + suggestion);
      trackInputCharacters(backspaces + suggestion);
      dispatchToBroadcastTargets(tabId, leaf.paneId, backspaces + suggestion);
    }
    requestAnimationFrame(() => termRef.current?.focus());
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    setActivePane(tabId, leaf.paneId);

    const term = termRef.current;
    const hasSelection = Boolean(term?.hasSelection());

    const items: ContextMenuItem[] = [
      {
        id: 'copy',
        label: '复制',
        shortcut: formatActionShortcut('copy-terminal', platform),
        disabled: !hasSelection,
        onSelect: () => {
          const text = term?.getSelection();
          if (text) void navigator.clipboard.writeText(text);
          term?.clearSelection();
          term?.focus();
        },
      },
      {
        id: 'paste',
        label: '粘贴',
        shortcut: formatActionShortcut('paste-terminal', platform),
        onSelect: () => {
          void navigator.clipboard
            .readText()
            .then((text) => {
              if (text) term?.paste(text);
            })
            .catch(() => {
              addToast({ title: '剪贴板不可用', variant: 'warning' });
            });
          term?.focus();
        },
      },
      {
        id: 'select-all',
        label: '全选',
        onSelect: () => {
          term?.selectAll();
          term?.focus();
        },
      },
      {
        id: 'clear',
        label: '清空回滚缓冲',
        onSelect: () => {
          term?.clear();
          term?.focus();
        },
      },
      {
        id: 'export-log',
        label: '导出终端日志 (.log)',
        onSelect: () => void handleExportTranscript(),
      },
      { id: 'sep-1', label: '', separator: true, onSelect: () => {} },
      {
        id: 'split-right',
        label: '向右分栏',
        shortcut: formatActionShortcut('split-vertical', platform),
        onSelect: () => void splitPane(tabId, leaf.paneId, 'vertical'),
      },
      {
        id: 'split-down',
        label: '向下分栏',
        shortcut: formatActionShortcut('split-horizontal', platform),
        onSelect: () => void splitPane(tabId, leaf.paneId, 'horizontal'),
      },
    ];

    if (leaf.kind === 'ssh' && leaf.hostId) {
      const targetHostId = leaf.hostId;
      items.push({
        id: 'open-sftp',
        label: '打开 SFTP 文件浏览',
        onSelect: () => openSFTPTab(targetHostId),
      });
    }

    items.push(
      { id: 'sep-2', label: '', separator: true, onSelect: () => {} },
      {
        id: 'close-pane',
        label: paneCount > 1 ? '关闭窗格' : '关闭标签页',
        shortcut: formatActionShortcut('close-tab', platform),
        danger: true,
        onSelect: () => void closePane(tabId, leaf.paneId),
      }
    );

    showContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  const statusDotClass =
    leaf.status === 'connected'
      ? 'bg-apple-green shadow-[0_0_6px_rgba(48,209,88,0.65)]'
      : leaf.status === 'connecting'
        ? 'bg-apple-orange animate-pulse'
        : 'bg-apple-red';

  const hostSubtitle = host
    ? `${host.username}@${host.address}:${host.port}`
    : leaf.kind === 'ssh'
      ? 'SSH 会话'
      : leaf.kind === 'telnet'
        ? 'Telnet 会话'
        : '本地终端';

  const statusLabel =
    leaf.status === 'connected'
      ? '已连接'
      : leaf.status === 'connecting'
        ? '连接中'
        : leaf.status === 'error'
          ? '连接异常'
          : '已断开';

  const findShortcutLabel = formatActionShortcut('find-terminal', platform);
  const splitRightShortcutLabel = formatActionShortcut('split-vertical', platform);
  const splitDownShortcutLabel = formatActionShortcut('split-horizontal', platform);
  const closePaneShortcutLabel = formatActionShortcut('close-tab', platform);
  const broadcastShortcutLabel = formatActionShortcut('toggle-broadcast', platform);

  const isWideHeader = paneWidth >= 560;
  const isMediumHeader = paneWidth >= 400 && paneWidth < 560;
  const showInlineSearch = isWideHeader || isMediumHeader || paneWidth >= 300;
  const showInlineSplit = isWideHeader || isMediumHeader;
  const showInlineHostSubtitle = paneWidth >= 660;
  const showInlineRtt = paneWidth >= 460;
  const showInlinePills = paneWidth >= 520;
  const hasHiddenActiveState =
    !isWideHeader &&
    (recording || ((broadcastEnabled || globalBroadcastActive) && !showInlinePills));

  const iconBtnCls = (active = false) =>
    `h-[22px] w-[22px] rounded-[5px] flex items-center justify-center shrink-0 transition-colors ${
      active
        ? 'bg-[var(--accent)] text-white'
        : resolvedTheme.isDark
          ? 'text-white/65 hover:text-white hover:bg-white/10'
          : 'text-black/65 hover:text-black hover:bg-black/5'
    }`;

  return (
    <div
      onMouseDown={() => setActivePane(tabId, leaf.paneId)}
      className={`flex-1 flex flex-col min-w-0 min-h-0 relative overflow-hidden transition-[box-shadow] ${
        paneCount > 1 && isActivePane
          ? 'ring-1 ring-inset ring-[var(--accent)]/60'
          : ''
      }`}
      style={{ backgroundColor: resolvedTheme.theme.background }}
    >
      {/* Compact 30px Container-Responsive Pane Toolbar */}
      <div
        ref={paneHeaderRef}
        className={`h-[30px] shrink-0 px-2.5 flex items-center justify-between gap-2 border-b select-none backdrop-blur-md transition-colors relative z-20 ${
          resolvedTheme.isDark
            ? 'bg-black/35 border-white/10 text-[#F5F5F7]'
            : 'bg-white/75 border-black/10 text-[#1D1D1F]'
        }`}
      >
        {/* Left: Status dot + Title + Progressive Badges (never crushed by right buttons) */}
        <div className="flex-1 flex items-center gap-1.5 min-w-0 overflow-hidden">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass}`}
            title={`状态: ${statusLabel} · ${hostSubtitle}${rttMs !== null ? ` · ${rttMs}ms` : ''}`}
          />
          <span className="text-[12px] font-medium truncate min-w-0">{leaf.title}</span>
          {showInlineHostSubtitle && (
            <span
              className={`text-[11px] font-mono truncate max-w-[180px] ${
                resolvedTheme.isDark ? 'text-white/45' : 'text-black/45'
              }`}
            >
              {hostSubtitle}
            </span>
          )}

          {showInlineRtt &&
            (leaf.kind === 'ssh' || leaf.kind === 'telnet') &&
            rttMs !== null &&
            leaf.status === 'connected' && (
              <span
                title="WebSocket 实时往返延迟"
                className={`px-1.5 py-0.2 rounded-[4px] font-mono text-[10px] tabular-nums shrink-0 ${
                  rttMs < 80
                    ? 'bg-apple-green/15 text-apple-green'
                    : rttMs < 200
                      ? 'bg-apple-orange/15 text-apple-orange'
                      : 'bg-apple-red/15 text-apple-red'
                }`}
              >
                {rttMs}ms
              </span>
            )}

          {showInlinePills && recording && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-medium bg-apple-red/20 text-apple-red border border-apple-red/30 inline-flex items-center gap-1 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-apple-red animate-pulse" />
              <span>录制中</span>
            </span>
          )}

          {showInlinePills && (broadcastEnabled || globalBroadcastActive) && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-medium bg-apple-orange/20 text-apple-orange border border-apple-orange/30 inline-flex items-center gap-1 shrink-0">
              <Radio className="w-2.5 h-2.5" />
              <span>{globalBroadcastActive ? '全局广播' : '广播'}</span>
            </span>
          )}
        </div>

        {/* Right: Quick Action Buttons (overflow cleanly collapses into ... menu on narrow split panes) */}
        <div className="flex items-center gap-0.5 shrink-0">
          {isWideHeader && (
            <>
              {paneCount > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleBroadcast(tabId);
                  }}
                  title={`切换窗格广播 (${broadcastShortcutLabel})`}
                  className={`h-[22px] px-1.5 rounded-[5px] flex items-center gap-1 text-[11px] font-medium transition-colors mr-0.5 shrink-0 ${
                    broadcastEnabled
                      ? 'bg-apple-orange/20 text-apple-orange'
                      : resolvedTheme.isDark
                        ? 'text-white/60 hover:text-white hover:bg-white/10'
                        : 'text-black/60 hover:text-black hover:bg-black/5'
                  }`}
                >
                  <Radio className="w-3 h-3" />
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setHighlightOn((v) => !v);
                }}
                title={highlightOn ? '关闭关键词高亮' : '开启关键词高亮'}
                className={iconBtnCls(highlightOn)}
              >
                <Highlighter className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setAutocompleteOpen((v) => !v);
                }}
                title="智能命令补全条"
                className={iconBtnCls(autocompleteOpen)}
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleToggleRecording();
                }}
                title={recording ? '停止录制会话' : '录制会话日志'}
                className={`h-[22px] w-[22px] rounded-[5px] flex items-center justify-center shrink-0 transition-colors ${
                  recording
                    ? 'bg-apple-red/20 text-apple-red'
                    : resolvedTheme.isDark
                      ? 'text-white/65 hover:text-white hover:bg-white/10'
                      : 'text-black/65 hover:text-black hover:bg-black/5'
                }`}
              >
                {recording ? (
                  <Square className="w-3 h-3 fill-current" />
                ) : (
                  <Circle className="w-3 h-3 text-apple-red" />
                )}
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleExportTranscript();
                }}
                title="导出终端日志 (.log)"
                className={iconBtnCls(false)}
              >
                <FileDown className="w-3.5 h-3.5" />
              </button>

              <button
                ref={snippetsButtonRef}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActivePane(tabId, leaf.paneId);
                  setSnippetsOpen((prev) => {
                    const next = !prev;
                    if (next) {
                      requestAnimationFrame(() => snippetFilterInputRef.current?.focus());
                    }
                    return next;
                  });
                }}
                title="命令片段"
                className={iconBtnCls(snippetsOpen)}
              >
                <Code2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {showInlineSearch && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleOpenSearch();
              }}
              title={`查找 (${findShortcutLabel})`}
              className={iconBtnCls(search.open)}
            >
              <Search className="w-3.5 h-3.5" />
            </button>
          )}

          {isWideHeader && leaf.kind === 'ssh' && leaf.hostId && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (leaf.hostId) openSFTPTab(leaf.hostId);
              }}
              title="打开 SFTP 文件浏览"
              className={iconBtnCls(false)}
            >
              <FolderSync className="w-3.5 h-3.5" />
            </button>
          )}

          {showInlineSplit && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void splitPane(tabId, leaf.paneId, 'vertical');
                }}
                title={`向右分栏 (${splitRightShortcutLabel})`}
                className={iconBtnCls(false)}
              >
                <Columns2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void splitPane(tabId, leaf.paneId, 'horizontal');
                }}
                title={`向下分栏 (${splitDownShortcutLabel})`}
                className={iconBtnCls(false)}
              >
                <Rows2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {!isWideHeader && (
            <button
              ref={moreBtnRef}
              type="button"
              data-testid="pane-overflow-btn"
              onClick={(e) => {
                e.stopPropagation();
                setActivePane(tabId, leaf.paneId);
                setSnippetsOpen(false);
                setMoreMenuOpen((v) => !v);
              }}
              title="更多终端工具"
              aria-expanded={moreMenuOpen}
              className={`relative ${iconBtnCls(moreMenuOpen)}`}
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
              {hasHiddenActiveState && (
                <span
                  className={`absolute top-[2px] right-[2px] w-1.5 h-1.5 rounded-full ${
                    recording ? 'bg-apple-red animate-pulse' : 'bg-apple-orange'
                  }`}
                />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void closePane(tabId, leaf.paneId);
            }}
            title={`关闭窗格 (${closePaneShortcutLabel})`}
            className={`h-[22px] w-[22px] rounded-[5px] flex items-center justify-center shrink-0 transition-colors ${
              resolvedTheme.isDark
                ? 'text-white/65 hover:text-apple-red hover:bg-white/10'
                : 'text-black/65 hover:text-apple-red hover:bg-black/5'
            }`}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Responsive Overflow Popover for Narrow Split Panes */}
      {moreMenuOpen && !isWideHeader && (
        <div
          ref={moreMenuRef}
          data-testid="pane-overflow-menu"
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-[34px] right-2 z-30 w-[212px] tg-menu-glass rounded-[9px] p-1 space-y-0.5 tg-sheet-in"
        >
          {!showInlineSearch && (
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                handleOpenSearch();
              }}
              className="tg-menu-item"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-apple-accent" />
                <span>查找终端内容</span>
              </span>
            </button>
          )}

          {!showInlineSplit && (
            <>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void splitPane(tabId, leaf.paneId, 'vertical');
                }}
                className="tg-menu-item"
              >
                <span className="inline-flex items-center gap-2">
                  <Columns2 className="w-3.5 h-3.5 text-apple-accent" />
                  <span>向右分栏</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  void splitPane(tabId, leaf.paneId, 'horizontal');
                }}
                className="tg-menu-item"
              >
                <span className="inline-flex items-center gap-2">
                  <Rows2 className="w-3.5 h-3.5 text-apple-accent" />
                  <span>向下分栏</span>
                </span>
              </button>
            </>
          )}

          {leaf.kind === 'ssh' && leaf.hostId && (
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                if (leaf.hostId) openSFTPTab(leaf.hostId);
              }}
              className="tg-menu-item"
            >
              <span className="inline-flex items-center gap-2">
                <FolderSync className="w-3.5 h-3.5 text-apple-teal" />
                <span>打开 SFTP 文件浏览</span>
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setMoreMenuOpen(false);
              setActivePane(tabId, leaf.paneId);
              setSnippetsOpen(true);
              requestAnimationFrame(() => snippetFilterInputRef.current?.focus());
            }}
            className="tg-menu-item"
          >
            <span className="inline-flex items-center gap-2">
              <Code2 className="w-3.5 h-3.5 text-apple-accent" />
              <span>命令片段</span>
            </span>
          </button>

          <div className="my-1 border-t border-[var(--border)]" />

          <button
            type="button"
            onClick={() => {
              setHighlightOn((v) => !v);
              setMoreMenuOpen(false);
            }}
            className="tg-menu-item"
          >
            <span className="inline-flex items-center gap-2">
              <Highlighter className="w-3.5 h-3.5 text-apple-accent" />
              <span>关键词高亮</span>
            </span>
            {highlightOn && <Check className="w-3.5 h-3.5 text-apple-accent" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setAutocompleteOpen((v) => !v);
              setMoreMenuOpen(false);
            }}
            className="tg-menu-item"
          >
            <span className="inline-flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-apple-purple" />
              <span>智能补全条</span>
            </span>
            {autocompleteOpen && <Check className="w-3.5 h-3.5 text-apple-accent" />}
          </button>

          <button
            type="button"
            onClick={() => {
              handleToggleRecording();
              setMoreMenuOpen(false);
            }}
            className="tg-menu-item"
          >
            <span className="inline-flex items-center gap-2">
              {recording ? (
                <Square className="w-3.5 h-3.5 text-apple-red fill-current" />
              ) : (
                <Circle className="w-3.5 h-3.5 text-apple-red" />
              )}
              <span>{recording ? '停止录制会话' : '录制会话日志'}</span>
            </span>
            {recording && <span className="w-2 h-2 rounded-full bg-apple-red animate-pulse" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setMoreMenuOpen(false);
              void handleExportTranscript();
            }}
            className="tg-menu-item"
          >
            <span className="inline-flex items-center gap-2">
              <FileDown className="w-3.5 h-3.5 text-apple-secondary" />
              <span>导出终端日志 (.log)</span>
            </span>
          </button>

          {paneCount > 1 && (
            <button
              type="button"
              onClick={() => {
                toggleBroadcast(tabId);
                setMoreMenuOpen(false);
              }}
              className="tg-menu-item"
            >
              <span className="inline-flex items-center gap-2">
                <Radio className="w-3.5 h-3.5 text-apple-orange" />
                <span>窗格广播输入</span>
              </span>
              {broadcastEnabled && <Check className="w-3.5 h-3.5 text-apple-orange" />}
            </button>
          )}
        </div>
      )}

      {/* Snippets Quick-Pick Popover */}
      {snippetsOpen && (
        <div
          ref={snippetsPopoverRef}
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-[36px] right-3 z-30 w-[320px] max-h-[340px] flex flex-col tg-glass rounded-[10px] overflow-hidden tg-sheet-in"
        >
          <div className="p-2 border-b border-[var(--border)] flex items-center gap-2">
            <Search className="w-3.5 h-3.5 text-apple-tertiary shrink-0 ml-1" />
            <input
              ref={snippetFilterInputRef}
              type="text"
              value={snippetFilter}
              onChange={(e) => setSnippetFilter(e.target.value)}
              placeholder="筛选命令片段..."
              className="flex-1 bg-transparent text-[12px] text-apple-text placeholder:text-apple-tertiary outline-none focus:shadow-none"
            />
            {snippetFilter && (
              <button
                type="button"
                onClick={() => setSnippetFilter('')}
                className="w-5 h-5 rounded flex items-center justify-center text-apple-tertiary hover:text-apple-text"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
            {filteredSnippets.length === 0 ? (
              <div className="py-6 text-center text-[12px] text-apple-secondary">
                无匹配的命令片段
              </div>
            ) : (
              filteredSnippets.map((snip) => (
                <div
                  key={snip.id}
                  onClick={(e) => handleRunSnippet(snip, e.shiftKey)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleRunSnippet(snip, e.shiftKey);
                  }}
                  className="group px-2.5 py-2 rounded-[6px] hover:bg-apple-toolbarHover cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-apple-text truncate">
                      {snip.name}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] px-1.5 py-0.2 rounded bg-apple-control text-apple-tertiary">
                        {snip.group}
                      </span>
                      <Play className="w-3 h-3 text-apple-accent opacity-0 group-hover:opacity-100 transition-opacity" />
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono text-apple-secondary truncate">
                    {snip.command}
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="px-3 py-1.5 border-t border-[var(--border)] text-[10.5px] text-apple-tertiary flex items-center justify-between bg-apple-panel/60">
            <span>点击发送 · Shift+点击仅粘贴</span>
            {(broadcastEnabled || globalBroadcastActive) && (
              <span className="text-apple-orange font-medium">广播中</span>
            )}
          </div>
        </div>
      )}

      {/* Floating Find Bar */}
      {search.open && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-[38px] right-3 z-20 tg-glass rounded-[9px] px-2 py-1 flex items-center gap-1 tg-sheet-in"
        >
          <Search className="w-3.5 h-3.5 text-apple-tertiary ml-1 shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={search.query}
            onChange={(e) => {
              const q = e.target.value;
              setSearch((prev) => ({ ...prev, query: q }));
              runSearch('next', q);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                closeSearch();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runSearch(e.shiftKey ? 'prev' : 'next');
              }
            }}
            placeholder="查找..."
            className="w-[155px] bg-transparent text-[12px] text-apple-text placeholder:text-apple-tertiary px-1 outline-none focus:shadow-none"
          />

          {search.query && (
            <span className="text-[11px] font-mono tabular-nums text-apple-tertiary px-1 whitespace-nowrap">
              {search.resultCount > 0
                ? `${search.resultIndex + 1}/${search.resultCount}`
                : '0/0'}
            </span>
          )}

          <button
            type="button"
            title="区分大小写"
            onClick={() => {
              const nextCase = !search.caseSensitive;
              setSearch((prev) => ({ ...prev, caseSensitive: nextCase }));
              runSearch('next', search.query, nextCase, search.regex);
            }}
            className={`h-[22px] px-1.5 rounded-[5px] text-[11px] font-mono font-semibold transition-colors ${
              search.caseSensitive
                ? 'bg-[var(--accent)] text-white'
                : 'text-apple-secondary hover:bg-apple-toolbarHover hover:text-apple-text'
            }`}
          >
            Aa
          </button>

          <button
            type="button"
            title="正则表达式"
            onClick={() => {
              const nextRegex = !search.regex;
              setSearch((prev) => ({ ...prev, regex: nextRegex }));
              runSearch('next', search.query, search.caseSensitive, nextRegex);
            }}
            className={`h-[22px] px-1.5 rounded-[5px] text-[11px] font-mono font-semibold transition-colors ${
              search.regex
                ? 'bg-[var(--accent)] text-white'
                : 'text-apple-secondary hover:bg-apple-toolbarHover hover:text-apple-text'
            }`}
          >
            .*
          </button>

          <div className="w-[1px] h-3.5 bg-[var(--border)] mx-0.5" />

          <button
            type="button"
            title="上一个匹配 (Shift+Enter)"
            onClick={() => runSearch('prev')}
            className="h-[22px] w-[22px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:bg-apple-toolbarHover hover:text-apple-text"
          >
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="下一个匹配 (Enter)"
            onClick={() => runSearch('next')}
            className="h-[22px] w-[22px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:bg-apple-toolbarHover hover:text-apple-text"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="关闭查找 (Esc)"
            onClick={closeSearch}
            className="h-[22px] w-[22px] rounded-[5px] flex items-center justify-center text-apple-secondary hover:bg-apple-toolbarHover hover:text-apple-text"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* xterm.js Viewport */}
      <div
        onContextMenu={handleContextMenu}
        onClick={() => {
          setActivePane(tabId, leaf.paneId);
          termRef.current?.focus();
        }}
        onDragEnter={(e) => {
          if (leaf.kind !== 'ssh' || !leaf.hostId) return;
          if (
            e.dataTransfer.types.includes('Files') ||
            e.dataTransfer.types.includes('application/x-termgod-sftp')
          ) {
            dragDepthRef.current += 1;
            setFileDragOver(true);
          }
        }}
        onDragOver={(e) => {
          if (leaf.kind !== 'ssh' || !leaf.hostId) return;
          if (
            e.dataTransfer.types.includes('Files') ||
            e.dataTransfer.types.includes('application/x-termgod-sftp')
          ) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDragLeave={() => {
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setFileDragOver(false);
        }}
        onDrop={(e) => void handleDropUpload(e)}
        className="flex-1 min-w-0 min-h-0 p-2 overflow-hidden relative"
      >
        <div ref={containerRef} className="w-full h-full" />

        {/* Transient Font Zoom Badge */}
        {fontZoomBadge && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-2.5 py-1 rounded-[7px] tg-glass text-[11.5px] font-mono text-apple-text pointer-events-none tg-sheet-in">
            字体大小: {fontZoomBadge}
          </div>
        )}

        {/* Drag-to-Upload SFTP Overlay */}
        {fileDragOver && (
          <div className="absolute inset-2 z-20 rounded-[8px] border-2 border-dashed border-[var(--accent)] bg-apple-accentSoft/60 backdrop-blur-sm flex flex-col items-center justify-center gap-1.5 text-apple-text pointer-events-none">
            <Upload className="w-6 h-6 text-apple-accent" />
            <span className="text-[12.5px] font-semibold">松开以通过 SFTP 上传到当前目录</span>
          </div>
        )}

        {/* Disconnected / Error Reconnect Overlay (with Auto-Reconnect Countdown) */}
        {(leaf.status === 'disconnected' || leaf.status === 'error') && !overlayDismissed && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 tg-glass rounded-[10px] px-4 py-2.5 flex items-center gap-3 tg-sheet-in max-w-[92%]">
            <AlertCircle
              className={`w-4 h-4 shrink-0 ${
                leaf.status === 'error' ? 'text-apple-red' : 'text-apple-orange'
              }`}
            />
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-apple-text">
                {autoCountdown !== null
                  ? `${autoCountdown} 秒后自动重连...`
                  : leaf.status === 'error'
                    ? '连接中断'
                    : '会话已断开'}
              </div>
              {leaf.errorMessage && (
                <div className="text-[11px] text-apple-secondary truncate max-w-[260px]">
                  {leaf.errorMessage}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {autoCountdown !== null && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setAutoReconnectCancelled(true);
                    setAutoCountdown(null);
                  }}
                  className="tg-btn"
                >
                  取消自动重连
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setAutoReconnectCancelled(false);
                  setReconnectTick((t) => t + 1);
                }}
                className="tg-btn-primary"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{autoCountdown !== null ? '立即重连' : '重新连接'}</span>
              </button>
              {leaf.kind === 'ssh' && leaf.hostId ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (leaf.hostId) void openSSHTab(leaf.hostId);
                  }}
                  className="tg-btn"
                >
                  <TerminalIcon className="w-3 h-3" />
                  <span>新建会话</span>
                </button>
              ) : leaf.kind === 'local' ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void openLocalTab();
                  }}
                  className="tg-btn"
                >
                  <TerminalIcon className="w-3 h-3" />
                  <span>新建终端</span>
                </button>
              ) : null}
              <button
                type="button"
                aria-label="关闭提示"
                onClick={(e) => {
                  e.stopPropagation();
                  setOverlayDismissed(true);
                }}
                className="w-[24px] h-[24px] rounded-[5px] flex items-center justify-center text-apple-tertiary hover:text-apple-text hover:bg-apple-toolbarHover"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* WindTerm Smart Auto-Complete Strip */}
      {autocompleteOpen && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="h-[28px] shrink-0 px-2.5 border-t border-white/10 bg-black/40 backdrop-blur-md flex items-center gap-1.5 overflow-x-auto tg-no-scrollbar select-none"
        >
          <span className="inline-flex items-center gap-1 text-[10.5px] text-white/55 shrink-0 mr-1">
            <Sparkles className="w-3 h-3 text-apple-accent" />
            <span>补全:</span>
          </span>
          {autocompleteSuggestions.length === 0 ? (
            <span className="text-[11px] text-white/40">输入命令以获取智能补全建议</span>
          ) : (
            autocompleteSuggestions.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => handleApplySuggestion(item)}
                title={`点击填入: ${item}`}
                className="h-[20px] px-2 rounded-[4px] bg-white/10 hover:bg-[var(--accent)] text-white/85 hover:text-white font-mono text-[11px] whitespace-nowrap shrink-0 transition-colors"
              >
                {item}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
