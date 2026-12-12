// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import {
  ChevronRight,
  Cloud,
  Server,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { InlineBanner } from "@/components/inline-banner";
import { ServiceDirectory } from "@/components/overview/service-directory";
import { buildOverviewServices, isActive, isRunning, isAvailable } from "@/lib/service-inventory";
import { StatusDot, type Status } from "@/components/status-dot";
import { serviceCatalogIconUrl } from "@/lib/service-catalog-icons";
import { RuntimeHealthStrip } from "@/components/overview/runtime-health-strip";
import {
  buildRuntimeHealthTargets,
  shouldShowRuntimeHealthStrip,
  workspaceUsesLocalEmulator,
  type RuntimeHealthTargetId,
} from "@/lib/runtime-health";
import { HiddenResourcesHint } from "@/components/overview/hidden-resources-hint";
import type { HiddenResourceHit, SessionSnapshot, WorkspaceSnapshot } from "@/types/backend";

export type OverviewNavigateContext = {
  lambdaFunctionName?: string;
  dynamodbTableName?: string;
  sqsQueueUrl?: string;
  snsTopicArn?: string;
  rdsInstanceId?: string;
  logGroupName?: string;
  iamRoleName?: string;
  ec2InstanceId?: string;
  s3BucketName?: string;
  resourceGroup?: string;
  vmId?: string;
  accountName?: string;
  appName?: string;
  server?: string;
  vaultName?: string;
  workspaceName?: string;
  policyName?: string;
  openLambdaCreate?: boolean;
};

export type OverviewViewProps = {
  workspace: WorkspaceSnapshot;
  session: SessionSnapshot;
  providerLabel: string;
  profileLabel?: string;
  onRefresh: () => void;
  onNavigate: (tabId: string, context?: OverviewNavigateContext) => void;
  onOpenRuntime: () => void;
  onEmulatorQuickStart?: (emulatorId: "localstack" | "floci-az") => void;
  runtimeActionInFlight?: Partial<Record<RuntimeHealthTargetId, boolean>>;
  hiddenResourceHits?: HiddenResourceHit[];
  hiddenResourceEnablingServiceId?: string | null;
  onEnableHiddenService?: (hit: HiddenResourceHit) => void;
};

type RecentItem = {
  key: string;
  name: string;
  sub: string;
  status?: Status;
  statusLabel?: string;
  tabId: string;
  navigateContext?: OverviewNavigateContext;
};

