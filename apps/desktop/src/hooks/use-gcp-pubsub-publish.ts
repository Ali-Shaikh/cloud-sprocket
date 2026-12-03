// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useRef, useState } from "react";
import type { GcpPubsubPublishResult } from "@/types/backend";

export type PubsubDraft = {
  selectedName: string;
  message: string;
  error: string;
  result?: GcpPubsubPublishResult;
};

export const EMPTY_PUBSUB_DRAFT: PubsubDraft = { selectedName: "", message: "", error: "" };

export function pubsubDraftKey(profileId: string, projectId: string): string {
  return JSON.stringify([profileId, projectId]);
}

// The router owns this hook so switching tabs cannot submit a second message
// while the original request for that profile is still in flight.
export function useGcpPubsubPublish() {
  const active = useRef(new Set<string>());
  const [pendingProfiles, setPendingProfiles] = useState<ReadonlySet<string>>(() => new Set());
  const [drafts, setDrafts] = useState<Record<string, PubsubDraft>>({});

  function updateDraft(key: string, patch: Partial<PubsubDraft>) {
    setDrafts((current) => ({ ...current, [key]: { ...(current[key] ?? EMPTY_PUBSUB_DRAFT), ...patch } }));
  }

  async function runPublish(request: { profileId: string; projectId: string; topic: string; message: string }, run: () => Promise<GcpPubsubPublishResult>) {
    const { profileId, projectId } = request;
    const key = pubsubDraftKey(profileId, projectId);
    if (active.current.has(profileId)) throw new Error("A Pub/Sub publish is already in progress for this profile.");
    active.current.add(profileId);
    setPendingProfiles(new Set(active.current));
    updateDraft(key, { error: "", result: undefined });
    try {
      const published = await run();
      setDrafts((current) => {
        const draft = current[key] ?? EMPTY_PUBSUB_DRAFT;
        return { ...current, [key]: { ...draft, message: draft.message === request.message && draft.selectedName === request.topic ? "" : draft.message, error: "", result: published } };
      });
      return published;
    } catch (error: unknown) {
      updateDraft(key, { error: error instanceof Error ? error.message : String(error) });
      throw error;
    } finally {
      active.current.delete(profileId);
      setPendingProfiles(new Set(active.current));
    }
  }

  return { pendingProfiles, drafts, updateDraft, runPublish };
}
