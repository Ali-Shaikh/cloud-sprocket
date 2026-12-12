// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronRight, Loader2, RefreshCw, Search, Server, ShieldCheck } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProviderIcon } from "@/components/provider-icon";
import { StatusDot, type Status } from "@/components/status-dot";
import type { AuthMethodStatus, ProfileSummary, ProviderSummary, SessionSnapshot } from "@/types/backend";

export type ConnectViewProps = {
  providers: ProviderSummary[];
  profiles: ProfileSummary[];
  session: SessionSnapshot;
  selectedProvider?: ProviderSummary;
  selectedProfile?: ProfileSummary;
  loading: boolean;
  localRuntimeReady: boolean;
  /** Profile id whose open chain is currently in flight, if any. */
  openingProfileId?: string;
  onRefreshDiscovery: () => void;
  onSelectProvider: (providerId: string) => void;
  onOpenProfile: (providerId: string, profileId: string) => void;
  onChooseAuthMethod: (authMethod: string) => void;
  onOpenLocalRuntime: () => void;
};

function providerStatus(provider: ProviderSummary): Status {
  switch (provider.state) {
    case "configured":
      return "on";
    case "tooling-only":
      return "warning";
    default:
      return "off";
  }
}

function statusLabel(provider: ProviderSummary): string {
  switch (provider.state) {
    case "configured":
      return "Ready";
    case "tooling-only":
      return "Tooling only";
    default:
      return "Setup";
  }
}

