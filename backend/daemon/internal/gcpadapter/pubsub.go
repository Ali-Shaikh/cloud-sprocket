// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package gcpadapter

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
	"sort"
	"strings"
	"unicode/utf8"

	"cloudsprocket/backend/daemon/internal/models"
)

const maxPubsubMessageBytes = 64 * 1024

var pubsubResourceID = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9._~+%-]{2,254}$`)
var pubsubProjectID = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9:._-]{0,127}$`)

func validPubsubResource(name, kind string) bool {
	parts := strings.Split(name, "/")
	return len(parts) == 4 && parts[0] == "projects" &&
		pubsubProjectID.MatchString(parts[1]) && parts[2] == kind && pubsubResourceID.MatchString(parts[3])
}

func (i *Inventory) pubsubList(ctx context.Context, profile models.ProfileSummary, resource string, into any) error {
	project := projectFromProfile(profile)
	if !pubsubProjectID.MatchString(project) {
		return errors.New("a valid GCP project is required for Pub/Sub inventory")
	}
	payload, err := i.run(ctx, profile, "pubsub", resource, "list", "--project="+project, "--format=json")
	if err != nil {
		return err
	}
	if err := json.Unmarshal(payload, into); err != nil {
		return fmt.Errorf("decode gcloud Pub/Sub %s: %w", resource, err)
	}
	return nil
}

func (i *Inventory) ListPubsubTopics(ctx context.Context, profile models.ProfileSummary) ([]models.GcpPubsubTopic, error) {
	var rows []struct {
		Name           string `json:"name"`
		State          string `json:"state"`
		SchemaSettings struct {
			Schema   string `json:"schema"`
			Encoding string `json:"encoding"`
		} `json:"schemaSettings"`
	}
	if err := i.pubsubList(ctx, profile, "topics", &rows); err != nil {
		return nil, err
	}
	items := make([]models.GcpPubsubTopic, 0, len(rows))
	for _, row := range rows {
		if !validPubsubResource(row.Name, "topics") {
			return nil, errors.New("gcloud returned an invalid Pub/Sub topic name")
		}
		items = append(items, models.GcpPubsubTopic{Name: row.Name, ShortName: resourceBasename(row.Name), State: row.State, Schema: row.SchemaSettings.Schema, Encoding: row.SchemaSettings.Encoding})
	}
	sort.Slice(items, func(a, b int) bool { return items[a].Name < items[b].Name })
	return items, nil
}

func (i *Inventory) ListPubsubSubscriptions(ctx context.Context, profile models.ProfileSummary) ([]models.GcpPubsubSubscription, error) {
	var rows []struct {
		Name               string `json:"name"`
		Topic              string `json:"topic"`
		State              string `json:"state"`
		AckDeadlineSeconds int    `json:"ackDeadlineSeconds"`
		PushConfig         struct {
			PushEndpoint string `json:"pushEndpoint"`
		} `json:"pushConfig"`
		BigqueryConfig     map[string]json.RawMessage `json:"bigqueryConfig"`
		CloudStorageConfig map[string]json.RawMessage `json:"cloudStorageConfig"`
		BigtableConfig     map[string]json.RawMessage `json:"bigtableConfig"`
	}
	if err := i.pubsubList(ctx, profile, "subscriptions", &rows); err != nil {
		return nil, err
	}
	items := make([]models.GcpPubsubSubscription, 0, len(rows))
	for _, row := range rows {
		if !validPubsubResource(row.Name, "subscriptions") {
			return nil, errors.New("gcloud returned an invalid Pub/Sub subscription name")
		}
		delivery := "Pull"
		switch {
		case row.PushConfig.PushEndpoint != "":
			delivery = "Push"
		case len(row.BigqueryConfig) > 0:
			delivery = "BigQuery"
		case len(row.CloudStorageConfig) > 0:
			delivery = "Cloud Storage"
		case len(row.BigtableConfig) > 0:
			delivery = "Bigtable"
		}
		items = append(items, models.GcpPubsubSubscription{Name: row.Name, ShortName: resourceBasename(row.Name), Topic: row.Topic, State: row.State, AckDeadlineSeconds: row.AckDeadlineSeconds, DeliveryType: delivery})
	}
	sort.Slice(items, func(a, b int) bool { return items[a].Name < items[b].Name })
	return items, nil
}

func (i *Inventory) PublishPubsubMessage(ctx context.Context, profile models.ProfileSummary, topic, message string) (models.GcpPubsubPublishResult, error) {
	var result models.GcpPubsubPublishResult
	project := projectFromProfile(profile)
	if !pubsubProjectID.MatchString(project) || !validPubsubResource(topic, "topics") {
		return result, errors.New("a GCP project and fully qualified Pub/Sub topic are required")
	}
	if strings.TrimSpace(message) == "" || !utf8.ValidString(message) || len(message) > maxPubsubMessageBytes {
		return result, errors.New("a UTF-8 message between 1 byte and 64 KiB is required")
	}
	// gcloud's JSON flags files preserve arbitrary message characters without
	// exposing the body in process arguments or the shared runner's diagnostics.
	flags, err := os.CreateTemp("", "cloudsprocket-pubsub-*.json")
	if err != nil {
		return result, errors.New("could not prepare the Pub/Sub message")
	}
	defer os.Remove(flags.Name())
	defer flags.Close()
	if err := json.NewEncoder(flags).Encode(map[string]string{"--message": message}); err != nil {
		return result, errors.New("could not prepare the Pub/Sub message")
	}
	if err := flags.Close(); err != nil {
		return result, errors.New("could not prepare the Pub/Sub message")
	}
	payload, err := i.run(ctx, profile, "pubsub", "topics", "publish", topic, "--project="+project, "--format=json", "--quiet", "--flags-file="+flags.Name())
	if err != nil {
		if ctx.Err() != nil {
			return result, fmt.Errorf("Pub/Sub publish interrupted; it may have succeeded. Check subscribers before retrying: %w", ctx.Err())
		}
		return result, errors.New("Pub/Sub publish failed. Check the topic's permissions, message schema and API availability. Publishing may have succeeded; check subscribers before retrying")
	}
	var response struct {
		MessageIDs []string `json:"messageIds"`
	}
	if json.Unmarshal(payload, &response) != nil || len(response.MessageIDs) != 1 || strings.TrimSpace(response.MessageIDs[0]) == "" {
		return result, errors.New("Pub/Sub returned no single message ID. Publishing may have succeeded; check subscribers before retrying")
	}
	return models.GcpPubsubPublishResult{Topic: topic, MessageID: response.MessageIDs[0]}, nil
}
