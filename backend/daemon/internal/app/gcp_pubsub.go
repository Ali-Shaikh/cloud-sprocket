// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"unicode/utf8"

	"cloudsprocket/backend/daemon/internal/models"
)

func gcpProfileProject(profile models.ProfileSummary) string {
	for _, field := range profile.Attributes {
		if strings.EqualFold(field.Label, "Project") {
			return strings.TrimSpace(field.Value)
		}
	}
	return ""
}

func gcpPubsubListResult[T any](s *Service, ctx context.Context, profile models.ProfileSummary, scope string, list func(context.Context, models.ProfileSummary) ([]T, error)) ([]T, error) {
	key := profile.ProfileID + "|" + gcpProfileProject(profile)
	if s.store != nil {
		var cached []T
		if _, ok, _ := s.loadCachedResource(ctx, scope, key, &cached); ok {
			return cached, nil
		}
	}
	items, err := list(ctx, profile)
	if err == nil {
		if items == nil {
			items = []T{}
		}
		if s.store != nil {
			_ = s.saveResourceCacheWithTTL(ctx, scope, key, items)
		}
		return items, nil
	}
	if s.store != nil {
		var cached []T
		if _, ok, cacheErr := s.store.LoadResourceCache(ctx, scope, key, &cached); cacheErr == nil && ok {
			return cached, err
		}
	}
	return []T{}, err
}

func pubsubListStatus(resource string, count int, err error) string {
	if err != nil {
		if count > 0 {
			return gcpCachedInventoryStatus("Pub/Sub "+resource, count, err)
		}
		return fmt.Sprintf("Could not list Pub/Sub %s. Check the project, permissions and Pub/Sub API.\nDetail: %v", resource, err)
	}
	if count == 0 {
		return "No Pub/Sub " + resource + " found in this project."
	}
	return fmt.Sprintf("Loaded %d Pub/Sub %s.", count, resource)
}

func (s *Service) enrichGcpPubsubInventory(workspace *models.WorkspaceSnapshot, _ models.SessionSnapshot, mu *sync.Mutex) {
	if workspace.Provider == nil || workspace.Provider.ProviderID != "gcp" || workspace.Profile == nil || s.gcpPubsub == nil || !s.isServiceEnabled("gcp", "gcp-pubsub") {
		return
	}
	ctx, cancel := s.withAzureTimeout(context.Background())
	defer cancel()
	profile := *workspace.Profile
	topics, topicsErr := gcpPubsubListResult(s, ctx, profile, "gcp.pubsub.topics", s.gcpPubsub.ListPubsubTopics)
	subscriptions, subscriptionsErr := gcpPubsubListResult(s, ctx, profile, "gcp.pubsub.subscriptions", s.gcpPubsub.ListPubsubSubscriptions)
	lockWorkspace(mu, func() {
		workspace.GcpPubsubTopics = topics
		workspace.GcpPubsubSubscriptions = subscriptions
		workspace.GcpPubsubTopicsStatusMessage = pubsubListStatus("topics", len(topics), topicsErr)
		workspace.GcpPubsubSubscriptionsStatusMessage = pubsubListStatus("subscriptions", len(subscriptions), subscriptionsErr)
		markGcpInventory(workspace, "pubsub", len(topics)+len(subscriptions), gcpInventoryListEmptyReason(len(topics)+len(subscriptions), errors.Join(topicsErr, subscriptionsErr)))
	})
}

func (s *Service) handleGcpPubsubPublish(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
	if s.gcpPubsub == nil {
		return nil, errors.New("Pub/Sub is not available")
	}
	var request struct {
		ProfileID string `json:"profileId"`
		ProjectID string `json:"projectId"`
		Topic     string `json:"topic"`
		Message   string `json:"message"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	if strings.TrimSpace(request.Message) == "" || !utf8.ValidString(request.Message) || len(request.Message) > 64*1024 {
		return nil, pubsubPublicError("pubsub_invalid_message", "A UTF-8 message between 1 byte and 64 KiB is required.")
	}
	profile, err := s.pubsubPublishProfile(ctx, request.ProfileID, request.ProjectID)
	if err != nil {
		return nil, err
	}
	actionCtx, cancel := s.withAzureTimeout(ctx)
	defer cancel()
	// Bypass the inventory cache: a fully qualified target must still belong to
	// the pinned project's current list. This also handles project ID/number aliases.
	topics, err := s.gcpPubsub.ListPubsubTopics(actionCtx, profile)
	if err != nil {
		return nil, pubsubPublicError("pubsub_topic_unverified", "Could not verify the Pub/Sub topic. Refresh Discovery and check project permissions before publishing.")
	}
	found := false
	for _, topic := range topics {
		if topic.Name == request.Topic {
			found = true
			break
		}
	}
	if !found {
		return nil, pubsubPublicError("pubsub_topic_unavailable", "The Pub/Sub topic is no longer in this project's inventory. Refresh Discovery and select it again.")
	}
	profile, err = s.pubsubPublishProfile(ctx, request.ProfileID, request.ProjectID)
	if err != nil {
		return nil, err
	}
	result, err := s.gcpPubsub.PublishPubsubMessage(actionCtx, profile, request.Topic, request.Message)
	if err != nil {
		return nil, pubsubPublicError("pubsub_publish_uncertain", "Pub/Sub did not confirm publishing. It may have succeeded. Check subscribers before retrying, and check the topic permissions, message schema and API availability.")
	}
	// An activity-log failure must not turn an acknowledged publish into a
	// reported failure, which could cause an operator to send a duplicate.
	if s.store != nil {
		_ = s.AppendActivity(ctx, notifier, "success", fmt.Sprintf("Published Pub/Sub message %s to %s.", result.MessageID, result.Topic))
	}
	return map[string]any{"result": result}, nil
}

func (s *Service) pubsubPublishProfile(ctx context.Context, profileID, projectID string) (models.ProfileSummary, error) {
	var none models.ProfileSummary
	if !s.isServiceEnabled("gcp", "gcp-pubsub") {
		return none, pubsubPublicError("service_disabled", "Pub/Sub is disabled in settings.")
	}
	snapshot, err := s.discovery.Discover()
	if err != nil {
		return none, err
	}
	session, err := s.Load(ctx, snapshot)
	if err != nil {
		return none, err
	}
	if !session.IsLocked || session.CurrentProviderID != "gcp" {
		return none, pubsubPublicError("gcp_workspace_required", "Open a locked GCP workspace before publishing.")
	}
	profile, ok := findProfile(filterProfiles(snapshot.Profiles, "gcp"), session.SelectedProfileID)
	if !ok || profileID != profile.ProfileID || projectID == "" || projectID != gcpProfileProject(profile) {
		return none, pubsubPublicError("gcp_context_changed", "The GCP profile or project changed. Refresh Discovery and select the topic again.")
	}
	if !effectiveGcpWritesEnabled(session, profile) {
		return none, pubsubPublicError("gcp_write_mode_required", gcpWriteModeRequiredMessage)
	}
	return profile, nil
}

func pubsubPublicError(code, message string) error {
	return &publicError{jsonRPCCode: -32004, stableCode: code, safeMessage: message}
}
