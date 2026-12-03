// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package app

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"strings"
	"testing"

	"cloudsprocket/backend/daemon/internal/models"
	"cloudsprocket/backend/daemon/internal/rpc"
)

type stubGcpPubsub struct {
	publishErr                                  error
	onPublish                                   func()
	onList                                      func()
	topics                                      []models.GcpPubsubTopic
	subscriptions                               []models.GcpPubsubSubscription
	topicsErr, subscriptionsErr                 error
	topicCalls, subscriptionCalls, publishCalls int
	lastMessage                                 string
}

func (s *stubGcpPubsub) ListPubsubTopics(context.Context, models.ProfileSummary) ([]models.GcpPubsubTopic, error) {
	s.topicCalls++
	if s.onList != nil {
		s.onList()
	}
	return s.topics, s.topicsErr
}

func TestGcpPubsubPublishRechecksWriteModeAfterTopicVerification(t *testing.T) {
	ctx := context.Background()
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpPubsub{topics: []models.GcpPubsubTopic{{Name: "projects/platform-prod/topics/events"}}}
	service.gcpPubsub = inv
	lockGcpWorkspace(t, service)
	if _, err := service.Handle(ctx, "session.setWriteMode", []byte(`{"enabled":true}`), nil); err != nil {
		t.Fatal(err)
	}
	inv.onList = func() {
		snapshot, err := service.discovery.Discover()
		if err != nil {
			t.Fatal(err)
		}
		if _, err := service.Update(ctx, snapshot, func(current *models.SessionSnapshot) error { current.GcpWriteModeEnabled = false; return nil }); err != nil {
			t.Fatal(err)
		}
	}
	_, err := service.Handle(ctx, "gcp.pubsub.publish", []byte(`{"profileId":"default","projectId":"platform-prod","topic":"projects/platform-prod/topics/events","message":"hello"}`), nil)
	if err == nil || !strings.Contains(err.Error(), "write mode") || inv.publishCalls != 0 {
		t.Fatalf("revoked write-mode publish: calls=%d error=%v", inv.publishCalls, err)
	}
}
func (s *stubGcpPubsub) ListPubsubSubscriptions(context.Context, models.ProfileSummary) ([]models.GcpPubsubSubscription, error) {
	s.subscriptionCalls++
	return s.subscriptions, s.subscriptionsErr
}
func (s *stubGcpPubsub) PublishPubsubMessage(_ context.Context, _ models.ProfileSummary, topic, message string) (models.GcpPubsubPublishResult, error) {
	s.publishCalls++
	if s.onPublish != nil {
		s.onPublish()
	}
	s.lastMessage = message
	return models.GcpPubsubPublishResult{Topic: topic, MessageID: "123"}, s.publishErr
}

func TestGcpPubsubUncertainOutcomeSurvivesRPCWithoutBodyInDiagnostics(t *testing.T) {
	for _, publishErr := range []error{errors.New("private-body"), fmt.Errorf("private-body: %w", context.DeadlineExceeded)} {
		service := gcpStorageTestService(t, &stubGcpStorageInventory{})
		inv := &stubGcpPubsub{topics: []models.GcpPubsubTopic{{Name: "projects/platform-prod/topics/events"}}, publishErr: publishErr}
		service.gcpPubsub = inv
		lockGcpWorkspace(t, service)
		if _, err := service.Handle(context.Background(), "session.setWriteMode", []byte(`{"enabled":true}`), nil); err != nil {
			t.Fatal(err)
		}
		var output, diagnostics bytes.Buffer
		server := rpc.NewWithLogger(service, log.New(&diagnostics, "", 0))
		input := `{"jsonrpc":"2.0","id":"publish","method":"gcp.pubsub.publish","params":{"profileId":"default","projectId":"platform-prod","topic":"projects/platform-prod/topics/events","message":"private-body"}}` + "\n"
		if err := server.Serve(context.Background(), strings.NewReader(input), &output); err != nil {
			t.Fatal(err)
		}
		var response struct {
			Error struct {
				Message string `json:"message"`
				Data    struct {
					Code string `json:"code"`
				} `json:"data"`
			} `json:"error"`
		}
		if err := json.Unmarshal(output.Bytes(), &response); err != nil {
			t.Fatal(err)
		}
		if response.Error.Data.Code != "pubsub_publish_uncertain" || !strings.Contains(response.Error.Message, "may have succeeded") {
			t.Fatalf("unsafe retry guidance: %s", output.String())
		}
		if strings.Contains(output.String(), "private-body") || strings.Contains(diagnostics.String(), "private-body") {
			t.Fatal("message body leaked across RPC diagnostics")
		}
	}
}

