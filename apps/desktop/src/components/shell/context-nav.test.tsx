// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ContextNav } from "./context-nav";

function setup() {
  const onSelectItem = vi.fn();
  render(
    <ContextNav
      connection={{
        name: "demo",
        meta: "GCP",
        status: "on",
        statusText: "Workspace open",
      }}
      activeItemId="gcp-iam"
      onSelectItem={onSelectItem}
      onShowActivity={vi.fn()}
      groups={[
        {
          id: "security",
          label: "Security",
          collapsible: true,
          items: [
            { id: "soon", label: "Future", comingSoon: true },
            { id: "gcp-iam", label: "IAM", countUnavailable: true },
          ],
        },
        {
          id: "db",
          label: "Databases",
          collapsible: true,
          items: [{ id: "db", label: "Cloud SQL", count: 0 }],
        },
      ]}
    />,
  );
  return { onSelectItem, search: screen.getByLabelText("Filter navigation") };
}

describe("workspace navigation", () => {
  it("temporarily reveals collapsed groups and restores them on Escape", () => {
    const { onSelectItem, search } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Security" }));
    fireEvent.change(search, { target: { value: "iAM" } });
    expect(screen.getByLabelText("IAM (inventory unavailable)")).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.queryByText("Cloud SQL")).toBeNull();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(screen.queryByText("IAM")).toBeNull();
    expect(screen.getByText("Cloud SQL")).toBeVisible();
    expect(onSelectItem).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Security" }));
  });

  it("opens only the first available match on Enter and clears the filter", () => {
    const { onSelectItem, search } = setup();
    fireEvent.change(search, { target: { value: "missing" } });
    expect(screen.getByRole("status")).toHaveTextContent("No available matches");
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onSelectItem).not.toHaveBeenCalled();
    fireEvent.change(search, { target: { value: "security" } });
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onSelectItem).toHaveBeenCalledExactlyOnceWith("gcp-iam");
    expect(search).toHaveValue("");
  });
});
