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

func (s *Service) enrichGcpLoggingInventory(workspace *models.WorkspaceSnapshot, _ models.SessionSnapshot, mu *sync.Mutex) {
	if workspace.Provider == nil || workspace.Provider.ProviderID != "gcp" || workspace.Profile == nil || s.gcpLogging == nil || !s.isServiceEnabled("gcp", "gcp-logging") {
		return
	}
	ctx, cancel := s.withAzureTimeout(context.Background())
	defer cancel()
	items, err := gcpProjectListResult(s, ctx, *workspace.Profile, "gcp.logging.logs", s.gcpLogging.ListLogs)
	status := fmt.Sprintf("Loaded %d project logs.", len(items))
	if err != nil {
		status = "Could not list project logs. Check the project, Cloud Logging API and log-viewer permissions."
		if len(items) > 0 {
			status += fmt.Sprintf(" Showing %d cached log names.", len(items))
		}
	} else if len(items) == 0 {
		status = "No project logs with entries were found."
	}
	lockWorkspace(mu, func() {
		workspace.GcpLogs = items
		workspace.GcpLoggingStatusMessage = status
		markGcpInventory(workspace, "logs", len(items), gcpInventoryListEmptyReason(len(items), err))
	})
}

func loggingPublicError(code, message string) error {
	return &publicError{jsonRPCCode: -32004, stableCode: code, safeMessage: message}
}

func (s *Service) loggingReadProfile(ctx context.Context, profileID, projectID string) (models.ProfileSummary, error) {
	var none models.ProfileSummary
	if s.gcpLogging == nil || !s.isServiceEnabled("gcp", "gcp-logging") {
		return none, loggingPublicError("service_disabled", "Cloud Logging is unavailable or disabled in settings.")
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
		return none, loggingPublicError("gcp_workspace_required", "Open a locked GCP workspace before reading logs.")
	}
	profile, ok := findProfile(filterProfiles(snapshot.Profiles, "gcp"), session.SelectedProfileID)
	if !ok || profileID != profile.ProfileID || projectID == "" || projectID != gcpProfileProject(profile) {
		return none, loggingPublicError("gcp_context_changed", "The GCP profile or project changed. Select the log again.")
	}
	return profile, nil
}

func (s *Service) handleGcpLoggingRead(ctx context.Context, params json.RawMessage, _ Notifier) (any, error) {
	var request struct {
		ProfileID   string `json:"profileId"`
		ProjectID   string `json:"projectId"`
		LogName     string `json:"logName"`
		WindowHours int    `json:"windowHours"`
		MinSeverity string `json:"minSeverity"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	if request.WindowHours != 1 && request.WindowHours != 24 && request.WindowHours != 168 {
		return nil, loggingPublicError("logging_invalid_options", "Choose a 1-hour, 24-hour or 7-day log window.")
	}
	switch request.MinSeverity {
	case "", "DEFAULT", "DEBUG", "INFO", "NOTICE", "WARNING", "ERROR", "CRITICAL", "ALERT", "EMERGENCY":
	default:
		return nil, loggingPublicError("logging_invalid_options", "Choose a supported minimum severity.")
	}
	profile, err := s.loggingReadProfile(ctx, request.ProfileID, request.ProjectID)
	if err != nil {
		return nil, err
	}
	actionCtx, cancel := s.withAzureTimeout(ctx)
	defer cancel()
	logs, err := s.gcpLogging.ListLogs(actionCtx, profile)
	if err != nil {
		return nil, loggingPublicError("logging_target_unverified", "Could not verify this log. Refresh Discovery and check log-viewer permissions.")
	}
	found := false
	for _, log := range logs {
		if log.Name == request.LogName {
			found = true
			break
		}
	}
	if !found {
		return nil, loggingPublicError("logging_target_unavailable", "This log is no longer in the project's inventory. Refresh Discovery and select it again.")
	}
	if _, err := s.loggingReadProfile(ctx, request.ProfileID, request.ProjectID); err != nil {
		return nil, err
	}
	result, err := s.gcpLogging.ReadLogEntries(actionCtx, profile, request.LogName, request.WindowHours, request.MinSeverity)
	// Never wrap provider diagnostics here: log payloads can be sensitive.
	if err != nil {
		return nil, loggingPublicError("logging_read_unavailable", "Could not read log entries. Check log-viewer permissions and API availability, then try again.")
	}
	if _, err := s.loggingReadProfile(ctx, request.ProfileID, request.ProjectID); err != nil {
		return nil, err
	}
	return result, nil
}
