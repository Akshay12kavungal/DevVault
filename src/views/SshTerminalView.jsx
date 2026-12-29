import React, { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import "@xterm/xterm/css/xterm.css";
import {
  TerminalSquare,
  Plus,
  X,
  Columns,
  Trash2,
  Search,
  RefreshCw,
  AlertTriangle,
  Play,
  Square,
  ShieldCheck,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { useAppStore } from "@/store/useAppStore";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";

const XTERM_THEMES = {
  dark: {
    background: "#0d1117",
    foreground: "#e6edf3",
    cursor: "#3fb950",
    selectionBackground: "#264f78",
    black: "#484f58",
    red: "#ff7b72",
    green: "#3fb950",
    yellow: "#d29922",
    blue: "#58a6ff",
    magenta: "#bc8cff",
    cyan: "#39c5cf",
    white: "#b1bac4",
    brightBlack: "#6e7681",
    brightRed: "#ffa198",
    brightGreen: "#56d364",
    brightYellow: "#e3b341",
    brightBlue: "#79c0ff",
    brightMagenta: "#d2a8ff",
    brightCyan: "#56d4dd",
    brightWhite: "#f0f6fc",
  },
  slate: {
    background: "#0f172a",
    foreground: "#e2e8f0",
    cursor: "#38bdf8",
    selectionBackground: "#334155",
  },
  matrix: {
    background: "#050a05",
    foreground: "#4ade80",
    cursor: "#86efac",
    selectionBackground: "#14532d",
  },
};

function makeTabId() {
  return `term-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function XTermPane({
  tab,
  termTheme,
  fontSize,
  searchQuery,
  searchDirection,
  registerHandle,
  onHostKeyError,
  onClose,
  onReconnect,
  onTrustHostKey,
}) {
  const containerRef = useRef(null);
  const termRef = useRef(null);
  const fitRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      scrollback: 5000,
      fontSize,
      fontFamily: '"JetBrains Mono", "Fira Code", "Cascadia Code", monospace',
      theme: XTERM_THEMES[termTheme] || XTERM_THEMES.dark,
      allowProposedApi: true,
    });
    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.open(el);
    fitAddon.fit();

    termRef.current = term;
    fitRef.current = fitAddon;
    searchRef.current = searchAddon;

    // Register handle so parent event listener writes raw PTY bytes directly.
    registerHandle(tab.id, {
      write: (data) => {
        term.write(data);
        if (
          data.includes("Host key verification failed") ||
          data.includes("host key is known for")
        ) {
          onHostKeyError(tab.id);
        }
      },
      clear: () => term.clear(),
      fit: () => {
        fitAddon.fit();
        return { cols: term.cols, rows: term.rows };
      },
      focus: () => term.focus(),
    });

    // Forward raw keystrokes (Enter, Tab, Arrows, Ctrl+C, vim, htop, etc.) to Rust PTY.
    const dataDisp = term.onData((data) => {
      tauriApi.sendTerminalInput(tab.id, data).catch(() => {});
    });

    const resizeObserver = new ResizeObserver(() => {
      try {
        fitAddon.fit();
        tauriApi.resizeTerminalSession(tab.id, term.cols, term.rows).catch(() => {});
      } catch {
        // ignore transient layout errors
      }
    });
    resizeObserver.observe(el);

    // Sync initial dimensions once mounted.
    tauriApi.resizeTerminalSession(tab.id, term.cols, term.rows).catch(() => {});
    term.focus();

    return () => {
      registerHandle(tab.id, null);
      resizeObserver.disconnect();
      dataDisp.dispose();
      term.dispose();
    };
  }, [tab.id]);

  // Live theme updates
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = XTERM_THEMES[termTheme] || XTERM_THEMES.dark;
    }
  }, [termTheme]);

  // Live font size updates
  useEffect(() => {
    if (termRef.current && fitRef.current) {
      termRef.current.options.fontSize = fontSize;
      fitRef.current.fit();
      tauriApi
        .resizeTerminalSession(tab.id, termRef.current.cols, termRef.current.rows)
        .catch(() => {});
    }
  }, [fontSize, tab.id]);

  // Search triggers
  useEffect(() => {
    if (!searchRef.current || !searchQuery) return;
    if (searchDirection?.dir === "prev") {
      searchRef.current.findPrevious(searchQuery);
    } else {
      searchRef.current.findNext(searchQuery);
    }
  }, [searchQuery, searchDirection]);

  const isProd = tab.environmentKind === "production";

  return (
    <div className="flex h-full min-h-[420px] flex-col overflow-hidden rounded-lg border border-border bg-[#0d1117]">
      {isProd && (
        <div className="flex items-center gap-2 border-b border-destructive/40 bg-destructive/20 px-3 py-1 text-[11px] font-medium text-foreground">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-destructive" />
          <span>
            PRODUCTION SESSION — {tab.label} ({tab.hostLabel}).
          </span>
        </div>
      )}

      {tab.needsHostKeyTrust && (
        <div className="flex items-center justify-between gap-2 border-b border-warning/40 bg-warning/15 px-3 py-1.5 text-[11px] text-foreground">
          <span>
            Unknown SSH host key for <strong>{tab.hostLabel}</strong>.
          </span>
          <Button size="sm" variant="secondary" onClick={() => onTrustHostKey(tab)}>
            <ShieldCheck className="h-3.5 w-3.5" />
            Trust Host Key &amp; Reconnect
          </Button>
        </div>
      )}

      <div className="flex items-center justify-between border-b border-border bg-surface-elevated px-3 py-1.5 text-[11px]">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${tab.connected ? "bg-success" : "bg-muted-foreground"}`}
          />
          <span className="truncate font-medium text-foreground">{tab.label}</span>
          <span className="truncate font-mono text-muted-foreground">{tab.hostLabel}</span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => termRef.current?.clear()}
            title="Clear terminal"
          >
            <Trash2 className="h-3 w-3" />
          </Button>
          {!tab.connected && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onReconnect(tab)}
              title="Reconnect"
            >
              <RefreshCw className="h-3 w-3" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onClose(tab.id)}
            title="Close session"
          >
            <Square className="h-3 w-3 text-destructive" />
          </Button>
        </div>
      </div>

      <div
        ref={containerRef}
        onClick={() => termRef.current?.focus()}
        className="flex-1 overflow-hidden p-1.5"
      />
    </div>
  );
}

