// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { awsOverviewState } from "@/lib/aws-overview-state";
import { azureInventoryLoaded, type AzureInventoryScope } from "@/lib/azure-inventory";
import { gcpInventoryLoaded, type GcpInventoryScope } from "@/lib/gcp-inventory";
import type {
  AwsInventoryScope,
  InventoryEmptyReason,
  WorkspaceSnapshot,
  WorkspaceTab,
} from "@/types/backend";

export type ServiceSummary = {
  tabId: string;
  label: string;
  state: "loaded" | "deferred" | "attention";
  count?: number;
  detail: string;
};

function service(
  tabId: string,
  label: string,
  count: number,
  loaded: boolean,
  reason?: InventoryEmptyReason,
  detail?: string,
): ServiceSummary {
  if (!loaded) return { tabId, label, state: "deferred", detail: "Open to load" };
  if (reason === "error") {
    return {
      tabId,
      label,
      state: "attention",
      detail: count ? `List failed · ${count} in snapshot` : "List failed",
    };
  }
  if (reason === "unavailable" || reason === "not_selected") {
    return {
      tabId,
      label,
      state: "attention",
      detail: reason === "unavailable" ? "Unavailable" : "Selection needed",
    };
  }
  return { tabId, label, state: "loaded", count, detail: count ? detail || "Loaded" : "None yet" };
}

export function isRunning(state?: string): boolean {
  return /(?:^|[ /])running$/i.test(state ?? "");
}

export function isActive(state?: string): boolean {
  return state?.toLowerCase() === "active";
}

export function isAvailable(state?: string): boolean {
  return state?.toLowerCase() === "available";
}

function awsServices(w: WorkspaceSnapshot): ServiceSummary[] {
  function aws(scope: AwsInventoryScope, label: string, count: number, detail?: string) {
    const state = awsOverviewState(w, scope, count);
    const reason = state === "unavailable" || state === "error" ? state : undefined;
    return service(scope, label, count, state !== "deferred", reason, detail);
  }
  return [
    aws("s3", "S3 buckets", w.s3Buckets.length),
    aws(
      "ec2",
      "EC2 instances",
      w.ec2Instances.length,
      `${w.ec2Instances.filter((i) => isRunning(i.state)).length} running`,
    ),
    aws(
      "lambda",
      "Lambda functions",
      w.lambdaFunctions.length,
      `${w.lambdaFunctions.filter((f) => isActive(f.state)).length} active`,
    ),
    aws(
      "dynamodb",
      "DynamoDB tables",
      w.dynamodbTables.length,
      `${w.dynamodbTables.filter((t) => isActive(t.status)).length} active`,
    ),
    aws("sqs", "SQS queues", w.sqsQueues.length, w.selectedSqsRegion),
    aws("sns", "SNS topics", w.snsTopics.length, w.selectedSnsRegion),
    aws(
      "rds",
      "RDS instances",
      w.rdsInstances.length,
      `${w.rdsInstances.filter((i) => isAvailable(i.status)).length} available`,
    ),
    aws("logs", "Log groups", w.logGroups.length, w.selectedLogsRegion),
    aws("iam", "IAM roles", w.iamRoles.length),
    aws("ecs", "ECS clusters", w.ecsClusters.length, w.selectedEcsRegion),
    aws("eks", "EKS clusters", w.eksClusters.length, w.selectedEksRegion),
    aws(
      "cloudformation",
      "CloudFormation stacks",
      w.cloudFormationStacks.length,
      w.selectedCloudFormationRegion,
    ),
    aws("eventbridge", "EventBridge buses", w.eventBridgeBuses.length, w.selectedEventBridgeRegion),
    aws("route53", "Route 53 hosted zones", w.route53HostedZones.length),
    aws("elb", "Load balancers", w.elbLoadBalancers.length, w.selectedElbRegion),
    aws("kms", "KMS keys", w.kmsKeys.length, w.selectedKmsRegion),
    aws("apigateway", "API Gateway APIs", w.apiGatewayApis.length, w.selectedApiGatewayRegion),
    aws(
      "secrets",
      "Secrets Manager",
      w.secretsManagerSecrets.length,
      w.selectedSecretsManagerRegion,
    ),
  ];
}

