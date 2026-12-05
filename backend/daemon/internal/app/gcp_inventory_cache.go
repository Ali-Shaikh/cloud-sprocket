// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package app

import (
	"context"
	"strings"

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

func gcpProjectListResult[T any](s *Service, ctx context.Context, profile models.ProfileSummary, scope string, list func(context.Context, models.ProfileSummary) ([]T, error)) ([]T, error) {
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
