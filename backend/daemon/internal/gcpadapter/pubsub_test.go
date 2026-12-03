// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package gcpadapter

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"runtime"
	"slices"
	"strings"
	"testing"
)

type pubsubCLI func(context.Context, string, ...string) ([]byte, error)

func (f pubsubCLI) CommandContext(ctx context.Context, name string, args ...string) ([]byte, error) {
	return f(ctx, name, args...)
}

func TestPubsubListsPinnedProjectAndDecodesDeliveryTypes(t *testing.T) {
	inv := &Inventory{runner: pubsubCLI(func(_ context.Context, name string, args ...string) ([]byte, error) {
		if name != "gcloud" || !slices.Contains(args, "--configuration=default") || !slices.Contains(args, "--project=platform-prod") || !slices.Contains(args, "--format=json") {
			t.Fatalf("unpinned command: %s %v", name, args)
		}
		if slices.Contains(args, "topics") {
			return []byte(`[{"name":"projects/platform-prod/topics/zeta","state":"ACTIVE","schemaSettings":{"schema":"projects/platform-prod/schemas/order","encoding":"JSON"}},{"name":"projects/platform-prod/topics/alpha"}]`), nil
		}
		return []byte(`[
		 {"name":"projects/platform-prod/subscriptions/pull","topic":"projects/other-project/topics/events","ackDeadlineSeconds":20},
		 {"name":"projects/platform-prod/subscriptions/push","pushConfig":{"pushEndpoint":"https://private.example/receive?token=secret"}},
		 {"name":"projects/platform-prod/subscriptions/bigquery","bigqueryConfig":{"table":"project.dataset.table"}},
		 {"name":"projects/platform-prod/subscriptions/storage","cloudStorageConfig":{"bucket":"archive"}},
		 {"name":"projects/platform-prod/subscriptions/bigtable","bigtableConfig":{"table":"events"}},
		 {"name":"projects/platform-prod/subscriptions/empty","bigqueryConfig":{}}
		]`), nil
	})}
	topics, err := inv.ListPubsubTopics(context.Background(), gcpProfile())
	if err != nil || len(topics) != 2 || topics[0].ShortName != "alpha" || topics[1].Encoding != "JSON" {
		t.Fatalf("topics=%+v error=%v", topics, err)
	}
	subscriptions, err := inv.ListPubsubSubscriptions(context.Background(), gcpProfile())
	if err != nil || len(subscriptions) != 6 {
		t.Fatalf("subscriptions=%+v error=%v", subscriptions, err)
	}
	deliveries := map[string]string{}
	for _, sub := range subscriptions {
		deliveries[sub.ShortName] = sub.DeliveryType
		if sub.ShortName == "pull" && (sub.Topic != "projects/other-project/topics/events" || sub.AckDeadlineSeconds != 20) {
			t.Fatalf("cross-project pull=%+v", sub)
		}
	}
	for name, want := range map[string]string{"pull": "Pull", "push": "Push", "bigquery": "BigQuery", "storage": "Cloud Storage", "bigtable": "Bigtable", "empty": "Pull"} {
		if deliveries[name] != want {
			t.Errorf("%s delivery=%s, want %s", name, deliveries[name], want)
		}
	}
}

func TestPubsubListDoesNotDisguiseMalformedOutputAsEmpty(t *testing.T) {
	for _, payload := range []string{"", "not json", `{"error":"permission denied"}`, `[{"name":"--help"}]`} {
		t.Run(payload, func(t *testing.T) {
			inv := &Inventory{runner: &fakeCLI{out: []byte(payload)}}
			if _, err := inv.ListPubsubTopics(context.Background(), gcpProfile()); err == nil {
				t.Fatal("malformed topic list accepted")
			}
			if _, err := inv.ListPubsubSubscriptions(context.Background(), gcpProfile()); err == nil {
				t.Fatal("malformed subscription list accepted")
			}
		})
	}
	for _, payload := range []string{"[]", "null"} {
		inv := &Inventory{runner: &fakeCLI{out: []byte(payload)}}
		if topics, err := inv.ListPubsubTopics(context.Background(), gcpProfile()); err != nil || topics == nil || len(topics) != 0 {
			t.Fatalf("empty topics=%v error=%v", topics, err)
		}
	}
}

