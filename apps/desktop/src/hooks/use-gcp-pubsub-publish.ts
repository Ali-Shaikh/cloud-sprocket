// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useRef, useState } from "react";
import type { GcpPubsubPublishResult } from "@/types/backend";

// The router owns this hook so switching tabs cannot submit a second message
// while the original request for that profile is still in flight.
export function useGcpPubsubPublish() {
  const active = useRef(new Set<string>());
  const [pendingProfiles, setPendingProfiles] = useState<ReadonlySet<string>>(() => new Set());

  async function runPublish(profileId: string, run: () => Promise<GcpPubsubPublishResult>) {
    if (active.current.has(profileId)) throw new Error("A Pub/Sub publish is already in progress for this profile.");
    active.current.add(profileId);
    setPendingProfiles(new Set(active.current));
    try {
      return await run();
    } finally {
      active.current.delete(profileId);
      setPendingProfiles(new Set(active.current));
    }
  }

  return { pendingProfiles, runPublish };
}
