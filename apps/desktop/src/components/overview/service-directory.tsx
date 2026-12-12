// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useState } from "react";
import { ChevronRight, CircleAlert } from "lucide-react";

import { serviceCatalogIconUrl } from "@/lib/service-catalog-icons";
import { cn } from "@/lib/utils";
import { navItemForTab } from "@/lib/workspace-shell";
import type { WorkspaceSnapshot, WorkspaceTab } from "@/types/backend";
import type { ServiceSummary } from "@/lib/service-inventory";

type Filter = ServiceSummary["state"] | "all";

const filters: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "loaded", label: "Loaded" },
  { id: "deferred", label: "To load" },
  { id: "attention", label: "Needs attention" },
];

type Props = {
  services: ServiceSummary[];
  workspace: WorkspaceSnapshot;
  tabs: WorkspaceTab[];
  onNavigate: (tabId: string) => void;
};

export function ServiceDirectory({ services, workspace, tabs, onNavigate }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const counts = { all: services.length, loaded: 0, deferred: 0, attention: 0 };
  for (const item of services) counts[item.state]++;
  const selected = counts[filter] && counts[filter] < services.length ? filter : "all";
  const visible = services.filter((item) => selected === "all" || item.state === selected);
  const uniform = filters.find(({ id }) => id !== "all" && counts[id] === services.length);

  if (!services.length) {
    return (
      <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        No services enabled. Choose services in Settings to see their inventory here.
      </p>
    );
  }

  return (
    <section aria-label="Service inventory" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight">Service inventory</h2>
        {!uniform && (
          <div role="group" aria-label="Filter services by status" className="flex flex-wrap gap-1">
            {filters.map(({ id, label }) => {
              if (!counts[id]) return null;
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={`${label} ${counts[id]}`}
                  aria-pressed={selected === id}
                  onClick={() => setFilter(id)}
                  className={cn(
                    "flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    selected === id
                      ? "bg-primary/10 text-primary"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {id === "attention" && (
                    <CircleAlert className="size-3.5 text-destructive" aria-hidden />
                  )}
                  {label}
                  <span className="tabular-nums">{counts[id]}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-px overflow-hidden rounded-lg border bg-card shadow-xs">
        {visible.map(({ tabId, label, state, detail, count }) => {
          const tab = tabs?.find((t) => t.tabId === tabId);
          const Icon =
            tab && tabId.startsWith("gcp-") ? navItemForTab(tab, workspace).icon : undefined;
          return (
            <button
              key={tabId}
              type="button"
              onClick={() => onNavigate(tabId)}
              className="group relative flex min-w-0 items-center gap-3 bg-card px-3.5 py-2.5 text-left shadow-[0_0_0_1px_var(--border)] transition-colors hover:bg-primary/5 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              {Icon ? (
                <span
                  aria-hidden
                  className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"
                >
                  <Icon className="size-[18px]" />
                </span>
              ) : (
                <img
                  src={serviceCatalogIconUrl(tabId)}
                  alt=""
                  className="size-7 shrink-0 rounded-md object-contain"
                />
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] leading-5 font-semibold">{label}</span>
                <span
                  className={cn(
                    "flex items-center gap-1 text-xs text-muted-foreground",
                    state === "attention" && "font-medium text-foreground",
                  )}
                >
                  {state === "attention" && (
                    <CircleAlert className="size-3.5 text-destructive" aria-hidden />
                  )}
                  {detail}
                </span>
              </span>
              {count !== undefined && (
                <span className="text-lg font-semibold tracking-tight tabular-nums">{count}</span>
              )}
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground/60 group-hover:text-primary group-focus-visible:text-primary"
                aria-hidden
              />
            </button>
          );
        })}
      </div>
    </section>
  );
}
