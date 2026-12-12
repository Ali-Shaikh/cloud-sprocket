// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package app

import (
	"context"
	"fmt"
	"sync"

	"cloudsprocket/backend/daemon/internal/models"
)

func (s *Service) enrichGcpIamInventory(workspace *models.WorkspaceSnapshot, mu *sync.Mutex) {
	if workspace.Provider == nil || workspace.Provider.ProviderID != "gcp" ||
		workspace.Profile == nil || s.gcpIam == nil || !s.isServiceEnabled("gcp", "gcp-iam") {
		return
	}
	ctx, cancel := s.withAzureTimeout(context.Background())
	defer cancel()
	items, err := gcpProjectListResult(s, ctx, *workspace.Profile, "gcp.iam.serviceAccounts", s.gcpIam.ListServiceAccounts)
	var status string
	switch {
	case err != nil:
		status = "Could not list service accounts. Check the gcloud configuration, project and iam.serviceAccounts.list permission."
		if len(items) > 0 {
			status += " Showing cached service accounts."
		}
	case len(items) == 0:
		status = "No service accounts found in this project."
	case len(items) == 1:
		status = "Loaded 1 service account."
	default:
		status = fmt.Sprintf("Loaded %d service accounts.", len(items))
	}
	lockWorkspace(mu, func() {
		workspace.GcpServiceAccounts = items
		workspace.GcpIamStatusMessage = status
		markGcpInventory(workspace, "iam", len(items), gcpInventoryListEmptyReason(len(items), err))
	})
}
