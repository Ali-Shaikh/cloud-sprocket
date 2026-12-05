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
	"strings"

	"cloudsprocket/backend/daemon/internal/models"
)

var secretID = regexp.MustCompile(`^[A-Za-z0-9_-]{1,255}$`)

func validGlobalSecret(name string) bool {
	parts := strings.Split(name, "/")
	return len(parts) == 4 && parts[0] == "projects" && gcpCLIProjectID.MatchString(parts[1]) && parts[2] == "secrets" && secretID.MatchString(parts[3])
}

func (i *Inventory) ListSecrets(ctx context.Context, profile models.ProfileSummary) ([]models.GcpSecret, error) {
	project := projectFromProfile(profile)
	if !gcpCLIProjectID.MatchString(project) {
		return nil, errors.New("a valid GCP project is required for Secret Manager inventory")
	}
	payload, err := i.run(ctx, profile, "secrets", "list", "--project="+project, "--format=json")
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Name        string `json:"name"`
		CreateTime  string `json:"createTime"`
		ExpireTime  string `json:"expireTime"`
		Replication struct {
			Automatic   *struct{} `json:"automatic"`
			UserManaged *struct {
				Replicas []struct {
					Location string `json:"location"`
				} `json:"replicas"`
			} `json:"userManaged"`
		} `json:"replication"`
	}
	if json.Unmarshal(payload, &rows) != nil {
		return nil, errors.New("could not decode gcloud Secret Manager metadata")
	}
	items := make([]models.GcpSecret, 0, len(rows))
	for _, row := range rows {
		if !validGlobalSecret(row.Name) {
			return nil, errors.New("gcloud returned an invalid global secret name")
		}
		item := models.GcpSecret{Name: row.Name, ShortName: resourceBasename(row.Name), CreateTime: row.CreateTime, ExpireTime: row.ExpireTime, Replication: "Unknown", Locations: []string{}}
		if row.Replication.Automatic != nil {
			item.Replication = "Automatic"
		} else if row.Replication.UserManaged != nil {
			item.Replication = "User managed"
			for _, replica := range row.Replication.UserManaged.Replicas {
				item.Locations = append(item.Locations, replica.Location)
			}
			sort.Strings(item.Locations)
		}
		items = append(items, item)
	}
	sort.Slice(items, func(a, b int) bool { return items[a].Name < items[b].Name })
	return items, nil
}

func (i *Inventory) ListSecretVersions(ctx context.Context, profile models.ProfileSummary, secret string) ([]models.GcpSecretVersion, error) {
	project := projectFromProfile(profile)
	if !gcpCLIProjectID.MatchString(project) || !validGlobalSecret(secret) {
		return nil, errors.New("a GCP project and fully qualified global secret are required")
	}
	payload, err := i.run(ctx, profile, "secrets", "versions", "list", secret, "--project="+project, "--format=json")
	if err != nil {
		return nil, err
	}
	var rows []struct {
		Name        string `json:"name"`
		State       string `json:"state"`
		CreateTime  string `json:"createTime"`
		DestroyTime string `json:"destroyTime"`
	}
	if json.Unmarshal(payload, &rows) != nil {
		return nil, errors.New("could not decode gcloud secret version metadata")
	}
	items := make([]models.GcpSecretVersion, 0, len(rows))
	numbers := make(map[string]uint64, len(rows))
	for _, row := range rows {
		prefix := secret + "/versions/"
		version := strings.TrimPrefix(row.Name, prefix)
		number, err := strconv.ParseUint(version, 10, 64)
		if !strings.HasPrefix(row.Name, prefix) || err != nil || number == 0 || version != strconv.FormatUint(number, 10) {
			return nil, errors.New("gcloud returned an invalid secret version name")
		}
		items = append(items, models.GcpSecretVersion{Name: row.Name, Version: version, State: row.State, CreateTime: row.CreateTime, DestroyTime: row.DestroyTime})
		numbers[row.Name] = number
	}
	sort.Slice(items, func(a, b int) bool { return numbers[items[a].Name] > numbers[items[b].Name] })
	return items, nil
}
