// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { describe, expect, it } from "vitest";

import type { AwsInventorySlice } from "@/types/backend";

import {
  emptyWorkspace,
  formatBackendError,
  frontDoorTopologyLoaded,
  mergeAwsDynamoDBLoadMore,
  mergeAwsInventoryScope,
  mergeAwsS3ObjectSelection,
  mergeAzureFrontDoorSelection,
  mergeAzureInventoryScope,
  mergeGcpInventoryScope,
  normaliseWorkspaceSnapshot,
} from "./workspace-snapshot";

describe("normaliseWorkspaceSnapshot", () => {
  it("fills missing inventory arrays with empty lists", () => {
    const workspace = normaliseWorkspaceSnapshot({});

    expect(workspace.s3Buckets).toEqual([]);
    expect(workspace.ec2Instances).toEqual([]);
    expect(workspace.actionCapabilities).toEqual({});
    expect(workspace.runtimeSettings).toEqual(emptyWorkspace.runtimeSettings);
    expect(workspace.gcpStorageBuckets).toEqual([]);
    expect(workspace.gcpStorageObjects).toEqual([]);
    expect(workspace.gcpStorageObjectsHasMore).toBe(false);
    expect(workspace.gcpComputeInstances).toEqual([]);
    expect(workspace.gcpFunctions).toEqual([]);
    expect(workspace.gcpGkeClusters).toEqual([]);
    expect(workspace.gcpWriteCapable).toBe(false);
    expect(workspace.gcpWriteModeEnabled).toBe(false);
    expect(workspace.gcpWritesEnabled).toBe(false);
  });

  it("normalises GCP storage, compute, functions, and GKE fields", () => {
    const workspace = normaliseWorkspaceSnapshot({
      selectedGcpStorageBucket: "alpha",
      gcpStoragePrefixFilter: "docs/",
      gcpStorageStatusMessage: "Listed objects.",
      gcpStorageBuckets: [{ name: "alpha", location: "US" }],
      gcpStorageObjects: [
        { key: "docs/", isFolder: true },
        { key: "docs/readme.txt" },
      ],
      gcpStorageObjectsNextToken: "page-2",
      gcpStorageObjectsHasMore: true,
      selectedGcpComputeInstance: "web-1",
      gcpComputeStatusMessage: "Loaded instances.",
      gcpComputeInstances: [{ name: "web-1", zone: "us-central1-a", status: "RUNNING" }],
      selectedGcpFunction: "us-central1/hello",
      gcpFunctionsStatusMessage: "Loaded functions.",
      gcpFunctions: [{ name: "hello", region: "us-central1", generation: "2nd gen" }],
      selectedGcpGkeCluster: "prod-gke",
      gcpGkeStatusMessage: "Loaded clusters.",
      gcpGkeClusters: [{ name: "prod-gke", location: "us-central1", nodeCount: 3 }],
      gcpWriteCapable: true,
      gcpWriteModeEnabled: true,
      gcpWritesEnabled: true,
    });

    expect(workspace.selectedGcpStorageBucket).toBe("alpha");
    expect(workspace.gcpStoragePrefixFilter).toBe("docs/");
    expect(workspace.gcpStorageStatusMessage).toBe("Listed objects.");
    expect(workspace.gcpStorageBuckets).toEqual([{ name: "alpha", location: "US" }]);
    expect(workspace.gcpStorageObjects?.[0]?.isFolder).toBe(true);
    expect(workspace.gcpStorageObjects?.[1]?.isFolder).toBe(false);
    expect(workspace.gcpStorageObjectsNextToken).toBe("page-2");
    expect(workspace.gcpStorageObjectsHasMore).toBe(true);
    expect(workspace.selectedGcpComputeInstance).toBe("web-1");
    expect(workspace.gcpComputeInstances?.[0]?.name).toBe("web-1");
    expect(workspace.selectedGcpFunction).toBe("us-central1/hello");
    expect(workspace.gcpFunctions?.[0]?.name).toBe("hello");
    expect(workspace.selectedGcpGkeCluster).toBe("prod-gke");
    expect(workspace.gcpGkeClusters?.[0]?.nodeCount).toBe(3);
    expect(workspace.gcpWritesEnabled).toBe(true);
  });
});

