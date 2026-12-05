// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package models

// GcpSecret contains metadata only. Secret payloads are never requested.
type GcpSecret struct {
	Name        string   `json:"name"`
	ShortName   string   `json:"shortName"`
	CreateTime  string   `json:"createTime,omitempty"`
	ExpireTime  string   `json:"expireTime,omitempty"`
	Replication string   `json:"replication"`
	Locations   []string `json:"locations"`
}

type GcpSecretVersion struct {
	Name        string `json:"name"`
	Version     string `json:"version"`
	State       string `json:"state"`
	CreateTime  string `json:"createTime,omitempty"`
	DestroyTime string `json:"destroyTime,omitempty"`
}

type GcpSecretVersionsResult struct {
	SecretName string             `json:"secretName"`
	Versions   []GcpSecretVersion `json:"versions"`
}
