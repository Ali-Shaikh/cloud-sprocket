// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { InlineBanner } from "@/components/inline-banner";
import { InventoryLoadingState } from "@/components/inventory-loading-state";
import { ResourceTable } from "@/components/inventory/resource-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatBackendError } from "@/lib/workspace-snapshot";
import type { GcpLogEntriesResult, WorkspaceSnapshot } from "@/types/backend";

export type GcpLoggingViewProps = {
  workspace: WorkspaceSnapshot;
  inventoryLoading?: boolean;
  onRefresh: () => void;
  onRead: (logName: string, windowHours: number, minSeverity: string) => Promise<GcpLogEntriesResult>;
};

export default function GcpLoggingView({ workspace, inventoryLoading = false, onRefresh, onRead }: GcpLoggingViewProps) {
  const [filter, setFilter] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [hours, setHours] = useState(1);
  const [severity, setSeverity] = useState("");
  const [result, setResult] = useState<GcpLogEntriesResult>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);
  const logs = workspace.gcpLogs ?? [];
  const selected = logs.find((log) => log.name === selectedName);
  const visible = logs.filter((log) => `${log.name} ${log.shortName}`.toLowerCase().includes(filter.trim().toLowerCase()));
  const failed = workspace.gcpInventory?.logs?.emptyReason === "error";
  const project = workspace.profile?.attributes.find((field) => field.label.toLowerCase() === "project")?.value ?? "not configured";

  function clearRead() {
    request.current += 1;
    setResult(undefined);
    setError("");
    setLoading(false);
  }

  async function read() {
    if (!selected || loading || inventoryLoading) return;
    const name = selected.name;
    const current = ++request.current;
    setResult(undefined);
    setError("");
    setLoading(true);
    try {
      const response = await onRead(name, hours, severity);
      if (current !== request.current) return;
      if (response.logName !== name) throw new Error("The log selection changed. Select it again before reading entries.");
      setResult(response);
    } catch (failure: unknown) {
      if (current === request.current) setError(formatBackendError(failure));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }

  return <div className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-xl font-bold">Cloud Logging</h1><p className="text-sm text-muted-foreground">Project logs in {project}. Entry bodies are read only when requested.</p></div>
      <Button variant="outline" size="sm" onClick={() => { clearRead(); setSelectedName(""); onRefresh(); }}><RefreshCw className="size-3.5" />Refresh</Button>
    </header>
    {inventoryLoading ? <InventoryLoadingState variant="banner" label="Loading project log names..." /> : null}
    {workspace.gcpLoggingStatusMessage ? <InlineBanner tone={failed ? "warning" : "info"} title={workspace.gcpLoggingStatusMessage} /> : null}
    <Input aria-label="Filter log names" placeholder="Filter project log names" value={filter} onChange={(event) => setFilter(event.target.value)} />
    <ResourceTable columns={[{ id: "name", label: "Log" }, { id: "resource", label: "Resource name" }]} rows={visible}
      getRowKey={(log) => log.name} selectedKey={selected?.name}
      onRowClick={(log) => { clearRead(); setSelectedName(log.name); }}
      renderCell={(log, column) => column === "name" ? log.shortName : log.name}
      emptyState={<EmptyState title={inventoryLoading ? "Loading logs" : failed ? "Log inventory unavailable" : filter ? "No matching logs" : "No project logs found"} description="Only logs containing entries are listed. Refresh to reload log names." />}
    />
    <section className="space-y-3" aria-label="Recent log entries">
      <h2 className="text-base font-bold">Recent entries</h2>
      <p className="break-all text-sm">{selected?.name ?? "Select a log above."}</p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm" htmlFor="logging-hours">Time window<select id="logging-hours" className="block rounded-md border border-input bg-background px-3 py-2" value={hours} onChange={(event) => { clearRead(); setHours(Number(event.target.value)); }}><option value={1}>Last hour</option><option value={24}>Last 24 hours</option><option value={168}>Last 7 days</option></select></label>
        <label className="space-y-1 text-sm" htmlFor="logging-severity">Minimum severity<select id="logging-severity" className="block rounded-md border border-input bg-background px-3 py-2" value={severity} onChange={(event) => { clearRead(); setSeverity(event.target.value); }}><option value="">All severities</option>{["DEFAULT", "DEBUG", "INFO", "NOTICE", "WARNING", "ERROR", "CRITICAL", "ALERT", "EMERGENCY"].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        <Button disabled={!selected || loading || inventoryLoading} onClick={() => { void read(); }}>{loading ? "Reading..." : "Read recent entries"}</Button>
      </div>
      <p className="text-xs text-muted-foreground">Shows up to 100 newest matching entries. Each payload is limited to 8 KiB. Log contents may contain sensitive information.</p>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {loading ? <InventoryLoadingState variant="banner" label="Reading recent log entries..." /> : null}
      {result ? <>
        <p role="status" className="text-sm">{result.entries.length} entries from {result.fromTime} to {result.toTime}.{result.hasMore ? ` More entries matched; showing the newest ${result.limit}. Narrow the time window or raise the minimum severity.` : ""}</p>
        {result.entries.length === 0 ? <EmptyState title="No matching entries" description="Try another time window or minimum severity, then read again." /> : null}
        {result.entries.map((entry, index) => <article key={`${entry.timestamp}|${entry.insertId ?? ""}|${index}`} className="space-y-2 rounded-lg border border-border p-3">
          <p className="text-xs font-medium">{entry.timestamp || "Unknown timestamp"} · {entry.severity} · {entry.resourceType || "Unknown resource"} · {entry.payloadType}</p>
          {entry.payloadTruncated ? <p className="text-xs text-muted-foreground">Payload truncated to 8 KiB.</p> : null}
          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all text-xs">{entry.payload || "(empty payload)"}</pre>
        </article>)}
      </> : null}
    </section>
  </div>;
}
