// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package gcpadapter

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"sort"
	"strconv"

	"cloudsprocket/backend/daemon/internal/models"
)

// Accept bounded instance identifiers; never pass resource paths or flag-like values.
var cloudSQLInstanceID = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9-]{0,127}$`)

func cloudSQLDiskSize(raw json.RawMessage) (string, error) {
	if len(raw) == 0 || string(raw) == "null" {
		return "", nil
	}
	var value json.Number
	if json.Unmarshal(raw, &value) != nil {
		return "", errors.New("invalid Cloud SQL disk size")
	}
	number, err := strconv.ParseUint(value.String(), 10, 64)
	if err != nil {
		return "", errors.New("invalid Cloud SQL disk size")
	}
	return strconv.FormatUint(number, 10), nil
}

func (i *Inventory) ListSqlInstances(ctx context.Context, profile models.ProfileSummary) ([]models.GcpSqlInstance, error) {
	project := projectFromProfile(profile)
	if !gcpCLIProjectID.MatchString(project) {
		return nil, errors.New("a valid GCP project is required for Cloud SQL inventory")
	}
	payload, err := i.run(ctx, profile, "sql", "instances", "list", "--project="+project, "--format=json")
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Name            string `json:"name"`
		Project         string `json:"project"`
		DatabaseVersion string `json:"databaseVersion"`
		State           string `json:"state"`
		Region          string `json:"region"`
		ConnectionName  string `json:"connectionName"`
		Settings        struct {
			Tier              string          `json:"tier"`
			AvailabilityType  string          `json:"availabilityType"`
			DataDiskSizeGB    json.RawMessage `json:"dataDiskSizeGb"`
			DataDiskType      string          `json:"dataDiskType"`
			StorageAutoResize *bool           `json:"storageAutoResize"`
		} `json:"settings"`
	}
	if json.Unmarshal(payload, &rows) != nil {
		return nil, errors.New("could not decode gcloud Cloud SQL instance metadata")
	}
	items := make([]models.GcpSqlInstance, 0, len(rows))
	for _, row := range rows {
		if !cloudSQLInstanceID.MatchString(row.Name) || (row.Project != "" && !gcpCLIProjectID.MatchString(row.Project)) {
			return nil, errors.New("gcloud returned an invalid Cloud SQL instance")
		}
		projectID := row.Project
		if projectID == "" {
			projectID = project
		}
		diskSize, err := cloudSQLDiskSize(row.Settings.DataDiskSizeGB)
		if err != nil {
			return nil, err
		}
		items = append(items, models.GcpSqlInstance{Name: row.Name, ProjectID: projectID, DatabaseVersion: row.DatabaseVersion, State: row.State, Region: row.Region, ConnectionName: row.ConnectionName, Tier: row.Settings.Tier, AvailabilityType: row.Settings.AvailabilityType, DiskSizeGB: diskSize, DiskType: row.Settings.DataDiskType, StorageAutoResize: row.Settings.StorageAutoResize})
	}
	sort.Slice(items, func(a, b int) bool { return items[a].Name < items[b].Name })
	return items, nil
}

func (i *Inventory) ListSqlDatabases(ctx context.Context, profile models.ProfileSummary, instance string) ([]models.GcpSqlDatabase, error) {
	project := projectFromProfile(profile)
	if !gcpCLIProjectID.MatchString(project) || !cloudSQLInstanceID.MatchString(instance) {
		return nil, errors.New("a GCP project and Cloud SQL instance identifier are required")
	}
	payload, err := i.run(ctx, profile, "sql", "databases", "list", "--instance="+instance, "--project="+project, "--format=json")
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Name             string `json:"name"`
		Instance         string `json:"instance"`
		Charset          string `json:"charset"`
		Collation        string `json:"collation"`
		SQLServerDetails struct {
			CompatibilityLevel *int   `json:"compatibilityLevel"`
			RecoveryModel      string `json:"recoveryModel"`
		} `json:"sqlserverDatabaseDetails"`
	}
	if json.Unmarshal(payload, &rows) != nil {
		return nil, errors.New("could not decode gcloud Cloud SQL database metadata")
	}
	items := make([]models.GcpSqlDatabase, 0, len(rows))
	for _, row := range rows {
		if row.Name == "" || row.Instance != instance {
			return nil, errors.New("gcloud returned database metadata for an unexpected instance")
		}
		items = append(items, models.GcpSqlDatabase{Name: row.Name, Charset: row.Charset, Collation: row.Collation, CompatibilityLevel: row.SQLServerDetails.CompatibilityLevel, RecoveryModel: row.SQLServerDetails.RecoveryModel})
	}
	sort.Slice(items, func(a, b int) bool { return items[a].Name < items[b].Name })
	return items, nil
}
