// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { beforeEach, describe, expect, it } from "vitest";

import { backendRequest, clearDebugLogs, getDebugLogs } from "@/lib/backend";
import type {
  SessionSnapshot,
  WorkspaceSnapshot,
  WorkspaceTab,
} from "@/types/backend";

async function lockGcpWorkspace(): Promise<SessionSnapshot> {
  await backendRequest("session.selectProvider", { providerId: "gcp" });
  await backendRequest("session.selectProfile", {
    providerId: "gcp",
    profileId: "default",
  });
  await backendRequest("session.selectAuthMethod", { authMethod: "cli" });
  return backendRequest<SessionSnapshot>("session.lock");
}

describe("backend mock GCP multi-cloud smoke", () => {
  it("defers IAM until requested and only probes a count when disabled", async () => {
    await lockGcpWorkspace();
    const initial = await backendRequest<WorkspaceSnapshot>("workspace.get");
    expect(initial.gcpServiceAccounts ?? []).toHaveLength(0);
    const inventory = await backendRequest<WorkspaceSnapshot>("gcp.inventory.get", { scope: "iam" });
    expect(inventory.gcpInventory).toEqual({ iam: { loaded: true } });
    expect(inventory.gcpServiceAccounts).toHaveLength(3);
    expect(inventory.gcpServiceAccounts?.[0].projectId).toBe("platform-project");
    expect(inventory.gcpStorageBuckets).toEqual([]);
    await backendRequest("preferences.update", { disabledProviders: [], disabledServices: { gcp: ["gcp-iam"] } });
    try {
      const hidden = await backendRequest<{ hits: unknown[] }>("preferences.hiddenResources.get");
      expect(hidden.hits).toContainEqual(expect.objectContaining({ serviceId: "gcp-iam", resourceCount: 3 }));
      await expect(backendRequest("gcp.inventory.get", { scope: "iam" })).rejects.toThrow(/IAM enabled/);
    } finally {
      await backendRequest("preferences.update", { disabledProviders: [], disabledServices: {} });
    }
  });

  it("lists Cloud SQL metadata in read mode and probes disabled instances without database reads",async()=>{
    await lockGcpWorkspace();
    const inventory=await backendRequest<WorkspaceSnapshot>("gcp.inventory.get",{scope:"sql"});
    expect(inventory.gcpInventory).toEqual({sql:{loaded:true}});expect(inventory.gcpStorageBuckets).toEqual([]);
    const request={profileId:"default",projectId:"platform-project",instanceName:inventory.gcpSqlInstances![0].name};
    const result=await backendRequest<{instanceName:string;databases:{name:string}[]}>("gcp.sql.listDatabases",request);
    expect(result.instanceName).toBe(request.instanceName);expect(result.databases[0].name).toBe("app");
    await expect(backendRequest("gcp.sql.listDatabases",{...request,projectId:"other"})).rejects.toThrow(/project changed/i);
    await expect(backendRequest("gcp.sql.listDatabases",{...request,instanceName:"other"})).rejects.toThrow(/no longer/i);
    await backendRequest("preferences.update",{disabledProviders:[],disabledServices:{gcp:["gcp-sql"]}});
    const hidden=await backendRequest<{hits:{serviceId:string;resourceCount:number}[]}>("preferences.hiddenResources.get");
    expect(hidden.hits).toContainEqual(expect.objectContaining({serviceId:"gcp-sql",resourceCount:1}));
    await expect(backendRequest("gcp.sql.listDatabases",request)).rejects.toThrow(/disabled/i);
    await backendRequest("preferences.update",{disabledProviders:[],disabledServices:{}});
  });
  it("reads project logs explicitly in read mode without caching payloads or diagnostics",async()=>{
    await lockGcpWorkspace();
    const inventory=await backendRequest<WorkspaceSnapshot>("gcp.inventory.get",{scope:"logs"});
    expect(inventory.gcpInventory).toEqual({logs:{loaded:true}});
    expect(inventory.gcpStorageBuckets).toEqual([]);
    const logName=inventory.gcpLogs![0].name;
    const request={profileId:"default",projectId:"platform-project",logName,windowHours:24,minSeverity:"ERROR"};
    clearDebugLogs();
    const result=await backendRequest<{entries:{payload:string}[]}>("gcp.logging.read",request);
    expect(result.entries[0].payload).toBe("Preview application event");
    expect(JSON.stringify(getDebugLogs())).not.toContain("Preview application event");
    await expect(backendRequest("gcp.logging.read",{...request,projectId:"other"})).rejects.toThrow(/project changed/i);
    await expect(backendRequest("gcp.logging.read",{...request,logName:"projects/other/logs/app"})).rejects.toThrow(/no longer/i);
    await expect(backendRequest("gcp.logging.read",{...request,windowHours:2})).rejects.toThrow(/supported/i);
    await backendRequest("preferences.update",{disabledProviders:[],disabledServices:{gcp:["gcp-logging"]}});
    const hidden=await backendRequest<{hits:{serviceId:string;resourceCount:number}[]}>("preferences.hiddenResources.get");
    expect(hidden.hits).toContainEqual(expect.objectContaining({serviceId:"gcp-logging",resourceCount:1}));
    await expect(backendRequest("gcp.logging.read",request)).rejects.toThrow(/disabled/i);
    await backendRequest("preferences.update",{disabledProviders:[],disabledServices:{}});
  });
  it("lists global secret versions in read mode and guards project/service context", async () => {
    await lockGcpWorkspace();
    const inventory = await backendRequest<WorkspaceSnapshot>("gcp.inventory.get", { scope: "secrets" });
    expect(inventory.gcpStorageBuckets).toEqual([]);
    expect(inventory.gcpInventory).toEqual({ secrets: { loaded: true } });
    const secretName = inventory.gcpSecrets![0].name;
    const request = { profileId: "default", projectId: "platform-project", secretName };
    const result = await backendRequest<{ secretName: string; versions: { state: string }[] }>("gcp.secrets.listVersions", request);
    expect(result.secretName).toBe(secretName);
    expect(result.versions[0].state).toBe("ENABLED");
    await expect(backendRequest("gcp.secrets.listVersions", { ...request, projectId: "other" })).rejects.toThrow(/project changed/i);
    await expect(backendRequest("gcp.secrets.listVersions", { ...request, secretName: "projects/other/secrets/app" })).rejects.toThrow(/no longer/i);
    await backendRequest("preferences.update", { disabledProviders: [], disabledServices: { gcp: ["gcp-secret-manager"] } });
    const hidden = await backendRequest<{ hits: { serviceId: string; resourceCount: number }[] }>("preferences.hiddenResources.get");
    expect(hidden.hits).toContainEqual(expect.objectContaining({ serviceId: "gcp-secret-manager", resourceCount: 1 }));
    await expect(backendRequest("gcp.secrets.listVersions", request)).rejects.toThrow(/disabled/i);
    await backendRequest("preferences.update", { disabledProviders: [], disabledServices: {} });
  });
  it("loads only Pub/Sub and gates publishing by the pinned project and write mode", async () => {
    await lockGcpWorkspace();
    const inventory = await backendRequest<WorkspaceSnapshot>("gcp.inventory.get", { scope: "pubsub" });
    expect(inventory.gcpPubsubTopics?.length).toBeGreaterThan(0);
    expect(inventory.gcpStorageBuckets).toEqual([]);
    expect(inventory.gcpInventory).toEqual({ pubsub: { loaded: true } });
    const request = { profileId: "default", projectId: "platform-project", topic: inventory.gcpPubsubTopics![0].name, message: "hello" };
    await expect(backendRequest("gcp.pubsub.publish", request)).rejects.toThrow(/write mode/i);
    await backendRequest("session.setWriteMode", { enabled: true });
    await expect(backendRequest("gcp.pubsub.publish", { ...request, projectId: "another-project" })).rejects.toThrow(/project changed/i);
    await expect(backendRequest("gcp.pubsub.publish", { ...request, topic: "projects/another-project/topics/events" })).rejects.toThrow(/no longer/i);
    const published = await backendRequest<{ result: { messageId: string } }>("gcp.pubsub.publish", request);
    expect(published.result.messageId).toMatch(/^preview-/);
  });
  beforeEach(async () => {
    // Reset to unlocked AWS baseline so each test starts clean.
    try {
      await backendRequest("session.unlock");
    } catch {
      // already unlocked
    }
    await backendRequest("session.selectProvider", { providerId: "aws" });
  });

  it("exposes live GCP service tabs without Soon categories when locked", async () => {
    const session = await lockGcpWorkspace();
    expect(session.isLocked).toBe(true);
    expect(session.lockedProviderId).toBe("gcp");

    const liveServiceIds = [
      "gcp-storage",
      "gcp-compute",
      "gcp-functions",
      "gcp-gke",
      "gcp-pubsub",
      "gcp-secret-manager",
      "gcp-logging",
      "gcp-sql",
      "gcp-iam",
    ];
    for (const tabId of liveServiceIds) {
      const tab = session.workspaceTabs.find((entry: WorkspaceTab) => entry.tabId === tabId);
      expect(tab, `expected tab ${tabId}`).toBeTruthy();
      expect(tab?.category).toBe("service");
      expect(tab?.category).not.toBe("coming_soon");
    }
  });

  it("populates GCP inventory fixtures and operator capabilities", async () => {
    await lockGcpWorkspace();
    const workspace = await backendRequest<WorkspaceSnapshot>("workspace.get");

    expect(workspace.gcpStorageBuckets?.length).toBeGreaterThan(0);
    expect(workspace.gcpComputeInstances?.length).toBeGreaterThan(0);
    expect(workspace.gcpFunctions?.length).toBeGreaterThan(0);
    expect(workspace.gcpGkeClusters?.length).toBeGreaterThan(0);
    expect(workspace.gcpInventory).toBeUndefined();
    expect(workspace.gcpWriteCapable).toBe(true);
    expect(workspace.gcpWritesEnabled).toBe(false);
    expect(workspace.actionCapabilities?.storage?.some((c) => c.actionId === "uploadObject")).toBe(
      true,
    );
    expect(workspace.actionCapabilities?.storage?.some((c) => c.actionId === "createBucket")).toBe(
      true,
    );
    expect(workspace.actionCapabilities?.storage?.some((c) => c.actionId === "copyObject")).toBe(
      true,
    );
    expect(workspace.actionCapabilities?.compute?.some((c) => c.actionId === "startInstance")).toBe(
      true,
    );
    expect(workspace.actionCapabilities?.functions?.some((c) => c.actionId === "invoke")).toBe(
      true,
    );

    const scoped = await backendRequest<WorkspaceSnapshot>("gcp.inventory.get", { scope: "gcs" });
    expect(scoped.gcpInventory?.gcs?.loaded).toBe(true);
    expect(scoped.gcpStorageBuckets?.length).toBeGreaterThan(0);
    expect(scoped.gcpComputeInstances ?? []).toEqual([]);
    expect(scoped.gcpFunctions ?? []).toEqual([]);
    expect(scoped.gcpGkeClusters ?? []).toEqual([]);
  });

  it("signs a GCS URL without write mode and invokes functions when write mode is on", async () => {
    await lockGcpWorkspace();

    const signed = await backendRequest<{
      result: { url: string; objectKey: string; bucketName: string };
    }>("gcp.storage.signUrl", {
      objectKey: "docs/readme.txt",
      durationSeconds: 3600,
    });
    expect(signed.result.url).toMatch(/X-Goog-Signature=mock/);
    expect(signed.result.objectKey).toBe("docs/readme.txt");

    await expect(
      backendRequest("gcp.functions.call", {
        name: "hello-http",
        region: "us-central1",
        generation: "2nd gen",
        data: '{"name":"world"}',
      }),
    ).rejects.toThrow(/write mode/i);

    await backendRequest("session.setWriteMode", { enabled: true });
    const invoked = await backendRequest<{
      result: { name: string; body: string };
    }>("gcp.functions.call", {
      name: "hello-http",
      region: "us-central1",
      generation: "2nd gen",
      data: '{"name":"world"}',
    });
    expect(invoked.result.name).toBe("hello-http");
    expect(invoked.result.body).toMatch(/"ok":true/);

    const copied = await backendRequest<WorkspaceSnapshot>("gcp.storage.copyObject", {
      sourceObjectKey: "docs/readme.txt",
      destinationObjectKey: "docs/copy.txt",
    });
    expect(copied.gcpStorageObjects?.some((entry) => entry.key === "docs/readme.txt")).toBe(true);
    expect(copied.gcpStorageObjects?.some((entry) => entry.key === "docs/copy.txt")).toBe(true);

    await expect(
      backendRequest("gcp.storage.createBucket", {
        bucketName: "new-artifacts",
        location: "europe-west2",
      }),
    ).resolves.toMatchObject({
      selectedGcpStorageBucket: "new-artifacts",
      gcpStorageObjects: [],
    });
    await expect(
      backendRequest("gcp.storage.copyObject", {
        sourceObjectKey: "docs/readme.txt",
        destinationObjectKey: "docs/copy.txt",
      }),
    ).rejects.toThrow(/source object was not found/i);

    const restored = await backendRequest<WorkspaceSnapshot>("gcp.storage.selectBucket", {
      bucketName: "platform-artifacts",
    });
    expect(restored.gcpStorageObjects?.some((entry) => entry.key === "docs/readme.txt")).toBe(
      true,
    );
    expect(restored.gcpStorageObjects?.some((entry) => entry.key === "docs/copy.txt")).toBe(true);
  });

  it("starts, stops and resets compute instances when write mode is on", async () => {
    await lockGcpWorkspace();
    const resetTarget = { instanceName: "batch-1", zone: "europe-west1-b" };
    await expect(backendRequest("gcp.compute.resetInstance", resetTarget)).rejects.toThrow(/write mode/i);
    await backendRequest("session.setWriteMode", { enabled: true });

    const started = await backendRequest<WorkspaceSnapshot>("gcp.compute.startInstance", {
      name: "batch-1",
      zone: "europe-west1-b",
    });
    expect(
      started.gcpComputeInstances?.find((instance) => instance.name === "batch-1")?.status,
    ).toBe("RUNNING");
    const reset = await backendRequest<WorkspaceSnapshot>("gcp.compute.resetInstance", resetTarget);
    expect(reset.selectedGcpComputeInstance).toBe("batch-1");
    expect(
      reset.gcpComputeInstances?.find((instance) => instance.name === "batch-1")?.status,
    ).toBe("RUNNING");
    await expect(
      backendRequest("gcp.compute.resetInstance", { ...resetTarget, zone: "us-central1-a" }),
    ).rejects.toThrow(/selected zone/i);

    const stopped = await backendRequest<WorkspaceSnapshot>("gcp.compute.stopInstance", {
      name: "web-1",
      zone: "us-central1-a",
    });
    expect(
      stopped.gcpComputeInstances?.find((instance) => instance.name === "web-1")?.status,
    ).toBe("TERMINATED");
  });

  it("deletes only the selected Cloud Function", async () => {
    await lockGcpWorkspace();
    const target = { name: "process-upload", region: "europe-west1" };
    await backendRequest("gcp.functions.selectFunction", {
      functionKey: "europe-west1/process-upload",
    });
    await expect(backendRequest("gcp.functions.delete", target)).rejects.toThrow(/write mode/i);
    await backendRequest("session.setWriteMode", { enabled: true });
    await expect(
      backendRequest("gcp.functions.delete", { ...target, region: "us-central1" }),
    ).rejects.toThrow(/select the cloud function and region/i);
    const updated = await backendRequest<WorkspaceSnapshot>("gcp.functions.delete", target);
    expect(updated.selectedGcpFunction).toBe("");
    expect(updated.gcpFunctions?.map((fn) => fn.name)).toEqual(["hello-http"]);
  });

  it("loads more DynamoDB sample items and reboots RDS when write mode is on", async () => {
    await backendRequest("session.selectProvider", { providerId: "aws" });
    await backendRequest("session.selectProfile", {
      providerId: "aws",
      profileId: "sandbox",
    });
    await backendRequest("session.selectAuthMethod", { authMethod: "cli" });
    await backendRequest("session.lock");
    await backendRequest("session.setWriteMode", { enabled: true });

    const page = await backendRequest<WorkspaceSnapshot>("aws.dynamodb.loadMoreItems", {
      tableName: "cloudsprocket-orders",
      continuationToken: "mock-ddb-page-2",
    });
    const orders = page.dynamodbTables.find((table) => table.tableName === "cloudsprocket-orders");
    expect(orders?.sampleItems?.some((item) => item.includes("ord-003"))).toBe(true);
    expect(orders?.sampleItemsHasMore).toBe(false);

    const job = await backendRequest<{ status: string; message: string }>(
      "aws.rds.rebootInstance",
      { instanceId: "cloudsprocket-db" },
    );
    expect(job.status).toBe("queued");
    expect(job.message).toMatch(/reboot/i);
  });
});