func TestGcpPubsubDiscoveryRefreshClearsFreshCaches(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpPubsub{topics: []models.GcpPubsubTopic{{Name: "projects/platform-prod/topics/events"}}}
	service.gcpPubsub = inv
	lockGcpWorkspace(t, service)
	read := func() models.WorkspaceSnapshot {
		value, err := service.Handle(context.Background(), "gcp.inventory.get", []byte(`{"scope":"pubsub"}`), nil)
		if err != nil {
			t.Fatal(err)
		}
		return value.(models.WorkspaceSnapshot)
	}
	read()
	inv.topics = []models.GcpPubsubTopic{{Name: "projects/platform-prod/topics/orders"}}
	if read().GcpPubsubTopics[0].Name != "projects/platform-prod/topics/events" {
		t.Fatal("test did not populate the fresh cache")
	}
	service.runRefresh(models.JobStatus{JobID: "refresh-pubsub", Label: "Refresh Discovery"}, nil)
	if read().GcpPubsubTopics[0].Name != "projects/platform-prod/topics/orders" {
		t.Fatal("Refresh Discovery retained old Pub/Sub rows")
	}
}

func TestGcpPubsubInventoryIsDeferredAndScoped(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpPubsub{topics: []models.GcpPubsubTopic{{Name: "projects/platform-prod/topics/events", ShortName: "events"}}}
	service.gcpPubsub = inv
	lockGcpWorkspace(t, service)
	inv.topicCalls, inv.subscriptionCalls = 0, 0
	if _, err := service.Handle(context.Background(), "workspace.get", nil, nil); err != nil {
		t.Fatal(err)
	}
	if inv.topicCalls != 0 || inv.subscriptionCalls != 0 {
		t.Fatal("workspace.get eagerly listed Pub/Sub")
	}
	value, err := service.Handle(context.Background(), "gcp.inventory.get", []byte(`{"scope":"pubsub"}`), nil)
	if err != nil {
		t.Fatal(err)
	}
	workspace := value.(models.WorkspaceSnapshot)
	if len(workspace.GcpPubsubTopics) != 1 || !workspace.GcpInventory["pubsub"].Loaded || inv.topicCalls != 1 || inv.subscriptionCalls != 1 {
		t.Fatalf("workspace=%+v calls=%d/%d", workspace.GcpInventory, inv.topicCalls, inv.subscriptionCalls)
	}
}

func TestGcpPubsubPartialFailureAndProjectCacheIsolation(t *testing.T) {
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpPubsub{topics: []models.GcpPubsubTopic{{Name: "projects/first/topics/events"}}, subscriptionsErr: errors.New("permission denied")}
	service.gcpPubsub = inv
	profile := models.ProfileSummary{ProfileID: "default", Attributes: []models.DetailField{{Label: "Project", Value: "first"}}}
	workspace := models.WorkspaceSnapshot{Provider: &models.ProviderSummary{ProviderID: "gcp"}, Profile: &profile}
	service.enrichGcpPubsubInventory(&workspace, models.SessionSnapshot{}, nil)
	if len(workspace.GcpPubsubTopics) != 1 || workspace.GcpInventory["pubsub"].EmptyReason != models.InventoryEmptyError || !strings.HasPrefix(workspace.GcpPubsubSubscriptionsStatusMessage, "Could not") {
		t.Fatalf("partial failure hidden: %+v", workspace)
	}
	if _, known := countCatalogueResources(&workspace, "gcp", "gcp-pubsub"); known {
		t.Fatal("failed lists counted as a known empty service")
	}
	profile.Attributes[0].Value = "second"
	inv.topics = []models.GcpPubsubTopic{{Name: "projects/second/topics/orders"}}
	service.enrichGcpPubsubInventory(&workspace, models.SessionSnapshot{}, nil)
	if inv.topicCalls != 2 || workspace.GcpPubsubTopics[0].Name != "projects/second/topics/orders" {
		t.Fatalf("another project's cache reused: %+v", workspace.GcpPubsubTopics)
	}
}

