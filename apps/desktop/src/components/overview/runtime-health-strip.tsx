// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { ArrowUpRight, Container, Play } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ProviderIcon } from "@/components/provider-icon";
import { StatusDot } from "@/components/status-dot";
import type { RuntimeHealthTarget, RuntimeHealthTargetId } from "@/lib/runtime-health";

export type RuntimeHealthStripProps = {
  targets: RuntimeHealthTarget[];
  actionInFlight?: Partial<Record<RuntimeHealthTargetId, boolean>>;
  onOpenRuntime: () => void;
  onQuickStart?: (targetId: "localstack" | "floci-az") => void;
};

export function RuntimeHealthStrip({
  targets,
  actionInFlight,
  onOpenRuntime,
  onQuickStart,
}: RuntimeHealthStripProps) {
  if (targets.length === 0) {
    return null;
  }

  return (
    <section className="overflow-hidden rounded-lg border bg-card shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/35 px-4 py-1.5">
        <h2 className="text-sm font-semibold tracking-tight">Local runtime health</h2>
        <Button variant="ghost" size="sm" className="-mr-2 text-primary" onClick={onOpenRuntime}>
          Open Local Runtime
          <ArrowUpRight aria-hidden />
        </Button>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))] gap-px bg-border">
        {targets.map((target) => {
          const inFlight = actionInFlight?.[target.id] ?? false;
          const emulatorId =
            target.id === "localstack" || target.id === "floci-az" ? target.id : undefined;
          return (
            <div key={target.id} className="flex min-w-0 items-center gap-4 bg-card px-4 py-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {target.providerId ? (
                    <ProviderIcon provider={target.providerId} size={18} />
                  ) : (
                    <Container aria-hidden className="size-[18px] text-primary" />
                  )}
                  <span className="text-[13px] font-semibold">{target.label}</span>
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <StatusDot status={target.status} />
                    <span className="first-letter:uppercase">{target.statusLabel}</span>
                  </span>
                </div>
                <p
                  className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]"
                  title={target.summary}
                >
                  {target.summary}
                </p>
              </div>
              {target.quickAction === "start" && onQuickStart && emulatorId ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="w-fit"
                  disabled={inFlight || !workspaceDockerReachable(targets)}
                  onClick={() => onQuickStart(emulatorId)}
                >
                  <Play />
                  {inFlight ? "Starting..." : "Start"}
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function workspaceDockerReachable(targets: RuntimeHealthTarget[]): boolean {
  const docker = targets.find((target) => target.id === "docker");
  return docker?.status === "on";
}
