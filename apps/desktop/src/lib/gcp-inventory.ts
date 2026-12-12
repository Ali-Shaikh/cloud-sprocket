// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import type { WorkspaceSnapshot } from "@/types/backend";

export type GcpInventoryScope = "gcs" | "gce" | "gcf" | "gke" | "pubsub" | "secrets" | "logs" | "sql" | "iam";

const TAB_SCOPE_MAP: Record<string, GcpInventoryScope | undefined> = {
  "gcp-storage": "gcs",
  "gcp-compute": "gce",
  "gcp-functions": "gcf",
  "gcp-gke": "gke",
  "gcp-pubsub": "pubsub",
  "gcp-secret-manager": "secrets",
  "gcp-logging": "logs",
  "gcp-sql": "sql",
  "gcp-iam": "iam",
};

const LOADING_LABELS: Record<GcpInventoryScope, string> = {
  gcs: "Loading Cloud Storage buckets...",
  gce: "Loading Compute Engine instances...",
  gcf: "Loading Cloud Functions...",
  gke: "Loading GKE clusters...",
  secrets: "Loading global secret metadata...",
  logs: "Loading project log names...",
  iam: "Loading service accounts...",
  sql: "Loading Cloud SQL instances...",
  pubsub: "Loading Pub/Sub topics and subscriptions...",
};

export function gcpInventoryScopeForTab(tabId: string): GcpInventoryScope | undefined {
  return TAB_SCOPE_MAP[tabId];
}

export function gcpInventoryLoadingLabel(scope: GcpInventoryScope): string {
  return LOADING_LABELS[scope];
}

export function gcpInventoryLoaded(
  workspace: WorkspaceSnapshot,
  scope: GcpInventoryScope,
): boolean {
  const state = workspace.gcpInventory?.[scope];
  if (state) {
    return state.loaded;
  }
  return gcpInventoryLoadedFallback(workspace, scope);
}

/**
 * Historical snapshots without gcpInventory: rows mean the scope was fetched.
 * Status copy alone is not a loaded signal (deferred workspace.get must still
 * call gcp.inventory.get).
 */
function gcpInventoryLoadedFallback(
  workspace: WorkspaceSnapshot,
  scope: GcpInventoryScope,
): boolean {
  switch (scope) {
    case "gcs":
      return (workspace.gcpStorageBuckets?.length ?? 0) > 0;
    case "gce":
      return (workspace.gcpComputeInstances?.length ?? 0) > 0;
    case "gcf":
      return (workspace.gcpFunctions?.length ?? 0) > 0;
    case "gke":
      return (workspace.gcpGkeClusters?.length ?? 0) > 0;
    case "iam":
      return (workspace.gcpServiceAccounts?.length ?? 0) > 0;
    case "sql":
      return (workspace.gcpSqlInstances?.length ?? 0)>0;
    case "logs":
      return (workspace.gcpLogs?.length ?? 0)>0;
    case "secrets":
      return (workspace.gcpSecrets?.length ?? 0) > 0;
    case "pubsub":
      return (workspace.gcpPubsubTopics?.length ?? 0) + (workspace.gcpPubsubSubscriptions?.length ?? 0) > 0;
    default:
      return false;
  }
}

/** Sorted loaded-scope key so a deferred snapshot wipe retriggers tab fetches. */
export function gcpInventoryLoadedScopesKey(workspace: WorkspaceSnapshot): string {
  const inventory = workspace.gcpInventory;
  if (!inventory) {
    return "";
  }
  return Object.keys(inventory)
    .filter((scope) => inventory[scope]?.loaded)
    .sort()
    .join(",");
}

export function shouldFetchGcpInventory(
  workspace: WorkspaceSnapshot,
  scope: GcpInventoryScope,
  inFlight: boolean,
  tabBecameActive = false,
): boolean {
  if (inFlight) {
    return false;
  }
  if (workspace.gcpInventory?.[scope]?.emptyReason === "error") {
    return tabBecameActive;
  }
  return !gcpInventoryLoaded(workspace, scope);
}

export type GcpInventoryRequestStamp = {
  profileId: string;
  lockedProfileId: string;
  refreshToken: number;
};

/** A late inventory result belongs to the workspace only when the stamp still matches. */
export function gcpInventoryResultStillCurrent(
  started: GcpInventoryRequestStamp,
  current: GcpInventoryRequestStamp,
): boolean {
  return (
    started.profileId === current.profileId &&
    started.lockedProfileId === current.lockedProfileId &&
    started.refreshToken === current.refreshToken
  );
}

/** True while the tab should show a loading state instead of an empty list. */
export function gcpInventoryViewLoading(
  workspace: WorkspaceSnapshot,
  scope: GcpInventoryScope,
  fetchInFlight: boolean,
): boolean {
  return fetchInFlight || !gcpInventoryLoaded(workspace, scope);
}

/** Record a failed gcp.inventory.get so the tab stops spinning. */
export function markGcpInventoryFetchError(
  workspace: WorkspaceSnapshot,
  scope: GcpInventoryScope,
  message: string,
): WorkspaceSnapshot {
  const status = message.trim() || "Could not load GCP service inventory.";
  const next: WorkspaceSnapshot = {
    ...workspace,
    gcpInventory: {
      ...workspace.gcpInventory,
      [scope]: { loaded: true, emptyReason: "error" },
    },
  };
  switch (scope) {
    case "gcs":
      next.gcpStorageStatusMessage = status;
      break;
    case "gce":
      next.gcpComputeStatusMessage = status;
      break;
    case "gcf":
      next.gcpFunctionsStatusMessage = status;
      break;
    case "gke":
      next.gcpGkeStatusMessage = status;
      break;
    case "iam":
      next.gcpIamStatusMessage = status;
      break;
    case "sql":
      next.gcpSqlStatusMessage=status;
      break;
    case "logs":
      next.gcpLoggingStatusMessage=status;
      break;
    case "secrets":
      next.gcpSecretsStatusMessage = status;
      break;
    case "pubsub":
      next.gcpPubsubTopicsStatusMessage = status;
      next.gcpPubsubSubscriptionsStatusMessage = status;
      break;
    default:
      break;
  }
  return next;
}
