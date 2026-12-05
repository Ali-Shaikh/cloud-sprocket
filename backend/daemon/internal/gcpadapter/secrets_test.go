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
)

func TestSecretsListsPinnedProjectMetadataOnly(t *testing.T) {
	cli := &fakeCLI{out: []byte(`[{"name":"projects/123/secrets/zeta","replication":{"userManaged":{"replicas":[{"location":"us-east1"},{"location":"europe-west1"}]}},"createTime":"2026-01-01T00:00:00Z","expireTime":"2027-01-01T00:00:00Z","payload":{"data":"must-not-escape"}},{"name":"projects/123/secrets/alpha","replication":{"automatic":{}}}]`)}
	inv := &Inventory{runner: cli}
	items, err := inv.ListSecrets(context.Background(), gcpProfile())
	if err != nil || len(items) != 2 || items[0].ShortName != "alpha" || items[0].Replication != "Automatic" || items[1].Replication != "User managed" || items[1].Locations[0] != "europe-west1" || items[1].ExpireTime == "" {
		t.Fatalf("metadata=%+v err=%v", items, err)
	}
	for _, flag := range []string{"--configuration=default", "--project=platform-prod", "--format=json"} {
		if !slices.Contains(cli.args, flag) {
			t.Fatalf("missing pinned flag %s: %v", flag, cli.args)
		}
	}
	if cli.name != "gcloud" || strings.Join(cli.args[1:3], " ") != "secrets list" {
		t.Fatalf("unexpected command: %s %v", cli.name, cli.args)
	}
	data, _ := json.Marshal(items)
	if strings.Contains(string(data), "must-not-escape") {
		t.Fatal("unknown payload field escaped metadata decoder")
	}
}

func TestSecretVersionsAreMetadataSortedNumerically(t *testing.T) {
	secret := "projects/123/secrets/alpha"
	cli := &fakeCLI{out: []byte(`[{"name":"projects/123/secrets/alpha/versions/2","state":"DISABLED"},{"name":"projects/123/secrets/alpha/versions/12","state":"ENABLED","createTime":"2026-12-01T00:00:00Z"},{"name":"projects/123/secrets/alpha/versions/1","state":"DESTROYED","destroyTime":"2026-12-02T00:00:00Z"}]`)}
	items, err := (&Inventory{runner: cli}).ListSecretVersions(context.Background(), gcpProfile(), secret)
	if err != nil || len(items) != 3 || items[0].Version != "12" || items[1].Version != "2" || items[2].DestroyTime == "" {
		t.Fatalf("versions=%+v err=%v", items, err)
	}
	if strings.Join(cli.args[1:5], " ") != "secrets versions list "+secret || !slices.Contains(cli.args, "--project=platform-prod") {
		t.Fatalf("unexpected version command: %v", cli.args)
	}
}

func TestSecretsRejectMalformedOutputAndInvalidTargets(t *testing.T) {
	for _, payload := range []string{`{}`, `[`, `[{"name":"projects/demo/locations/us-east1/secrets/regional"}]`, `[{"name":"--bad"}]`} {
		if _, err := (&Inventory{runner: &fakeCLI{out: []byte(payload)}}).ListSecrets(context.Background(), gcpProfile()); err == nil {
			t.Fatalf("accepted secret output %s", payload)
		}
	}
	for _, payload := range []string{`{}`, `[{"name":"projects/other/secrets/alpha/versions/1"}]`, `[{"name":"projects/123/secrets/alpha/versions/latest"}]`, `[{"name":"projects/123/secrets/alpha/versions/0"}]`} {
		if _, err := (&Inventory{runner: &fakeCLI{out: []byte(payload)}}).ListSecretVersions(context.Background(), gcpProfile(), "projects/123/secrets/alpha"); err == nil {
			t.Fatalf("accepted version output %s", payload)
		}
	}
	for _, secret := range []string{"", "--filter=evil", "projects/123/secrets/alpha/versions/1", "projects/123/locations/us-east1/secrets/alpha"} {
		cli := &fakeCLI{out: []byte(`[]`)}
		if _, err := (&Inventory{runner: cli}).ListSecretVersions(context.Background(), gcpProfile(), secret); err == nil || cli.name != "" {
			t.Fatalf("invalid target reached CLI: %s", secret)
		}
	}
	for _, payload := range []string{`[]`, `null`} {
		inv := &Inventory{runner: &fakeCLI{out: []byte(payload)}}
		items, err := inv.ListSecrets(context.Background(), gcpProfile())
		if err != nil || items == nil || len(items) != 0 {
			t.Fatalf("empty metadata %s: %v", payload, err)
		}
		versions, err := inv.ListSecretVersions(context.Background(), gcpProfile(), "projects/123/secrets/alpha")
		if err != nil || versions == nil || len(versions) != 0 {
			t.Fatalf("empty versions %s: %v", payload, err)
		}
	}
	inv := &Inventory{runner: &fakeCLI{err: errors.New("permission denied")}}
	if _, err := inv.ListSecrets(context.Background(), gcpProfile()); err == nil {
		t.Fatal("list error hidden")
	}
	if _, err := inv.ListSecretVersions(context.Background(), gcpProfile(), "projects/123/secrets/alpha"); err == nil {
		t.Fatal("version error hidden")
	}
	profile := gcpProfile()
	profile.Attributes = nil
	cli := &fakeCLI{}
	if _, err := (&Inventory{runner: cli}).ListSecrets(context.Background(), profile); err == nil || cli.name != "" {
		t.Fatal("missing project reached CLI")
	}
}
