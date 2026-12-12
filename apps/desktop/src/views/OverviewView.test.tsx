// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import OverviewView from "./OverviewView";
import type { SessionSnapshot, WorkspaceSnapshot } from "@/types/backend";

const session: SessionSnapshot = {
  isLocked: true,
  lockedProviderId: "aws",
  workspaceTabs: [],
  availableAuthMethods: [],
};

const workspace = {
  provider: { providerId: "aws", label: "AWS" },
  profile: { profileId: "sandbox", displayName: "sandbox" },
  s3Buckets: [{ name: "demo-bucket" }],
  ec2Instances: [],
  lambdaFunctions: [],
  dynamodbTables: [],
  sqsQueues: [],
  snsTopics: [],
  rdsInstances: [],
  ecsRegions: [],
  ecsClusters: [],
  ecsServices: [],
  ecsTasks: [],
  eksRegions: [],
  eksClusters: [],
  eksNodeGroups: [],
  apiGatewayRegions: [],
  apiGatewayApis: [],
  apiGatewayStages: [],
  secretsManagerRegions: [],
  secretsManagerSecrets: [],
  cloudFormationRegions: [],
  cloudFormationStacks: [],
  cloudFormationStackEvents: [],
  eventBridgeRegions: [],
  eventBridgeBuses: [],
  route53HostedZones: [],
  route53ResourceRecordSets: [],
  elbRegions: [],
  elbLoadBalancers: [],
  elbTargetGroups: [],
  kmsRegions: [],
  kmsKeys: [],
  kmsAliases: [],

  eventBridgeRules: [],

  logGroups: [],
  iamRoles: [],
  azureVirtualMachines: [],
  azureResourceGroups: [],
  emulatorSummaries: [
    {
      emulatorId: "localstack",
      providerId: "aws",
      label: "LocalStack",
      kind: "docker",
      status: "stopped",
      summary: "Stopped.",
      details: [],
    },
  ],
  dockerRuntime: {
    reachable: true,
    summary: "Docker reachable.",
    resourceOwnership: "app-managed",
    details: [],
  },
  dockerDiagnostics: {
    engineState: "available",
    summary: "Docker engine available.",
    details: [],
  },
  awsWritesEnabled: false,
  awsWriteCapable: true,
  awsWriteTargetIsLocal: true,
  azureWriteCapable: false,
} as unknown as WorkspaceSnapshot;

const hiddenResourceHits = [
  {
    providerId: "aws",
    serviceId: "rds",
    label: "RDS",
    resourceCount: 2,
  },
];

