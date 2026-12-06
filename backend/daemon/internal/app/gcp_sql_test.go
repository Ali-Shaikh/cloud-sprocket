// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log"
	"strings"
	"testing"

	"cloudsprocket/backend/daemon/internal/models"
	"cloudsprocket/backend/daemon/internal/rpc"
)

type stubGcpSql struct {
	instances                []models.GcpSqlInstance
	databases                []models.GcpSqlDatabase
	listErr, databaseErr     error
	listCalls, databaseCalls int
	onList, onDatabases      func()
}

func (s *stubGcpSql) ListSqlInstances(context.Context, models.ProfileSummary) ([]models.GcpSqlInstance, error) {
	s.listCalls++
	if s.onList != nil {
		s.onList()
	}
	return s.instances, s.listErr
}
func (s *stubGcpSql) ListSqlDatabases(context.Context, models.ProfileSummary, string) ([]models.GcpSqlDatabase, error) {
	s.databaseCalls++
	if s.onDatabases != nil {
		s.onDatabases()
	}
	return s.databases, s.databaseErr
}

func TestSqlDatabaseReadGuardsAndFreshInstanceMembership(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpSql{instances: []models.GcpSqlInstance{{Name: "platform-db", ProjectID: "123"}}}
	service.gcpSql = inv
	request := map[string]string{"profileId": "default", "projectId": "platform-prod", "instanceName": "platform-db"}
	read := func() (any, error) {
		data, _ := json.Marshal(request)
		return service.Handle(context.Background(), "gcp.sql.listDatabases", data, nil)
	}
	if _, err := read(); err == nil || inv.listCalls != 0 {
		t.Fatal("unlocked read reached adapter")
	}
	lockGcpWorkspace(t, service)
	result, err := read()
	if err != nil || result.(models.GcpSqlDatabasesResult).Databases == nil || inv.databaseCalls != 1 {
		t.Fatalf("read mode metadata failed %v", err)
	}
	for key, bad := range map[string]string{"profileId": "other", "projectId": "other", "instanceName": "other-db"} {
		before := inv.databaseCalls
		original := request[key]
		request[key] = bad
		if _, err := read(); err == nil || inv.databaseCalls != before {
			t.Errorf("invalid %s reached database list", key)
		}
		request[key] = original
	}
	inv.instances = nil
	if _, err := read(); err == nil || inv.databaseCalls != 1 {
		t.Fatal("deleted/cached target accepted")
	}
	if _, err := service.Handle(context.Background(), "preferences.update", []byte(`{"disabledProviders":[],"disabledServices":{"gcp":["gcp-sql"]}}`), nil); err != nil {
		t.Fatal(err)
	}
	before := inv.listCalls
	if _, err := read(); err == nil || inv.listCalls != before {
		t.Fatal("disabled service reached adapter")
	}
}

func TestSqlMetadataContextChangesAndSafeRPCFailure(t *testing.T) {
	for _, during := range []string{"verification", "databases", "failure"} {
		t.Run(during, func(t *testing.T) {
			service := gcpStorageTestService(t, &stubGcpStorageInventory{})
			inv := &stubGcpSql{instances: []models.GcpSqlInstance{{Name: "platform-db"}}}
			service.gcpSql = inv
			lockGcpWorkspace(t, service)
			unlock := func() {
				snapshot, err := service.discovery.Discover()
				if err != nil {
					t.Fatal(err)
				}
				_, err = service.Update(context.Background(), snapshot, func(session *models.SessionSnapshot) error { session.IsLocked = false; return nil })
				if err != nil {
					t.Fatal(err)
				}
			}
			if during == "verification" {
				inv.onList = unlock
			} else if during == "databases" {
				inv.onDatabases = unlock
			} else {
				inv.databaseErr = errors.New("provider-private-details")
			}
			var output, diagnostics bytes.Buffer
			server := rpc.NewWithLogger(service, log.New(&diagnostics, "", 0))
			input := `{"jsonrpc":"2.0","id":"sql","method":"gcp.sql.listDatabases","params":{"profileId":"default","projectId":"platform-prod","instanceName":"platform-db"}}` + "\n"
			if err := server.Serve(context.Background(), strings.NewReader(input), &output); err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(output.String(), `"error"`) || strings.Contains(output.String(), "provider-private-details") || strings.Contains(diagnostics.String(), "provider-private-details") {
				t.Fatalf("unsafe RPC response %s", output.String())
			}
			if during == "failure" && !strings.Contains(output.String(), "sql_databases_unavailable") {
				t.Fatal("safe error code lost")
			}
			if during == "verification" && inv.databaseCalls != 0 {
				t.Fatal("workspace changed before database CLI call")
			}
		})
	}
}

func TestSqlDeferredCacheAndHiddenMetadataProbe(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpSql{instances: []models.GcpSqlInstance{{Name: "platform-db"}}}
	service.gcpSql = inv
	lockGcpWorkspace(t, service)
	inv.listCalls = 0
	if _, err := service.Handle(context.Background(), "workspace.get", nil, nil); err != nil {
		t.Fatal(err)
	}
	if inv.listCalls != 0 || inv.databaseCalls != 0 {
		t.Fatal("workspace eagerly listed SQL metadata")
	}
	value, err := service.Handle(context.Background(), "gcp.inventory.get", []byte(`{"scope":"sql"}`), nil)
	if err != nil {
		t.Fatal(err)
	}
	workspace := value.(models.WorkspaceSnapshot)
	if len(workspace.GcpSqlInstances) != 1 || !workspace.GcpInventory["sql"].Loaded || inv.listCalls != 1 || inv.databaseCalls != 0 {
		t.Fatal("scope did not load only instances")
	}
	profile := *workspace.Profile
	profile.Attributes = []models.DetailField{{Label: "Project", Value: "another-project"}}
	workspace.Profile = &profile
	inv.instances = nil
	inv.listErr = errors.New("permission denied")
	service.enrichGcpSqlInventory(&workspace, models.SessionSnapshot{}, nil)
	if len(workspace.GcpSqlInstances) != 0 || workspace.GcpInventory["sql"].EmptyReason != models.InventoryEmptyError {
		t.Fatal("project cache reused or list error hidden")
	}
	if _, known := countCatalogueResources(&workspace, "gcp", "gcp-sql"); known {
		t.Fatal("failed list counted as known empty")
	}
	inv.listErr = nil
	service.enrichGcpSqlInventory(&workspace, models.SessionSnapshot{}, nil)
	if workspace.GcpInventory["sql"].EmptyReason != models.InventoryEmptyNoneFound {
		t.Fatal("genuine empty list not recorded")
	}
	inv.instances = []models.GcpSqlInstance{{Name: "platform-db"}}
	if _, err := service.Handle(context.Background(), "preferences.update", []byte(`{"disabledProviders":[],"disabledServices":{"gcp":["gcp-sql"]}}`), nil); err != nil {
		t.Fatal(err)
	}
	value, err = service.Handle(context.Background(), "preferences.hiddenResources.get", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	hits := value.(models.HiddenResourcesSnapshot).Hits
	if len(hits) != 1 || hits[0].ServiceID != "gcp-sql" || hits[0].ResourceCount != 1 || inv.databaseCalls != 0 || service.isServiceEnabled("gcp", "gcp-sql") {
		t.Fatal("hidden probe failed or enabled normal inventory")
	}
	inv.listErr = errors.New("permission denied")
	value, err = service.Handle(context.Background(), "preferences.hiddenResources.get", nil, nil)
	if err != nil || len(value.(models.HiddenResourcesSnapshot).Hits) != 0 {
		t.Fatal("failed hidden probe reported a count")
	}
}
