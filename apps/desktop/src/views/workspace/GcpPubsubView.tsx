// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useRef, useState } from "react";
import { RefreshCw, Send } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { InlineBanner } from "@/components/inline-banner";
import { InventoryLoadingState } from "@/components/inventory-loading-state";
import { ResourceTable } from "@/components/inventory/resource-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { actionCapabilityState } from "@/lib/action-capabilities";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { GcpPubsubPublishResult, WorkspaceSnapshot } from "@/types/backend";

export type GcpPubsubViewProps = {
  workspace: WorkspaceSnapshot;
  inventoryLoading?: boolean;
  publishing?: boolean;
  onRefresh: () => void;
  onPublish: (topic: string, message: string) => Promise<GcpPubsubPublishResult>;
};

function InventoryStatus({ status }: { status?: string }) {
  if (!status) return null;
  return <InlineBanner tone={status.startsWith("Could not") ? "warning" : "info"} title={status.split("\n")[0]} description={status.split("\n").slice(1).join(" ")} />;
}

export default function GcpPubsubView({ workspace, inventoryLoading = false, publishing = false, onRefresh, onPublish }: GcpPubsubViewProps) {
  const [filter, setFilter] = useState("");
  const [selectedName, setSelectedName] = useState("");
  const [message, setMessage] = useState("");
  const [confirmation, setConfirmation] = useState<{ topic: string; message: string } | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<GcpPubsubPublishResult>();
  const [localPending, setLocalPending] = useState(false);
  const submitting = useRef(false);
  const topics = workspace.gcpPubsubTopics ?? [];
  const subscriptions = workspace.gcpPubsubSubscriptions ?? [];
  const selected = topics.find((topic) => topic.name === selectedName);
  const project = workspace.profile?.attributes.find((field) => field.label.toLowerCase() === "project")?.value ?? "";
  const busy = publishing || localPending;
  const publishCapability = actionCapabilityState(workspace, "pubsub", "publish", "gcp");
  const byteCount = new TextEncoder().encode(message).length;
  const canPublish = Boolean(publishCapability.enabled && workspace.profile?.profileId && project && selected && message.trim() && byteCount <= 65536 && !busy);
  const query = filter.trim().toLowerCase();
  const visibleTopics = topics.filter((topic) => topic.name.toLowerCase().includes(query));
  const visibleSubscriptions = subscriptions.filter((subscription) => `${subscription.name} ${subscription.topic} ${subscription.deliveryType}`.toLowerCase().includes(query));

  async function publishConfirmed() {
    if (!confirmation || !canPublish || confirmation.topic !== selected?.name || submitting.current) return;
    submitting.current = true;
    setLocalPending(true);
    setError("");
    setResult(undefined);
    try {
      const published = await onPublish(confirmation.topic, confirmation.message);
      setResult(published);
      setMessage("");
      setConfirmation(null);
    } catch (failure: unknown) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      submitting.current = false;
      setLocalPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-xl font-bold">Pub/Sub</h1><p className="text-sm text-muted-foreground">Topics and subscriptions in project {project || "not configured"}.</p></div>
        <Button variant="outline" size="sm" onClick={onRefresh}><RefreshCw className="size-3.5" />Refresh</Button>
      </header>
      {inventoryLoading ? <InventoryLoadingState variant="banner" label="Loading Pub/Sub topics and subscriptions..." /> : null}
      <Input aria-label="Filter Pub/Sub resources" placeholder="Filter topics and subscriptions" value={filter} onChange={(event) => setFilter(event.target.value)} />
      <section className="space-y-3" aria-label="Pub/Sub topics">
        <h2 className="text-base font-bold">Topics</h2>
        <InventoryStatus status={workspace.gcpPubsubTopicsStatusMessage} />
        <ResourceTable
          columns={[{ id: "name", label: "Topic" }, { id: "state", label: "State" }, { id: "schema", label: "Schema" }]}
          rows={visibleTopics} getRowKey={(topic) => topic.name} selectedKey={selected?.name}
          onRowClick={(topic) => { if (!busy) { setSelectedName(topic.name); setError(""); setResult(undefined); setConfirmation(null); } }}
          renderCell={(topic, column) => column === "name" ? topic.shortName : column === "state" ? topic.state || "Unknown" : topic.schema ? `${topic.schema} (${topic.encoding || "unknown encoding"})` : "None"}
          getCellTitle={(topic) => topic.name}
          emptyState={<EmptyState title={inventoryLoading ? "Loading topics" : workspace.gcpPubsubTopicsStatusMessage?.startsWith("Could not") ? "Topics unavailable" : query ? "No matching topics" : "No topics found"} description="Refresh to load the project's Pub/Sub topics." />}
        />
      </section>
      <section className="space-y-3 rounded-lg border border-border bg-card p-[18px]" aria-label="Publish a message">
        <h2 className="text-base font-bold">Publish a message</h2>
        <p className="break-all text-sm">{selected ? selected.name : "Select a topic above."}</p>
        {!publishCapability.enabled ? <p className="text-sm text-muted-foreground">Enable write mode for this GCP workspace to publish messages. {publishCapability.reason}</p> : null}
        <label htmlFor="pubsub-message" className="text-sm font-medium">Message (UTF-8 text)</label>
        <Textarea id="pubsub-message" value={message} disabled={busy} onChange={(event) => setMessage(event.target.value)} placeholder="Enter a message for the selected topic" />
        <p className="text-xs text-muted-foreground">{byteCount} / 65536 bytes. Messages can trigger work in connected subscribers.</p>
        {byteCount > 65536 ? <p role="alert">The message exceeds the 64 KiB limit.</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {result ? <p role="status" className="break-all text-sm">Published message {result.messageId} to {result.topic}.</p> : null}
        <Button disabled={!canPublish} onClick={() => { if (selected) setConfirmation({ topic: selected.name, message }); }}><Send className="size-3.5" />{busy ? "Publishing..." : "Publish message"}</Button>
      </section>
      <section className="space-y-3" aria-label="Pub/Sub subscriptions">
        <h2 className="text-base font-bold">Subscriptions</h2>
        <InventoryStatus status={workspace.gcpPubsubSubscriptionsStatusMessage} />
        <ResourceTable
          columns={[{ id: "name", label: "Subscription" }, { id: "topic", label: "Topic" }, { id: "deliveryType", label: "Delivery" }, { id: "state", label: "State" }, { id: "ackDeadlineSeconds", label: "Ack deadline" }]}
          rows={visibleSubscriptions} getRowKey={(subscription) => subscription.name}
          renderCell={(subscription, column) => column === "name" ? subscription.shortName : column === "ackDeadlineSeconds" ? `${subscription.ackDeadlineSeconds}s` : column === "topic" ? subscription.topic : column === "deliveryType" ? subscription.deliveryType : subscription.state || "Unknown"}
          getCellTitle={(subscription) => subscription.name}
          emptyState={<EmptyState title={inventoryLoading ? "Loading subscriptions" : workspace.gcpPubsubSubscriptionsStatusMessage?.startsWith("Could not") ? "Subscriptions unavailable" : query ? "No matching subscriptions" : "No subscriptions found"} description="Subscriptions may receive from topics in another project." />}
        />
      </section>
      <AlertDialog open={confirmation !== null} onOpenChange={(open) => { if (!open && !busy) setConfirmation(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Publish this message?</AlertDialogTitle><AlertDialogDescription>Send the message to {confirmation?.topic} in project {project}. Connected subscribers can process it and trigger further work.</AlertDialogDescription></AlertDialogHeader>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!canPublish || confirmation?.topic !== selected?.name} onClick={(event) => { event.preventDefault(); void publishConfirmed(); }}>{busy ? "Publishing..." : "Confirm publish"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