function azureServices(w: WorkspaceSnapshot): ServiceSummary[] {
  function azure(scope: AzureInventoryScope, tabId: string, label: string, count: number) {
    return service(
      tabId,
      label,
      count,
      azureInventoryLoaded(w, scope),
      w.azureInventory?.[scope]?.emptyReason,
    );
  }
  // Resource groups and VMs are fetched eagerly and share a status message.
  const status = w.azureStatusMessage ?? "";
  const groupsReason = /^Azure inventory failed/.test(status)
    ? "error"
    : /^(Azure CLI|Live Azure inventory needs)/.test(status)
      ? "unavailable"
      : undefined;
  const vmReason =
    groupsReason ??
    (!w.selectedAzureResourceGroup && !w.azureVirtualMachines.length ? "not_selected" : undefined);
  return [
    service(
      "azure-resource-groups",
      "Resource groups",
      w.azureResourceGroups.length,
      true,
      groupsReason,
    ),
    service(
      "azure-vms",
      "Virtual machines",
      w.azureVirtualMachines.length,
      true,
      vmReason,
      `${w.azureVirtualMachines.filter((vm) => isRunning(vm.powerState)).length} running`,
    ),
    azure("storage", "azure-storage", "Storage", w.azureStorageAccounts?.length ?? 0),
    azure("webapps", "azure-app-service", "App Service", w.azureWebApps?.length ?? 0),
    azure("functions", "azure-functions", "Functions", w.azureFunctionApps?.length ?? 0),
    azure("keyvault", "azure-key-vault", "Key Vault", w.azureKeyVaults?.length ?? 0),
    azure("cosmos", "azure-cosmos", "Cosmos DB", w.azureCosmosAccounts?.length ?? 0),
    azure("postgres", "azure-postgres", "PostgreSQL", w.azurePostgresServers?.length ?? 0),
    azure("queues", "azure-queues", "Queues", w.azureStorageQueues?.length ?? 0),
    azure(
      "entra",
      "azure-entra",
      "Entra ID",
      (w.azureEntraUsers?.length ?? 0) +
        (w.azureEntraGroups?.length ?? 0) +
        (w.azureEntraApps?.length ?? 0),
    ),
    azure(
      "loganalytics",
      "azure-log-analytics",
      "Log Analytics",
      w.azureLogAnalyticsWorkspaces?.length ?? 0,
    ),
    azure("waf", "azure-waf", "WAF policies", w.azureWafPolicies?.length ?? 0),
    azure("frontdoor", "azure-front-door", "Front Door", w.azureFrontDoorProfiles?.length ?? 0),
  ];
}

function gcpServices(w: WorkspaceSnapshot): ServiceSummary[] {
  function gcp(scope: GcpInventoryScope, tabId: string, label: string, count: number) {
    return service(
      tabId,
      label,
      count,
      gcpInventoryLoaded(w, scope),
      w.gcpInventory?.[scope]?.emptyReason,
    );
  }
  return [
    gcp("gcs", "gcp-storage", "Cloud Storage", w.gcpStorageBuckets?.length ?? 0),
    gcp("gce", "gcp-compute", "Compute Engine", w.gcpComputeInstances?.length ?? 0),
    gcp("gcf", "gcp-functions", "Cloud Functions", w.gcpFunctions?.length ?? 0),
    gcp("gke", "gcp-gke", "GKE clusters", w.gcpGkeClusters?.length ?? 0),
    gcp(
      "pubsub",
      "gcp-pubsub",
      "Pub/Sub resources",
      (w.gcpPubsubTopics?.length ?? 0) + (w.gcpPubsubSubscriptions?.length ?? 0),
    ),
    gcp("sql", "gcp-sql", "Cloud SQL instances", w.gcpSqlInstances?.length ?? 0),
    gcp("logs", "gcp-logging", "Project logs", w.gcpLogs?.length ?? 0),
    gcp("secrets", "gcp-secret-manager", "Global secrets", w.gcpSecrets?.length ?? 0),
    gcp("iam", "gcp-iam", "Service accounts", w.gcpServiceAccounts?.length ?? 0),
  ];
}

export function buildOverviewServices(
  providerId: string,
  workspace: WorkspaceSnapshot,
  tabs: WorkspaceTab[],
): ServiceSummary[] {
  const services =
    providerId === "aws"
      ? awsServices(workspace)
      : providerId === "azure"
        ? azureServices(workspace)
        : providerId === "gcp"
          ? gcpServices(workspace)
          : [];
  if (!tabs?.length) return services;
  const enabled = new Set(
    tabs.filter((tab) => tab.category !== "coming_soon").map((tab) => tab.tabId),
  );
  return services.filter((item) => enabled.has(item.tabId));
}
