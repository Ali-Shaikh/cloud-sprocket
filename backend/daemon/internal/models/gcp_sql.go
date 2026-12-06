// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package models

type GcpSqlInstance struct {
	Name              string `json:"name"`
	ProjectID         string `json:"projectId"`
	DatabaseVersion   string `json:"databaseVersion"`
	State             string `json:"state"`
	Region            string `json:"region"`
	Tier              string `json:"tier"`
	AvailabilityType  string `json:"availabilityType"`
	DiskSizeGB        string `json:"diskSizeGb,omitempty"`
	DiskType          string `json:"diskType,omitempty"`
	StorageAutoResize *bool  `json:"storageAutoResize,omitempty"`
	ConnectionName    string `json:"connectionName,omitempty"`
}

type GcpSqlDatabase struct {
	Name               string `json:"name"`
	Charset            string `json:"charset,omitempty"`
	Collation          string `json:"collation,omitempty"`
	CompatibilityLevel *int   `json:"compatibilityLevel,omitempty"`
	RecoveryModel      string `json:"recoveryModel,omitempty"`
}

type GcpSqlDatabasesResult struct {
	InstanceName string           `json:"instanceName"`
	Databases    []GcpSqlDatabase `json:"databases"`
}
