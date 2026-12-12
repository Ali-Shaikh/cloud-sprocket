// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package models

// GcpServiceAccount includes only the IAM identity metadata shown in the workspace.
type GcpServiceAccount struct {
	Name        string `json:"name"`
	ProjectID   string `json:"projectId"`
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	Description string `json:"description"`
	UniqueID    string `json:"uniqueId"`
	Disabled    bool   `json:"disabled"`
}
