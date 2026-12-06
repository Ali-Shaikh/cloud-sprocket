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

type stubGcpLogging struct {
	logs                 []models.GcpLog
	listErr, readErr     error
	listCalls, readCalls int
	onList, onRead       func()
}

func (s *stubGcpLogging) ListLogs(context.Context, models.ProfileSummary) ([]models.GcpLog, error) {
	s.listCalls++
	if s.onList != nil {
		s.onList()
	}
	return s.logs, s.listErr
}
func (s *stubGcpLogging) ReadLogEntries(_ context.Context, _ models.ProfileSummary, name string, _ int, _ string) (models.GcpLogEntriesResult, error) {
	s.readCalls++
	if s.onRead != nil {
		s.onRead()
	}
	return models.GcpLogEntriesResult{LogName: name, Limit: 100, Entries: []models.GcpLogEntry{{Timestamp: "2026-12-06T00:00:00Z", Payload: "private-log-body", PayloadType: "Text"}}}, s.readErr
}

func TestLoggingReadGuardsContextOptionsAndFreshTarget(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpLogging{logs: []models.GcpLog{{Name: "projects/123/logs/app"}}}
	service.gcpLogging = inv
	request := map[string]any{"profileId": "default", "projectId": "platform-prod", "logName": "projects/123/logs/app", "windowHours": 1, "minSeverity": ""}
	read := func() (any, error) {
		payload, _ := json.Marshal(request)
		return service.Handle(context.Background(), "gcp.logging.read", payload, nil)
	}
	if _, err := read(); err == nil || inv.readCalls != 0 {
		t.Fatal("unlocked read accepted")
	}
	lockGcpWorkspace(t, service)
	result, err := read()
	if err != nil || result.(models.GcpLogEntriesResult).Entries[0].Payload != "private-log-body" {
		t.Fatalf("read mode failed %v", err)
	}
	for key, bad := range map[string]any{"profileId": "other", "projectId": "other", "logName": "projects/other/logs/app", "windowHours": 2, "minSeverity": "ERROR OR true"} {
		original := request[key]
		request[key] = bad
		before := inv.readCalls
		if _, err := read(); err == nil || inv.readCalls != before {
			t.Errorf("invalid %s reached reader", key)
		}
		request[key] = original
	}
	inv.logs = nil
	if _, err := read(); err == nil || inv.readCalls != 1 {
		t.Fatal("deleted target accepted")
	}
	if _, err := service.Handle(context.Background(), "preferences.update", []byte(`{"disabledProviders":[],"disabledServices":{"gcp":["gcp-logging"]}}`), nil); err != nil {
		t.Fatal(err)
	}
	before := inv.listCalls
	if _, err := read(); err == nil || inv.listCalls != before {
		t.Fatal("disabled service reached adapter")
	}
}

func TestLoggingContextChangesAndRPCDiagnostics(t *testing.T) {
	for _, during := range []string{"verification", "read", "failure", "success"} {
		t.Run(during, func(t *testing.T) {
			service := gcpStorageTestService(t, &stubGcpStorageInventory{})
			inv := &stubGcpLogging{logs: []models.GcpLog{{Name: "projects/123/logs/app"}}}
			service.gcpLogging = inv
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
			} else if during == "read" {
				inv.onRead = unlock
			} else if during == "failure" {
				inv.readErr = errors.New("private-provider-body")
			}
			var output, diagnostics bytes.Buffer
			server := rpc.NewWithLogger(service, log.New(&diagnostics, "", 0))
			input := `{"jsonrpc":"2.0","id":"logs","method":"gcp.logging.read","params":{"profileId":"default","projectId":"platform-prod","logName":"projects/123/logs/app","windowHours":1}}` + "\n"
			if err := server.Serve(context.Background(), strings.NewReader(input), &output); err != nil {
				t.Fatal(err)
			}
			if strings.Contains(diagnostics.String(), "private-") {
				t.Fatal("payload entered daemon diagnostics")
			}
			if during == "success" {
				if !strings.Contains(output.String(), "private-log-body") {
					t.Fatal("read payload missing")
				}
			} else if strings.Contains(output.String(), "private-") || !strings.Contains(output.String(), `"error"`) {
				t.Fatal("context/error guard leaked or accepted payload")
			}
			if during == "verification" && inv.readCalls != 0 {
				t.Fatal("context change reached reader")
			}
			logs, err := service.store.ListLogs(context.Background(), 30)
			if err != nil {
				t.Fatal(err)
			}
			encoded, _ := json.Marshal(logs)
			if strings.Contains(string(encoded), "private-") {
				t.Fatal("read payload entered activity log")
			}
		})
	}
}

func TestLoggingInventoryCacheAndDisabledProbeNeverReadBodies(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpLogging{logs: []models.GcpLog{{Name: "projects/platform-prod/logs/app", ShortName: "app"}}}
	service.gcpLogging = inv
	lockGcpWorkspace(t, service)
	inv.listCalls = 0
	if _, err := service.Handle(context.Background(), "workspace.get", nil, nil); err != nil {
		t.Fatal(err)
	}
	if inv.listCalls != 0 || inv.readCalls != 0 {
		t.Fatal("deferred workspace eagerly read logging")
	}
	value, err := service.Handle(context.Background(), "gcp.inventory.get", []byte(`{"scope":"logs"}`), nil)
	if err != nil {
		t.Fatal(err)
	}
	workspace := value.(models.WorkspaceSnapshot)
	if len(workspace.GcpLogs) != 1 || !workspace.GcpInventory["logs"].Loaded || inv.listCalls != 1 || inv.readCalls != 0 {
		t.Fatal("incorrect scoped inventory")
	}
	profile := *workspace.Profile
	profile.Attributes = []models.DetailField{{Label: "Project", Value: "other"}}
	workspace.Profile = &profile
	inv.listErr = errors.New("denied")
	inv.logs = nil
	service.enrichGcpLoggingInventory(&workspace, models.SessionSnapshot{}, nil)
	if len(workspace.GcpLogs) != 0 || workspace.GcpInventory["logs"].EmptyReason != models.InventoryEmptyError {
		t.Fatal("cached project crossed or failed list hidden")
	}
	if _, known := countCatalogueResources(&workspace, "gcp", "gcp-logging"); known {
		t.Fatal("failed list counted as known-empty")
	}
	inv.listErr = nil
	service.enrichGcpLoggingInventory(&workspace, models.SessionSnapshot{}, nil)
	if workspace.GcpInventory["logs"].EmptyReason != models.InventoryEmptyNoneFound {
		t.Fatal("empty list not marked")
	}
	inv.logs = []models.GcpLog{{Name: "projects/platform-prod/logs/app"}}
	if _, err := service.Handle(context.Background(), "preferences.update", []byte(`{"disabledProviders":[],"disabledServices":{"gcp":["gcp-logging"]}}`), nil); err != nil {
		t.Fatal(err)
	}
	probe, err := service.Handle(context.Background(), "preferences.hiddenResources.get", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	hits := probe.(models.HiddenResourcesSnapshot).Hits
	if len(hits) != 1 || hits[0].ServiceID != "gcp-logging" || hits[0].ResourceCount != 1 || inv.readCalls != 0 || service.isServiceEnabled("gcp", "gcp-logging") {
		t.Fatal("disabled probe failed or loaded bodies")
	}
}