describe("mergeAwsInventoryScope", () => {
  it("merges only the requested S3 payload and preserves unrelated workspace state", () => {
    const current = normaliseWorkspaceSnapshot({
      awsWritesEnabled: true,
      selectedAzureStorageAccount: "keep-store",
      azureStorageAccounts: [
        {
          name: "keep-store",
          kind: "StorageV2",
          location: "uaenorth",
          blobEndpoint: "https://keep-store.blob.core.windows.net/",
        },
      ],
      selectedEc2Region: "us-east-1",
      ec2Instances: [{ instanceId: "i-keep", state: "running" }],
      s3Buckets: [{ name: "old-bucket" }],
    });
    const incoming: AwsInventorySlice<"s3"> = {
      providerId: "aws",
      scope: "s3",
      payload: {
        selectedS3BucketName: "new-bucket",
        s3Buckets: [{ name: "new-bucket" }],
        s3Objects: [],
        s3ObjectMetadata: [],
        s3ExportSnippets: [],
      },
    };

    const merged = mergeAwsInventoryScope(current, incoming);

    expect(merged.s3Buckets).toEqual([{ name: "new-bucket" }]);
    expect(merged.selectedS3BucketName).toBe("new-bucket");
    expect(merged.ec2Instances[0]?.instanceId).toBe("i-keep");
    expect(merged.ec2Instances[0]?.state).toBe("running");
    expect(merged.selectedEc2Region).toBe("us-east-1");
    expect(merged.azureStorageAccounts[0]?.name).toBe("keep-store");
    expect(merged.selectedAzureStorageAccount).toBe("keep-store");
    expect(merged.awsWritesEnabled).toBe(true);
  });

  it("treats empty requested-scope lists as authoritative without clearing other scopes", () => {
    const current = normaliseWorkspaceSnapshot({
      selectedLambdaRegion: "us-east-1",
      selectedLambdaFunctionName: "stale-function",
      lambdaRegions: ["us-east-1"],
      lambdaFunctions: [{ functionName: "stale-function" }],
      lambdaStatusMessage: "Loaded stale inventory.",
      ec2Regions: ["eu-west-2"],
      ec2Instances: [{ instanceId: "i-keep", state: "running" }],
    });

    const merged = mergeAwsInventoryScope(current, {
      providerId: "aws",
      scope: "lambda",
      payload: {
        lambdaRegions: [],
        lambdaFunctions: [],
        lambdaStatusMessage: "No Lambda functions found.",
      },
    });

    expect(merged.selectedLambdaRegion).toBeUndefined();
    expect(merged.selectedLambdaFunctionName).toBeUndefined();
    expect(merged.lambdaRegions).toEqual([]);
    expect(merged.lambdaFunctions).toEqual([]);
    expect(merged.lambdaStatusMessage).toBe("No Lambda functions found.");
    expect(merged.ec2Regions).toEqual(["eu-west-2"]);
    expect(merged.ec2Instances[0]?.instanceId).toBe("i-keep");
  });
});

describe("mergeAwsS3ObjectSelection", () => {
  it("keeps Load more pages when selecting an object", () => {
    const current = normaliseWorkspaceSnapshot({
      selectedS3BucketName: "artifacts",
      s3PrefixFilter: "reports/",
      s3Objects: [
        { key: "reports/a.json" },
        { key: "reports/b.json" },
        { key: "reports/page2.json" },
      ],
      s3ObjectsNextToken: "token-2",
      s3ObjectsHasMore: true,
      s3StatusMessage: "Loaded more items.",
    });
    const incoming = normaliseWorkspaceSnapshot({
      selectedS3BucketName: "artifacts",
      selectedS3ObjectKey: "reports/page2.json",
      s3PrefixFilter: "reports/",
      s3Objects: [{ key: "reports/a.json" }],
      s3ObjectsNextToken: undefined,
      s3ObjectsHasMore: false,
      s3ObjectMetadata: [{ label: "Size", value: "12 B" }],
      s3ExportSnippets: [{ label: "S3 URI", value: "s3://artifacts/reports/page2.json" }],
      s3StatusMessage: "Selected object.",
    });

    const merged = mergeAwsS3ObjectSelection(current, incoming);

    expect(merged.selectedS3ObjectKey).toBe("reports/page2.json");
    expect(merged.s3Objects).toHaveLength(3);
    expect(merged.s3ObjectsNextToken).toBe("token-2");
    expect(merged.s3ObjectsHasMore).toBe(true);
    expect(merged.s3ObjectMetadata).toEqual([{ label: "Size", value: "12 B" }]);
    expect(merged.s3StatusMessage).toBe("Selected object.");
  });
});

