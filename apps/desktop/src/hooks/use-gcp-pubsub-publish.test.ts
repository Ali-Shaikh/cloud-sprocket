// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { pubsubDraftKey, useGcpPubsubPublish } from "./use-gcp-pubsub-publish";
import type { GcpPubsubPublishResult } from "@/types/backend";

describe("useGcpPubsubPublish", () => {
  it("keeps a profile locked across router rerenders and releases it on completion", async () => {
    const { result, rerender } = renderHook(() => useGcpPubsubPublish());
    let resolve!: (value: GcpPubsubPublishResult) => void;
    let pending!: Promise<GcpPubsubPublishResult>;
    const request = { profileId: "default", projectId: "demo", topic: "events", message: "hello" };
    const run = vi.fn(() => new Promise<GcpPubsubPublishResult>((done) => { resolve = done; }));
    act(() => { pending = result.current.runPublish(request, run); });
    rerender();
    expect(result.current.pendingProfiles.has("default")).toBe(true);
    await expect(result.current.runPublish(request, run)).rejects.toThrow("already in progress");
    expect(run).toHaveBeenCalledTimes(1);
    await act(async () => { resolve({ topic: "events", messageId: "123" }); await pending; });
    expect(result.current.pendingProfiles.has("default")).toBe(false);
  });
  it("keeps drafts and outcomes isolated by profile and project", async () => {
    const { result } = renderHook(() => useGcpPubsubPublish());
    const first = pubsubDraftKey("default", "first");
    const second = pubsubDraftKey("default", "second");
    act(() => {
      result.current.updateDraft(first, { selectedName: "events", message: "private first draft" });
      result.current.updateDraft(second, { selectedName: "orders", message: "second draft" });
    });
    await act(async () => {
      await expect(result.current.runPublish({ profileId: "default", projectId: "first", topic: "events", message: "private first draft" }, async () => { throw new Error("check subscribers before retrying"); })).rejects.toThrow("check subscribers");
    });
    expect(result.current.drafts[first].message).toBe("private first draft");
    expect(result.current.drafts[first].error).toContain("check subscribers");
    expect(result.current.drafts[second].message).toBe("second draft");
    expect(result.current.drafts[second].error).toBe("");
  });
});