export default function OverviewView({
  workspace,
  session,
  providerLabel,
  profileLabel,
  onRefresh,
  onNavigate,
  onOpenRuntime,
  onEmulatorQuickStart,
  runtimeActionInFlight,
  hiddenResourceHits = [],
  hiddenResourceEnablingServiceId = null,
  onEnableHiddenService,
}: OverviewViewProps) {
  const runtimeTargets = buildRuntimeHealthTargets(workspace);
  const providerId = session.lockedProviderId ?? workspace.provider?.providerId ?? "";
  const isAws = providerId === "aws";
  const isAzure = providerId === "azure";

  const services = buildOverviewServices(providerId, workspace, session.workspaceTabs);
  const loadedTabs = new Set(
    services.filter((item) => item.state === "loaded").map((item) => item.tabId),
  );
  const recents: RecentItem[] = [];
  if (isAws) {
    workspace.s3Buckets.slice(0, 3).forEach((bucket) =>
      recents.push({
        key: `s3-${bucket.name}`,
        name: bucket.name,
        sub: bucket.summary || "S3 bucket",
        tabId: "s3",
        navigateContext: { s3BucketName: bucket.name },
      }),
    );
    workspace.ec2Instances.slice(0, 3).forEach((instance) =>
      recents.push({
        key: `ec2-${instance.instanceId}`,
        name: instance.name || instance.instanceId,
        sub:
          [instance.instanceType, instance.privateIp || instance.availabilityZone]
            .filter(Boolean)
            .join(" · ") || "EC2 instance",
        status: isRunning(instance.state) ? "on" : "off",
        statusLabel: instance.state || "unknown",
        tabId: "ec2",
        navigateContext: { ec2InstanceId: instance.instanceId },
      }),
    );
    workspace.lambdaFunctions.slice(0, 3).forEach((fn) =>
      recents.push({
        key: `lambda-${fn.functionName}`,
        name: fn.functionName,
        sub:
          [fn.runtime, fn.memorySize ? `${fn.memorySize} MB` : undefined]
            .filter(Boolean)
            .join(" · ") || "Lambda function",
        status: isActive(fn.state) ? "on" : "off",
        statusLabel: fn.state || "unknown",
        tabId: "lambda",
        navigateContext: { lambdaFunctionName: fn.functionName },
      }),
    );
    workspace.dynamodbTables.slice(0, 3).forEach((table) =>
      recents.push({
        key: `dynamodb-${table.tableName}`,
        name: table.tableName,
        sub: [table.hashKey, table.rangeKey].filter(Boolean).join(" · ") || "DynamoDB table",
        status: isActive(table.status) ? "on" : "off",
        statusLabel: table.status || "unknown",
        tabId: "dynamodb",
        navigateContext: { dynamodbTableName: table.tableName },
      }),
    );
    workspace.sqsQueues.slice(0, 3).forEach((queue) =>
      recents.push({
        key: `sqs-${queue.queueUrl}`,
        name: queue.queueName,
        sub:
          [
            queue.approximateNumberOfMessages != null
              ? `${queue.approximateNumberOfMessages} visible`
              : undefined,
            queue.approximateNumberOfMessagesNotVisible != null
              ? `${queue.approximateNumberOfMessagesNotVisible} in flight`
              : undefined,
          ]
            .filter(Boolean)
            .join(" · ") || "SQS queue",
        tabId: "sqs",
        navigateContext: { sqsQueueUrl: queue.queueUrl },
      }),
    );
    workspace.snsTopics.slice(0, 3).forEach((topic) =>
      recents.push({
        key: `sns-${topic.topicArn}`,
        name: topic.topicName,
        sub:
          [
            topic.subscriptionsConfirmed != null
              ? `${topic.subscriptionsConfirmed} subscriptions`
              : undefined,
            topic.displayName,
          ]
            .filter(Boolean)
            .join(" · ") || "SNS topic",
        tabId: "sns",
        navigateContext: { snsTopicArn: topic.topicArn },
      }),
    );
    workspace.rdsInstances.slice(0, 3).forEach((instance) =>
      recents.push({
        key: `rds-${instance.dbInstanceIdentifier}`,
        name: instance.dbInstanceIdentifier,
        sub:
          [instance.engine, instance.instanceClass].filter(Boolean).join(" · ") || "RDS instance",
        status: isAvailable(instance.status) ? "on" : "off",
        statusLabel: instance.status || "unknown",
        tabId: "rds",
        navigateContext: { rdsInstanceId: instance.dbInstanceIdentifier },
      }),
    );
    workspace.logGroups.slice(0, 3).forEach((group) =>
      recents.push({
        key: `logs-${group.logGroupName}`,
        name: group.logGroupName,
        sub:
          group.retentionInDays != null
            ? `${group.retentionInDays} day retention`
            : "CloudWatch log group",
        tabId: "logs",
        navigateContext: { logGroupName: group.logGroupName },
      }),
    );
    workspace.iamRoles.slice(0, 3).forEach((role) =>
      recents.push({
        key: `iam-${role.roleName}`,
        name: role.roleName,
        sub:
          [
            role.attachedPolicies?.length ? `${role.attachedPolicies.length} policies` : undefined,
            role.description,
          ]
            .filter(Boolean)
            .join(" · ") || "IAM role",
        tabId: "iam",
        navigateContext: { iamRoleName: role.roleName },
      }),
    );
  }
  if (isAzure) {
    workspace.azureResourceGroups.slice(0, 3).forEach((group) =>
      recents.push({
        key: `rg-${group.name}`,
        name: group.name,
        sub:
          [group.location, group.provisioningState].filter(Boolean).join(" · ") || "Resource group",
        tabId: "azure-resource-groups",
        navigateContext: { resourceGroup: group.name },
      }),
    );
    workspace.azureVirtualMachines.slice(0, 3).forEach((vm) =>
      recents.push({
        key: `vm-${vm.vmId}`,
        name: vm.name,
        sub: [vm.size, vm.location].filter(Boolean).join(" · ") || "Virtual machine",
        status: isRunning(vm.powerState) ? "on" : "off",
        statusLabel: vm.powerState || "unknown",
        tabId: "azure-vms",
        navigateContext: { vmId: vm.vmId },
      }),
    );
  }

  const isGcp = providerId === "gcp";
  const writesEnabled = isAzure
    ? Boolean(workspace.azureWritesEnabled)
    : isGcp
      ? Boolean(workspace.gcpWritesEnabled)
      : Boolean(workspace.awsWritesEnabled);
  const writeCapable = isAzure
    ? Boolean(workspace.azureWriteCapable)
    : isGcp
      ? Boolean(workspace.gcpWriteCapable)
      : Boolean(workspace.awsWriteCapable);
  const writeTargetIsLocal = workspaceUsesLocalEmulator(workspace);
  const TargetIcon = writeTargetIsLocal ? Server : Cloud;
  const shortcuts = recents.filter((item) => loadedTabs.has(item.tabId));
  const writeTargetLabel = isAzure
    ? workspace.azureEndpointUrl ||
      (writeTargetIsLocal ? "the local Azure emulator" : "your live Azure subscription")
    : isGcp
      ? "your live GCP project (gcloud)"
      : workspace.awsEndpointUrl ||
        (writeTargetIsLocal ? "the local endpoint" : "the live AWS account");
  const showLambdaCreateCta =
    isAws &&
    loadedTabs.has("lambda") &&
    workspace.lambdaFunctions.length === 0 &&
    writesEnabled &&
    Boolean(workspace.selectedLambdaRegion);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="relative isolate flex flex-wrap items-center gap-5 overflow-hidden rounded-xl border bg-card px-5 py-4 shadow-xs">
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-linear-to-r from-primary/8 via-primary/3 to-transparent"
        />
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(var(--primary)_0.8px,transparent_0.8px)] bg-size-[12px_12px] mask-r-from-0% mask-r-to-50% opacity-15"
        />
        <div className="min-w-48 flex-1">
          <h1 className="text-2xl font-bold tracking-tight [overflow-wrap:anywhere]">
            {profileLabel && (
              <span className="mb-0.5 block text-xs font-bold tracking-wider text-primary">
                {providerLabel}
              </span>
            )}
            {profileLabel || providerLabel}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <TargetIcon aria-hidden className="size-3.5" />
              {writeTargetIsLocal ? "Local emulator" : "Live cloud"}
            </span>
            {!writesEnabled && (
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck aria-hidden className="size-3.5 text-primary" />
                {writeCapable ? "Write mode is off" : "Read-only"}
              </span>
            )}
          </div>
        </div>
        {services.length > 0 && (
          <div className="w-48 space-y-2">
            <p className="text-xs text-muted-foreground">
              <strong className="font-semibold text-foreground tabular-nums">
                {loadedTabs.size} of {services.length}
              </strong>{" "}
              services loaded
            </p>
            <div aria-hidden className="flex gap-1">
              {services.map(({ tabId, state }) => (
                <span
                  key={tabId}
                  className={`h-2 flex-1 rounded-xs ${
                    state === "loaded"
                      ? "bg-primary"
                      : state === "attention"
                        ? "bg-warning"
                        : "bg-border-strong"
                  }`}
                />
              ))}
            </div>
          </div>
        )}
        <Button variant="outline" size="sm" onClick={onRefresh}>
          <RefreshCw />
          Refresh
        </Button>
      </header>

      {writesEnabled && (
        <InlineBanner
          tone="warning"
          icon={ShieldAlert}
          title={`Write mode is on. Changes apply to ${writeTargetLabel}.`}
          className="[overflow-wrap:anywhere]"
        />
      )}

      {hiddenResourceHits.length > 0 && onEnableHiddenService ? (
        <HiddenResourcesHint
          hits={hiddenResourceHits}
          enablingServiceId={hiddenResourceEnablingServiceId}
          onEnableService={onEnableHiddenService}
        />
      ) : null}

      {shouldShowRuntimeHealthStrip(workspace) ? (
        <RuntimeHealthStrip
          targets={runtimeTargets}
          actionInFlight={runtimeActionInFlight}
          onOpenRuntime={onOpenRuntime}
          onQuickStart={onEmulatorQuickStart}
        />
      ) : null}

      <ServiceDirectory
        key={`${providerId}-${session.lockedProfileId}`}
        services={services}
        workspace={workspace}
        tabs={session.workspaceTabs}
        onNavigate={onNavigate}
      />

      {showLambdaCreateCta ? (
        <section className="rounded-lg border border-dashed border-border bg-card p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold tracking-tight">No Lambda functions yet</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Create a function in {workspace.selectedLambdaRegion} on {writeTargetLabel}.
              </p>
            </div>
            <Button
              onClick={() => {
                onNavigate("lambda", { openLambdaCreate: true });
              }}
            >
              <Plus />
              Create your first function
            </Button>
          </div>
        </section>
      ) : null}

      {shortcuts.length > 0 && (
        <section className="space-y-2.5" aria-label="Resource shortcuts">
          <h2 className="text-base font-semibold tracking-tight">Resource shortcuts</h2>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-2">
            {shortcuts.map((item) => (
              <button
                key={item.key}
                type="button"
                title={item.name}
                onClick={() => onNavigate(item.tabId, item.navigateContext)}
                className="group flex min-w-0 items-center gap-3 rounded-lg border bg-card px-3 py-2.5 text-left outline-none transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img
                  src={serviceCatalogIconUrl(item.tabId)}
                  alt=""
                  className="size-6 shrink-0 rounded object-contain"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold">{item.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.sub}</span>
                </span>
                {item.status ? (
                  <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <StatusDot status={item.status} />
                    {item.statusLabel}
                  </span>
                ) : (
                  <ChevronRight
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground/60 group-hover:text-primary"
                  />
                )}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
