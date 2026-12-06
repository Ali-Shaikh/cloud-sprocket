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

func TestSqlInstanceMetadataPinsProjectAndExcludesUnknownSensitiveFields(t *testing.T) {
	cli := &fakeCLI{out: []byte(`[{"name":"zeta","project":"123","databaseVersion":"MYSQL_8_4","state":"RUNNABLE","region":"us-central1","connectionName":"demo:us-central1:zeta","rootPassword":"private-root","serverCaCert":{"cert":"private-cert"},"settings":{"tier":"db-custom-2-7680","availabilityType":"REGIONAL","dataDiskSizeGb":"9007199254740993","dataDiskType":"PD_SSD","storageAutoResize":false}},{"name":"alpha","databaseVersion":"POSTGRES_17","settings":{"dataDiskSizeGb":20}}]`)}
	items, err := (&Inventory{runner: cli}).ListSqlInstances(context.Background(), gcpProfile())
	if err != nil || len(items) != 2 || items[0].Name != "alpha" || items[0].ProjectID != "platform-prod" || items[0].DiskSizeGB != "20" || items[1].DiskSizeGB != "9007199254740993" || items[1].StorageAutoResize == nil || *items[1].StorageAutoResize {
		t.Fatalf("instances=%+v err=%v", items, err)
	}
	for _, flag := range []string{"--configuration=default", "--project=platform-prod", "--format=json"} {
		if !slices.Contains(cli.args, flag) {
			t.Fatalf("unpinned command %v", cli.args)
		}
	}
	if strings.Join(cli.args[1:4], " ") != "sql instances list" {
		t.Fatal("unexpected command")
	}
	data, _ := json.Marshal(items)
	if strings.Contains(string(data), "private-") {
		t.Fatal("credential/certificate field escaped metadata decoder")
	}
}

func TestSqlDatabaseMetadataSupportsUnicodeAndSqlServerDetails(t *testing.T) {
	cli := &fakeCLI{out: []byte(`[{"name":"应用 数据","instance":"platform-db","charset":"utf8mb4","collation":"utf8mb4_unicode_ci"},{"name":"accounts","instance":"platform-db","sqlserverDatabaseDetails":{"compatibilityLevel":160,"recoveryModel":"FULL"}}]`)}
	items, err := (&Inventory{runner: cli}).ListSqlDatabases(context.Background(), gcpProfile(), "platform-db")
	if err != nil || len(items) != 2 || items[0].Name != "accounts" || items[0].CompatibilityLevel == nil || *items[0].CompatibilityLevel != 160 || items[0].RecoveryModel != "FULL" || items[1].Name != "应用 数据" {
		t.Fatalf("databases=%+v err=%v", items, err)
	}
	for _, flag := range []string{"--configuration=default", "--instance=platform-db", "--project=platform-prod", "--format=json"} {
		if !slices.Contains(cli.args, flag) {
			t.Fatal("database command is not pinned")
		}
	}
}

func TestSqlMetadataRejectsMalformedListsAndUnsafeTargets(t *testing.T) {
	for _, payload := range []string{`{}`, `[`, `[{"name":"--help"}]`, `[{"name":"projects/demo/instances/app"}]`, `[{"name":"valid","settings":{"dataDiskSizeGb":"-1"}}]`, `[{"name":"valid","settings":{"dataDiskSizeGb":"1e5"}}]`} {
		if _, err := (&Inventory{runner: &fakeCLI{out: []byte(payload)}}).ListSqlInstances(context.Background(), gcpProfile()); err == nil {
			t.Fatalf("invalid instance output accepted %s", payload)
		}
	}
	for _, payload := range []string{`{}`, `[{"name":"app","instance":"other"}]`, `[{"instance":"platform-db"}]`, `[{"name":"app"}]`} {
		if _, err := (&Inventory{runner: &fakeCLI{out: []byte(payload)}}).ListSqlDatabases(context.Background(), gcpProfile(), "platform-db"); err == nil {
			t.Fatalf("invalid database output accepted %s", payload)
		}
	}
	for _, target := range []string{"", "--help", "projects/demo/instances/app", "a;echo bad"} {
		cli := &fakeCLI{}
		if _, err := (&Inventory{runner: cli}).ListSqlDatabases(context.Background(), gcpProfile(), target); err == nil || cli.name != "" {
			t.Fatal("unsafe instance reached CLI")
		}
	}
	for _, payload := range []string{`[]`, `null`} {
		inv := &Inventory{runner: &fakeCLI{out: []byte(payload)}}
		items, err := inv.ListSqlInstances(context.Background(), gcpProfile())
		if err != nil || items == nil || len(items) != 0 {
			t.Fatal("empty instances invalid")
		}
		databases, err := inv.ListSqlDatabases(context.Background(), gcpProfile(), "platform-db")
		if err != nil || databases == nil || len(databases) != 0 {
			t.Fatal("empty databases invalid")
		}
	}
	inv := &Inventory{runner: &fakeCLI{err: errors.New("denied")}}
	if _, err := inv.ListSqlInstances(context.Background(), gcpProfile()); err == nil {
		t.Fatal("list error hidden")
	}
	if _, err := inv.ListSqlDatabases(context.Background(), gcpProfile(), "platform-db"); err == nil {
		t.Fatal("database error hidden")
	}
	profile := gcpProfile()
	profile.Attributes = nil
	cli := &fakeCLI{}
	if _, err := (&Inventory{runner: cli}).ListSqlInstances(context.Background(), profile); err == nil || cli.name != "" {
		t.Fatal("missing project reached CLI")
	}
}
