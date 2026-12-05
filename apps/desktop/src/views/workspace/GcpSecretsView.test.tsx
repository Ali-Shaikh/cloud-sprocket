// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/lib/theme";
import { normaliseWorkspaceSnapshot } from "@/lib/workspace-snapshot";
import type { GcpSecretVersionsResult } from "@/types/backend";
import GcpSecretsView from "./GcpSecretsView";

const first = "projects/demo/secrets/alpha";
const second = "projects/demo/secrets/beta";
const workspace = normaliseWorkspaceSnapshot({
  gcpSecrets: [
    { name: first, shortName: "alpha", replication: "Automatic", locations: [] },
    { name: second, shortName: "beta", replication: "User managed", locations: ["europe-west1"] },
  ],
  gcpInventory: { secrets: { loaded: true } },
});
const response = (secretName: string, version = "1"): GcpSecretVersionsResult => ({ secretName, versions: [{ name: `${secretName}/versions/${version}`, version, state: "ENABLED" }] });

function setup(onListVersions = vi.fn(async (secretName: string) => response(secretName))) {
  const onRefresh = vi.fn();
  const view = render(<ThemeProvider><GcpSecretsView workspace={workspace} onRefresh={onRefresh} onListVersions={onListVersions} /></ThemeProvider>);
  return { ...view, onListVersions, onRefresh };
}

describe("GcpSecretsView", () => {
  it("loads versions on selection and filters replication locations", async () => {
    const { onListVersions } = setup();
    expect(onListVersions).not.toHaveBeenCalled();
    expect(screen.getByText(/Secret payloads are not retrieved/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Filter secrets"), { target: { value: "europe-west1" } });
    expect(screen.queryByText("alpha")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("beta"));
    await screen.findByText("ENABLED");
    expect(onListVersions).toHaveBeenCalledExactlyOnceWith(second);
    fireEvent.click(screen.getByRole("button", { name: "Reload versions" }));
    await waitFor(() => expect(onListVersions).toHaveBeenCalledTimes(2));
  });

  it("ignores an older selection response that arrives late", async () => {
    let finishFirst!: (value: GcpSecretVersionsResult) => void;
    const load = vi.fn((name: string) => name === first ? new Promise<GcpSecretVersionsResult>((resolve) => { finishFirst = resolve; }) : Promise.resolve(response(name, "22")));
    setup(load);
    fireEvent.click(screen.getByText("alpha"));
    fireEvent.click(screen.getByText("beta"));
    await screen.findByText("22");
    await act(async () => { finishFirst(response(first, "11")); });
    expect(screen.getByText("22")).toBeInTheDocument();
    expect(screen.queryByText("11")).not.toBeInTheDocument();
  });

  it("keeps a failed version list distinct from an empty result and allows retry", async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error("Could not list secret versions. Check permissions.")).mockResolvedValueOnce({ secretName: first, versions: [] });
    setup(load);
    fireEvent.click(screen.getByText("alpha"));
    await screen.findByRole("alert");
    expect(screen.getByText("Versions unavailable")).toBeInTheDocument();
    expect(screen.queryByText("No versions found")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reload versions" }));
    await screen.findByText("No versions found");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("clears selection on refresh and ignores its pending response", async () => {
    let finish!: (value: GcpSecretVersionsResult) => void;
    const { onRefresh } = setup(vi.fn(() => new Promise<GcpSecretVersionsResult>((resolve) => { finish = resolve; })));
    fireEvent.click(screen.getByText("alpha"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    await act(async () => { finish(response(first)); });
    expect(onRefresh).toHaveBeenCalledOnce();
    expect(screen.queryByText("ENABLED")).not.toBeInTheDocument();
    expect(screen.getByText("Select a secret to list version states and timestamps.")).toBeInTheDocument();
  });

  it("rejects a mismatched response and discards requests when the view unmounts", async () => {
    const view = setup(vi.fn(async () => response(second)));
    fireEvent.click(screen.getByText("alpha"));
    await screen.findByRole("alert");
    expect(screen.queryByText("ENABLED")).not.toBeInTheDocument();
    view.unmount();
    let finish!: (value: GcpSecretVersionsResult) => void;
    const pending = setup(vi.fn(() => new Promise<GcpSecretVersionsResult>((resolve) => { finish = resolve; })));
    fireEvent.click(screen.getByText("alpha"));
    pending.unmount();
    setup();
    await act(async () => { finish(response(first)); });
    expect(screen.queryByText("ENABLED")).not.toBeInTheDocument();
  });
});
