// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package gcpadapter

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"cloudsprocket/backend/daemon/internal/models"
)

const logEntryLimit = 100
const logPayloadBytes = 8 * 1024

var logIDPattern = regexp.MustCompile(`^[A-Za-z0-9/_.-]{1,511}$`)

func canonicalProjectLog(name string) (string, string, error) {
	parts := strings.Split(name, "/")
	if len(parts) != 4 || parts[0] != "projects" || !gcpCLIProjectID.MatchString(parts[1]) || parts[2] != "logs" {
		return "", "", errors.New("a fully qualified project log is required")
	}
	id, err := url.PathUnescape(parts[3])
	if err != nil || !logIDPattern.MatchString(id) {
		return "", "", errors.New("an encoded project log ID is required")
	}
	return "projects/" + parts[1] + "/logs/" + url.PathEscape(id), id, nil
}

func (i *Inventory) ListLogs(ctx context.Context, profile models.ProfileSummary) ([]models.GcpLog, error) {
	project := projectFromProfile(profile)
	if !gcpCLIProjectID.MatchString(project) {
		return nil, errors.New("a valid GCP project is required for Cloud Logging inventory")
	}
	payload, err := i.run(ctx, profile, "logging", "logs", "list", "--project="+project, "--format=json")
	if err != nil {
		return nil, err
	}
	var names []string
	if json.Unmarshal(payload, &names) != nil {
		return nil, errors.New("could not decode gcloud log names")
	}
	items := make([]models.GcpLog, 0, len(names))
	for _, name := range names {
		canonical, id, err := canonicalProjectLog(name)
		if err != nil {
			return nil, errors.New("gcloud returned an invalid project log name")
		}
		items = append(items, models.GcpLog{Name: canonical, ShortName: id})
	}
	sort.Slice(items, func(a, b int) bool { return items[a].Name < items[b].Name })
	return items, nil
}

func validLogReadOptions(hours int, severity string) bool {
	if hours != 1 && hours != 24 && hours != 168 {
		return false
	}
	switch severity {
	case "", "DEFAULT", "DEBUG", "INFO", "NOTICE", "WARNING", "ERROR", "CRITICAL", "ALERT", "EMERGENCY":
		return true
	}
	return false
}

func clippedLogPayload(body string) (string, bool) {
	if len(body) <= logPayloadBytes {
		return body, false
	}
	end := logPayloadBytes
	for end > 0 && !utf8.ValidString(body[:end]) {
		end--
	}
	return body[:end], true
}

func (i *Inventory) ReadLogEntries(ctx context.Context, profile models.ProfileSummary, logName string, hours int, severity string) (models.GcpLogEntriesResult, error) {
	var result models.GcpLogEntriesResult
	project := projectFromProfile(profile)
	canonical, _, err := canonicalProjectLog(logName)
	if err != nil || !gcpCLIProjectID.MatchString(project) || !validLogReadOptions(hours, severity) {
		return result, errors.New("a project log, supported time window and severity are required")
	}
	end := time.Now().UTC()
	result = models.GcpLogEntriesResult{LogName: canonical, Entries: []models.GcpLogEntry{}, Limit: logEntryLimit, FromTime: end.Add(-time.Duration(hours) * time.Hour).Format(time.RFC3339Nano), ToTime: end.Format(time.RFC3339Nano)}
	nameJSON, _ := json.Marshal(canonical)
	filter := fmt.Sprintf("logName=%s AND timestamp>=\"%s\" AND timestamp<=\"%s\"", nameJSON, result.FromTime, result.ToTime)
	if severity != "" {
		filter += " AND severity>=" + severity
	}
	// The filter is built from validated values and passed as one argument.
	payload, err := i.run(ctx, profile, "logging", "read", filter, "--project="+project, "--order=desc", "--limit=101", "--format=json")
	if err != nil {
		return models.GcpLogEntriesResult{}, errors.New("could not read log entries")
	}
	var rows []struct {
		LogName   string `json:"logName"`
		Timestamp string `json:"timestamp"`
		Severity  string `json:"severity"`
		InsertID  string `json:"insertId"`
		Resource  struct {
			Type string `json:"type"`
		} `json:"resource"`
		TextPayload  *string         `json:"textPayload"`
		JSONPayload  json.RawMessage `json:"jsonPayload"`
		ProtoPayload json.RawMessage `json:"protoPayload"`
	}
	if json.Unmarshal(payload, &rows) != nil {
		return models.GcpLogEntriesResult{}, errors.New("could not decode log entries")
	}
	result.HasMore = len(rows) > logEntryLimit
	if len(rows) > logEntryLimit {
		rows = rows[:logEntryLimit]
	}
	for _, row := range rows {
		actual, _, err := canonicalProjectLog(row.LogName)
		if err != nil || actual != canonical {
			return models.GcpLogEntriesResult{}, errors.New("gcloud returned entries for an unexpected log")
		}
		body, kind := "", "None"
		if row.TextPayload != nil {
			body, kind = *row.TextPayload, "Text"
		} else {
			var raw json.RawMessage
			if len(row.JSONPayload) > 0 && string(row.JSONPayload) != "null" {
				raw, kind = row.JSONPayload, "JSON"
			} else if len(row.ProtoPayload) > 0 && string(row.ProtoPayload) != "null" {
				raw, kind = row.ProtoPayload, "Proto"
			}
			if len(raw) > 0 {
				var compact bytes.Buffer
				if json.Compact(&compact, raw) != nil {
					return models.GcpLogEntriesResult{}, errors.New("could not decode log payload")
				}
				body = compact.String()
			}
		}
		body, truncated := clippedLogPayload(body)
		severity := row.Severity
		if severity == "" {
			severity = "DEFAULT"
		}
		result.Entries = append(result.Entries, models.GcpLogEntry{Timestamp: row.Timestamp, Severity: severity, ResourceType: row.Resource.Type, InsertID: row.InsertID, PayloadType: kind, Payload: body, PayloadTruncated: truncated})
	}
	return result, nil
}