describe("mergeAwsDynamoDBLoadMore", () => {
  it("appends sample items for the selected table and keeps pagination tokens", () => {
    const current = normaliseWorkspaceSnapshot({
      selectedDynamodbTableName: "orders",
      dynamodbTables: [
        {
          tableName: "orders",
          sampleItems: ['{"id":"1"}'],
          sampleItemsNextToken: "token-1",
          sampleItemsHasMore: true,
        },
        {
          tableName: "sessions",
          sampleItems: ['{"sid":"a"}'],
        },
      ],
    });
    const incoming = normaliseWorkspaceSnapshot({
      selectedDynamodbTableName: "orders",
      dynamodbTables: [
        {
          tableName: "orders",
          sampleItems: ['{"id":"2"}'],
          sampleItemsNextToken: "token-2",
          sampleItemsHasMore: true,
        },
      ],
      dynamodbStatusMessage: "Loaded 1 more sample item(s) from orders. More items available.",
    });

    const merged = mergeAwsDynamoDBLoadMore(current, incoming);

    expect(merged.dynamodbTables.find((table) => table.tableName === "orders")?.sampleItems).toEqual([
      '{"id":"1"}',
      '{"id":"2"}',
    ]);
    expect(merged.dynamodbTables.find((table) => table.tableName === "orders")?.sampleItemsNextToken).toBe(
      "token-2",
    );
    expect(merged.dynamodbTables.find((table) => table.tableName === "sessions")?.sampleItems).toEqual([
      '{"sid":"a"}',
    ]);
    expect(merged.dynamodbStatusMessage).toContain("Loaded 1 more");
  });
});

describe("mergeAzureInventoryScope", () => {
  it("keeps previously loaded scopes and records the incoming scope flag", () => {
    const current = normaliseWorkspaceSnapshot({
      azureInventory: { storage: { loaded: true } },
    });
    const incoming = normaliseWorkspaceSnapshot({
      azureWebApps: [],
      azureAppServiceStatusMessage: "No web apps in this subscription.",
      azureInventory: { webapps: { loaded: true, emptyReason: "none_found" } },
    });

    const merged = mergeAzureInventoryScope(current, incoming, "webapps");

    expect(merged.azureInventory).toEqual({
      storage: { loaded: true },
      webapps: { loaded: true, emptyReason: "none_found" },
    });
  });

  it("keeps Front Door detailLoaded when a later lightweight list arrives", () => {
    const current = normaliseWorkspaceSnapshot({
      azureInventory: { frontdoor: { loaded: true, detailLoaded: true } },
    });
    const incoming = normaliseWorkspaceSnapshot({
      azureInventory: { frontdoor: { loaded: true } },
    });

    const merged = mergeAzureInventoryScope(current, incoming, "frontdoor");

    expect(merged.azureInventory?.frontdoor).toEqual({ loaded: true, detailLoaded: true });
  });

  it("records detailLoaded from a Front Door topology refresh", () => {
    const current = normaliseWorkspaceSnapshot({
      azureInventory: { frontdoor: { loaded: true } },
    });
    const incoming = normaliseWorkspaceSnapshot({
      azureFrontDoorProfiles: [{ name: "demo-afd" }],
      azureFrontDoorEndpoints: [{ name: "api", profileName: "demo-afd" }],
      azureInventory: { frontdoor: { loaded: true, detailLoaded: true } },
    });

    const merged = mergeAzureFrontDoorSelection(current, incoming);

    expect(merged.azureInventory?.frontdoor).toEqual({ loaded: true, detailLoaded: true });
    expect(merged.azureFrontDoorEndpoints).toEqual([{ name: "api", profileName: "demo-afd" }]);
  });

  it("keeps Log Analytics workspaces when a Front Door merge omits them", () => {
    const current = normaliseWorkspaceSnapshot({
      azureLogAnalyticsWorkspaces: [{ name: "law-platform", customerId: "g1" }],
      selectedAzureLogWorkspace: "law-platform",
    });
    const incoming = normaliseWorkspaceSnapshot({
      azureFrontDoorProfiles: [{ name: "demo-afd" }],
      azureInventory: { frontdoor: { loaded: true } },
    });

    const merged = mergeAzureFrontDoorSelection(current, incoming);

    expect(merged.azureLogAnalyticsWorkspaces).toEqual([
      { name: "law-platform", customerId: "g1" },
    ]);
    expect(merged.selectedAzureLogWorkspace).toBe("law-platform");
    expect(merged.azureFrontDoorProfiles).toEqual([{ name: "demo-afd" }]);
  });

  it("copies Log Analytics workspaces onto an App Service inventory merge", () => {
    const current = normaliseWorkspaceSnapshot({
      azureWebApps: [],
    });
    const incoming = normaliseWorkspaceSnapshot({
      azureWebApps: [{ name: "app-api" }],
      azureLogAnalyticsWorkspaces: [{ name: "law-platform", customerId: "g1" }],
      selectedAzureLogWorkspace: "law-platform",
      azureInventory: {
        webapps: { loaded: true },
        loganalytics: { loaded: true },
      },
    });

    const merged = mergeAzureInventoryScope(current, incoming, "webapps");

    expect(merged.azureWebApps).toEqual([{ name: "app-api" }]);
    expect(merged.azureLogAnalyticsWorkspaces).toEqual([
      { name: "law-platform", customerId: "g1" },
    ]);
    expect(merged.selectedAzureLogWorkspace).toBe("law-platform");
  });

  it("replaces Log Analytics workspaces when the incoming list is a completed empty fetch", () => {
    const current = normaliseWorkspaceSnapshot({
      azureLogAnalyticsWorkspaces: [{ name: "law-old", customerId: "g-old" }],
      selectedAzureLogWorkspace: "law-old",
    });
    const incoming = normaliseWorkspaceSnapshot({
      azureLogAnalyticsWorkspaces: [],
      selectedAzureLogWorkspace: "",
      azureInventory: { loganalytics: { loaded: true, emptyReason: "none_found" } },
    });

    const merged = mergeAzureFrontDoorSelection(current, incoming);

    expect(merged.azureLogAnalyticsWorkspaces).toEqual([]);
    expect(merged.selectedAzureLogWorkspace).toBe("");
  });
});

