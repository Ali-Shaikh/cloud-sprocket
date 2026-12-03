// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useGcpPubsubPublish } from "./use-gcp-pubsub-publish";
import type { GcpPubsubPublishResult } from "@/types/backend";

describe("useGcpPubsubPublish", () => {
  it("keeps a profile locked across router rerenders and releases it on completion", async () => {
    const { result, rerender } = renderHook(() => useGcpPubsubPublish());
    let resolve!: (value: GcpPubsubPublishResult) => void;
    let pending!: Promise<GcpPubsubPublishResult>;
    const run = vi.fn(() => new Promise<GcpPubsubPublishResult>((done) => { resolve = done; }));
    act(() => { pending = result.current.runPublish("default", run); });
    rerender();
    expect(result.current.pendingProfiles.has("default")).toBe(true);
    await expect(result.current.runPublish("default", run)).rejects.toThrow("already in progress");
    expect(run).toHaveBeenCalledTimes(1);
    await act(async () => { resolve({ topic: "events", messageId: "123" }); await pending; });
    expect(result.current.pendingProfiles.has("default")).toBe(false);
  });
});