func TestGcpPubsubPublishGuardsWorkspaceProjectAndCurrentTopic(t *testing.T) {
	ctx := context.Background()
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpPubsub{topics: []models.GcpPubsubTopic{{Name: "projects/platform-prod/topics/events"}}}
	service.gcpPubsub = inv
	request := map[string]string{"profileId": "default", "projectId": "platform-prod", "topic": "projects/platform-prod/topics/events", "message": "  hello 世界\n"}
	publish := func() (any, error) {
		payload, _ := json.Marshal(request)
		return service.Handle(ctx, "gcp.pubsub.publish", payload, nil)
	}
	if _, err := publish(); err == nil {
		t.Fatal("unlocked publish accepted")
	}
	lockGcpWorkspace(t, service)
	if _, err := publish(); err == nil || !strings.Contains(err.Error(), "write mode") {
		t.Fatalf("read-only publish error=%v", err)
	}
	if _, err := service.Handle(ctx, "session.setWriteMode", []byte(`{"enabled":true}`), nil); err != nil {
		t.Fatal(err)
	}
	for key, bad := range map[string]string{"profileId": "other", "projectId": "other-project", "topic": "projects/other-project/topics/events", "message": strings.Repeat("界", 22000)} {
		original := request[key]
		request[key] = bad
		if _, err := publish(); err == nil {
			t.Errorf("invalid %s accepted", key)
		}
		request[key] = original
	}
	if inv.publishCalls != 0 {
		t.Fatal("guarded request reached publisher")
	}
	if _, err := publish(); err != nil {
		t.Fatal(err)
	}
	if inv.publishCalls != 1 || inv.lastMessage != request["message"] {
		t.Fatalf("calls=%d message not preserved", inv.publishCalls)
	}
	logs, err := service.store.ListLogs(ctx, 20)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range logs {
		if strings.Contains(entry.Message, request["message"]) || strings.Contains(entry.Details, request["message"]) {
			t.Fatal("message body leaked to activity log")
		}
	}
	inv.topics = nil
	if _, err := publish(); err == nil || inv.publishCalls != 1 {
		t.Fatalf("stale topic published: %v", err)
	}
	if _, err := service.Handle(ctx, "preferences.update", []byte(`{"disabledProviders":[],"disabledServices":{"gcp":["gcp-pubsub"]}}`), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := publish(); err == nil || inv.publishCalls != 1 {
		t.Fatalf("disabled service published: %v", err)
	}
}

func TestGcpPubsubAcknowledgedPublishDoesNotFailWhenActivityLogFails(t *testing.T) {
	ctx := context.Background()
	service := gcpStorageTestService(t, &stubGcpStorageInventory{})
	inv := &stubGcpPubsub{topics: []models.GcpPubsubTopic{{Name: "projects/platform-prod/topics/events"}}}
	service.gcpPubsub = inv
	lockGcpWorkspace(t, service)
	if _, err := service.Handle(ctx, "session.setWriteMode", []byte(`{"enabled":true}`), nil); err != nil {
		t.Fatal(err)
	}
	inv.onPublish = func() { _ = service.store.Close() }
	value, err := service.Handle(ctx, "gcp.pubsub.publish", []byte(`{"profileId":"default","projectId":"platform-prod","topic":"projects/platform-prod/topics/events","message":"hello"}`), nil)
	if err != nil || value == nil || inv.publishCalls != 1 {
		t.Fatalf("acknowledged publish became a failure: value=%v error=%v calls=%d", value, err, inv.publishCalls)
	}
}
