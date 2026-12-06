// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

package app

import (
	"context"
	"encoding/json"
)

// registerGcpHandlers registers GCP inventory and operator methods.
func (s *Service) registerGcpHandlers(m *handlerRegistry) {
	m.register("gcp.sql.listDatabases", s.handleGcpSqlDatabases)
	m.register("gcp.logging.read", s.handleGcpLoggingRead)
	m.register("gcp.secrets.listVersions", s.handleGcpSecretVersions)
	m.register("gcp.pubsub.publish", s.handleGcpPubsubPublish)
	m.register("gcp.compute.resetInstance", s.handleGcpComputeResetInstance)
	m.register("gcp.compute.startInstance", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpComputeStartInstance(ctx, params, notifier)
	})
	m.register("gcp.compute.stopInstance", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpComputeStopInstance(ctx, params, notifier)
	})
	m.register("gcp.functions.call", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpFunctionsCall(ctx, params, notifier)
	})
	m.register("gcp.functions.delete", s.handleGcpFunctionsDelete)
	m.register("gcp.functions.selectFunction", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpFunctionsSelectFunction(ctx, params, notifier)
	})
	m.register("gcp.gke.getCredentials", s.handleGcpGkeGetCredentials)
	m.register("gcp.gke.selectCluster", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpGkeSelectCluster(ctx, params, notifier)
	})
	m.register("gcp.inventory.get", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpInventoryGet(ctx, params, notifier)
	})
	m.register("gcp.storage.copyObject", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpStorageCopyObject(ctx, params, notifier)
	})
	m.register("gcp.storage.createBucket", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpStorageCreateBucket(ctx, params, notifier)
	})
	m.register("gcp.storage.deleteObject", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpStorageDeleteObject(ctx, params, notifier)
	})
	m.register("gcp.storage.loadMoreObjects", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpStorageLoadMoreObjects(ctx, params, notifier)
	})
	m.register("gcp.storage.selectBucket", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpStorageSelectBucket(ctx, params, notifier)
	})
	m.register("gcp.storage.setPrefixFilter", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpStorageSetPrefixFilter(ctx, params, notifier)
	})
	m.register("gcp.storage.signUrl", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpStorageSignURL(ctx, params, notifier)
	})
	m.register("gcp.storage.uploadObject", func(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
		return s.handleGcpStorageUploadObject(ctx, params, notifier)
	})
}
