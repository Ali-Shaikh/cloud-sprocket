// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package gcpadapter

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

func TestLoggingListsPinnedNamesAndDecodesLogIDs(t *testing.T) {
	cli := &fakeCLI{out: []byte(`["projects/platform-prod/logs/syslog","projects/platform-prod/logs/cloudaudit.googleapis.com%2factivity"]`)}
	items, err := (&Inventory{runner: cli}).ListLogs(context.Background(), gcpProfile())
	if err != nil || len(items) != 2 || items[0].ShortName != "cloudaudit.googleapis.com/activity" || !strings.Contains(items[0].Name, "%2F") {
		t.Fatalf("logs=%+v err=%v", items, err)
	}
	for _, flag := range []string{"--configuration=default", "--project=platform-prod", "--format=json"} {
		if !slices.Contains(cli.args, flag) {
			t.Fatalf("unpinned CLI: %v", cli.args)
		}
	}
	if strings.Join(cli.args[1:4], " ") != "logging logs list" {
		t.Fatalf("unexpected command %v", cli.args)
	}
	for _, payload := range []string{`{}`, `[`, `["projects/other/locations/global/logs/app"]`, `["projects/demo/logs/%0A"]`, `["--help"]`} {
		if _, err := (&Inventory{runner: &fakeCLI{out: []byte(payload)}}).ListLogs(context.Background(), gcpProfile()); err == nil {
			t.Fatalf("accepted malformed logs %s", payload)
		}
	}
}

func TestLoggingReadBoundsWindowPayloadsAndEntries(t *testing.T) {
	name := "projects/platform-prod/logs/syslog"
	rows := make([]map[string]any, 101)
	for index := range rows {
		rows[index] = map[string]any{"logName": name, "timestamp": "2026-12-06T00:00:00Z", "severity": "ERROR", "resource": map[string]string{"type": "gce_instance"}, "textPayload": strings.Repeat("界", 4000)}
	}
	rows[1] = map[string]any{"logName": name, "jsonPayload": map[string]any{"message": "private-json"}}
	rows[2] = map[string]any{"logName": name, "protoPayload": map[string]any{"@type": "audit", "methodName": "private-proto"}}
	payload, _ := json.Marshal(rows)
	cli := &fakeCLI{out: payload}
	result, err := (&Inventory{runner: cli}).ReadLogEntries(context.Background(), gcpProfile(), name, 24, "WARNING")
	if err != nil || len(result.Entries) != 100 || !result.HasMore || result.Limit != 100 {
		t.Fatalf("result count=%d hasMore=%v err=%v", len(result.Entries), result.HasMore, err)
	}
	if !result.Entries[0].PayloadTruncated || len(result.Entries[0].Payload) > 8192 || !utf8.ValidString(result.Entries[0].Payload) {
		t.Fatal("UTF-8 payload limit not enforced")
	}
	if result.Entries[1].PayloadType != "JSON" || !strings.Contains(result.Entries[1].Payload, "private-json") || result.Entries[2].PayloadType != "Proto" || result.Entries[1].Severity != "DEFAULT" {
		t.Fatal("payload variants not decoded")
	}
	from, e1 := time.Parse(time.RFC3339Nano, result.FromTime)
	to, e2 := time.Parse(time.RFC3339Nano, result.ToTime)
	if e1 != nil || e2 != nil || to.Sub(from) != 24*time.Hour {
		t.Fatal("incorrect time range")
	}
	filter := cli.args[3]
	if !strings.HasPrefix(filter, `logName="projects/platform-prod/logs/syslog" AND timestamp>=`) || !strings.Contains(filter, "severity>=WARNING") || !strings.Contains(filter, result.ToTime) {
		t.Fatalf("unsafe query %s", filter)
	}
	for _, flag := range []string{"--project=platform-prod", "--order=desc", "--limit=101", "--format=json"} {
		if !slices.Contains(cli.args, flag) {
			t.Fatalf("missing read bound %s", flag)
		}
	}
}

func TestLoggingRejectsInvalidReadsAndHidesProviderBody(t *testing.T) {
	name := "projects/platform-prod/logs/syslog"
	for _, options := range []struct {
		name     string
		hours    int
		severity string
	}{{"--help", 1, ""}, {name, 0, ""}, {name, 2, ""}, {name, 1, "ERROR OR true"}, {"projects/demo/logs/%zz", 1, ""}} {
		cli := &fakeCLI{}
		if _, err := (&Inventory{runner: cli}).ReadLogEntries(context.Background(), gcpProfile(), options.name, options.hours, options.severity); err == nil || cli.name != "" {
			t.Fatalf("invalid read reached CLI %+v", options)
		}
	}
	for _, payload := range []string{`{}`, `[{"logName":"projects/other/logs/syslog","textPayload":"private"}]`, `[{"textPayload":"private"}]`} {
		_, err := (&Inventory{runner: &fakeCLI{out: []byte(payload)}}).ReadLogEntries(context.Background(), gcpProfile(), name, 1, "")
		if err == nil || strings.Contains(err.Error(), "private") {
			t.Fatalf("invalid or leaking read %v", err)
		}
	}
	_, err := (&Inventory{runner: &fakeCLI{err: errors.New("private-body")}}).ReadLogEntries(context.Background(), gcpProfile(), name, 1, "")
	if err == nil || strings.Contains(err.Error(), "private-body") {
		t.Fatal("provider body leaked")
	}
	for _, payload := range []string{`[]`, `null`} {
		inv := &Inventory{runner: &fakeCLI{out: []byte(payload)}}
		logs, err := inv.ListLogs(context.Background(), gcpProfile())
		if err != nil || logs == nil || len(logs) != 0 {
			t.Fatal("empty log list invalid")
		}
		result, err := inv.ReadLogEntries(context.Background(), gcpProfile(), name, 168, "")
		if err != nil || result.Entries == nil || len(result.Entries) != 0 || result.HasMore {
			t.Fatal("empty read invalid")
		}
	}
}