describe("OverviewView", () => {
  it("renders hidden-resource hint with one-click enable", () => {
    const onEnableHiddenService = vi.fn();
    render(
      <OverviewView
        workspace={workspace}
        session={session}
        providerLabel="AWS"
        profileLabel="sandbox"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
        hiddenResourceHits={hiddenResourceHits}
        onEnableHiddenService={onEnableHiddenService}
      />,
    );

    expect(screen.getByText("Resources exist in 1 disabled service")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /review/i }));
    fireEvent.click(screen.getByRole("button", { name: /^enable$/i }));
    expect(onEnableHiddenService).toHaveBeenCalledWith(hiddenResourceHits[0]);
  });

  it("renders the runtime health strip and service stat cards", () => {
    render(
      <OverviewView
        workspace={workspace}
        session={session}
        providerLabel="AWS"
        profileLabel="sandbox"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    expect(screen.getByText("Local runtime health")).toBeInTheDocument();
    expect(screen.getByText("Docker")).toBeInTheDocument();
    expect(screen.getAllByText("LocalStack").length).toBeGreaterThan(0);
    expect(screen.getByText("S3 buckets")).toBeInTheDocument();
  });

  it("calls onOpenRuntime from the strip action", () => {
    const onOpenRuntime = vi.fn();
    render(
      <OverviewView
        workspace={workspace}
        session={session}
        providerLabel="AWS"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={onOpenRuntime}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Open Local Runtime/i }));
    expect(onOpenRuntime).toHaveBeenCalledTimes(1);
  });

  it("calls onEmulatorQuickStart for a stopped emulator", () => {
    const onEmulatorQuickStart = vi.fn();
    render(
      <OverviewView
        workspace={workspace}
        session={session}
        providerLabel="AWS"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
        onEmulatorQuickStart={onEmulatorQuickStart}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^Start$/i }));
    expect(onEmulatorQuickStart).toHaveBeenCalledWith("localstack");
  });

  it("shows Google Cloud services as not loaded until a tab opens", () => {
    render(
      <OverviewView
        workspace={workspace}
        session={{ ...session, lockedProviderId: "gcp" }}
        providerLabel="Google Cloud"
        profileLabel="platform"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    expect(screen.getByText("Cloud Storage")).toBeInTheDocument();
    expect(screen.getByText("Pub/Sub resources")).toBeInTheDocument();
    expect(screen.getByText("Global secrets")).toBeInTheDocument();
    expect(screen.getByText("Project logs")).toBeInTheDocument();
    expect(screen.getByText("Cloud SQL instances")).toBeInTheDocument();
    expect(screen.getByText("Service accounts")).toBeInTheDocument();
    expect(screen.getAllByText("Open to load")).toHaveLength(9);
  });

  it("shows a Google Cloud list failure on the overview card", () => {
    const gcpWorkspace = {
      ...workspace,
      gcpInventory: { gcs: { loaded: true, emptyReason: "error" } },
      gcpStorageBuckets: [],
    } as unknown as WorkspaceSnapshot;
    render(
      <OverviewView
        workspace={gcpWorkspace}
        session={{ ...session, lockedProviderId: "gcp" }}
        providerLabel="Google Cloud"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    expect(screen.getByText("List failed")).toBeInTheDocument();
    expect(screen.getByText("Cloud Storage").closest("button")).not.toHaveTextContent("0");
    expect(screen.getAllByText("Open to load")).toHaveLength(8);
  });

  it("hides a Google Cloud card when that service is turned off", () => {
    const tab = (tabId: string, label: string) => ({ tabId, label, summary: label, detail: label });
    render(
      <OverviewView
        workspace={workspace}
        session={{
          ...session,
          lockedProviderId: "gcp",
          workspaceTabs: [
            tab("overview", "Overview"),
            tab("gcp-compute", "Compute Engine"),
            tab("gcp-functions", "Cloud Functions"),
            tab("gcp-gke", "GKE"),
          ],
        }}
        providerLabel="Google Cloud"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    expect(screen.queryByText("Cloud Storage")).not.toBeInTheDocument();
    expect(screen.getByText("Compute Engine")).toBeInTheDocument();
    expect(screen.getByText("Cloud Functions")).toBeInTheDocument();
    expect(screen.getByText("GKE clusters")).toBeInTheDocument();
  });

  it("shows deferred Azure services as not loaded", () => {
    render(
      <OverviewView
        workspace={
          {
            ...workspace,
            provider: { providerId: "azure", label: "Azure" },
            profile: { profileId: "sandbox", displayName: "sandbox", attributes: [] },
            azureResourceGroups: [{ name: "rg-platform" }],
            azureStorageAccounts: [],
          } as unknown as WorkspaceSnapshot
        }
        session={{ ...session, lockedProviderId: "azure" }}
        providerLabel="Azure"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    const storage = screen.getByText("Storage").closest("button");
    expect(storage).toHaveTextContent("Open to load");
    expect(storage).not.toHaveTextContent("0");
    expect(screen.getAllByText("Open to load")).toHaveLength(11);
    expect(screen.getByText("Resource groups").closest("button")).toHaveTextContent("1");
  });

  it("shows a failed Azure list on the overview card", () => {
    render(
      <OverviewView
        workspace={
          {
            ...workspace,
            provider: { providerId: "azure", label: "Azure" },
            profile: { profileId: "sandbox", displayName: "sandbox", attributes: [] },
            azureInventory: { storage: { loaded: true, emptyReason: "error" } },
            azureStorageAccounts: [{ name: "logs" }, { name: "data" }],
          } as unknown as WorkspaceSnapshot
        }
        session={{ ...session, lockedProviderId: "azure" }}
        providerLabel="Azure"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    const storage = screen.getByText("Storage").closest("button");
    expect(storage).toHaveTextContent("List failed");
    expect(storage).toHaveTextContent("2 in snapshot");
    expect(screen.getAllByText("Open to load")).toHaveLength(10);
  });

  it("shows a loaded empty Azure list as none yet", () => {
    render(
      <OverviewView
        workspace={
          {
            ...workspace,
            provider: { providerId: "azure", label: "Azure" },
            profile: { profileId: "sandbox", displayName: "sandbox", attributes: [] },
            azureInventory: { storage: { loaded: true, emptyReason: "none_found" } },
            azureStorageAccounts: [],
          } as unknown as WorkspaceSnapshot
        }
        session={{ ...session, lockedProviderId: "azure" }}
        providerLabel="Azure"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    const storage = screen.getByText("Storage").closest("button");
    expect(storage).toHaveTextContent("None yet");
    expect(storage).not.toHaveTextContent("Open to load");
  });

  it("hides an Azure card when that service is turned off", () => {
    const tab = (tabId: string, label: string) => ({ tabId, label, summary: label, detail: label });
    render(
      <OverviewView
        workspace={
          {
            ...workspace,
            provider: { providerId: "azure", label: "Azure" },
            profile: { profileId: "sandbox", displayName: "sandbox", attributes: [] },
          } as unknown as WorkspaceSnapshot
        }
        session={{
          ...session,
          lockedProviderId: "azure",
          workspaceTabs: [
            tab("overview", "Overview"),
            tab("azure-overview", "Azure"),
            tab("azure-vms", "Virtual machines"),
            tab("azure-functions", "Functions"),
          ],
        }}
        providerLabel="Azure"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    expect(screen.queryByText("Storage")).not.toBeInTheDocument();
    expect(screen.queryByText("App Service")).not.toBeInTheDocument();
    expect(screen.queryByText("Resource groups")).not.toBeInTheDocument();
    expect(screen.getByText("Virtual machines")).toBeInTheDocument();
    expect(screen.getByText("Functions").closest("button")).toHaveTextContent("Open to load");
  });

  it("follows the Resource groups service when that tab is enabled", () => {
    const tab = (tabId: string, label: string) => ({ tabId, label, summary: label, detail: label });
    const onNavigate = vi.fn();
    render(
      <OverviewView
        workspace={
          {
            ...workspace,
            provider: { providerId: "azure", label: "Azure" },
            profile: { profileId: "sandbox", displayName: "sandbox", attributes: [] },
            azureResourceGroups: [{ name: "rg-platform" }],
          } as unknown as WorkspaceSnapshot
        }
        session={{
          ...session,
          lockedProviderId: "azure",
          workspaceTabs: [
            tab("overview", "Overview"),
            tab("azure-overview", "Azure"),
            tab("azure-resource-groups", "Resource groups"),
          ],
        }}
        providerLabel="Azure"
        onRefresh={vi.fn()}
        onNavigate={onNavigate}
        onOpenRuntime={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText("Resource groups"));
    expect(onNavigate).toHaveBeenCalledWith("azure-resource-groups");
  });

  it("treats Azure rows without an inventory flag as loaded", () => {
    render(
      <OverviewView
        workspace={
          {
            ...workspace,
            provider: { providerId: "azure", label: "Azure" },
            profile: { profileId: "sandbox", displayName: "sandbox", attributes: [] },
            azureStorageAccounts: [{ name: "logs" }, { name: "data" }],
            azureEntraGroups: [{ id: "group-1" }],
          } as unknown as WorkspaceSnapshot
        }
        session={{ ...session, lockedProviderId: "azure" }}
        providerLabel="Azure"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    const storage = screen.getByText("Storage").closest("button");
    expect(storage).toHaveTextContent("2");
    expect(storage).not.toHaveTextContent("Open to load");
    const entra = screen.getByText("Entra ID").closest("button");
    expect(entra).toHaveTextContent("1");
    expect(entra).not.toHaveTextContent("Open to load");
  });

  it("keeps an explicit unloaded Azure flag ahead of cached rows", () => {
    render(
      <OverviewView
        workspace={
          {
            ...workspace,
            provider: { providerId: "azure", label: "Azure" },
            profile: { profileId: "sandbox", displayName: "sandbox", attributes: [] },
            azureInventory: { storage: { loaded: false } },
            azureStorageAccounts: [{ name: "logs" }],
          } as unknown as WorkspaceSnapshot
        }
        session={{ ...session, lockedProviderId: "azure" }}
        providerLabel="Azure"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    const storage = screen.getByText("Storage").closest("button");
    expect(storage).toHaveTextContent("Open to load");
    expect(storage).not.toHaveTextContent("1");
  });

  it("hides local runtime health on real cloud workspaces", () => {
    const cloudWorkspace = {
      ...workspace,
      awsWriteTargetIsLocal: false,
      profile: { profileId: "prod", displayName: "prod" },
    } as unknown as WorkspaceSnapshot;
    render(
      <OverviewView
        workspace={cloudWorkspace}
        session={session}
        providerLabel="AWS"
        profileLabel="prod"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );

    expect(screen.queryByText("Local runtime health")).not.toBeInTheDocument();
    expect(screen.queryByText("LocalStack")).not.toBeInTheDocument();
    expect(screen.getByText("S3 buckets")).toBeInTheDocument();
  });

  it("filters deferred, failed, unavailable and genuinely empty AWS lists without triggering reads", () => {
    const onNavigate = vi.fn();
    const onRefresh = vi.fn();
    render(
      <OverviewView
        workspace={{
          ...workspace,
          s3Buckets: [],
          s3StatusMessage: "Could not list S3 buckets.",
          ec2Regions: ["us-east-1"],
          ec2StatusMessage: "Loaded 1 region(s). Select us-east-1 to browse instances.",
          lambdaStatusMessage: "No Lambda functions were returned for us-east-1.",
          sqsStatusMessage: "No region is available for SQS queues in this AWS workspace.",
        }}
        session={session}
        providerLabel="AWS"
        onRefresh={onRefresh}
        onNavigate={onNavigate}
        onOpenRuntime={vi.fn()}
      />,
    );
    expect(screen.getByText("S3 buckets").closest("button")).toHaveTextContent("List failed");
    expect(screen.getByText("S3 buckets").closest("button")).not.toHaveTextContent("0");
    expect(screen.getByText("SQS queues").closest("button")).toHaveTextContent("Unavailable");
    expect(screen.getByText("EC2 instances").closest("button")).toHaveTextContent("Open to load");
    expect(screen.getByText("Lambda functions").closest("button")).toHaveTextContent("0");
    fireEvent.click(screen.getByRole("button", { name: /Needs attention 2/ }));
    expect(screen.queryByText("Lambda functions")).not.toBeInTheDocument();
    expect(screen.getByText("S3 buckets")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /To load 15/ }));
    expect(screen.queryByText("S3 buckets")).not.toBeInTheDocument();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("EKS clusters"));
    expect(onNavigate).toHaveBeenCalledWith("eks");
  });

  it("keeps disabled AWS services, their resources and create prompts out of the overview", () => {
    render(
      <OverviewView
        workspace={{
          ...workspace,
          awsWritesEnabled: true,
          selectedLambdaRegion: "us-east-1",
          lambdaStatusMessage: "No Lambda functions were returned for us-east-1.",
        }}
        session={{
          ...session,
          workspaceTabs: [
            { tabId: "ec2", label: "EC2", summary: "", detail: "" },
            { tabId: "s3", label: "S3", summary: "", detail: "", category: "coming_soon" },
          ],
        }}
        providerLabel="AWS"
        onRefresh={vi.fn()}
        onNavigate={vi.fn()}
        onOpenRuntime={vi.fn()}
      />,
    );
    expect(screen.getByText("EC2 instances")).toBeInTheDocument();
    expect(screen.queryByText("S3 buckets")).not.toBeInTheDocument();
    expect(screen.queryByText("demo-bucket")).not.toBeInTheDocument();
    expect(screen.queryByText("Create your first function")).not.toBeInTheDocument();
    expect(screen.getByText(/Write mode is on/)).toHaveTextContent("local endpoint");
  });

  it("routes IAM and distinguishes unavailable data from a loaded empty list", () => {
    const onNavigate = vi.fn();
    render(
      <OverviewView
        workspace={{
          ...workspace,
          gcpInventory: {
            iam: { loaded: true, emptyReason: "none_found" },
            gcs: { loaded: true, emptyReason: "unavailable" },
            gke: { loaded: true, emptyReason: "not_selected" },
          },
        }}
        session={{ ...session, lockedProviderId: "gcp" }}
        providerLabel="Google Cloud"
        onRefresh={vi.fn()}
        onNavigate={onNavigate}
        onOpenRuntime={vi.fn()}
      />,
    );
    expect(screen.getByText("Cloud Storage").closest("button")).toHaveTextContent("Unavailable");
    expect(screen.getByText("GKE clusters").closest("button")).toHaveTextContent(
      "Selection needed",
    );
    expect(screen.getByText("Service accounts").closest("button")).toHaveTextContent("0");
    fireEvent.click(screen.getByText("Service accounts"));
    expect(onNavigate).toHaveBeenCalledWith("gcp-iam");
  });
});