describe("frontDoorTopologyLoaded", () => {
  const profileId = "sub-001";

  it("matches the detailLoaded flag even when the status copy changes", () => {
    expect(
      frontDoorTopologyLoaded(
        {
          profile: { profileId },
          azureFrontDoorStatusMessage: "Front Door profiles are ready.",
          azureInventory: { frontdoor: { loaded: true, detailLoaded: true } },
        } as never,
        profileId,
      ),
    ).toBe(true);
  });

  it("does not treat a lightweight list as topology", () => {
    expect(
      frontDoorTopologyLoaded(
        {
          profile: { profileId },
          selectedAzureFrontDoorProfile: "demo-afd",
          azureFrontDoorProfiles: [{ name: "demo-afd" }],
          azureFrontDoorStatusMessage: "Loaded 1 Front Door profile(s). Open topology refresh for endpoints and origins.",
          azureInventory: { frontdoor: { loaded: true } },
        } as never,
        profileId,
      ),
    ).toBe(false);
  });

  it("treats an empty completed list as topology finished", () => {
    expect(
      frontDoorTopologyLoaded(
        {
          profile: { profileId },
          azureInventory: { frontdoor: { loaded: true, emptyReason: "none_found" } },
        } as never,
        profileId,
      ),
    ).toBe(true);
  });

  it("falls back to matching endpoints when the flag is absent", () => {
    expect(
      frontDoorTopologyLoaded(
        {
          profile: { profileId },
          selectedAzureFrontDoorProfile: "demo-afd",
          azureFrontDoorProfiles: [{ name: "demo-afd" }],
          azureFrontDoorEndpoints: [{ name: "api", profileName: "demo-afd" }],
        } as never,
        profileId,
      ),
    ).toBe(true);
  });
});

describe("formatBackendError", () => {
  it("reads typed backend error payloads", () => {
    expect(
      formatBackendError({ code: "provider_timeout", message: "The provider timed out." }),
    ).toBe("The provider timed out.");
  });

  it("unwraps JSON RPC error payloads", () => {
    const message = formatBackendError(
      new Error('Backend RPC error: {"message":"Write mode is off"}'),
    );

    expect(message).toBe("Write mode is off");
  });
});

