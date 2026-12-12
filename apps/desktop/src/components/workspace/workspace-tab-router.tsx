// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { startTransition, useEffect, useState, type ReactNode } from "react";
import { backendRequest } from "@/lib/backend";
import { notify } from "@/lib/notify";
import { overviewNavigateToParams, resolveOverviewProvider } from "@/lib/navigate-to-resource";
import { formatBackendError, normaliseWorkspaceSnapshot } from "@/lib/workspace-snapshot";
import { toActivityEntries } from "@/lib/workspace-shell";
import { useGcpComputeLifecycle } from "@/hooks/use-gcp-compute-lifecycle";
import { EMPTY_PUBSUB_DRAFT, pubsubDraftKey, useGcpPubsubPublish } from "@/hooks/use-gcp-pubsub-publish";
import { useNavigateToResource } from "@/hooks/use-navigate-to-resource";
import type {
  GcpCloudFunctionInvokeResult,
  GcpStorageSignUrlResult,
  GcpPubsubPublishResult,
  GcpSecretVersionsResult,
  GcpLogEntriesResult,
  GcpSqlDatabasesResult,
  WorkspaceSnapshot,
} from "@/types/backend";
import ConnectView from "@/views/ConnectView";
import OverviewView from "@/views/OverviewView";
import DeployView from "@/views/deploy/DeployView";
import OnboardingWizard from "@/views/onboarding/OnboardingWizard";
import {
  FIRST_LAB_RECIPE_ID,
  isOnboardingComplete,
  markOnboardingComplete,
} from "@/views/onboarding/onboarding-state";
import DebugView from "@/views/DebugView";
import {
  ActivityView,
  RuntimeView,
  PlaceholderView,
  DeveloperToolsView,
  GcpStorageView,
  GcpComputeView,
  GcpFunctionsView,
  GcpGkeView,
  GcpPubsubView,
  GcpSecretsView,
  GcpLoggingView,
  GcpIamView,
  GcpSqlView,
} from "@/views/workspace/lazy-views";
import SettingsView from "@/views/SettingsView";
import { AwsWorkspaceTabs, AWS_TAB_IDS } from "./aws-workspace-tabs";
import { AzureWorkspaceTabs } from "./azure-workspace-tabs";
import { useAwsActionsContext } from "./aws-actions-context";
import { useAzureActionsContext } from "./azure-actions-context";
import { useRuntimeEmulatorContext } from "./runtime-emulator-context";
import { useWorkspaceNavigationContext } from "./workspace-navigation-context";
import { useWorkspaceSessionContext } from "./workspace-session-context";
import type { WorkspaceTabRouterProps } from "./workspace-tab-router-props";

