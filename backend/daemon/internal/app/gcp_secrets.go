// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package app

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"

	"cloudsprocket/backend/daemon/internal/models"
)

func (s *Service) enrichGcpSecretsInventory(workspace *models.WorkspaceSnapshot, _ models.SessionSnapshot, mu *sync.Mutex) {
	if workspace.Provider == nil || workspace.Provider.ProviderID != "gcp" || workspace.Profile == nil || s.gcpSecrets == nil || !s.isServiceEnabled("gcp", "gcp-secret-manager") {
		return
	}
	ctx, cancel := s.withAzureTimeout(context.Background())
	defer cancel()
	items, err := gcpProjectListResult(s, ctx, *workspace.Profile, "gcp.secrets", s.gcpSecrets.ListSecrets)
	status := fmt.Sprintf("Loaded %d global secrets.", len(items))
	if err != nil {
		status = "Could not list global secrets. Check the project, Secret Manager API and metadata permissions."
		if len(items) > 0 {
			status += fmt.Sprintf(" Showing %d cached secrets.", len(items))
		}
	} else if len(items) == 0 {
		status = "No global secrets found in this project."
	}
	lockWorkspace(mu, func() {
		workspace.GcpSecrets = items
		workspace.GcpSecretsStatusMessage = status
		markGcpInventory(workspace, "secrets", len(items), gcpInventoryListEmptyReason(len(items), err))
	})
}

func secretsPublicError(code, message string) error {
	return &publicError{jsonRPCCode: -32004, stableCode: code, safeMessage: message}
}

func (s *Service) secretMetadataProfile(ctx context.Context, profileID, projectID string) (models.ProfileSummary, error) {
	var none models.ProfileSummary
	if s.gcpSecrets == nil || !s.isServiceEnabled("gcp", "gcp-secret-manager") {
		return none, secretsPublicError("service_disabled", "Secret Manager is unavailable or disabled in settings.")
	}
	snapshot, err := s.discovery.Discover()
	if err != nil {
		return none, err
	}
	session, err := s.Load(ctx, snapshot)
	if err != nil {
		return none, err
	}
	if !session.IsLocked || session.CurrentProviderID != "gcp" {
		return none, secretsPublicError("gcp_workspace_required", "Open a locked GCP workspace before loading secret versions.")
	}
	profile, ok := findProfile(filterProfiles(snapshot.Profiles, "gcp"), session.SelectedProfileID)
	if !ok || profileID != profile.ProfileID || projectID == "" || projectID != gcpProfileProject(profile) {
		return none, secretsPublicError("gcp_context_changed", "The GCP profile or project changed. Select the secret again.")
	}
	return profile, nil
}

func (s *Service) handleGcpSecretVersions(ctx context.Context, params json.RawMessage, _ Notifier) (any, error) {
	var request struct {
		ProfileID  string `json:"profileId"`
		ProjectID  string `json:"projectId"`
		SecretName string `json:"secretName"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	profile, err := s.secretMetadataProfile(ctx, request.ProfileID, request.ProjectID)
	if err != nil {
		return nil, err
	}
	actionCtx, cancel := s.withAzureTimeout(ctx)
	defer cancel()
	// Verify membership afresh rather than trusting a cached or cross-project target.
	secrets, err := s.gcpSecrets.ListSecrets(actionCtx, profile)
	if err != nil {
		return nil, secretsPublicError("secret_unverified", "Could not verify this secret. Refresh Discovery and check metadata permissions.")
	}
	found := false
	for _, secret := range secrets {
		if secret.Name == request.SecretName {
			found = true
			break
		}
	}
	if !found {
		return nil, secretsPublicError("secret_unavailable", "This secret is no longer in the project's global inventory. Refresh Discovery and select it again.")
	}
	if _, err := s.secretMetadataProfile(ctx, request.ProfileID, request.ProjectID); err != nil {
		return nil, err
	}
	versions, err := s.gcpSecrets.ListSecretVersions(actionCtx, profile, request.SecretName)
	if err != nil {
		return nil, secretsPublicError("secret_versions_unavailable", "Could not list secret versions. Check metadata permissions and API availability, then try again.")
	}
	if _, err := s.secretMetadataProfile(ctx, request.ProfileID, request.ProjectID); err != nil {
		return nil, err
	}
	if versions == nil {
		versions = []models.GcpSecretVersion{}
	}
	return models.GcpSecretVersionsResult{SecretName: request.SecretName, Versions: versions}, nil
}