describe("mergeGcpInventoryScope", () => {
  it("merges SQL inventory without replacing loaded Storage or log names",()=>{
    const current=normaliseWorkspaceSnapshot({gcpStorageBuckets:[{name:"keep"}],gcpLogs:[{name:"projects/demo/logs/app",shortName:"app"}],gcpInventory:{gcs:{loaded:true},logs:{loaded:true}}});
    const incoming=normaliseWorkspaceSnapshot({gcpSqlInstances:[{name:"db",projectId:"demo",databaseVersion:"POSTGRES_17",state:"RUNNABLE",region:"us-central1",tier:"db-custom-2-7680",availabilityType:"ZONAL"}],gcpInventory:{sql:{loaded:true}}});
    const merged=mergeGcpInventoryScope(current,incoming,"sql");expect(merged.gcpSqlInstances).toEqual(incoming.gcpSqlInstances);expect(merged.gcpLogs).toEqual(current.gcpLogs);expect(merged.gcpStorageBuckets).toEqual(current.gcpStorageBuckets);expect(merged.gcpInventory).toEqual({...current.gcpInventory,sql:{loaded:true}});
  });
  it("merges log names without losing Storage or Secret Manager metadata",()=>{
    const current=normaliseWorkspaceSnapshot({gcpStorageBuckets:[{name:"keep"}],gcpSecrets:[{name:"projects/demo/secrets/keep",shortName:"keep",replication:"Automatic",locations:[]}],gcpInventory:{gcs:{loaded:true},secrets:{loaded:true}}});
    const incoming=normaliseWorkspaceSnapshot({gcpLogs:[{name:"projects/demo/logs/app",shortName:"app"}],gcpLoggingStatusMessage:"Loaded logs",gcpInventory:{logs:{loaded:true}}});
    const merged=mergeGcpInventoryScope(current,incoming,"logs");
    expect(merged.gcpLogs).toEqual(incoming.gcpLogs);expect(merged.gcpSecrets).toEqual(current.gcpSecrets);expect(merged.gcpStorageBuckets).toEqual(current.gcpStorageBuckets);expect(merged.gcpInventory).toEqual({...current.gcpInventory,logs:{loaded:true}});
  });
  it("merges secret metadata without clearing loaded Pub/Sub and Storage", () => {
    const current = normaliseWorkspaceSnapshot({ gcpStorageBuckets: [{ name: "keep" }], gcpPubsubTopics: [{ name: "projects/demo/topics/keep", shortName: "keep" }], gcpInventory: { gcs: { loaded: true }, pubsub: { loaded: true } } });
    const incoming = normaliseWorkspaceSnapshot({ gcpSecrets: [{ name: "projects/demo/secrets/app", shortName: "app", replication: "Automatic", locations: [] }], gcpSecretsStatusMessage: "Showing cached metadata", gcpInventory: { secrets: { loaded: true, emptyReason: "error" } } });
    const merged = mergeGcpInventoryScope(current, incoming, "secrets");
    expect(merged.gcpSecrets?.[0].shortName).toBe("app");
    expect(merged.gcpStorageBuckets).toEqual(current.gcpStorageBuckets);
    expect(merged.gcpPubsubTopics).toEqual(current.gcpPubsubTopics);
    expect(merged.gcpSecretsStatusMessage).toBe("Showing cached metadata");
    expect(merged.gcpInventory).toEqual({ ...current.gcpInventory, secrets: { loaded: true, emptyReason: "error" } });
  });
  it("merges Pub/Sub without clearing loaded Storage rows", () => {
    const current = normaliseWorkspaceSnapshot({ gcpStorageBuckets: [{ name: "keep-me" }], gcpInventory: { gcs: { loaded: true } } });
    const incoming = normaliseWorkspaceSnapshot({ gcpPubsubTopics: [{ name: "projects/demo/topics/events", shortName: "events" }], gcpPubsubSubscriptions: [], gcpPubsubSubscriptionsStatusMessage: "Could not list subscriptions", gcpInventory: { pubsub: { loaded: true, emptyReason: "error" } } });
    const merged = mergeGcpInventoryScope(current, incoming, "pubsub");
    expect(merged.gcpStorageBuckets).toEqual([{ name: "keep-me" }]);
    expect(merged.gcpPubsubTopics?.[0].shortName).toBe("events");
    expect(merged.gcpPubsubSubscriptionsStatusMessage).toBe("Could not list subscriptions");
    expect(merged.gcpInventory).toEqual({ gcs: { loaded: true }, pubsub: { loaded: true, emptyReason: "error" } });
  });
  it("keeps previously loaded scopes and records the incoming scope flag", () => {
    const current = normaliseWorkspaceSnapshot({
      gcpInventory: { gcs: { loaded: true } },
      gcpStorageBuckets: [{ name: "alpha" }],
      gcpComputeInstances: [{ name: "web-1" }],
    });
    const incoming = normaliseWorkspaceSnapshot({
      gcpComputeInstances: [],
      gcpComputeStatusMessage: "No Compute Engine instances are currently available for this GCP project.",
      gcpInventory: { gce: { loaded: true, emptyReason: "none_found" } },
      gcpStorageBuckets: [],
    });

    const merged = mergeGcpInventoryScope(current, incoming, "gce");

    expect(merged.gcpInventory).toEqual({
      gcs: { loaded: true },
      gce: { loaded: true, emptyReason: "none_found" },
    });
    expect(merged.gcpStorageBuckets).toEqual([{ name: "alpha" }]);
    expect(merged.gcpComputeInstances).toEqual([]);
  });
});
