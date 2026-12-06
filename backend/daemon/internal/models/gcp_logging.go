// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package models

type GcpLog struct {
	Name      string `json:"name"`
	ShortName string `json:"shortName"`
}

type GcpLogEntry struct {
	Timestamp        string `json:"timestamp"`
	Severity         string `json:"severity"`
	ResourceType     string `json:"resourceType"`
	InsertID         string `json:"insertId,omitempty"`
	PayloadType      string `json:"payloadType"`
	Payload          string `json:"payload"`
	PayloadTruncated bool   `json:"payloadTruncated"`
}

type GcpLogEntriesResult struct {
	LogName  string        `json:"logName"`
	Entries  []GcpLogEntry `json:"entries"`
	FromTime string        `json:"fromTime"`
	ToTime   string        `json:"toTime"`
	Limit    int           `json:"limit"`
	HasMore  bool          `json:"hasMore"`
}
