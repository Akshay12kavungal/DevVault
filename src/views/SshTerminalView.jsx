import React, { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  TerminalSquare,
  Plus,
  X,
  Columns,
  Trash2,
  Search,
  Copy,
  RefreshCw,
  AlertTriangle,
  Play,
  Square,
  Send,
} from "lucide-react";
import { tauriApi, isTauriRuntime } from "@/lib/tauri";
import { useAppStore } from "@/store/useAppStore";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";

const TERMINAL_THEMES = {
  dark: "bg-[#0d1117] text-[#e6edf3]",
  matrix: "bg-[#050a05] text-[#4ade80]",
  slate: "bg-[#0f172a] text-[#e2e8f0]",
};

function makeTabId() {
  return `term-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function SshTerminalView() {
  const { setActiveView } = useAppStore();
  const [servers, setServers] = useState([]);
  const [tabs, setTabs] = useState([]);
  const [activeTabId, setActiveTabId] = useState(null);
  const [splitTabId, setSplitTabId] = useState(null);
  const [splitEnabled, setSplitEnabled] = useState(false);

  const [selectedServerId, setSelectedServerId] = useState("");
  const [commandInputs, setCommandInputs] = useState({});
  const [searchQuery, setSearchQuery] = useState("");
  const [fontSize, setFontSize] = useState(12);
  const [termTheme, setTermTheme] = useState("dark");
  const [error, setError] = useState(null);

  const outputRefs = useRef({});

  useEffect(() => {
    if (!isTauriRuntime()) return;
    tauriApi
      .listServers()
      .then((list) => {
        setServers(list);
        if (list.length > 0) setSelectedServerId(list[0].id);
      })
      .catch((err) => setError(String(err)));
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlistenOut;
    let unlistenExit;

    (async () => {
      unlistenOut = await listen("terminal-output", (event) => {
        const { session_id, stream, data } = event.payload || {};
        if (!session_id) return;
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === session_id
              ? {
                  ...tab,
                  lines: [
                    ...tab.lines.slice(-2000),
                    { id: `${Date.now()}-${Math.random()}`, stream, text: data },
                  ],
                }
              : tab
          )
        );
      });

      unlistenExit = await listen("terminal-exit", (event) => {
        const { session_id, message } = event.payload || {};
        if (!session_id) return;
        setTabs((prev) =>
          prev.map((tab) =>
            tab.id === session_id
              ? {
                  ...tab,
                  connected: false,
                  lines: [
                    ...tab.lines,
                    { id: `${Date.now()}`, stream: "system", text: `[DevVault] ${message}\n` },
                  ],
                }
              : tab
          )
        );
      });
    })();

    return () => {
      if (unlistenOut) unlistenOut();
      if (unlistenExit) unlistenExit();
    };
  }, []);

  // Auto-scroll active panes when output arrives
  useEffect(() => {
    Object.values(outputRefs.current).forEach((el) => {
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, [tabs]);

  const startSession = async (mode, serverId = null) => {
    setError(null);
    const id = makeTabId();
    try {
      const res = await tauriApi.startTerminalSession({
        session_id: id,
        mode,
        server_id: mode === "ssh" ? serverId : null,
      });
      const newTab = {
        id: res.session_id,
        mode,
        serverId: mode === "ssh" ? serverId : null,
        label: res.label,
        hostLabel: res.host_label,
        environmentKind: res.environment_kind,
        connected: true,
        lines: [],
        history: [],
      };
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(id);
      if (splitEnabled && !splitTabId) setSplitTabId(id);
      useAppStore.setState({
        activeServerName: res.label,
        activeSessionCount: tabs.filter((t) => t.connected).length + 1,
      });
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to start session.");
    }
  };

  const closeTab = async (tabId) => {
    try {
      await tauriApi.closeTerminalSession(tabId);
    } catch {
      // ignore if already closed
    }
    setTabs((prev) => {
      const next = prev.filter((t) => t.id !== tabId);
      if (activeTabId === tabId) setActiveTabId(next[0]?.id || null);
      if (splitTabId === tabId) setSplitTabId(next.find((t) => t.id !== activeTabId)?.id || null);
      useAppStore.setState({
        activeSessionCount: next.filter((t) => t.connected).length,
      });
      return next;
    });
  };

  const sendInput = async (tab) => {
    const raw = commandInputs[tab.id] || "";
    if (!raw.length) return;
    setError(null);
    try {
      await tauriApi.sendTerminalInput(tab.id, `${raw}\n`);
      setTabs((prev) =>
        prev.map((t) =>
          t.id === tab.id
            ? {
                ...t,
                lines: [...t.lines, { id: `${Date.now()}-in`, stream: "stdin", text: `$ ${raw}\n` }],
                history: [raw, ...t.history.slice(0, 49)],
              }
            : t
        )
      );
      setCommandInputs((prev) => ({ ...prev, [tab.id]: "" }));
    } catch (err) {
      setError(typeof err === "string" ? err : err?.message || "Failed to send command.");
    }
  };

  const clearTab = (tabId) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, lines: [] } : t)));
  };

  const copyOutput = (tab) => {
    const text = tab.lines.map((l) => l.text).join("");
    navigator.clipboard?.writeText(text);
  };

  const renderPane = (tab) => {
    if (!tab) return null;
    const isProd = tab.environmentKind === "production";
    const q = searchQuery.trim().toLowerCase();
    const visibleLines = q
      ? tab.lines.filter((l) => l.text.toLowerCase().includes(q))
      : tab.lines;

    return (
      <div className="flex h-full min-h-[380px] flex-col overflow-hidden rounded-lg border border-border">
        {isProd && (
          <div className="flex items-center gap-2 bg-destructive/20 border-b border-destructive/40 px-3 py-1 text-[11px] font-medium text-foreground">
            <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0" />
            <span>PRODUCTION SESSION — {tab.label} ({tab.hostLabel}). Review commands carefully.</span>
          </div>
        )}
        <div className="flex items-center justify-between border-b border-border bg-surface-elevated px-3 py-1.5 text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2 w-2 rounded-full ${tab.connected ? "bg-success" : "bg-muted-foreground"}`}
            />
            <span className="truncate font-medium">{tab.label}</span>
            <span className="truncate font-mono text-muted-foreground">{tab.hostLabel}</span>
          </div>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => copyOutput(tab)} title="Copy output">
              <Copy className="h-3 w-3" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => clearTab(tab.id)} title="Clear output">
              <Trash2 className="h-3 w-3" />
            </Button>
            {!tab.connected && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => startSession(tab.mode, tab.serverId)}
                title="Reconnect"
              >
                <RefreshCw className="h-3 w-3" />
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={() => closeTab(tab.id)} title="Close session">
              <Square className="h-3 w-3 text-destructive" />
            </Button>
          </div>
        </div>

        <div
          ref={(el) => {
            outputRefs.current[tab.id] = el;
          }}
          style={{ fontSize: `${fontSize}px` }}
          className={`flex-1 overflow-y-auto whitespace-pre-wrap break-words p-3 font-mono leading-relaxed ${TERMINAL_THEMES[termTheme]}`}
        >
          {visibleLines.length === 0 ? (
            <span className="opacity-50">Waiting for output...</span>
          ) : (
            visibleLines.map((line) => (
              <span
                key={line.id}
                className={
                  line.stream === "stderr"
                    ? "text-red-400"
                    : line.stream === "system"
                    ? "text-cyan-400"
                    : line.stream === "stdin"
                    ? "text-amber-300"
                    : undefined
                }
              >
                {line.text}
              </span>
            ))
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendInput(tab);
          }}
          className="flex items-center gap-2 border-t border-border bg-surface p-2"
        >
          <span className="font-mono text-xs text-primary pl-1">$</span>
          <input
            type="text"
            disabled={!tab.connected}
            value={commandInputs[tab.id] || ""}
            onChange={(e) =>
              setCommandInputs((prev) => ({ ...prev, [tab.id]: e.target.value }))
            }
            placeholder={
              tab.connected
                ? "Type command and press Enter (pasted commands are never auto-executed)..."
                : "Session disconnected"
            }
            className="h-8 flex-1 rounded-md border border-border bg-surface-elevated px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none disabled:opacity-50"
          />
          <Button type="submit" size="sm" disabled={!tab.connected}>
            <Send className="h-3.5 w-3.5" />
            Send
          </Button>
        </form>
      </div>
    );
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
            Multi-tab OpenSSH &amp; local shell sessions with strict host-key verification and split views.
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

      {/* Controls row */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter terminal output..."
            className="h-8 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-xs text-foreground focus:border-primary focus:outline-none"
          />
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
          className="h-8 rounded-md border border-border bg-surface px-2 text-xs text-foreground font-mono"
        >
          <option value={11}>11px</option>
          <option value={12}>12px</option>
          <option value={13}>13px</option>
          <option value={14}>14px</option>
        </select>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-foreground">
          <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0" />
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
              onClick={() => setActiveTabId(tab.id)}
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
                <Badge variant="destructive" className="px-1 py-0 text-[9px]">PROD</Badge>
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

      {/* Main terminal viewport */}
      {tabs.length === 0 ? (
        <EmptyState
          icon={TerminalSquare}
          title="No active terminal sessions"
          description="Select a saved server to open an SSH session (using system OpenSSH with StrictHostKeyChecking=yes) or launch a local shell."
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
          {renderPane(activeTab)}
          {splitEnabled && splitTab && renderPane(splitTab)}
        </div>
      )}
    </div>
  );
}
