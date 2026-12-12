// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  gcpInventoryScopeForTab,
  markGcpInventoryFetchError,
  shouldFetchGcpInventory,
} from "@/lib/gcp-inventory";
import { mergeGcpInventoryScope, normaliseWorkspaceSnapshot } from "@/lib/workspace-snapshot";
import GcpIamView from "./GcpIamView";

const account = {
  name: "projects/demo/serviceAccounts/runner@demo.iam.gserviceaccount.com",
  email: "runner@demo.iam.gserviceaccount.com",
  displayName: "Build runner",
  uniqueId: "110045678901234567890",
  disabled: false,
  description: "Builds artefacts",
  projectId: "demo",
};
const inventory = normaliseWorkspaceSnapshot({
  gcpInventory: { iam: { loaded: true } },
  gcpServiceAccounts: [
    account,
    {
      ...account,
      name: "projects/demo/serviceAccounts/123",
      displayName: "",
      uniqueId: "123",
      email: "old@demo.iam.gserviceaccount.com",
      disabled: true,
    },
  ],
});

describe("IAM service accounts", () => {
  it("merges only IAM and retries failures only on re-entry", () => {
    expect(gcpInventoryScopeForTab("gcp-iam")).toBe("iam");
    const current = normaliseWorkspaceSnapshot({
      gcpStorageBuckets: [{ name: "keep" }],
      gcpInventory: { gcs: { loaded: true } },
    });
    expect(shouldFetchGcpInventory(current, "iam", false)).toBe(true);
    const merged = mergeGcpInventoryScope(current, inventory, "iam");
    expect(merged.gcpServiceAccounts).toEqual(inventory.gcpServiceAccounts);
    expect(merged.gcpStorageBuckets).toEqual(current.gcpStorageBuckets);
    expect(merged.gcpInventory).toEqual({
      ...current.gcpInventory,
      ...inventory.gcpInventory,
    });
    const failed = markGcpInventoryFetchError(merged, "iam", "List failed");
    expect(shouldFetchGcpInventory(failed, "iam", false)).toBe(false);
    expect(shouldFetchGcpInventory(failed, "iam", false, true)).toBe(true);
  });

  it("filters by stable ID and status, expands metadata and copies the exact email", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    try {
      render(<GcpIamView workspace={inventory} onRefresh={vi.fn()} />);
      fireEvent.change(screen.getByLabelText("Filter service accounts"), {
        target: { value: account.uniqueId },
      });
      expect(screen.getAllByRole("listitem")).toHaveLength(1);
      fireEvent.click(screen.getByText("Build runner"));
      expect(screen.getByText(account.name)).toBeVisible();
      fireEvent.click(screen.getByLabelText(`Copy email for ${account.email}`));
      expect(writeText).toHaveBeenCalledExactlyOnceWith(account.email);
      fireEvent.click(screen.getByRole("button", { name: "Disabled 1" }));
      fireEvent.click(screen.getByText("Clear filters"));
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
    } finally {
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("hides previous details while refreshing and labels cached rows on failure", () => {
    const onRefresh = vi.fn();
    const view = render(<GcpIamView workspace={inventory} onRefresh={onRefresh} />);
    fireEvent.click(screen.getByText("Refresh"));
    expect(onRefresh).toHaveBeenCalledOnce();
    view.rerender(<GcpIamView workspace={inventory} inventoryLoading onRefresh={onRefresh} />);
    expect(screen.queryByText(account.email)).toBeNull();
    view.rerender(
      <GcpIamView
        workspace={markGcpInventoryFetchError(inventory, "iam", "Failed to load")}
        onRefresh={onRefresh}
      />,
    );
    expect(screen.getByText("Failed to load")).toBeVisible();
    expect(screen.getByText(/Cached inventory/)).toBeVisible();
    expect(screen.getByText(account.email)).toBeVisible();
    view.rerender(
      <GcpIamView
        workspace={markGcpInventoryFetchError(
          normaliseWorkspaceSnapshot({}),
          "iam",
          "No permission",
        )}
        onRefresh={onRefresh}
      />,
    );
    expect(screen.queryByText("No service accounts found")).toBeNull();
    expect(screen.getByText("No permission")).toBeVisible();
  });
});
