// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package gcpadapter

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"sort"

	"cloudsprocket/backend/daemon/internal/models"
)

var (
	gcloudConfigurationName = regexp.MustCompile(`^[a-z][a-z0-9-]*$`)
	serviceAccountID        = regexp.MustCompile(`^[0-9]+$`)
	serviceAccountEmail     = regexp.MustCompile(`^[^/@\s]+@[^/@\s]+$`)
)

func (i *Inventory) ListServiceAccounts(ctx context.Context, profile models.ProfileSummary) ([]models.GcpServiceAccount, error) {
	project := projectFromProfile(profile)
	if !gcloudConfigurationName.MatchString(profile.ProfileID) || !gcpCLIProjectID.MatchString(project) {
		return nil, errors.New("a named gcloud configuration and project are required for IAM inventory")
	}
	payload, err := i.run(ctx, profile, "iam", "service-accounts", "list", "--project="+project, "--format=json")
	if err != nil {
		return nil, err
	}
	var accounts []models.GcpServiceAccount
	if json.Unmarshal(payload, &accounts) != nil {
		return nil, errors.New("could not decode gcloud service account metadata")
	}
	if accounts == nil {
		return []models.GcpServiceAccount{}, nil
	}
	// IAM resource names can end in either the email address or the stable numeric ID.
	prefix := "projects/" + project + "/serviceAccounts/"
	for _, account := range accounts {
		if account.ProjectID != project || !serviceAccountID.MatchString(account.UniqueID) ||
			!serviceAccountEmail.MatchString(account.Email) ||
			(account.Name != prefix+account.Email && account.Name != prefix+account.UniqueID) {
			return nil, errors.New("gcloud returned an invalid service account for the selected project")
		}
	}
	sort.Slice(accounts, func(a, b int) bool { return accounts[a].Email < accounts[b].Email })
	return accounts, nil
}
