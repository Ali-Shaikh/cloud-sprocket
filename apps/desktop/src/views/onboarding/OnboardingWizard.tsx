// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  Download,
  Loader2,
  RefreshCw,
  Rocket,
  Server,
  ShieldCheck,
  Wrench,
} from "lucide-react";

import { ProviderIcon } from "@/components/provider-icon";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getTofuStatus, installTofu, listRecipes } from "@/lib/backend";
import { cn } from "@/lib/utils";
import type {
  EmulatorSummary,
  PreferencesSnapshot,
  ProfileSummary,
  ProviderSummary,
  RecipeManifest,
  ServicePreferences,
  TofuStatus,
} from "@/types/backend";
import { FIRST_LAB_RECIPE_ID, readOnboardingStep, writeOnboardingStep } from "./onboarding-state";
import { WorkspaceIllustration } from "./WorkspaceIllustration";

const STEPS = ["Welcome", "Clouds", "Environment", "Profiles", "First lab"] as const;

type OnboardingWizardProps = {
  providers: ProviderSummary[];
  profiles: ProfileSummary[];
  discoveryLoading: boolean;
  preferencesSnapshot: PreferencesSnapshot | null;
  preferencesSaving: boolean;
  dockerReady: boolean;
  emulators: EmulatorSummary[];
  onLoadPreferences: () => Promise<PreferencesSnapshot>;
  onPreferencesUpdate: (preferences: ServicePreferences) => Promise<void>;
  onRefreshDiscovery: () => Promise<void>;
  onRefreshDocker: () => Promise<void>;
  onOpenRuntime: () => void;
  onStartEmulator: (emulatorId: string) => Promise<void>;
  onComplete: () => void;
  onRunFirstLab: () => void;
};

function statusText(status: EmulatorSummary["status"] | undefined): string {
  switch (status) {
    case "running":
      return "Running";
    case "stopped":
      return "Stopped";
    case "unhealthy":
      return "Needs attention";
    case "not-configured":
      return "Not configured";
    default:
      return "Not detected";
  }
}

function firstLabMeta(manifest: RecipeManifest | null): string {
  const parts: string[] = [];
  const difficulty = manifest?.lab?.difficulty;
  if (difficulty) parts.push(difficulty.charAt(0).toUpperCase() + difficulty.slice(1));
  const minutes = manifest?.lab?.estimatedMinutes;
  if (minutes) parts.push(`about ${minutes} minutes`);
  parts.push("runs locally");
  return parts.join(" · ");
}

async function waitForTofu(): Promise<TofuStatus> {
  const deadline = Date.now() + 90_000;
  let status = await getTofuStatus();
  while (!status.available && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    status = await getTofuStatus();
  }
  return status;
}