func TestPubsubPublishUsesPrivateFlagsFileAndRemovesIt(t *testing.T) {
	message := "  Hello 世界\n\"quoted\" & %PATH% !value! --project=other\n"
	var flagsPath string
	inv := &Inventory{runner: pubsubCLI(func(_ context.Context, _ string, args ...string) ([]byte, error) {
		if slices.Contains(args, message) || strings.Contains(strings.Join(args, " "), "Hello") {
			t.Fatal("message leaked to process arguments")
		}
		if !slices.Contains(args, "projects/platform-prod/topics/events") || !slices.Contains(args, "--project=platform-prod") || !slices.Contains(args, "--configuration=default") {
			t.Fatalf("unpinned publish: %v", args)
		}
		for _, arg := range args {
			if strings.HasPrefix(arg, "--flags-file=") {
				flagsPath = strings.TrimPrefix(arg, "--flags-file=")
			}
		}
		content, err := os.ReadFile(flagsPath)
		if err != nil {
			t.Fatal(err)
		}
		var flags map[string]string
		if err := json.Unmarshal(content, &flags); err != nil || flags["--message"] != message || len(flags) != 1 {
			t.Fatalf("flags=%v error=%v", flags, err)
		}
		if runtime.GOOS != "windows" {
			info, err := os.Stat(flagsPath)
			if err != nil || info.Mode().Perm() != 0600 {
				t.Fatalf("message file permissions: %v %v", info, err)
			}
		}
		return []byte(`{"messageIds":["123456789"]}`), nil
	})}
	result, err := inv.PublishPubsubMessage(context.Background(), gcpProfile(), "projects/platform-prod/topics/events", message)
	if err != nil || result.MessageID != "123456789" {
		t.Fatalf("result=%+v error=%v", result, err)
	}
	if _, err := os.Stat(flagsPath); !os.IsNotExist(err) {
		t.Fatalf("message file was not removed: %v", err)
	}
}

func TestPubsubPublishRedactsFailuresAndValidatesBeforeCallingCLI(t *testing.T) {
	const secret = "private-message-contents"
	var path string
	calls := 0
	inv := &Inventory{runner: pubsubCLI(func(_ context.Context, _ string, args ...string) ([]byte, error) {
		calls++
		for _, arg := range args {
			if strings.HasPrefix(arg, "--flags-file=") {
				path = strings.TrimPrefix(arg, "--flags-file=")
			}
		}
		return nil, errors.New("service error echoing " + secret)
	})}
	if _, err := inv.PublishPubsubMessage(context.Background(), gcpProfile(), "projects/platform-prod/topics/events", secret); err == nil || strings.Contains(err.Error(), secret) || !strings.Contains(err.Error(), "may have succeeded") {
		t.Fatalf("unsafe error=%v", err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("failed publish leaked message file: %v", err)
	}
	for _, tc := range []struct{ topic, message string }{{"--help", "hello"}, {"projects/platform-prod/topics/events", ""}, {"projects/platform-prod/topics/events", strings.Repeat("界", 22000)}} {
		if _, err := inv.PublishPubsubMessage(context.Background(), gcpProfile(), tc.topic, tc.message); err == nil {
			t.Fatal("invalid publish accepted")
		}
	}
	profile := gcpProfile()
	profile.Attributes = nil
	if _, err := inv.PublishPubsubMessage(context.Background(), profile, "projects/platform-prod/topics/events", "hello"); err == nil {
		t.Fatal("missing project accepted")
	}
	if calls != 1 {
		t.Fatalf("invalid inputs executed CLI %d times", calls)
	}
}
