// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package app

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"cloudsprocket/backend/daemon/internal/models"
)

type stubGcpIam struct {
	items []models.GcpServiceAccount
	err   error
	calls int
}

func (s *stubGcpIam) ListServiceAccounts(context.Context, models.ProfileSummary) ([]models.GcpServiceAccount, error) {
	s.calls++
	return s.items, s.err
}

func TestGcpIamDeferredInventoryAndCache(t *testing.T) {
	ctx := context.Background()
	storage := &stubGcpStorageInventory{}
	service := gcpStorageTestService(t, storage)
	inv := &stubGcpIam{items: []models.GcpServiceAccount{{Email: "worker@example.com", Disabled: true}}}
	service.gcpIam = inv
	read := func() (any, error) {
		return service.Handle(ctx, "gcp.inventory.get", []byte(`{"scope":"iam"}`), nil)
	}
	if _, err := read(); err == nil || inv.calls != 0 {
		t.Fatal("IAM loaded before opening a GCP workspace")
	}
	lockGcpWorkspace(t, service)
	value, err := service.Handle(ctx, "workspace.get", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	ws := value.(models.WorkspaceSnapshot)
	if _, known := countCatalogueResources(&ws, "gcp", "gcp-iam"); known || inv.calls != 0 || ws.GcpServiceAccounts == nil {
		t.Fatal("deferred service accounts should be an unloaded empty array with no known count")
	}
	value, err = read()
	if err != nil {
		t.Fatal(err)
	}
	ws = value.(models.WorkspaceSnapshot)
	if count, known := countCatalogueResources(&ws, "gcp", "gcp-iam"); !known || count != 1 ||
		!ws.GcpServiceAccounts[0].Disabled || inv.calls != 1 || storage.calls != 0 || len(ws.GcpInventory) != 1 {
		t.Fatal("expected one scoped service account list")
	}
	inv.items = nil
	inv.err = errors.New("private provider diagnostic")
	service.enrichGcpIamInventory(&ws, nil)
	if inv.calls != 1 || len(ws.GcpServiceAccounts) != 1 {
		t.Fatal("fresh cache was missed")
	}
	expired := service.now().Add(2 * resourceCacheTTLList)
	service.now = func() time.Time { return expired }
	service.enrichGcpIamInventory(&ws, nil)
	if inv.calls != 2 || len(ws.GcpServiceAccounts) != 1 || ws.GcpInventory["iam"].EmptyReason != models.InventoryEmptyError ||
		!strings.Contains(ws.GcpIamStatusMessage, "cached") || strings.Contains(ws.GcpIamStatusMessage, "private") {
		t.Fatalf("expected safe cached failure, got %q", ws.GcpIamStatusMessage)
	}
	if _, known := countCatalogueResources(&ws, "gcp", "gcp-iam"); known {
		t.Fatal("failed inventory counted as fresh")
	}
	original := *ws.Profile
	for _, profile := range []models.ProfileSummary{
		{ProfileID: "another-config", Attributes: original.Attributes},
		{ProfileID: original.ProfileID, Attributes: []models.DetailField{{Label: "Project", Value: "another-project"}}},
	} {
		ws.Profile = &profile
		service.enrichGcpIamInventory(&ws, nil)
		if len(ws.GcpServiceAccounts) != 0 || ws.GcpInventory["iam"].EmptyReason != models.InventoryEmptyError {
			t.Fatal("cache crossed a configuration or project boundary")
		}
	}
	ws.Profile = &original
	service.invalidateCloudResourceCaches(ctx)
	service.enrichGcpIamInventory(&ws, nil)
	if len(ws.GcpServiceAccounts) != 0 || !strings.Contains(ws.GcpIamStatusMessage, "iam.serviceAccounts.list") {
		t.Fatalf("refresh did not clear cached accounts or explain failure: %q", ws.GcpIamStatusMessage)
	}
	inv.err = nil
	service.enrichGcpIamInventory(&ws, nil)
	if count, known := countCatalogueResources(&ws, "gcp", "gcp-iam"); !known || count != 0 ||
		ws.GcpInventory["iam"].EmptyReason != models.InventoryEmptyNoneFound {
		t.Fatal("successfully listed empty project should have a known zero count")
	}
}

func TestGcpIamDisabledServiceOnlySupportsHiddenProbe(t *testing.T) {
	ctx := context.Background()
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpIam{items: []models.GcpServiceAccount{{Email: "worker@example.com"}}}
	service.gcpIam = inv
	lockGcpWorkspace(t, service)
	if _, err := service.Handle(ctx, "preferences.update", []byte(`{"disabledProviders":[],"disabledServices":{"gcp":["gcp-iam"]}}`), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Handle(ctx, "gcp.inventory.get", []byte(`{"scope":"iam"}`), nil); err == nil || inv.calls != 0 {
		t.Fatal("disabled inventory reached adapter")
	}
	value, err := service.Handle(ctx, "preferences.hiddenResources.get", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	hits := value.(models.HiddenResourcesSnapshot).Hits
	if len(hits) != 1 || hits[0].ServiceID != "gcp-iam" || hits[0].ResourceCount != 1 || service.isServiceEnabled("gcp", "gcp-iam") {
		t.Fatal("expected only a count without enabling IAM")
	}
	inv.err = errors.New("denied")
	value, err = service.Handle(ctx, "preferences.hiddenResources.get", nil, nil)
	if err != nil || len(value.(models.HiddenResourcesSnapshot).Hits) != 0 {
		t.Fatal("failed hidden probe exposed a count")
	}
}
