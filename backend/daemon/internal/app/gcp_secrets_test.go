// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package app

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"cloudsprocket/backend/daemon/internal/models"
)

type stubGcpSecrets struct {
	secrets                 []models.GcpSecret
	versions                []models.GcpSecretVersion
	listErr, versionsErr    error
	listCalls, versionCalls int
	onList, onVersions      func()
}

func (s *stubGcpSecrets) ListSecrets(context.Context, models.ProfileSummary) ([]models.GcpSecret, error) {
	s.listCalls++
	if s.onList != nil {
		s.onList()
	}
	return s.secrets, s.listErr
}
func (s *stubGcpSecrets) ListSecretVersions(context.Context, models.ProfileSummary, string) ([]models.GcpSecretVersion, error) {
	s.versionCalls++
	if s.onVersions != nil {
		s.onVersions()
	}
	return s.versions, s.versionsErr
}

func TestSecretVersionsReadOnlyGuardsAndFreshMembership(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpSecrets{secrets: []models.GcpSecret{{Name: "projects/123/secrets/app"}}}
	service.gcpSecrets = inv
	request := map[string]string{"profileId": "default", "projectId": "platform-prod", "secretName": "projects/123/secrets/app"}
	read := func() (any, error) {
		data, _ := json.Marshal(request)
		return service.Handle(context.Background(), "gcp.secrets.listVersions", data, nil)
	}
	if _, err := read(); err == nil || inv.listCalls != 0 {
		t.Fatal("unlocked request reached adapter")
	}
	lockGcpWorkspace(t, service)
	inv.listCalls = 0
	// Read-only metadata supports project-ID/number aliases and requires no write mode.
	result, err := read()
	if err != nil || result.(models.GcpSecretVersionsResult).Versions == nil || inv.versionCalls != 1 {
		t.Fatalf("read-only versions: %+v err=%v", result, err)
	}
	for key, bad := range map[string]string{"profileId": "another", "projectId": "another", "secretName": "projects/other/secrets/app"} {
		before := inv.versionCalls
		original := request[key]
		request[key] = bad
		if _, err := read(); err == nil || inv.versionCalls != before {
			t.Errorf("invalid %s reached versions", key)
		}
		request[key] = original
	}
	inv.secrets = nil
	if _, err := read(); err == nil || inv.versionCalls != 1 {
		t.Fatal("cached/deleted secret accepted")
	}
	if _, err := service.Handle(context.Background(), "preferences.update", []byte(`{"disabledProviders":[],"disabledServices":{"gcp":["gcp-secret-manager"]}}`), nil); err != nil {
		t.Fatal(err)
	}
	before := inv.listCalls
	if _, err := read(); err == nil || inv.listCalls != before {
		t.Fatal("disabled service listed secrets")
	}
}

func TestSecretVersionsRejectWorkspaceChangesAndSafeErrors(t *testing.T) {
	for _, during := range []string{"verification", "versions", "error"} {
		t.Run(during, func(t *testing.T) {
			service := gcpStorageTestService(t, &stubGcpStorageInventory{})
			inv := &stubGcpSecrets{secrets: []models.GcpSecret{{Name: "projects/123/secrets/app"}}}
			service.gcpSecrets = inv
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
			} else if during == "versions" {
				inv.onVersions = unlock
			} else {
				inv.versionsErr = errors.New("provider-private-diagnostic")
			}
			_, err := service.Handle(context.Background(), "gcp.secrets.listVersions", []byte(`{"profileId":"default","projectId":"platform-prod","secretName":"projects/123/secrets/app"}`), nil)
			if err == nil || strings.Contains(err.Error(), "provider-private-diagnostic") {
				t.Fatalf("unsafe response: %v", err)
			}
			if during == "verification" && inv.versionCalls != 0 {
				t.Fatal("workspace changed before version CLI call")
			}
		})
	}
}

func TestSecretsDeferredScopeAndProjectCacheIsolation(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpSecrets{secrets: []models.GcpSecret{{Name: "projects/platform-prod/secrets/app"}}}
	service.gcpSecrets = inv
	lockGcpWorkspace(t, service)
	inv.listCalls = 0
	if _, err := service.Handle(context.Background(), "workspace.get", nil, nil); err != nil {
		t.Fatal(err)
	}
	if inv.listCalls != 0 || inv.versionCalls != 0 {
		t.Fatal("workspace eagerly loaded secret metadata")
	}
	result, err := service.Handle(context.Background(), "gcp.inventory.get", []byte(`{"scope":"secrets"}`), nil)
	if err != nil {
		t.Fatal(err)
	}
	workspace := result.(models.WorkspaceSnapshot)
	if len(workspace.GcpSecrets) != 1 || !workspace.GcpInventory["secrets"].Loaded || inv.listCalls != 1 || inv.versionCalls != 0 {
		t.Fatalf("incorrect scope %+v", workspace.GcpInventory)
	}
	profile := *workspace.Profile
	profile.Attributes = []models.DetailField{{Label: "Project", Value: "other-project"}}
	workspace.Profile = &profile
	inv.secrets = nil
	inv.listErr = errors.New("permission denied")
	service.enrichGcpSecretsInventory(&workspace, models.SessionSnapshot{}, nil)
	if len(workspace.GcpSecrets) != 0 || workspace.GcpInventory["secrets"].EmptyReason != models.InventoryEmptyError {
		t.Fatal("project cache reused or list failure hidden")
	}
	if _, known := countCatalogueResources(&workspace, "gcp", "gcp-secret-manager"); known {
		t.Fatal("failed list counted as known-empty")
	}
	inv.listErr = nil
	service.enrichGcpSecretsInventory(&workspace, models.SessionSnapshot{}, nil)
	if workspace.GcpInventory["secrets"].EmptyReason != models.InventoryEmptyNoneFound {
		t.Fatal("genuine empty list not marked")
	}
}

func TestHiddenSecretProbeInspectsDisabledMetadataWithoutEnablingService(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpSecrets{secrets: []models.GcpSecret{{Name: "projects/platform-prod/secrets/app"}}}
	service.gcpSecrets = inv
	lockGcpWorkspace(t, service)
	ctx := context.Background()
	if _, err := service.Handle(ctx, "preferences.update", []byte(`{"disabledProviders":[],"disabledServices":{"gcp":["gcp-secret-manager"]}}`), nil); err != nil {
		t.Fatal(err)
	}
	inv.listCalls = 0
	result, err := service.Handle(ctx, "preferences.hiddenResources.get", nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	hits := result.(models.HiddenResourcesSnapshot).Hits
	if len(hits) != 1 || hits[0].ServiceID != "gcp-secret-manager" || hits[0].ResourceCount != 1 || inv.listCalls != 1 || inv.versionCalls != 0 {
		t.Fatalf("hidden probe: hits=%+v lists=%d versions=%d", hits, inv.listCalls, inv.versionCalls)
	}
	if service.isServiceEnabled("gcp", "gcp-secret-manager") {
		t.Fatal("probe enabled normal inventory")
	}
	if _, err := service.Handle(ctx, "gcp.inventory.get", []byte(`{"scope":"secrets"}`), nil); err == nil {
		t.Fatal("disabled inventory accepted after probe")
	}
	inv.listErr = errors.New("permission denied")
	result, err = service.Handle(ctx, "preferences.hiddenResources.get", nil, nil)
	if err != nil || len(result.(models.HiddenResourcesSnapshot).Hits) != 0 {
		t.Fatal("failed metadata probe reported a resource count")
	}
}