export function WorkspaceTabRouter(props: WorkspaceTabRouterProps): ReactNode {
  const [showOnboarding, setShowOnboarding] = useState(() => !isOnboardingComplete());
  const [deployRecipeId, setDeployRecipeId] = useState<string>();
  const [gcpSignedUrlResult, setGcpSignedUrlResult] = useState<GcpStorageSignUrlResult | undefined>();
  const [gcpSignedUrlStatus, setGcpSignedUrlStatus] = useState("");
  const { pendingProfiles, runLifecycle } = useGcpComputeLifecycle();
  const { pendingProfiles: pubsubPendingProfiles, drafts: pubsubDrafts, updateDraft, runPublish } = useGcpPubsubPublish();
  const {
    activeWorkspaceTabId,
    setActiveWorkspaceTabId,
    setActiveAzurePageId,
    setLambdaCreateFormOpen,
    recordLocation,
    navigateToResourceRef,
  } = useWorkspaceNavigationContext();
  const {
    session,
    activeWorkspace,
    workspace,
    selectedProvider,
    selectedProfile,
    profiles,
    providers,
    setWorkspace,
  } = useWorkspaceSessionContext();
  const {
    loading,
    openingProfileId,
    logs,
    showSensitiveValues,
    setShowSensitiveValues,
    mutateWorkspaceSelection,
    mutateSession,
    refreshDiscovery,
    listLogAnalyticsHistory,
    listLogAnalyticsSaved,
    openWorkspace,
    chooseAuthMethod,
  } = props;

  const {
    localStack,
    flociAz,
    refreshDockerRuntime,
  } = useRuntimeEmulatorContext();

  const {
    selectLambdaFunction,
    selectDynamoDBTable,
    selectSQSQueue,
    selectSNSTopic,
    selectRDSInstance,
    selectLogGroup,
    selectLogsRegion,
    selectIAMRole,
    selectEC2Instance,
  } = useAwsActionsContext();
  const { selectAzureResourceGroup, selectAzureVirtualMachine } = useAzureActionsContext();

  const navigateToResource = useNavigateToResource({
    setActiveWorkspaceTabId,
    setActiveAzurePageId,
    setLambdaCreateFormOpen,
    mutateWorkspaceSelection,
    setWorkspace,
    selectLambdaFunction,
    selectDynamoDBTable,
    selectSQSQueue,
    selectSNSTopic,
    selectRDSInstance,
    selectLogGroup,
    selectLogsRegion,
    selectIAMRole,
    selectEC2Instance,
    selectAzureResourceGroup,
    selectAzureVirtualMachine,
    recordLocation,
  });

  // Expose deep-link navigation to the shell (palette resource search, history).
  useEffect(() => {
    if (navigateToResourceRef) {
      navigateToResourceRef.current = navigateToResource;
    }
  }, [navigateToResource, navigateToResourceRef]);

  if (activeWorkspaceTabId === "debug") {
    return <DebugView />;
  }
  if (activeWorkspaceTabId === "developer-tools") {
    return <DeveloperToolsView />;
  }
  if (activeWorkspaceTabId === "settings" && props.preferencesSnapshot) {
    return (
      <SettingsView
        snapshot={props.preferencesSnapshot}
        saving={props.preferencesSaving}
        onUpdate={(preferences) => {
          void props.onPreferencesUpdate(preferences);
        }}
      />
    );
  }
  if (activeWorkspaceTabId === "deploy") {
    return (
      <DeployView
        profiles={profiles}
        navigateToResource={navigateToResource}
        initialRecipeId={deployRecipeId}
        onInitialRecipeOpened={() => setDeployRecipeId(undefined)}
      />
    );
  }
  if (session.isLocked && activeWorkspaceTabId === "overview") {
    return (
      <OverviewView
        workspace={activeWorkspace}
        session={session}
        providerLabel={workspace.provider?.label ?? selectedProvider?.label ?? "Workspace"}
        profileLabel={workspace.profile?.displayName ?? selectedProfile?.displayName}
        onRefresh={() => {
          void refreshDiscovery();
        }}
        onOpenRuntime={() => {
          setActiveWorkspaceTabId("virtualisation");
        }}
        onEmulatorQuickStart={(emulatorId) => {
          if (emulatorId === "localstack") {
            void localStack.invokeAction("start");
            return;
          }
          void flociAz.invokeAction("start");
        }}
        runtimeActionInFlight={{
          localstack: localStack.actionInFlight,
          "floci-az": flociAz.actionInFlight,
        }}
        hiddenResourceHits={props.hiddenResourceHits}
        hiddenResourceEnablingServiceId={props.hiddenResourceEnablingServiceId}
        onEnableHiddenService={(hit) => {
          void props.onEnableHiddenService(hit);
        }}
        onNavigate={(tabId, context) => {
          const provider = resolveOverviewProvider(tabId, {
            lockedProviderId: session.lockedProviderId,
            workspaceProviderId: workspace.provider?.providerId,
            selectedProviderId: selectedProvider?.providerId,
          });
          navigateToResource(overviewNavigateToParams(tabId, context, provider));
        }}
      />
    );
  }

  if (session.isLocked && AWS_TAB_IDS.has(activeWorkspaceTabId)) {
    return <AwsWorkspaceTabs {...props} navigateToResource={navigateToResource} />;
  }

  if (session.isLocked && ["azure-overview","azure-resource-groups","azure-vms","azure-storage","azure-app-service","azure-tools","azure-log-analytics","azure-waf","azure-front-door","azure-functions","azure-key-vault","azure-cosmos","azure-postgres","azure-queues","azure-entra"].includes(activeWorkspaceTabId)) {
    return <AzureWorkspaceTabs {...props} />;
  }

  if (session.isLocked && activeWorkspaceTabId === "gcp-storage") {
    return (
      <GcpStorageView
        workspace={activeWorkspace}
        inventoryLoading={props.gcpInventoryLoading}
        signedUrlResult={gcpSignedUrlResult}
        signedUrlStatus={gcpSignedUrlStatus}
        onRefresh={() => {
          void refreshDiscovery();
        }}
        onSelectBucket={(bucketName) => {
          setGcpSignedUrlResult(undefined);
          setGcpSignedUrlStatus("");
          void mutateWorkspaceSelection("gcp.storage.selectBucket", { bucketName }, {
            immediate: true,
            errorTitle: "Failed to select Cloud Storage bucket",
          });
        }}
        onSetPrefixFilter={(prefix) => {
          setGcpSignedUrlResult(undefined);
          setGcpSignedUrlStatus("");
          void mutateWorkspaceSelection("gcp.storage.setPrefixFilter", { prefix }, {
            immediate: true,
            errorTitle: "Failed to open Cloud Storage folder",
          });
        }}
        onLoadMoreObjects={() => {
          const token = activeWorkspace.gcpStorageObjectsNextToken;
          if (!token) {
            return;
          }
          void mutateWorkspaceSelection(
            "gcp.storage.loadMoreObjects",
            { pageToken: token },
            {
              immediate: true,
              errorTitle: "Failed to load more Cloud Storage objects",
              merge: (current, incoming) => ({
                ...current,
                ...incoming,
                gcpStorageObjects: [
                  ...(current.gcpStorageObjects ?? []),
                  ...(incoming.gcpStorageObjects ?? []),
                ],
              }),
            },
          );
        }}
        onCreateBucket={(bucketName, location) => {
          void mutateWorkspaceSelection(
            "gcp.storage.createBucket",
            { bucketName, location },
            {
              immediate: true,
              errorTitle: "Failed to create Cloud Storage bucket",
            },
          );
        }}
        onCopyObject={(sourceObjectKey, destinationObjectKey) => {
          void mutateWorkspaceSelection(
            "gcp.storage.copyObject",
            { sourceObjectKey, destinationObjectKey },
            {
              immediate: true,
              errorTitle: "Failed to copy Cloud Storage object",
            },
          );
        }}
        onUploadObject={(sourcePath, objectKey) => {
          void backendRequest<{ workspace: WorkspaceSnapshot }>("gcp.storage.uploadObject", {
            sourcePath,
            objectKey,
          })
            .then((response) => {
              startTransition(() => {
                setWorkspace(normaliseWorkspaceSnapshot(response.workspace));
              });
            })
            .catch((error: unknown) => {
              notify("error", "Failed to upload Cloud Storage object", formatBackendError(error));
            });
        }}
        onDeleteObject={(objectKey) => {
          void mutateWorkspaceSelection(
            "gcp.storage.deleteObject",
            { objectKey },
            {
              immediate: true,
              errorTitle: "Failed to delete Cloud Storage object",
            },
          );
        }}
        onSignUrl={(objectKey, durationSeconds) => {
          setGcpSignedUrlStatus(`Generating signed link for ${objectKey}...`);
          setGcpSignedUrlResult(undefined);
          void backendRequest<{ result: GcpStorageSignUrlResult }>("gcp.storage.signUrl", {
            objectKey,
            durationSeconds,
          })
            .then((response) => {
              setGcpSignedUrlResult(response.result);
              setGcpSignedUrlStatus(
                `Signed link ready · expires ${response.result.expiresAt}.`,
              );
            })
            .catch((error: unknown) => {
              setGcpSignedUrlStatus(error instanceof Error ? error.message : String(error));
            });
        }}
      />
    );
  }

  if (session.isLocked && activeWorkspaceTabId === "gcp-compute") {
    const profileId = activeWorkspace.profile?.profileId ?? session.lockedProfileId ?? "";
    function runComputeAction(action: "start" | "stop" | "reset", instanceName: string, zone: string) {
      if (!profileId) return Promise.resolve(false);
      return runLifecycle(profileId, () =>
        mutateWorkspaceSelection(
          `gcp.compute.${action}Instance`,
          { instanceName, zone },
          {
            immediate: true,
            errorTitle: `Failed to ${action} Compute Engine instance`,
            merge: (current, result) =>
              current?.provider?.providerId === "gcp" &&
              current.profile?.profileId === profileId &&
              result.profile?.profileId === profileId
                ? result
                : current,
          },
        ),
      );
    }
    return (
      <GcpComputeView
        key={profileId}
        workspace={activeWorkspace}
        inventoryLoading={props.gcpInventoryLoading}
        lifecyclePending={pendingProfiles.has(profileId)}
        onRefresh={() => {
          void refreshDiscovery();
        }}
        onStartInstance={(name, zone) => runComputeAction("start", name, zone)}
        onStopInstance={(name, zone) => runComputeAction("stop", name, zone)}
        onResetInstance={(name, zone) => runComputeAction("reset", name, zone)}
      />
    );
  }

  if (session.isLocked && activeWorkspaceTabId === "gcp-functions") {
    return (
      <GcpFunctionsView
        key={activeWorkspace.profile?.profileId}
        workspace={activeWorkspace}
        inventoryLoading={props.gcpInventoryLoading}
        onRefresh={() => {
          void refreshDiscovery();
        }}
        onSelectFunction={(functionKey, name, region) =>
          mutateWorkspaceSelection(
            "gcp.functions.selectFunction",
            { functionKey, name, region },
            {
              immediate: true,
              errorTitle: "Failed to select Cloud Function",
            },
          )
        }
        onInvoke={async (name, region, generation, data) => {
          try {
            const response = await backendRequest<{ result: GcpCloudFunctionInvokeResult }>(
              "gcp.functions.call",
              { name, region, generation, data },
            );
            notify("success", `Invoked ${name}`);
            return response.result;
          } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            notify("error", "Cloud Function invoke", message);
            throw error instanceof Error ? error : new Error(message);
          }
        }}
        onDelete={(name, region) =>
          mutateWorkspaceSelection(
            "gcp.functions.delete",
            { name, region },
            {
              immediate: true,
              errorTitle: "Failed to delete Cloud Function",
              merge: (current, result) =>
                current?.provider?.providerId === "gcp" &&
                current.profile?.profileId === activeWorkspace.profile?.profileId &&
                result.profile?.profileId === activeWorkspace.profile?.profileId
                  ? result
                  : current,
            },
          )
        }
      />
    );
  }

  if (session.isLocked && activeWorkspaceTabId === "gcp-iam") {
    const profile = activeWorkspace.profile;
    const project = profile?.attributes.find((field) => field.label.toLowerCase() === "project")?.value;
    return (
      <GcpIamView
        key={JSON.stringify([profile?.profileId, project, props.gcpInventoryRefreshToken])}
        workspace={activeWorkspace}
        inventoryLoading={props.gcpInventoryLoading}
        onRefresh={() => void refreshDiscovery()}
      />
    );
  }

  if (session.isLocked && activeWorkspaceTabId === "gcp-sql") {
    const profileId=activeWorkspace.profile?.profileId??"";
    const projectId=activeWorkspace.profile?.attributes.find((field)=>field.label.toLowerCase()==="project")?.value??"";
    return <GcpSqlView
      key={JSON.stringify([profileId,projectId,props.gcpInventoryRefreshToken??0,props.gcpInventoryLoading??false])}
      workspace={activeWorkspace} inventoryLoading={props.gcpInventoryLoading}
      onRefresh={()=>{void refreshDiscovery();}}
      onListDatabases={(instanceName)=>backendRequest<GcpSqlDatabasesResult>("gcp.sql.listDatabases",{profileId,projectId,instanceName})}
    />;
  }

  if (session.isLocked && activeWorkspaceTabId === "gcp-logging") {
    const profileId=activeWorkspace.profile?.profileId??"";
    const projectId=activeWorkspace.profile?.attributes.find((field)=>field.label.toLowerCase()==="project")?.value??"";
    return <GcpLoggingView
      key={JSON.stringify([profileId,projectId,props.gcpInventoryRefreshToken??0,props.gcpInventoryLoading??false])}
      workspace={activeWorkspace} inventoryLoading={props.gcpInventoryLoading}
      onRefresh={()=>{void refreshDiscovery();}}
      onRead={(logName,windowHours,minSeverity)=>backendRequest<GcpLogEntriesResult>("gcp.logging.read",{profileId,projectId,logName,windowHours,minSeverity})}
    />;
  }

  if (session.isLocked && activeWorkspaceTabId === "gcp-secret-manager") {
    const profileId = activeWorkspace.profile?.profileId ?? "";
    const projectId = activeWorkspace.profile?.attributes.find((field) => field.label.toLowerCase() === "project")?.value ?? "";
    return <GcpSecretsView
      key={JSON.stringify([profileId, projectId, props.gcpInventoryRefreshToken ?? 0, props.gcpInventoryLoading ?? false])}
      workspace={activeWorkspace}
      inventoryLoading={props.gcpInventoryLoading}
      onRefresh={() => { void refreshDiscovery(); }}
      onListVersions={(secretName) => backendRequest<GcpSecretVersionsResult>("gcp.secrets.listVersions", { profileId, projectId, secretName })}
    />;
  }

  if (session.isLocked && activeWorkspaceTabId === "gcp-pubsub") {
    const profileId = activeWorkspace.profile?.profileId ?? "";
    const projectId = activeWorkspace.profile?.attributes.find((field) => field.label.toLowerCase() === "project")?.value ?? "";
    const draftKey = pubsubDraftKey(profileId, projectId);
    return <GcpPubsubView
      key={`${profileId}|${projectId}`}
      workspace={activeWorkspace}
      inventoryLoading={props.gcpInventoryLoading}
      publishing={pubsubPendingProfiles.has(profileId)}
      draft={pubsubDrafts[draftKey] ?? EMPTY_PUBSUB_DRAFT}
      onDraftChange={(patch) => updateDraft(draftKey, patch)}
      onRefresh={() => { void refreshDiscovery(); }}
      onPublish={(topic, message) => runPublish({ profileId, projectId, topic, message }, async () => {
        try {
          const response = await backendRequest<{ result: GcpPubsubPublishResult }>("gcp.pubsub.publish", { profileId, projectId, topic, message });
          notify("success", `Published message ${response.result.messageId} to ${topic}`);
          return response.result;
        } catch (error: unknown) {
          notify("error", "Pub/Sub publish", formatBackendError(error));
          throw error instanceof Error ? error : new Error(String(error));
        }
      })}
    />;
  }

  if (session.isLocked && activeWorkspaceTabId === "gcp-gke") {
    return (
      <GcpGkeView
        key={activeWorkspace.profile?.profileId}
        workspace={activeWorkspace}
        inventoryLoading={props.gcpInventoryLoading}
        onRefresh={() => {
          void refreshDiscovery();
        }}
        onSelectCluster={(clusterName, location) =>
          mutateWorkspaceSelection(
            "gcp.gke.selectCluster",
            { clusterName, location },
            {
              immediate: true,
              errorTitle: "Failed to select GKE cluster",
            },
          )
        }
        onGetCredentials={async (clusterName, location) => {
          try {
            const result = await backendRequest<{ message: string }>(
              "gcp.gke.getCredentials",
              { clusterName, location },
            );
            notify("success", result.message);
          } catch (error: unknown) {
            notify(
              "error",
              "Failed to get GKE credentials",
              error instanceof Error ? error.message : String(error),
            );
          }
        }}
      />
    );
  }

  return activeWorkspaceTabId === "virtualisation" ? (
    <RuntimeView
      workspace={activeWorkspace}
      unlocked={!session.isLocked}
      showSensitiveValues={showSensitiveValues}
      onRefreshDockerRuntime={() => {
        void refreshDockerRuntime();
      }}
      localStack={{
        authToken: localStack.authToken,
        onAuthTokenChange: localStack.setAuthToken,
        persistence: localStack.persistence,
        onPersistenceChange: localStack.setPersistence,
        environmentText: localStack.environmentText,
        onEnvironmentTextChange: localStack.setEnvironmentText,
        logs: localStack.logs,
        logsStatus: localStack.logsStatus,
        actionStatus: localStack.actionStatus,
        actionInFlight: localStack.actionInFlight,
        onRefreshLogs: () => {
          void localStack.refreshLogs();
        },
        onInvokeAction: (action) => {
          void localStack.invokeAction(action);
        },
      }}
      flociAz={{
        persistence: flociAz.persistence,
        onPersistenceChange: flociAz.setPersistence,
        environmentText: flociAz.environmentText,
        onEnvironmentTextChange: flociAz.setEnvironmentText,
        logs: flociAz.logs,
        logsStatus: flociAz.logsStatus,
        actionStatus: flociAz.actionStatus,
        actionInFlight: flociAz.actionInFlight,
        onRefreshLogs: () => {
          void flociAz.refreshLogs();
        },
        onInvokeAction: (action) => {
          void flociAz.invokeAction(action);
        },
      }}
    />
  ) : session.isLocked && activeWorkspaceTabId !== "actions" ? (
    <PlaceholderView
      tab={session.workspaceTabs.find((tab) => tab.tabId === activeWorkspaceTabId)}
      workspace={activeWorkspace}
      showSensitiveValues={showSensitiveValues}
      onToggleSensitiveValues={() => {
        setShowSensitiveValues((current) => !current);
      }}
    />
  ) : session.isLocked ? (
    <ActivityView
      entries={toActivityEntries(logs).slice(0, 12)}
      onRefreshDiscovery={() => {
        void refreshDiscovery();
      }}
    />
  ) : showOnboarding ? (
    <OnboardingWizard
      providers={providers}
      profiles={profiles}
      discoveryLoading={loading}
      preferencesSnapshot={props.preferencesSnapshot}
      preferencesSaving={props.preferencesSaving}
      dockerReady={workspace.dockerRuntime.reachable}
      emulators={workspace.emulatorSummaries}
      onLoadPreferences={props.onLoadPreferences}
      onPreferencesUpdate={props.onPreferencesUpdate}
      onRefreshDiscovery={refreshDiscovery}
      onRefreshDocker={refreshDockerRuntime}
      onOpenRuntime={() => setActiveWorkspaceTabId("virtualisation")}
      onStartEmulator={(emulatorId) =>
        emulatorId === "localstack"
          ? localStack.invokeAction("start")
          : flociAz.invokeAction("start")
      }
      onComplete={() => {
        markOnboardingComplete();
        setShowOnboarding(false);
      }}
      onRunFirstLab={() => {
        markOnboardingComplete();
        setShowOnboarding(false);
        // First lab needs a locked LocalStack workspace + write mode. Do not
        // deep-link Deploy alone when the user has not opened a profile yet.
        if (!session.isLocked || session.lockedProviderId !== "aws") {
          notify(
            "info",
            "Open a local AWS workspace first",
            "Start LocalStack from Local Runtime, open a LocalStack profile, then return to Deploy for the first lab. Enable write mode from the top bar before put-item steps.",
          );
          setActiveWorkspaceTabId("virtualisation");
          return;
        }
        setDeployRecipeId(FIRST_LAB_RECIPE_ID);
        setActiveWorkspaceTabId("deploy");
        if (!session.awsWriteModeEnabled) {
          notify(
            "info",
            "Enable write mode for lab steps",
            "The first lab includes a DynamoDB put. Turn on write mode from the top bar after the stack applies.",
          );
        }
      }}
    />
  ) : (
    <ConnectView
      providers={providers}
      profiles={profiles}
      session={session}
      selectedProvider={selectedProvider}
      selectedProfile={selectedProfile}
      loading={loading}
      localRuntimeReady={workspace.dockerRuntime.reachable}
      openingProfileId={openingProfileId}
      onRefreshDiscovery={() => {
        void refreshDiscovery();
      }}
      onSelectProvider={(providerId) => {
        void mutateSession("session.selectProvider", { providerId });
      }}
      onOpenProfile={(providerId, profileId) => {
        void openWorkspace(providerId, profileId);
      }}
      onChooseAuthMethod={(authMethod) => {
        void chooseAuthMethod(authMethod);
      }}
      onOpenLocalRuntime={() => {
        setActiveWorkspaceTabId("virtualisation");
      }}
    />
  );
}