export default function ConnectView(props: ConnectViewProps) {
  const { providers, selectedProvider, localRuntimeReady, onRefreshDiscovery, onSelectProvider, onOpenLocalRuntime } =
    props;
  return (
    <div className="@container mx-auto max-w-6xl space-y-5">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-[1.375rem] font-[750] tracking-tight">Your clouds</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Open a profile on this machine or use the local runtime without a cloud account.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onRefreshDiscovery}>
          <RefreshCw />
          Refresh
        </Button>
      </header>

      <section aria-label="Connections" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-3">
        {providers.map((provider) => {
          const active = provider.providerId === selectedProvider?.providerId;
          return (
            <button
              key={provider.providerId}
              type="button"
              aria-pressed={active}
              title={provider.summary}
              disabled={Boolean(props.openingProfileId)}
              onClick={() => onSelectProvider(provider.providerId)}
              className={cn(
                "flex flex-col gap-3 rounded-lg border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                active ? "border-primary bg-primary/5" : "bg-card hover:border-border-strong hover:bg-accent",
              )}
            >
              <span className="flex w-full items-center gap-2.5">
                <ProviderIcon provider={provider.providerId} size={26} />
                <span className="text-sm font-semibold">{provider.label}</span>
                {active ? (
                  <span className="ml-auto grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-3.5" />
                  </span>
                ) : null}
              </span>
              <span className="flex flex-wrap items-center gap-1.5 text-xs">
                <StatusDot status={providerStatus(provider)} />
                {statusLabel(provider)}
                <span className="text-muted-foreground">
                  · {provider.profileCount} profile{provider.profileCount === 1 ? "" : "s"}
                </span>
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenLocalRuntime}
          className="flex flex-col gap-3 rounded-lg border bg-card p-4 text-left transition-colors hover:border-border-strong hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="flex w-full items-center gap-2">
            <Server className="size-[26px] shrink-0 text-primary" />
            <span className="text-sm font-semibold">Local Runtime</span>
            <ArrowUpRight className="ml-auto size-4 shrink-0 text-muted-foreground" />
          </span>
          <span className="flex items-center gap-1.5 text-xs">
            <StatusDot status={localRuntimeReady ? "on" : "off"} />
            {localRuntimeReady ? "Docker running" : "Check Docker"}
          </span>
        </button>
      </section>

      {selectedProvider ? (
        <ProviderProfiles key={selectedProvider.providerId} {...props} selectedProvider={selectedProvider} />
      ) : null}

      <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        Workspaces open read-only. Use local emulators or non-critical accounts until v1.0.
      </p>
    </div>
  );
}

// Keep the search and pending focus target local to the chosen provider.
function ProviderProfiles({
  profiles,
  session,
  selectedProvider,
  selectedProfile,
  loading,
  openingProfileId,
  onRefreshDiscovery,
  onOpenProfile,
  onChooseAuthMethod,
  onOpenLocalRuntime,
}: ConnectViewProps & { selectedProvider: ProviderSummary }) {
  const [query, setQuery] = useState("");
  const pendingFocus = useRef<string | undefined>(undefined);
  const authSectionRef = useRef<HTMLDivElement | null>(null);
  const firstAuthButtonRef = useRef<HTMLButtonElement | null>(null);
  const providerProfiles = profiles.filter((profile) => profile.providerId === selectedProvider.providerId);
  const canFilter = providerProfiles.length > 4;
  const search = canFilter ? query.trim().toLowerCase() : "";
  const matches = providerProfiles.filter((profile) =>
    [profile.displayName, profile.profileId, profile.summary].some((value) => value?.toLowerCase().includes(search)),
  );
  const selectedVisible =
    selectedProfile?.providerId === selectedProvider.providerId &&
    matches.some((profile) => profile.profileId === selectedProfile.profileId);
  const authMethods: AuthMethodStatus[] =
    session.availableAuthMethods.length > 0 ? session.availableAuthMethods : (selectedProfile?.authMethods ?? []);
  const usableAuthMethods = authMethods.filter((method) => method.available);
  const needsAuthChoice = usableAuthMethods.length > 1;
  const noUsableAuth = authMethods.length > 0 && usableAuthMethods.length === 0;
  const cliUnavailable = authMethods.some((method) => method.method === "cli" && !method.available);
  const showAuthMethods = !loading && selectedVisible && (needsAuthChoice || noUsableAuth || cliUnavailable);
  const opening = Boolean(openingProfileId);

  useEffect(() => {
    if (!showAuthMethods || opening || !pendingFocus.current || selectedProfile?.profileId !== pendingFocus.current)
      return;
    authSectionRef.current?.scrollIntoView?.({ block: "nearest" });
    firstAuthButtonRef.current?.focus();
    pendingFocus.current = undefined;
  }, [opening, showAuthMethods, selectedProfile?.profileId]);

  return (
    <section className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <div>
          <h2 className="text-base font-bold">Open {selectedProvider.label}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{selectedProvider.summary}</p>
        </div>
        {canFilter ? (
          <div className="relative w-full @xl:max-w-60">
            <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Filter profiles"
              placeholder="Filter profiles"
              className="pl-9"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
        ) : null}
      </div>

      <div className={cn("grid", showAuthMethods && "@2xl:grid-cols-[1.2fr_1fr]")}>
        <div className="min-w-0 p-5">
          <h3 className="mb-3 text-sm font-semibold">Profiles</h3>
          {loading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading profiles…
            </p>
          ) : providerProfiles.length === 0 ? (
            <div className="rounded-lg border border-dashed p-5 text-center">
              <p className="text-sm font-semibold">No profiles detected for this connection</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Configure the provider CLI and refresh, or use a local runtime without a cloud account.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button variant="outline" size="sm" onClick={onRefreshDiscovery}>
                  <RefreshCw /> Refresh
                </Button>
                <Button variant="outline" size="sm" onClick={onOpenLocalRuntime}>
                  <Server /> Local Runtime
                </Button>
              </div>
            </div>
          ) : matches.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="text-sm text-muted-foreground">
                No matching profiles.
              </p>
              <Button variant="outline" size="sm" onClick={() => setQuery("")}>
                Clear filter
              </Button>
            </div>
          ) : (
            <div className="grid max-h-72 gap-2 overflow-y-auto p-1 -m-1">
              {matches.map((profile) => {
                const active = selectedVisible && profile.profileId === selectedProfile?.profileId;
                const busy = openingProfileId === profile.profileId;
                const available = profile.authMethods.filter((method) => method.available);
                const choose =
                  available.length > 1 ||
                  (available[0]?.method === "local-files" &&
                    profile.authMethods.some((method) => method.method === "cli" && !method.available));
                const ctaLabel = choose ? "Choose sign-in" : "Open";
                return (
                  <button
                    key={profile.profileId}
                    type="button"
                    aria-pressed={active}
                    aria-label={`${ctaLabel} ${profile.displayName}`}
                    disabled={opening}
                    onClick={() => {
                      pendingFocus.current = profile.profileId;
                      onOpenProfile(profile.providerId, profile.profileId);
                    }}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed",
                      active ? "border-primary bg-primary/5" : "hover:bg-muted",
                      opening && !busy && "opacity-50",
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold [overflow-wrap:anywhere]">
                        {profile.displayName}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        {profile.summary || profile.profileId}
                      </span>
                    </span>
                    {busy ? (
                      <span className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-primary">
                        <Loader2 className="size-3.5 animate-spin" />
                        Opening
                      </span>
                    ) : (
                      <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-muted-foreground transition-colors group-hover:text-foreground">
                        {ctaLabel}
                        <ChevronRight className="size-3.5" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {showAuthMethods ? (
          <div ref={authSectionRef} className="min-w-0 border-t bg-muted/30 p-5 @2xl:border-t-0 @2xl:border-l">
            <h3 className="text-sm font-semibold [overflow-wrap:anywhere]">Sign in to {selectedProfile.displayName}</h3>
            <p className="mt-1 mb-3 text-xs text-muted-foreground">
              {needsAuthChoice
                ? "Pick one to open the workspace."
                : noUsableAuth
                  ? "No usable sign-in path was detected for this profile."
                  : `${selectedProvider.label} CLI was not detected. Install it and sign in, or use the available method below.`}
            </p>
            <div className="grid gap-2">
              {authMethods.map((method) => (
                <button
                  key={method.method}
                  ref={method.method === usableAuthMethods[0]?.method ? firstAuthButtonRef : undefined}
                  type="button"
                  disabled={!method.available || opening}
                  aria-label={method.label}
                  aria-description={method.summary}
                  onClick={() => onChooseAuthMethod(method.method)}
                  className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-left transition-colors enabled:hover:border-primary enabled:hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
                >
                  <span className="min-w-0 text-xs [overflow-wrap:anywhere]">
                    <span className="block font-semibold">{method.label}</span>
                    <span className="block text-muted-foreground">{method.summary}</span>
                  </span>
                  {method.available ? (
                    <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <span className="text-xs">Unavailable</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
