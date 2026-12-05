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
import type { GcpSecretVersion, GcpSecretVersionsResult, WorkspaceSnapshot } from "@/types/backend";

export type GcpSecretsViewProps = {
  workspace: WorkspaceSnapshot;
  inventoryLoading?: boolean;
  onRefresh: () => void;
  onListVersions: (secretName: string) => Promise<GcpSecretVersionsResult>;
};

export default function GcpSecretsView({ workspace, inventoryLoading = false, onRefresh, onListVersions }: GcpSecretsViewProps) {
  const [filter, setFilter] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [versions, setVersions] = useState<GcpSecretVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  useEffect(() => () => { request.current += 1; }, []);
  const secrets = workspace.gcpSecrets ?? [];
  const selected = secrets.find((secret) => secret.name === selectedName);
  const query = filter.trim().toLowerCase();
  const visible = secrets.filter((secret) => `${secret.name} ${secret.replication} ${secret.locations.join(" ")}`.toLowerCase().includes(query));
  const project = workspace.profile?.attributes.find((field) => field.label.toLowerCase() === "project")?.value ?? "not configured";
  const inventoryFailed = workspace.gcpInventory?.secrets?.emptyReason === "error";

  async function loadVersions(secretName: string) {
    const current = ++request.current;
    setSelectedName(secretName);
    setVersions([]);
    setError("");
    setLoading(true);
    try {
      const response = await onListVersions(secretName);
      if (current !== request.current) return;
      if (response.secretName !== secretName) throw new Error("The secret selection changed. Select it again to load versions.");
      setVersions(response.versions);
    } catch (failure: unknown) {
      if (current === request.current) setError(formatBackendError(failure));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }

  function refresh() {
    request.current += 1;
    setSelectedName("");
    setVersions([]);
    setError("");
    setLoading(false);
    onRefresh();
  }

  return <div className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-xl font-bold">Secret Manager</h1><p className="text-sm text-muted-foreground">Global secret metadata in project {project}. Secret payloads are not retrieved.</p></div>
      <Button variant="outline" size="sm" onClick={refresh}><RefreshCw className="size-3.5" />Refresh</Button>
    </header>
    {inventoryLoading ? <InventoryLoadingState variant="banner" label="Loading global secret metadata..." /> : null}
    {workspace.gcpSecretsStatusMessage ? <InlineBanner tone={inventoryFailed ? "warning" : "info"} title={workspace.gcpSecretsStatusMessage} /> : null}
    <Input aria-label="Filter secrets" placeholder="Filter names or replication locations" value={filter} onChange={(event) => setFilter(event.target.value)} />
    <ResourceTable
      columns={[{ id: "name", label: "Secret" }, { id: "replication", label: "Replication" }, { id: "locations", label: "Locations" }, { id: "createTime", label: "Created" }, { id: "expireTime", label: "Expires" }]}
      rows={visible} getRowKey={(secret) => secret.name} selectedKey={selected?.name}
      onRowClick={(secret) => { void loadVersions(secret.name); }}
      renderCell={(secret, column) => column === "name" ? secret.shortName : column === "locations" ? secret.locations.join(", ") || "Automatic or unspecified" : column === "replication" ? secret.replication : column === "createTime" ? secret.createTime || "Unknown" : secret.expireTime || "Not set"}
      getCellTitle={(secret) => secret.name}
      emptyState={<EmptyState title={inventoryLoading ? "Loading secrets" : inventoryFailed ? "Secret inventory unavailable" : query ? "No matching secrets" : "No global secrets found"} description="Regional secrets are outside this view. Refresh to reload global metadata." />}
    />
    <section className="space-y-3" aria-label="Secret versions">
      <div className="flex items-center justify-between gap-3"><h2 className="text-base font-bold">Versions</h2>{selected ? <Button variant="outline" size="sm" disabled={loading} onClick={() => { void loadVersions(selected.name); }}>Reload versions</Button> : null}</div>
      {selected ? <p className="break-all text-sm">{selected.name}</p> : <p className="text-sm text-muted-foreground">Select a secret to list version states and timestamps.</p>}
      {selected && error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {selected && loading ? <InventoryLoadingState variant="banner" label="Loading secret versions..." /> : null}
      {selected ? <ResourceTable
        columns={[{ id: "version", label: "Version" }, { id: "state", label: "State" }, { id: "createTime", label: "Created" }, { id: "destroyTime", label: "Destroyed" }]}
        rows={versions} getRowKey={(version) => version.name}
        renderCell={(version, column) => column === "version" ? version.version : column === "state" ? version.state || "Unknown" : column === "createTime" ? version.createTime || "Unknown" : version.destroyTime || "Not set"}
        emptyState={<EmptyState title={loading ? "Loading versions" : error ? "Versions unavailable" : "No versions found"} description={error ? "Check metadata permissions, then reload versions." : "This view shows metadata only."} />}
      /> : null}
    </section>
  </div>;
}
