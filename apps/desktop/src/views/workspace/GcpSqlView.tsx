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
import type { GcpSqlDatabase, GcpSqlDatabasesResult, WorkspaceSnapshot } from "@/types/backend";

export type GcpSqlViewProps = {
  workspace: WorkspaceSnapshot;
  inventoryLoading?: boolean;
  onRefresh: () => void;
  onListDatabases: (instanceName: string) => Promise<GcpSqlDatabasesResult>;
};

export default function GcpSqlView({ workspace, inventoryLoading = false, onRefresh, onListDatabases }: GcpSqlViewProps) {
  const [filter, setFilter] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [databases, setDatabases] = useState<GcpSqlDatabase[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);
  const instances = workspace.gcpSqlInstances ?? [];
  const selected = instances.find((instance) => instance.name === selectedName);
  const query = filter.trim().toLowerCase();
  const visible = instances.filter((instance) => `${instance.name} ${instance.databaseVersion} ${instance.region} ${instance.state}`.toLowerCase().includes(query));
  const failed = workspace.gcpInventory?.sql?.emptyReason === "error";
  const project = workspace.profile?.attributes.find((field) => field.label.toLowerCase() === "project")?.value ?? "not configured";

  async function loadDatabases(instanceName: string) {
    const current = ++request.current;
    setSelectedName(instanceName);
    setDatabases([]);
    setError("");
    setLoading(true);
    try {
      const result = await onListDatabases(instanceName);
      if (current !== request.current) return;
      if (result.instanceName !== instanceName) throw new Error("The instance selection changed. Select it again to load database metadata.");
      setDatabases(result.databases);
    } catch (failure: unknown) {
      if (current === request.current) setError(formatBackendError(failure));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }

  function refresh() {
    request.current += 1;
    setSelectedName("");
    setDatabases([]);
    setError("");
    setLoading(false);
    onRefresh();
  }

  return <div className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-xl font-bold">Cloud SQL</h1><p className="text-sm text-muted-foreground">Instance and database metadata in project {project}. No database connection is opened.</p></div>
      <Button variant="outline" size="sm" onClick={refresh}><RefreshCw className="size-3.5" />Refresh</Button>
    </header>
    {inventoryLoading ? <InventoryLoadingState variant="banner" label="Loading Cloud SQL instances..." /> : null}
    {workspace.gcpSqlStatusMessage ? <InlineBanner tone={failed ? "warning" : "info"} title={workspace.gcpSqlStatusMessage} /> : null}
    <Input aria-label="Filter Cloud SQL instances" placeholder="Filter names, engines, states or regions" value={filter} onChange={(event) => setFilter(event.target.value)} />
    <ResourceTable
      columns={[{ id: "name", label: "Instance" }, { id: "databaseVersion", label: "Engine" }, { id: "state", label: "State" }, { id: "region", label: "Region" }, { id: "tier", label: "Tier" }, { id: "availabilityType", label: "Availability" }, { id: "diskSizeGb", label: "Storage" }]}
      rows={visible} getRowKey={(instance) => instance.name} selectedKey={selected?.name}
      onRowClick={(instance) => { void loadDatabases(instance.name); }}
      renderCell={(instance, column) => column === "name" ? instance.name : column === "databaseVersion" ? instance.databaseVersion || "Unknown" : column === "state" ? instance.state || "Unknown" : column === "region" ? instance.region || "Unknown" : column === "tier" ? instance.tier || "Unknown" : column === "availabilityType" ? instance.availabilityType || "Unknown" : instance.diskSizeGb ? `${instance.diskSizeGb} GB` : "Unknown"}
      emptyState={<EmptyState title={inventoryLoading ? "Loading instances" : failed ? "Instance inventory unavailable" : query ? "No matching instances" : "No Cloud SQL instances found"} description="Refresh to reload instance metadata for this project." />}
    />
    <section className="space-y-3" aria-label="Cloud SQL databases">
      <div className="flex items-center justify-between gap-3"><h2 className="text-base font-bold">Databases</h2>{selected ? <Button variant="outline" size="sm" disabled={loading || inventoryLoading} onClick={() => { void loadDatabases(selected.name); }}>Reload databases</Button> : null}</div>
      {selected ? <>
        <p className="break-all text-sm">Instance: {selected.name} · Connection name: {selected.connectionName || "Not supplied"}</p>
        <p className="text-sm text-muted-foreground">Disk type: {selected.diskType || "Unknown"} · Automatic storage increase: {selected.storageAutoResize === undefined ? "Unknown" : selected.storageAutoResize ? "Enabled" : "Disabled"}</p>
      </> : <p className="text-sm text-muted-foreground">Select an instance to list database metadata.</p>}
      {selected && error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {selected && loading ? <InventoryLoadingState variant="banner" label="Loading database metadata..." /> : null}
      {selected ? <ResourceTable
        columns={[{ id: "name", label: "Database" }, { id: "charset", label: "Character set" }, { id: "collation", label: "Collation" }, { id: "compatibilityLevel", label: "SQL Server compatibility" }, { id: "recoveryModel", label: "Recovery model" }]}
        rows={databases} getRowKey={(database) => database.name}
        renderCell={(database, column) => column === "name" ? database.name : column === "charset" ? database.charset || "Not supplied" : column === "collation" ? database.collation || "Not supplied" : column === "compatibilityLevel" ? database.compatibilityLevel ?? "Not supplied" : database.recoveryModel || "Not supplied"}
        emptyState={<EmptyState title={loading ? "Loading databases" : error ? "Database metadata unavailable" : "No databases found"} description={error ? "Check metadata permissions, then reload databases." : "Only metadata is listed; table data and credentials are not retrieved."} />}
      /> : null}
    </section>
  </div>;
}
