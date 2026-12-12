// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ThemeProvider } from "@/lib/theme";
import type {
  ProfileSummary,
  ProviderSummary,
  SessionSnapshot,
} from "@/types/backend";

import ConnectView, { type ConnectViewProps } from "./ConnectView";

const provider: ProviderSummary = {
  providerId: "aws",
  label: "AWS",
  state: "configured",
  summary: "Amazon Web Services",
  profileCount: 1,
  locations: [],
};

const profile: ProfileSummary = {
  providerId: "aws",
  profileId: "sandbox",
  displayName: "Sandbox",
  summary: "Development account",
  sourcePaths: [],
  attributes: [],
  authMethods: [
    {
      method: "cli",
      label: "AWS CLI",
      summary: "Use the CLI",
      available: true,
    },
    {
      method: "local-files",
      label: "Local files",
      summary: "Use local files",
      available: true,
    },
  ],
};

const session: SessionSnapshot = {
  isLocked: false,
  availableAuthMethods: profile.authMethods,
  workspaceTabs: [],
};

function MultiAuthConnect(props: Partial<ConnectViewProps>) {
  const [selectedProfile, setSelectedProfile] = useState<ProfileSummary>();
  return (
    <ThemeProvider>
      <ConnectView
        providers={[provider]}
        profiles={[profile]}
        session={session}
        selectedProvider={provider}
        selectedProfile={selectedProfile}
        loading={false}
        localRuntimeReady={false}
        onRefreshDiscovery={vi.fn()}
        onSelectProvider={vi.fn()}
        onOpenProfile={() => setSelectedProfile(profile)}
        onChooseAuthMethod={vi.fn()}
        onOpenLocalRuntime={vi.fn()}
        {...props}
      />
    </ThemeProvider>
  );
}

describe("ConnectView", () => {
  it("hides sign-in for filtered profiles and resets the search on provider changes", async () => {
    const user = userEvent.setup();
    const profiles = Array.from({ length: 5 }, (_, index) => ({
      ...profile,
      profileId: `account-${index}`,
      displayName: `Development ${index}`,
    }));
    const { rerender } = render(<MultiAuthConnect profiles={profiles} selectedProfile={profiles[0]} />);
    const filter = screen.getByRole("searchbox", { name: "Filter profiles" });
    expect(screen.getByRole("heading", { name: "Sign in to Development 0" })).toBeVisible();
    await user.type(filter, "ACCOUNT-2");
    expect(screen.getByRole("button", { name: "Choose sign-in Development 2" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "AWS CLI" })).not.toBeInTheDocument();
    await user.type(filter, "3");
    expect(screen.getByText("No matching profiles.")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(screen.getByRole("button", { name: "AWS CLI" })).toBeVisible();
    await user.type(filter, "Development");
    const azure = { ...provider, providerId: "azure", label: "Azure" };
    rerender(
      <MultiAuthConnect
        providers={[azure]}
        profiles={profiles.map((entry) => ({ ...entry, providerId: "azure" }))}
        selectedProvider={azure}
        selectedProfile={profiles[0]}
      />,
    );
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "AWS CLI" })).not.toBeInTheDocument();
  });

  it("explains unavailable sign-in methods without a hover and keeps local access available", async () => {
    const user = userEvent.setup();
    const onChooseAuthMethod = vi.fn();
    const methods = [
      { ...profile.authMethods[0], available: false, summary: "Install the AWS CLI." },
      profile.authMethods[1],
    ];
    const selected = { ...profile, authMethods: methods };
    render(
      <MultiAuthConnect
        profiles={[selected]}
        selectedProfile={selected}
        session={{ ...session, availableAuthMethods: methods }}
        onChooseAuthMethod={onChooseAuthMethod}
      />,
    );
    expect(screen.getByText("Install the AWS CLI.")).toBeVisible();
    expect(screen.getByRole("button", { name: "AWS CLI" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Local files" }));
    expect(onChooseAuthMethod).toHaveBeenCalledWith("local-files");
  });

  it("labels multi-auth profiles and focuses the first sign-in method", async () => {
    const user = userEvent.setup();
    Element.prototype.scrollIntoView = vi.fn();
    render(<MultiAuthConnect />);

    const profileButton = screen.getByRole("button", {
      name: "Choose sign-in Sandbox",
    });
    expect(profileButton).toHaveTextContent("Choose sign-in");
    await user.click(profileButton);

    expect(
      await screen.findByRole("button", { name: "AWS CLI" }),
    ).toHaveFocus();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });
});
