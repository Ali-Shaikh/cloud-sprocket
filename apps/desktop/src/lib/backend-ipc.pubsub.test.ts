// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { backendRequest, clearDebugLogs, getDebugLogs } from "./backend-ipc";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("Pub/Sub transport diagnostics", () => {
  beforeEach(() => {
    clearDebugLogs();
    vi.mocked(invoke).mockReset();
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
  });
  afterEach(() => { Reflect.deleteProperty(window, "__TAURI_INTERNALS__"); });

  it("redacts the debug record without changing the body sent to Tauri", async () => {
    const params = { profileId: "default", projectId: "demo", topic: "projects/demo/topics/events", message: "private-body-世界-".repeat(200) };
    vi.mocked(invoke).mockResolvedValue({ result: { topic: params.topic, messageId: "123" } });
    await backendRequest("gcp.pubsub.publish", params);
    expect(invoke).toHaveBeenCalledWith("backend_request", { method: "gcp.pubsub.publish", params });
    expect(params.message).toContain("private-body-世界");
    const diagnostics = JSON.stringify(getDebugLogs());
    expect(diagnostics).not.toContain("private-body-世界");
    expect(diagnostics).toContain("[redacted]");
  });

  it("preserves the safe uncertain-publish warning through the desktop client", async () => {
    vi.mocked(invoke).mockRejectedValue({ code: "pubsub_publish_uncertain", message: "It may have succeeded. Check subscribers before retrying." });
    await expect(backendRequest("gcp.pubsub.publish", { message: "secret-body" })).rejects.toMatchObject({ code: "pubsub_publish_uncertain", message: expect.stringContaining("may have succeeded") });
    expect(JSON.stringify(getDebugLogs())).not.toContain("secret-body");
  });
});