export default function OnboardingWizard({
  providers,
  profiles,
  discoveryLoading,
  preferencesSnapshot,
  preferencesSaving,
  dockerReady,
  emulators,
  onLoadPreferences,
  onPreferencesUpdate,
  onRefreshDiscovery,
  onRefreshDocker,
  onOpenRuntime,
  onStartEmulator,
  onComplete,
  onRunFirstLab,
}: OnboardingWizardProps) {
  const [step, setStep] = useState(() => readOnboardingStep(STEPS.length - 1));
  const [loadedPreferences, setLoadedPreferences] = useState<PreferencesSnapshot | null>(preferencesSnapshot);
  const [providerChoices, setProviderChoices] = useState<Map<string, boolean>>(new Map());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [preferencesError, setPreferencesError] = useState<string | null>(null);
  const [preferenceLoadAttempt, setPreferenceLoadAttempt] = useState(0);
  const [tofu, setTofu] = useState<TofuStatus | null>(null);
  const [firstLab, setFirstLab] = useState<RecipeManifest | null>(null);
  const [installingTofu, setInstallingTofu] = useState(false);
  const [startingEmulator, setStartingEmulator] = useState<string | null>(null);
  const [refreshingProfiles, setRefreshingProfiles] = useState(false);
  const [environmentError, setEnvironmentError] = useState<string | null>(null);

  const snapshot = preferencesSnapshot ?? loadedPreferences;
  const preferencesLoading = !snapshot && loadError === null;
  const profileCount = providers.reduce((count, provider) => count + provider.profileCount, 0);
  const providerOptions = useMemo(() => {
    const ids = new Set(providers.map((provider) => provider.providerId));
    snapshot?.catalogue.forEach((entry) => ids.add(entry.providerId));
    return [...ids].map((providerId) => ({
      providerId,
      label:
        providers.find((provider) => provider.providerId === providerId)?.label ??
        (providerId === "aws" ? "AWS" : providerId === "azure" ? "Azure" : providerId),
    }));
  }, [providers, snapshot]);
  // Discovery can refresh while this step is open. Keep explicit choices and
  // take defaults for newly discovered providers from the latest preferences.
  const enabledProviders = new Set(
    providerOptions
      .map(({ providerId }) => providerId)
      .filter((id) => providerChoices.get(id) ?? !snapshot?.preferences.disabledProviders.includes(id)),
  );

  useEffect(() => {
    writeOnboardingStep(step);
  }, [step]);

  useEffect(() => {
    let cancelled = false;
    if (preferencesSnapshot) return;
    void onLoadPreferences()
      .then((result) => {
        if (!cancelled) setLoadedPreferences(result);
      })
      .catch((error) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Preferences could not be loaded.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [onLoadPreferences, preferenceLoadAttempt, preferencesSnapshot]);

  useEffect(() => {
    let cancelled = false;
    void getTofuStatus()
      .then((status) => {
        if (!cancelled) setTofu(status);
      })
      .catch(() => {
        if (!cancelled) setTofu(null);
      });
    // The final step's lab card reads name/difficulty/duration from the
    // bundled manifest so copy cannot drift from the recipe itself.
    void listRecipes()
      .then((manifests) => {
        if (!cancelled) setFirstLab(manifests.find((entry) => entry.id === FIRST_LAB_RECIPE_ID) ?? null);
      })
      .catch(() => {
        if (!cancelled) setFirstLab(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function saveProviderChoices(): Promise<void> {
    if (!snapshot) return;
    const allProviderIds = providerOptions.map((provider) => provider.providerId);
    const next: ServicePreferences = {
      ...snapshot.preferences,
      disabledProviders: allProviderIds.filter((id) => !enabledProviders.has(id)),
    };
    await onPreferencesUpdate(next);
    setLoadedPreferences({ ...snapshot, preferences: next });
  }

  async function nextStep(): Promise<void> {
    setPreferencesError(null);
    try {
      if (step === 1) await saveProviderChoices();
      setStep((current) => Math.min(current + 1, STEPS.length - 1));
    } catch (error) {
      setPreferencesError(error instanceof Error ? error.message : "Provider preferences could not be saved.");
    }
  }

  async function handleInstallTofu(): Promise<void> {
    setInstallingTofu(true);
    setEnvironmentError(null);
    try {
      await installTofu();
      setTofu(await waitForTofu());
    } catch (error) {
      setEnvironmentError(error instanceof Error ? error.message : "OpenTofu installation failed.");
    } finally {
      setInstallingTofu(false);
    }
  }

  async function handleStartEmulator(emulatorId: string): Promise<void> {
    setStartingEmulator(emulatorId);
    setEnvironmentError(null);
    try {
      await onStartEmulator(emulatorId);
    } catch (error) {
      setEnvironmentError(error instanceof Error ? error.message : "The local runtime could not start.");
    } finally {
      setStartingEmulator(null);
    }
  }

  async function handleRefreshProfiles(): Promise<void> {
    setRefreshingProfiles(true);
    try {
      await onRefreshDiscovery();
    } finally {
      setRefreshingProfiles(false);
    }
  }

  return (
    <div className="@container mx-auto flex min-h-[calc(100vh-9rem)] max-w-4xl flex-col justify-center gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[1.375rem] font-[750] tracking-tight">Set up CloudSprocket</h1>
        <Button variant="ghost" size="sm" onClick={onComplete}>
          Skip for now <ArrowRight />
        </Button>
      </div>
      <Card className="gap-0 overflow-hidden rounded-xl py-0">
        <div className="border-b bg-muted/30 px-5 py-4 @2xl:px-7">
          <ol className="flex items-center justify-between gap-2" aria-label="Onboarding progress">
            {STEPS.map((label, index) => (
              <li
                key={label}
                aria-current={index === step ? "step" : undefined}
                className="flex items-center gap-2 not-last:flex-1"
              >
                <span
                  aria-hidden
                  className={cn(
                    "grid size-6 place-items-center rounded-full border text-xs font-semibold",
                    index === step
                      ? "border-primary bg-primary text-primary-foreground"
                      : index < step
                        ? "border-primary/20 bg-primary/10 text-primary"
                        : "border-border-strong text-muted-foreground",
                  )}
                >
                  {index < step ? <Check className="size-3.5" /> : index + 1}
                </span>
                <span
                  className={cn(
                    "text-xs",
                    index === step ? "font-semibold" : "sr-only text-muted-foreground @2xl:not-sr-only",
                  )}
                >
                  {index < step ? <span className="sr-only">Completed </span> : null}
                  {label}
                </span>
                {index < STEPS.length - 1 ? (
                  <span className={cn("h-px flex-1", index < step ? "bg-primary/40" : "bg-border-strong")} />
                ) : null}
              </li>
            ))}
          </ol>
        </div>

        <div className="grid min-h-72 items-center p-5 @2xl:min-h-90 @2xl:p-7">
          {step === 0 ? (
            <div className="grid items-center gap-6 @2xl:grid-cols-[1.1fr_1fr]">
              <div>
                <h2 className="text-2xl font-bold tracking-tight">Your local cloud workspace</h2>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">
                  Choose your clouds, check your local tools and review the profiles on this machine.
                  You can also try a lab without a cloud account.
                </p>
                <p className="mt-4 flex items-center gap-2 text-sm font-medium">
                  <ShieldCheck className="size-4 shrink-0 text-primary" />
                  Nothing is deployed during setup.
                </p>
                <p className="mt-5 text-xs text-muted-foreground" role="status">
                  {discoveryLoading
                    ? "Discovering profiles…"
                    : profileCount === 0
                      ? "No profiles detected. You can still use the local runtime."
                      : `${profileCount} profile${profileCount === 1 ? "" : "s"} detected on this machine.`}
                </p>
              </div>
              <div className="hidden w-full max-w-96 justify-self-center text-primary @2xl:block">
                <WorkspaceIllustration />
              </div>
            </div>
          ) : null}

          {step === 1 ? (
            <div>
              <h2 className="text-lg font-bold">Choose your clouds</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Select at least one cloud. You can change this later in Settings.
              </p>
              {preferencesLoading ? (
                <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Loading preferences…
                </div>
              ) : !snapshot ? (
                <div className="mt-6 rounded-xl border border-destructive/30 bg-destructive/5 p-5">
                  <p className="text-sm font-semibold">Preferences could not be loaded</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {loadError ?? "Check that the CloudSprocket daemon is running, then retry."}
                  </p>
                  <Button
                    className="mt-4"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setLoadError(null);
                      setPreferenceLoadAttempt((current) => current + 1);
                    }}
                  >
                    <RefreshCw className="size-4" /> Retry
                  </Button>
                </div>
              ) : (
                <div className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">
                  {providerOptions.map((provider) => {
                    const enabled = enabledProviders.has(provider.providerId);
                    const profileCount =
                      providers.find((item) => item.providerId === provider.providerId)?.profileCount ?? 0;
                    return (
                      <button
                        key={provider.providerId}
                        type="button"
                        aria-label={provider.label}
                        aria-pressed={enabled}
                        disabled={preferencesSaving}
                        onClick={() =>
                          setProviderChoices((current) => new Map(current).set(provider.providerId, !enabled))
                        }
                        className={cn(
                          "flex items-center gap-3 rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                          enabled ? "border-primary bg-primary/5" : "hover:bg-muted/50",
                        )}
                      >
                        <div className="grid size-11 place-items-center rounded-xl bg-muted">
                          <ProviderIcon provider={provider.providerId} size={28} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{provider.label}</p>
                          <p className="text-xs text-muted-foreground">
                            {profileCount} profile{profileCount === 1 ? "" : "s"} detected
                          </p>
                        </div>
                        <span
                          className={cn(
                            "grid size-6 place-items-center rounded-full border",
                            enabled ? "border-primary bg-primary text-primary-foreground" : "border-border",
                          )}
                        >
                          {enabled ? <Check className="size-4" /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {preferencesError && snapshot ? (
                <p className="mt-3 text-sm text-destructive" role="alert">
                  {preferencesError}
                </p>
              ) : null}
            </div>
          ) : null}

          {step === 2 ? (
            <div>
              <h2 className="text-lg font-bold">Environment check</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Cloud connections work without these tools. Local labs and deployments use them.
              </p>
              <div className="mt-5 grid divide-y rounded-lg border">
                <EnvironmentRow
                  icon={<Server className="size-5" />}
                  title="Docker"
                  detail={dockerReady ? "Engine reachable" : "Engine not reachable"}
                  ready={dockerReady}
                  action={
                    dockerReady ? (
                      <Button variant="outline" size="sm" onClick={() => void onRefreshDocker()}>
                        <RefreshCw className="size-4" /> Refresh
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" onClick={onOpenRuntime}>
                        <Wrench className="size-4" /> Fix in Local Runtime
                      </Button>
                    )
                  }
                />
                {(["localstack", "floci-az"] as const).map((emulatorId) => {
                  const emulator = emulators.find((item) => item.emulatorId === emulatorId);
                  const ready = emulator?.status === "running";
                  const label = emulator?.label ?? (emulatorId === "localstack" ? "LocalStack" : "floci-az");
                  return (
                    <EnvironmentRow
                      key={emulatorId}
                      icon={<Cloud className="size-5" />}
                      title={label}
                      detail={statusText(emulator?.status)}
                      ready={ready}
                      action={
                        ready ? null : (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={!dockerReady || startingEmulator !== null}
                            onClick={() => void handleStartEmulator(emulatorId)}
                          >
                            {startingEmulator === emulatorId ? (
                              <Loader2 className="size-4 animate-spin" />
                            ) : (
                              <Rocket className="size-4" />
                            )}
                            Start
                          </Button>
                        )
                      }
                    />
                  );
                })}
                <EnvironmentRow
                  icon={<Wrench className="size-5" />}
                  title="OpenTofu"
                  detail={tofu?.available ? tofu.version || "Installed" : tofu ? "Not installed" : "Checking…"}
                  ready={Boolean(tofu?.available)}
                  action={
                    tofu && !tofu.available ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={installingTofu}
                        onClick={() => void handleInstallTofu()}
                      >
                        {installingTofu ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
                        Install
                      </Button>
                    ) : null
                  }
                />
              </div>
              {environmentError ? (
                <p className="mt-3 text-sm text-destructive" role="alert">
                  {environmentError}
                </p>
              ) : null}
            </div>
          ) : null}

          {step === 3 ? (
            <div>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold">Profiles discovered</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    CloudSprocket reads local CLI and configuration files. Credentials stay on this machine.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={refreshingProfiles}
                  onClick={() => void handleRefreshProfiles()}
                >
                  <RefreshCw className={cn("size-4", refreshingProfiles && "animate-spin")} />
                  Refresh
                </Button>
              </div>
              {discoveryLoading && profiles.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Discovering profiles…
                </div>
              ) : profiles.length === 0 ? (
                <div className="mt-8 rounded-xl border border-dashed p-8 text-center">
                  <AlertCircle className="mx-auto size-7 text-muted-foreground" />
                  <p className="mt-3 font-semibold">No cloud profiles found</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    You can still use local labs, or configure a cloud CLI and refresh discovery.
                  </p>
                  <Button className="mt-4" variant="outline" onClick={onOpenRuntime}>
                    Open Local Runtime
                  </Button>
                </div>
              ) : (
                <div className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">
                  {providerOptions.map((provider) => {
                    const matches = profiles.filter((profile) => profile.providerId === provider.providerId);
                    const reportedCount =
                      providers.find((item) => item.providerId === provider.providerId)?.profileCount ??
                      matches.length;
                    if (!enabledProviders.has(provider.providerId)) return null;
                    return (
                      <div key={provider.providerId} className="rounded-xl border p-4">
                        <div className="flex items-center gap-3">
                          <ProviderIcon provider={provider.providerId} size={24} />
                          <p className="font-semibold">{provider.label}</p>
                          <span className="ml-auto text-xs text-muted-foreground">{reportedCount} found</span>
                        </div>
                        <ul className="mt-3 space-y-2">
                          {matches.length === 0 && reportedCount === 0 ? (
                            <li className="text-sm text-muted-foreground">No profiles detected.</li>
                          ) : matches.length === 0 ? (
                            <li className="text-sm text-muted-foreground">
                              {reportedCount} profile{reportedCount === 1 ? "" : "s"} detected. Open this cloud
                              after setup to review {reportedCount === 1 ? "it" : "them"}.
                            </li>
                          ) : (
                            matches.map((profile) => (
                              <li key={profile.profileId} className="text-sm [overflow-wrap:anywhere]">
                                {profile.displayName}
                              </li>
                            ))
                          )}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {step === 4 ? (
            <div>
              <h2 className="text-lg font-bold">Run your first lab</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Deploy a starter project on your local AWS runtime, then explore its resources in your workspace.
              </p>
              <div className="mt-4 rounded-lg border bg-muted/30 p-4">
                <p className="font-semibold">{firstLab?.name ?? "Beginner lab"}</p>
                <p className="mt-1 text-xs text-muted-foreground">{firstLabMeta(firstLab)}</p>
                {firstLab?.summary ? (
                  <p className="mt-2 text-xs text-muted-foreground">{firstLab.summary}</p>
                ) : null}
              </div>
              <Button className="mt-4" onClick={onRunFirstLab}>
                <Rocket className="size-4" /> Configure first lab
              </Button>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t bg-muted/20 px-5 py-4 @2xl:px-7">
          <span aria-live="polite" aria-atomic="true" className="mr-auto text-xs font-medium text-muted-foreground">
            Step {step + 1} of {STEPS.length}
            <span className="sr-only">, {STEPS[step]}</span>
          </span>
          {step > 0 ? (
            <Button
              variant="outline"
              disabled={preferencesSaving}
              onClick={() => setStep((current) => Math.max(0, current - 1))}
            >
              <ArrowLeft /> Back
            </Button>
          ) : null}
          {step < STEPS.length - 1 ? (
            <Button
              disabled={
                preferencesSaving || (step === 1 && (preferencesLoading || !snapshot || enabledProviders.size === 0))
              }
              onClick={() => void nextStep()}
            >
              {preferencesSaving ? <Loader2 className="size-4 animate-spin" /> : null}
              Continue <ArrowRight />
            </Button>
          ) : (
            <Button variant="outline" onClick={onComplete}>
              Finish without a lab
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}

function EnvironmentRow({
  icon,
  title,
  detail,
  ready,
  action,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  ready: boolean;
  action: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <div className="grid size-9 place-items-center rounded-lg bg-muted text-muted-foreground">{icon}</div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      {ready ? <CheckCircle2 className="size-5 text-emerald-600" aria-label="Ready" /> : action}
    </div>
  );
}
