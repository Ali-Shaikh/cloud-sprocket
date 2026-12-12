// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useState } from "react";
import { ChevronRight, ContactRound, Copy, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";

import { EmptyState } from "@/components/empty-state";
import { InlineBanner } from "@/components/inline-banner";
import { InventoryLoadingState } from "@/components/inventory-loading-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { GcpServiceAccount, WorkspaceSnapshot } from "@/types/backend";

const filters = ["All", "Enabled", "Disabled"] as const;

async function copyEmail(email: string) {
  try {
    await navigator.clipboard.writeText(email);
    toast.success("Email copied");
  } catch {
    toast.error("Could not copy the email. Select it to copy manually.");
  }
}

function AccountRow({ account }: { account: GcpServiceAccount }) {
  return (
    <li className="flex items-start gap-2 px-4 py-3 hover:bg-muted/40">
      <details className="group min-w-0 flex-1">
        <summary className="flex cursor-pointer list-none items-center gap-3 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
          <span className="min-w-0 flex-1">
            {account.displayName && (
              <span className="block wrap-anywhere text-sm font-semibold">
                {account.displayName}
              </span>
            )}
            <span className="block font-mono text-xs wrap-anywhere text-muted-foreground">
              {account.email}
            </span>
          </span>
          <span className="flex items-center gap-2 text-xs font-medium">
            <span
              className={cn(
                "size-2 rounded-full",
                account.disabled ? "bg-muted-foreground" : "bg-success",
              )}
            />
            {account.disabled ? "Disabled" : "Enabled"}
          </span>
        </summary>
        <dl className="mt-3 ml-7 grid grid-cols-[7rem_1fr] gap-x-4 gap-y-2 rounded-md bg-muted/60 p-4 text-xs">
          {[
            ["Unique ID", account.uniqueId],
            ["Project", account.projectId],
            ["Resource name", account.name],
            ["Description", account.description],
          ].map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd
                className={cn("wrap-anywhere", label !== "Description" && "font-mono select-all")}
              >
                {value || "Not provided"}
              </dd>
            </div>
          ))}
        </dl>
      </details>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground"
        title="Copy email"
        aria-label={`Copy email for ${account.email}`}
        onClick={() => void copyEmail(account.email)}
      >
        <Copy />
      </Button>
    </li>
  );
}

type GcpIamViewProps = {
  workspace: WorkspaceSnapshot;
  inventoryLoading?: boolean;
  onRefresh: () => void;
};

export default function GcpIamView({ workspace, inventoryLoading, onRefresh }: GcpIamViewProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]>("All");
  const accounts = workspace.gcpServiceAccounts ?? [];
  const project = workspace.profile?.attributes.find(
    (field) => field.label.toLowerCase() === "project",
  )?.value;
  const failed = workspace.gcpInventory?.iam?.emptyReason === "error";
  const disabled = accounts.filter((account) => account.disabled).length;
  const counts = {
    All: accounts.length,
    Enabled: accounts.length - disabled,
    Disabled: disabled,
  };
  const query = search.trim().toLowerCase();
  const visible = accounts.filter((account) => {
    if (filter !== "All" && account.disabled !== (filter === "Disabled")) return false;
    return (
      !query ||
      [
        account.email,
        account.displayName,
        account.uniqueId,
        account.name,
        account.description,
      ].some((field) => field?.toLowerCase().includes(query))
    );
  });

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="flex items-start justify-between gap-4">
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-primary">
            <ContactRound className="size-4" /> IAM{" "}
            {project && <span className="text-muted-foreground">/ {project}</span>}
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Service accounts</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Read-only project identities. Account status does not indicate effective permissions.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onRefresh}
          disabled={inventoryLoading}
        >
          <RefreshCw /> Refresh
        </Button>
      </header>
      {failed && !inventoryLoading && (
        <InlineBanner
          tone="warning"
          title={workspace.gcpIamStatusMessage || "Service account inventory unavailable"}
        />
      )}
      {inventoryLoading ? (
        <InventoryLoadingState variant="banner" label="Loading service accounts..." />
      ) : failed && !accounts.length ? null : !accounts.length ? (
        <EmptyState
          icon={<ContactRound />}
          title="No service accounts found"
          description={
            workspace.gcpIamStatusMessage || "No service accounts were returned for this project."
          }
        />
      ) : (
        <section
          aria-label="Project service accounts"
          className="overflow-hidden rounded-xl border bg-card shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div className="relative min-w-56 flex-1">
              <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Filter service accounts"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="pl-9"
                placeholder="Find by name, email, ID or description"
              />
            </div>
            <div role="group" aria-label="Account status" className="flex rounded-lg bg-muted p-1">
              {filters.map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={filter === status}
                  onClick={() => setFilter(status)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    filter === status
                      ? "bg-card text-primary shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {status} <span className="ml-1 tabular-nums">{counts[status]}</span>
                </button>
              ))}
            </div>
          </div>
          {visible.length ? (
            <ul className="divide-y">
              {visible.map((account) => (
                <AccountRow key={account.uniqueId || account.name} account={account} />
              ))}
            </ul>
          ) : (
            <EmptyState
              className="border-0"
              title="No matching service accounts"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setFilter("All");
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          )}
          <p
            role="status"
            className="border-t bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground"
          >
            {failed && "Cached inventory · "}Showing {visible.length} of {accounts.length} · Expand
            an account for its unique ID and description.
          </p>
        </section>
      )}
    </div>
  );
}
