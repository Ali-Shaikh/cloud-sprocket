// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package gcpadapter

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"

	"cloudsprocket/backend/daemon/internal/models"
)

func TestListServiceAccountsPinsConfigurationAndProject(t *testing.T) {
	cli := &fakeCLI{out: []byte(`[
		{"name":"projects/platform-prod/serviceAccounts/worker@platform-prod.iam.gserviceaccount.com",
		 "projectId":"platform-prod","email":"worker@platform-prod.iam.gserviceaccount.com",
		 "uniqueId":"123456789012345678901","disabled":true,"displayName":"Worker","description":"Batch jobs",
		 "oauth2ClientId":"private-client","etag":"private-etag"},
		{"name":"projects/platform-prod/serviceAccounts/987654321","projectId":"platform-prod",
		 "uniqueId":"987654321","email":"123456-compute@developer.gserviceaccount.com"}
	]`)}
	profile := gcpProfile()
	profile.ProfileID = "prod-2"
	accounts, err := (&Inventory{runner: cli}).ListServiceAccounts(context.Background(), profile)
	if err != nil || len(accounts) != 2 {
		t.Fatalf("accounts = %+v, err = %v", accounts, err)
	}
	want := []string{"--configuration=prod-2", "iam", "service-accounts", "list", "--project=platform-prod", "--format=json"}
	if cli.name != "gcloud" || !slices.Equal(cli.args, want) {
		t.Fatalf("unexpected command %s %v", cli.name, cli.args)
	}
	if accounts[0].Disabled || accounts[0].UniqueID != "987654321" || accounts[0].DisplayName != "" ||
		!accounts[1].Disabled || accounts[1].UniqueID != "123456789012345678901" ||
		accounts[1].DisplayName != "Worker" || accounts[1].Description != "Batch jobs" {
		t.Fatalf("unexpected account metadata %+v", accounts)
	}
	data, err := json.Marshal(accounts)
	if err != nil || strings.Contains(string(data), "private-") {
		t.Fatalf("unexpected serialised metadata %s, err = %v", data, err)
	}
}

func TestListServiceAccountsRejectsUnpinnedTargets(t *testing.T) {
	for _, target := range []struct{ config, project string }{
		{"", "platform-prod"}, {"--help", "platform-prod"}, {"NONE", "platform-prod"},
		{"default", ""}, {"default", "--help"}, {"default", "projects/example"},
	} {
		profile := gcpProfile()
		profile.ProfileID = target.config
		profile.Attributes = []models.DetailField{{Label: "Project", Value: target.project}}
		cli := &fakeCLI{}
		if _, err := (&Inventory{runner: cli}).ListServiceAccounts(context.Background(), profile); err == nil || cli.name != "" {
			t.Fatalf("invalid target reached gcloud %+v", target)
		}
	}
}

func TestListServiceAccountsDistinguishesEmptyAndInvalidLists(t *testing.T) {
	cli := &fakeCLI{}
	inv := &Inventory{runner: cli}
	for _, payload := range []string{`[]`, `null`} {
		cli.out = []byte(payload)
		if items, err := inv.ListServiceAccounts(context.Background(), gcpProfile()); err != nil || items == nil || len(items) != 0 {
			t.Fatalf("empty list returned %+v, %v", items, err)
		}
	}
	for _, payload := range []string{
		`{}`, `[`, `[{}]`,
		`[{"name":"projects/other/serviceAccounts/1","projectId":"other","email":"a@example.com","uniqueId":"1"}]`,
		`[{"name":"projects/platform-prod/serviceAccounts/2","projectId":"platform-prod","email":"a@example.com","uniqueId":"1"}]`,
		`[{"name":"projects/platform-prod/serviceAccounts/1","projectId":"platform-prod","email":"a","uniqueId":"1"}]`,
		`[{"name":"projects/platform-prod/serviceAccounts/a@example.com","projectId":"platform-prod","email":"a@example.com","uniqueId":"abc"}]`,
	} {
		cli.out = []byte(payload)
		if _, err := inv.ListServiceAccounts(context.Background(), gcpProfile()); err == nil {
			t.Errorf("invalid service accounts accepted: %s", payload)
		}
	}
	cli.err = errors.New("denied")
	if _, err := inv.ListServiceAccounts(context.Background(), gcpProfile()); !errors.Is(err, cli.err) {
		t.Fatal("CLI error was lost")
	}
}
