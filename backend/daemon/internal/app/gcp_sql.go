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

func (s *Service) enrichGcpSqlInventory(workspace *models.WorkspaceSnapshot, _ models.SessionSnapshot, mu *sync.Mutex) {
	if workspace.Provider == nil || workspace.Provider.ProviderID != "gcp" || workspace.Profile == nil || s.gcpSql == nil || !s.isServiceEnabled("gcp", "gcp-sql") {
		return
	}
	ctx, cancel := s.withAzureTimeout(context.Background())
	defer cancel()
	items, err := gcpProjectListResult(s, ctx, *workspace.Profile, "gcp.sql.instances", s.gcpSql.ListSqlInstances)
	status := fmt.Sprintf("Loaded %d Cloud SQL instances.", len(items))
	if err != nil {
		status = "Could not list Cloud SQL instances. Check the project, Cloud SQL Admin API and metadata permissions."
		if len(items) > 0 {
			status += fmt.Sprintf(" Showing %d cached instances.", len(items))
		}
	} else if len(items) == 0 {
		status = "No Cloud SQL instances found in this project."
	}
	lockWorkspace(mu, func() {
		workspace.GcpSqlInstances = items
		workspace.GcpSqlStatusMessage = status
		markGcpInventory(workspace, "sql", len(items), gcpInventoryListEmptyReason(len(items), err))
	})
}

func sqlMetadataError(code, message string) error {
	return &publicError{jsonRPCCode: -32004, stableCode: code, safeMessage: message}
}

func (s *Service) sqlMetadataProfile(ctx context.Context, profileID, projectID string) (models.ProfileSummary, error) {
	var none models.ProfileSummary
	if s.gcpSql == nil || !s.isServiceEnabled("gcp", "gcp-sql") {
		return none, sqlMetadataError("service_disabled", "Cloud SQL is unavailable or disabled in settings.")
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
		return none, sqlMetadataError("gcp_workspace_required", "Open a locked GCP workspace before loading database metadata.")
	}
	profile, ok := findProfile(filterProfiles(snapshot.Profiles, "gcp"), session.SelectedProfileID)
	if !ok || profileID != profile.ProfileID || projectID == "" || projectID != gcpProfileProject(profile) {
		return none, sqlMetadataError("gcp_context_changed", "The GCP profile or project changed. Select the Cloud SQL instance again.")
	}
	return profile, nil
}

func (s *Service) handleGcpSqlDatabases(ctx context.Context, params json.RawMessage, _ Notifier) (any, error) {
	var request struct {
		ProfileID    string `json:"profileId"`
		ProjectID    string `json:"projectId"`
		InstanceName string `json:"instanceName"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	profile, err := s.sqlMetadataProfile(ctx, request.ProfileID, request.ProjectID)
	if err != nil {
		return nil, err
	}
	actionCtx, cancel := s.withAzureTimeout(ctx)
	defer cancel()
	instances, err := s.gcpSql.ListSqlInstances(actionCtx, profile)
	if err != nil {
		return nil, sqlMetadataError("sql_instance_unverified", "Could not verify the Cloud SQL instance. Refresh Discovery and check metadata permissions.")
	}
	found := false
	for _, instance := range instances {
		if instance.Name == request.InstanceName {
			found = true
			break
		}
	}
	if !found {
		return nil, sqlMetadataError("sql_instance_unavailable", "This instance is no longer in the project's inventory. Refresh Discovery and select it again.")
	}
	if _, err := s.sqlMetadataProfile(ctx, request.ProfileID, request.ProjectID); err != nil {
		return nil, err
	}
	databases, err := s.gcpSql.ListSqlDatabases(actionCtx, profile, request.InstanceName)
	if err != nil {
		return nil, sqlMetadataError("sql_databases_unavailable", "Could not list database metadata. Check Cloud SQL permissions, API availability and instance state, then try again.")
	}
	if _, err := s.sqlMetadataProfile(ctx, request.ProfileID, request.ProjectID); err != nil {
		return nil, err
	}
	if databases == nil {
		databases = []models.GcpSqlDatabase{}
	}
	return models.GcpSqlDatabasesResult{InstanceName: request.InstanceName, Databases: databases}, nil
}
