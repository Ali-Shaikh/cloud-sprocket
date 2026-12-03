// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/lib/theme";
import { normaliseWorkspaceSnapshot } from "@/lib/workspace-snapshot";
import type { GcpPubsubPublishResult, WorkspaceSnapshot } from "@/types/backend";
import GcpPubsubView from "./GcpPubsubView";

const topic = "projects/platform-prod/topics/events";
const workspace = normaliseWorkspaceSnapshot({
  profile: { profileId: "default", attributes: [{ label: "Project", value: "platform-prod" }] } as WorkspaceSnapshot["profile"],
  gcpWritesEnabled: true,
  gcpPubsubTopics: [{ name: topic, shortName: "events", state: "ACTIVE" }],
  gcpPubsubSubscriptions: [{ name: "projects/platform-prod/subscriptions/worker", shortName: "worker", topic, deliveryType: "Pull", ackDeadlineSeconds: 10 }],
});

function setup(overrides: Partial<WorkspaceSnapshot> = {}, onPublish = vi.fn(async () => ({ topic, messageId: "123" }))) {
  const props = { workspace: { ...workspace, ...overrides }, onPublish, onRefresh: vi.fn() };
  const rendered = render(<ThemeProvider><GcpPubsubView {...props} /></ThemeProvider>);
  return { ...rendered, props, onPublish };
}

function enterMessage(message = "hello 世界\n& %PATH%") {
  fireEvent.click(screen.getByText("events"));
  fireEvent.change(screen.getByLabelText("Message (UTF-8 text)"), { target: { value: message } });
}

describe("GcpPubsubView", () => {
  it("lists topics and subscriptions and filters their full resource names", () => {
    setup();
    expect(within(screen.getByRole("region", { name: "Pub/Sub subscriptions" })).getByText("worker")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Filter Pub/Sub resources"), { target: { value: "subscriptions/worker" } });
    expect(screen.queryByText("events")).toBeNull();
    expect(screen.getByText("worker")).toBeTruthy();
  });

  it("requires write mode even with a selected topic and message", () => {
    const { onPublish } = setup({ gcpWritesEnabled: false });
    enterMessage();
    expect(screen.getByRole("button", { name: "Publish message" })).toBeDisabled();
    expect(screen.getByText(/Enable write mode/)).toBeTruthy();
    expect(onPublish).not.toHaveBeenCalled();
  });

  it("confirms the full target, prevents duplicate clicks and displays the returned ID", async () => {
    let resolve!: (result: GcpPubsubPublishResult) => void;
    const onPublish = vi.fn(() => new Promise<GcpPubsubPublishResult>((done) => { resolve = done; }));
    setup({}, onPublish);
    enterMessage();
    fireEvent.click(screen.getByRole("button", { name: "Publish message" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText(new RegExp(topic))).toBeTruthy();
    expect(onPublish).not.toHaveBeenCalled();
    const confirm = within(dialog).getByRole("button", { name: "Confirm publish" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(onPublish).toHaveBeenCalledTimes(1);
    expect(onPublish).toHaveBeenCalledWith(topic, "hello 世界\n& %PATH%");
    await act(async () => { resolve({ topic, messageId: "987654" }); });
    expect(screen.getByRole("status")).toHaveTextContent("987654");
    expect(screen.getByLabelText("Message (UTF-8 text)")).toHaveValue("");
  });

  it("retains the draft and confirmation after a publish failure", async () => {
    const onPublish = vi.fn(async () => { throw new Error("Publishing may have succeeded; check subscribers before retrying"); });
    setup({}, onPublish);
    enterMessage("keep this draft");
    fireEvent.click(screen.getByRole("button", { name: "Publish message" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm publish" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("may have succeeded"));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.getByLabelText("Message (UTF-8 text)")).toHaveValue("keep this draft");
  });

  it("refuses a removed topic while confirmation is open", () => {
    const { rerender, props, onPublish } = setup();
    enterMessage();
    fireEvent.click(screen.getByRole("button", { name: "Publish message" }));
    rerender(<ThemeProvider><GcpPubsubView {...props} workspace={{ ...workspace, gcpPubsubTopics: [] }} /></ThemeProvider>);
    expect(screen.getByRole("button", { name: "Confirm publish" })).toBeDisabled();
    expect(onPublish).not.toHaveBeenCalled();
  });

  it("counts UTF-8 bytes and rejects messages beyond 64 KiB", () => {
    setup();
    enterMessage("界".repeat(22000));
    expect(screen.getByRole("alert")).toHaveTextContent("64 KiB");
    expect(screen.getByRole("button", { name: "Publish message" })).toBeDisabled();
  });

  it("shows a failed list as unavailable while keeping the other resource list", () => {
    setup({ gcpPubsubTopics: [], gcpPubsubTopicsStatusMessage: "Could not list Pub/Sub topics. Check permissions." });
    expect(screen.getByText("Topics unavailable")).toBeTruthy();
    expect(screen.queryByText("No topics found")).toBeNull();
    expect(screen.getByText("worker")).toBeTruthy();
  });
});
