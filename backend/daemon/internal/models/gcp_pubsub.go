// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package models

type GcpPubsubTopic struct {
	Name      string `json:"name"`
	ShortName string `json:"shortName"`
	State     string `json:"state,omitempty"`
	Schema    string `json:"schema,omitempty"`
	Encoding  string `json:"encoding,omitempty"`
}

type GcpPubsubSubscription struct {
	Name               string `json:"name"`
	ShortName          string `json:"shortName"`
	Topic              string `json:"topic"`
	DeliveryType       string `json:"deliveryType"`
	State              string `json:"state,omitempty"`
	AckDeadlineSeconds int    `json:"ackDeadlineSeconds"`
}

type GcpPubsubPublishResult struct {
	Topic     string `json:"topic"`
	MessageID string `json:"messageId"`
}