export function SshTerminalView() {
  const { setActiveView, pendingConnectServerId, clearPendingConnect } = useAppStore();
  const [servers, setServers] = useState([]);
  const [tabs, setTabs] = useState([]);
  const [activeTabId, setActiveTabId] = useState(null);
  const [splitTabId, setSplitTabId] = useState(null);
  const [splitEnabled, setSplitEnabled] = useState(false);

  const [selectedServerId, setSelectedServerId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchDirection, setSearchDirection] = useState({ dir: "next", seq: 0 });
  const [fontSize, setFontSize] = useState(13);
  const [termTheme, setTermTheme] = useState("dark");
  const [error, setError] = useState(null);

  const handlesRef = useRef({});
  const pendingBuffersRef = useRef({});

  const registerHandle = (id, handle) => {
    if (handle) {
      handlesRef.current[id] = handle;
      const queued = pendingBuffersRef.current[id];
      if (queued?.length) {
        queued.forEach((chunk) => handle.write(chunk));
        delete pendingBuffersRef.current[id];
      }
    } else {
      delete handlesRef.current[id];
    }
  };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    tauriApi
      .listServers()
      .then((list) => {
        setServers(list);
        if (list.length > 0 && !pendingConnectServerId) {
          setSelectedServerId(list[0].id);
        }
      })
      .catch((err) => setError(String(err)));
  }, []);

  // One-click connect from Server Manager.
  useEffect(() => {
    if (!pendingConnectServerId || !isTauriRuntime()) return;
    const serverId = pendingConnectServerId;
    clearPendingConnect();
    setSelectedServerId(serverId);
    startSession("ssh", serverId);
  }, [pendingConnectServerId]);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let cancelled = false;
    let unlistenOut;
    let unlistenExit;

    (async () => {
      const outFn = await listen("terminal-output", (event) => {
        const { session_id, data } = event.payload || {};
        if (!session_id || !data) return;
        const handle = handlesRef.current[session_id];
        if (handle) {
          handle.write(data);
        } else {
          if (!pendingBuffersRef.current[session_id]) {
            pendingBuffersRef.current[session_id] = [];
          }
          pendingBuffersRef.current[session_id].push(data);
        }
      });
      if (cancelled) {
        outFn();
        return;
      }
      unlistenOut = outFn;

      const exitFn = await listen("terminal-exit", (event) => {
        const { session_id, message } = event.payload || {};
        if (!session_id) return;
        handlesRef.current[session_id]?.write(`\r\n\x1b[36m[DevVault] ${message}\x1b[0m\r\n`);
        setTabs((prev) =>
          prev.map((tab) => (tab.id === session_id ? { ...tab, connected: false } : tab))
        );
      });
      if (cancelled) {
        exitFn();
        return;
      }
      unlistenExit = exitFn;
    })();

    return () => {
      cancelled = true;
      if (unlistenOut) unlistenOut();
      if (unlistenExit) unlistenExit();
    };
  }, []);

  const markNeedsHostKeyTrust = (tabId) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === tabId && !t.needsHostKeyTrust ? { ...t, needsHostKeyTrust: true } : t))
    );
  };

  const startSession = async (mode, serverId = null) => {
    setError(null);
    const id = makeTabId();
    try {
      const res = await tauriApi.startTerminalSession({
        session_id: id,
        mode,
        server_id: mode === "ssh" ? serverId : null,
        cols: 100,
        rows: 30,
      });
      const newTab = {
        id: res.session_id,
        mode,
        serverId: mode === "ssh" ? serverId : null,
        label: res.label,
        hostLabel: res.host_label,
        environmentKind: res.environment_kind,
        connected: true,
        needsHostKeyTrust: false,
      };
      setTabs((prev) => {
        const next = [...prev, newTab];
        useAppStore.setState({
          activeServerName: res.label,
          activeSessionCount: next.filter((t) => t.connected).length,
        });
        return next;
      });
      setActiveTabId(id);
      if (splitEnabled && !splitTabId) setSplitTabId(id);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to start session.");
    }
  };

  const closeTab = async (tabId) => {
    try {
      await tauriApi.closeTerminalSession(tabId);
    } catch {
      // ignore if already exited
    }
    delete pendingBuffersRef.current[tabId];
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== tabId);
      if (activeTabId === tabId) setActiveTabId(next[0]?.id || null);
      if (splitTabId === tabId) {
        setSplitTabId(next.find((t) => t.id !== activeTabId)?.id || null);
      }
      useAppStore.setState({
        activeSessionCount: next.filter((t) => t.connected).length,
      });
      return next;
    });
  };

  const handleTrustHostKeyAndReconnect = async (tab) => {
    if (!tab.serverId) return;
    setError(null);
    try {
      const preview = await tauriApi.previewServerHostKey(tab.serverId);
      const warning = preview.changed
        ? `WARNING: HOST KEY HAS CHANGED!\nPrevious: ${preview.stored_fingerprint}\nNew:      ${preview.fingerprint_sha256}\n\n`
        : "";
      const ok = window.confirm(
        `${warning}Trust SSH host key for ${preview.host}:${preview.port} (${preview.key_type})?\n\nFingerprint:\n${preview.fingerprint_sha256}\n\nThis will add it to DevVault known_hosts and ~/.ssh/known_hosts.`
      );
      if (!ok) return;
      await tauriApi.trustServerHostKey(preview);
      await closeTab(tab.id);
      await startSession(tab.mode, tab.serverId);
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to trust host key.");
    }
  };

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0] || null;
  const splitTab = tabs.find((t) => t.id === splitTabId && t.id !== activeTab?.id) || null;

  return (
    <div className="flex h-full flex-col space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-foreground">SSH Terminal</h2>
          <p className="text-xs text-muted-foreground">
            Interactive PTY terminal (xterm.js + OpenSSH) supporting vim, nano, htop, colors, Tab completion, and split views.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedServerId}
            onChange={(e) => setSelectedServerId(e.target.value)}
            className="h-8 rounded-md border border-border bg-surface px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
          >
            {servers.length === 0 ? (
              <option value="">No saved servers</option>
            ) : (
              servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.host})
                </option>
              ))
            )}
          </select>
          <Button
            size="sm"
            disabled={!selectedServerId}
            onClick={() => startSession("ssh", selectedServerId)}
          >
            <Play className="h-3.5 w-3.5" />
            Connect SSH
          </Button>
          <Button variant="secondary" size="sm" onClick={() => startSession("local")}>
            <Plus className="h-3.5 w-3.5" />
            Local Shell
          </Button>
          <Button
            variant={splitEnabled ? "primary" : "secondary"}
            size="sm"
            onClick={() => setSplitEnabled((v) => !v)}
            title="Toggle split terminal view"
          >
            <Columns className="h-3.5 w-3.5" />
            Split
          </Button>
        </div>
      </div>

      {/* Search / Theme / Font row */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex flex-1 min-w-[200px] items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <input
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchDirection((s) => ({ dir: "next", seq: s.seq + 1 }));
            }}
            placeholder="Search terminal output..."
            className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-16 text-xs text-foreground focus:border-primary focus:outline-none"
          />
          <div className="absolute right-1 flex items-center">
            <button
              type="button"
              onClick={() => setSearchDirection((s) => ({ dir: "prev", seq: s.seq + 1 }))}
              className="p-1 text-muted-foreground hover:text-foreground"
              title="Previous match"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSearchDirection((s) => ({ dir: "next", seq: s.seq + 1 }))}
              className="p-1 text-muted-foreground hover:text-foreground"
              title="Next match"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <select
          value={termTheme}
          onChange={(e) => setTermTheme(e.target.value)}
          className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-foreground"
        >
          <option value="dark">Theme: GitHub Dark</option>
          <option value="slate">Theme: Slate</option>
          <option value="matrix">Theme: Matrix</option>
        </select>
        <select
          value={fontSize}
          onChange={(e) => setFontSize(Number(e.target.value))}
          className="h-8 rounded-md border border-border bg-surface px-2 font-mono text-xs text-foreground"
        >
          <option value={11}>11px</option>
          <option value={12}>12px</option>
          <option value={13}>13px</option>
          <option value={14}>14px</option>
          <option value={15}>15px</option>
        </select>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-foreground">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-destructive" />
          <span>{error}</span>
        </div>
      )}

      {/* Tabs bar */}
      {tabs.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTabId(tab.id);
                setTimeout(() => handlesRef.current[tab.id]?.focus(), 0);
              }}
              className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                tab.id === activeTab?.id
                  ? "border-primary bg-accent text-accent-foreground"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${tab.connected ? "bg-success" : "bg-muted-foreground"}`}
              />
              <span className="max-w-[160px] truncate">{tab.label}</span>
              {tab.environmentKind === "production" && (
                <Badge variant="destructive" className="px-1 py-0 text-[9px]">
                  PROD
                </Badge>
              )}
              <X
                className="h-3 w-3 opacity-70 hover:opacity-100"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
              />
            </button>
          ))}
        </div>
      )}

      {/* Viewport */}
      {tabs.length === 0 ? (
        <EmptyState
          icon={TerminalSquare}
          title="No active terminal sessions"
          description="Select a saved server to launch a real interactive SSH PTY session (with vim, htop, colors, and Tab completion) or open a local shell."
          action={
            <div className="flex items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => startSession("local")}>
                Open Local Shell
              </Button>
              {servers.length === 0 ? (
                <Button size="sm" onClick={() => setActiveView("servers")}>
                  Add Server First
                </Button>
              ) : (
                <Button size="sm" onClick={() => startSession("ssh", selectedServerId)}>
                  Connect SSH
                </Button>
              )}
            </div>
          }
        />
      ) : (
        <div
          className={`grid flex-1 gap-3 ${
            splitEnabled && splitTab ? "grid-cols-1 lg:grid-cols-2" : "grid-cols-1"
          }`}
        >
          {activeTab && (
            <XTermPane
              key={activeTab.id}
              tab={activeTab}
              termTheme={termTheme}
              fontSize={fontSize}
              searchQuery={searchQuery}
              searchDirection={searchDirection}
              registerHandle={registerHandle}
              onHostKeyError={markNeedsHostKeyTrust}
              onClose={closeTab}
              onReconnect={(t) => startSession(t.mode, t.serverId)}
              onTrustHostKey={handleTrustHostKeyAndReconnect}
            />
          )}
          {splitEnabled && splitTab && (
            <XTermPane
              key={splitTab.id}
              tab={splitTab}
              termTheme={termTheme}
              fontSize={fontSize}
              searchQuery={searchQuery}
              searchDirection={searchDirection}
              registerHandle={registerHandle}
              onHostKeyError={markNeedsHostKeyTrust}
              onClose={closeTab}
              onReconnect={(t) => startSession(t.mode, t.serverId)}
              onTrustHostKey={handleTrustHostKeyAndReconnect}
            />
          )}
        </div>
      )}
    </div>
  );
}
