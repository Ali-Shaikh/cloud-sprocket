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

	"cloudsprocket/backend/daemon/internal/discovery"
	"cloudsprocket/backend/daemon/internal/models"
)

func (s *Service) gcpStorageBucketsResult(
	ctx context.Context,
	profile models.ProfileSummary,
) ([]models.GcpStorageBucket, error) {
	if s.gcpStorage == nil {
		return []models.GcpStorageBucket{}, nil
	}
	const scope = "gcp.storage.buckets"
	queryHash := profile.ProfileID

	if s.store != nil {
		var cached []models.GcpStorageBucket
		if fetchedAt, ok, _ := s.loadCachedResource(ctx, scope, queryHash, &cached); ok {
			for index := range cached {
				if cached[index].Summary == "" {
					cached[index].Summary = "Cached " + fetchedAt
				}
			}
			return cached, nil
		}
	}

	buckets, err := s.gcpStorage.ListBuckets(ctx, profile)
	if err == nil {
		if s.store != nil {
			fetchedAt := s.timestamp()
			if saveErr := s.saveResourceCacheWithTTL(ctx, scope, queryHash, buckets); saveErr == nil {
				for index := range buckets {
					if buckets[index].Summary == "" {
						buckets[index].Summary = "Fetched " + fetchedAt
					}
				}
			}
		}
		return buckets, nil
	}

	if s.store != nil {
		var cached []models.GcpStorageBucket
		fetchedAt, ok, cacheErr := s.store.LoadResourceCache(ctx, scope, queryHash, &cached)
		if cacheErr == nil && ok {
			for index := range cached {
				if cached[index].Summary == "" {
					cached[index].Summary = "Cached " + fetchedAt
				}
			}
			return cached, err
		}
	}

	return []models.GcpStorageBucket{}, err
}

func (s *Service) selectedGcpStorageBucket(
	session models.SessionSnapshot,
	buckets []models.GcpStorageBucket,
) string {
	if session.SelectedGcpStorageBucket != "" {
		for _, bucket := range buckets {
			if bucket.Name == session.SelectedGcpStorageBucket {
				return session.SelectedGcpStorageBucket
			}
		}
	}
	return ""
}

func (s *Service) gcpStorageObjectPage(
	ctx context.Context,
	profile models.ProfileSummary,
	bucketName string,
	prefix string,
	pageToken string,
) (models.GcpStorageObjectListPage, error) {
	if s.gcpStorage == nil || bucketName == "" {
		return models.GcpStorageObjectListPage{Entries: []models.GcpStorageObject{}}, nil
	}
	// First page may use a short TTL cache; paginated tokens are never cached.
	if pageToken == "" {
		const scope = "gcp.storage.objects.page"
		queryHash := profile.ProfileID + "|" + bucketName + "|" + prefix
		if s.store != nil {
			var cached models.GcpStorageObjectListPage
			if _, ok, _ := s.loadCachedResource(ctx, scope, queryHash, &cached); ok {
				return cached, nil
			}
		}
		page, err := s.gcpStorage.ListObjects(ctx, profile, bucketName, prefix, "")
		if err == nil {
			if s.store != nil {
				_ = s.saveResourceCacheWithTTL(ctx, scope, queryHash, page)
			}
			return page, nil
		}
		if s.store != nil {
			var cached models.GcpStorageObjectListPage
			if _, ok, cacheErr := s.store.LoadResourceCache(ctx, scope, queryHash, &cached); cacheErr == nil && ok {
				return cached, err
			}
		}
		return models.GcpStorageObjectListPage{Entries: []models.GcpStorageObject{}}, err
	}
	return s.gcpStorage.ListObjects(ctx, profile, bucketName, prefix, pageToken)
}

func (s *Service) enrichGcpStorageInventory(
	workspace *models.WorkspaceSnapshot,
	session models.SessionSnapshot,
	mu *sync.Mutex,
) {
	if workspace.Provider == nil ||
		workspace.Provider.ProviderID != "gcp" ||
		workspace.Profile == nil ||
		s.gcpStorage == nil {
		return
	}
	if !s.isServiceEnabled("gcp", "gcp-storage") {
		return
	}

	ctx, cancel := s.withAzureTimeout(context.Background())
	defer cancel()
	profile := *workspace.Profile

	buckets, listErr := s.gcpStorageBucketsResult(ctx, profile)
	selected := s.selectedGcpStorageBucket(session, buckets)
	prefix := session.GcpStoragePrefixFilter

	var (
		objects []models.GcpStorageObject
		nextTok string
		hasMore bool
		objErr  error
	)
	if selected != "" {
		page, err := s.gcpStorageObjectPage(ctx, profile, selected, prefix, "")
		objErr = err
		objects = page.Entries
		if objects == nil {
			objects = []models.GcpStorageObject{}
		}
		nextTok = page.NextPageToken
		hasMore = page.IsTruncated || page.NextPageToken != ""
	} else {
		objects = []models.GcpStorageObject{}
	}

	status := gcpStorageStatusMessage(buckets, selected, prefix, objects, hasMore, listErr, objErr)

	lockWorkspace(mu, func() {
		workspace.GcpStorageBuckets = buckets
		workspace.SelectedGcpStorageBucket = selected
		workspace.GcpStoragePrefixFilter = prefix
		workspace.GcpStorageObjects = objects
		workspace.GcpStorageObjectsNextToken = nextTok
		workspace.GcpStorageObjectsHasMore = hasMore
		workspace.GcpStorageStatusMessage = status
		markGcpInventory(workspace, "gcs", len(buckets), gcpInventoryListEmptyReason(len(buckets), listErr))
	})
}

func gcpObjectListFailure(selected string, objErr error) string {
	return fmt.Sprintf(
		"Could not list objects in %s.\nCheck that the bucket exists and the active gcloud identity has storage.objects.list.\nDetail: %v",
		selected,
		objErr,
	)
}

func gcpStorageStatusMessage(
	buckets []models.GcpStorageBucket,
	selected string,
	prefix string,
	objects []models.GcpStorageObject,
	hasMore bool,
	listErr error,
	objErr error,
) string {
	switch {
	case listErr != nil && len(buckets) == 0:
		return fmt.Sprintf(
			"Could not list Cloud Storage buckets.\nCheck that gcloud is installed, authenticated, and the active configuration has a project.\nDetail: %v",
			listErr,
		)
	case listErr != nil:
		message := gcpCachedInventoryStatus("Cloud Storage bucket(s)", len(buckets), listErr)
		if objErr != nil && selected != "" && len(objects) == 0 {
			return message + "\n" + gcpObjectListFailure(selected, objErr)
		}
		return message
	case len(buckets) == 0:
		return "No Cloud Storage buckets are currently available for this GCP project."
	case selected == "":
		return fmt.Sprintf("Loaded %d Cloud Storage bucket(s). Select one to browse objects.", len(buckets))
	case objErr != nil && len(objects) == 0:
		return gcpObjectListFailure(selected, objErr)
	}

	folderCount := 0
	fileCount := 0
	for _, entry := range objects {
		if entry.IsFolder {
			folderCount++
		} else {
			fileCount++
		}
	}
	location := selected
	if prefix != "" {
		location = selected + "/" + strings.TrimSuffix(prefix, "/")
	}
	switch {
	case folderCount == 0 && fileCount == 0:
		return fmt.Sprintf("This folder is empty in %s. Open a folder above or use the breadcrumb.", location)
	case hasMore:
		return fmt.Sprintf(
			"Showing %d folder(s) and %d object(s) in %s. More results available - use Load more.",
			folderCount,
			fileCount,
			location,
		)
	default:
		return fmt.Sprintf(
			"%d folder(s) and %d object(s) in %s. Click a folder to open it.",
			folderCount,
			fileCount,
			location,
		)
	}
}

// enrichGcpWorkspace loads enabled GCP service inventories for a workspace snapshot.
func (s *Service) enrichGcpWorkspace(
	workspace *models.WorkspaceSnapshot,
	session models.SessionSnapshot,
) {
	if workspace.Provider == nil ||
		workspace.Provider.ProviderID != "gcp" ||
		workspace.Profile == nil {
		return
	}
	s.enrichGcpStorageInventory(workspace, session, nil)
	s.enrichGcpComputeInventory(workspace, session, nil)
	s.enrichGcpFunctionsInventory(workspace, session, nil)
	s.enrichGcpGkeInventory(workspace, session, nil)
	s.enrichGcpPubsubInventory(workspace, session, nil)
	s.enrichGcpSecretsInventory(workspace, session, nil)
	s.enrichGcpLoggingInventory(workspace, session, nil)
	s.enrichGcpSqlInventory(workspace, session, nil)
	s.enrichGcpIamInventory(workspace, nil)
}

func (s *Service) withLockedGcpWorkspace(
	ctx context.Context,
	guardMsg string,
	mutate func(*models.SessionSnapshot) error,
) (discovery.Snapshot, models.SessionSnapshot, error) {
	snapshot, err := s.discovery.Discover()
	if err != nil {
		return discovery.Snapshot{}, models.SessionSnapshot{}, err
	}
	session, err := s.Update(ctx, snapshot, func(sess *models.SessionSnapshot) error {
		if !sess.IsLocked || sess.CurrentProviderID != "gcp" {
			return errors.New(guardMsg)
		}
		if mutate != nil {
			return mutate(sess)
		}
		return nil
	})
	if err != nil {
		return discovery.Snapshot{}, models.SessionSnapshot{}, err
	}
	return snapshot, session, nil
}

func (s *Service) finishGcpWorkspace(
	ctx context.Context,
	snapshot discovery.Snapshot,
	session models.SessionSnapshot,
	notifier Notifier,
	logLevel string,
	logMsg string,
) (models.WorkspaceSnapshot, error) {
	workspace := s.Build(ctx, snapshot, session, snapshotOptionsToPort(workspaceSnapshotOptions{
		skipAwsInventory:   true,
		skipAzureInventory: true,
	}))
	if logMsg == "" {
		return workspace, nil
	}
	return workspace, s.NotifyStateAndLog(ctx, snapshot, session, notifier, logLevel, logMsg)
}

func (s *Service) handleGcpStorageSelectBucket(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
	var request struct {
		BucketName string `json:"bucketName"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	bucketName := strings.TrimSpace(request.BucketName)
	snapshot, session, err := s.withLockedGcpWorkspace(ctx, "open a GCP workspace before selecting a Cloud Storage bucket", func(session *models.SessionSnapshot) error {
		session.SelectedGcpStorageBucket = bucketName
		// Bucket paths are not portable: always open the new bucket at its root.
		session.GcpStoragePrefixFilter = ""
		return nil
	})
	if err != nil {
		return nil, err
	}
	s.invalidateResourceCacheScope(ctx, "gcp.storage.objects.page")
	label := bucketName
	if label == "" {
		label = "none"
	}
	return s.finishGcpWorkspace(ctx, snapshot, session, notifier, "info", fmt.Sprintf("Selected Cloud Storage bucket %s.", label))
}

func (s *Service) handleGcpStorageSetPrefixFilter(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
	var request struct {
		Prefix string `json:"prefix"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	snapshot, session, err := s.withLockedGcpWorkspace(ctx, "open a GCP workspace before setting a Cloud Storage prefix filter", func(session *models.SessionSnapshot) error {
		if strings.TrimSpace(session.SelectedGcpStorageBucket) == "" {
			return errors.New("select a Cloud Storage bucket before opening a folder")
		}
		session.GcpStoragePrefixFilter = request.Prefix
		return nil
	})
	if err != nil {
		return nil, err
	}
	// Opening a folder must re-list the first page for the new prefix.
	s.invalidateResourceCacheScope(ctx, "gcp.storage.objects.page")
	label := "bucket root"
	if strings.TrimSpace(request.Prefix) != "" {
		label = request.Prefix
	}
	return s.finishGcpWorkspace(ctx, snapshot, session, notifier, "info", fmt.Sprintf("Opened folder %s.", label))
}

func (s *Service) handleGcpStorageUploadObject(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
	var request struct {
		SourcePath string `json:"sourcePath"`
		ObjectKey  string `json:"objectKey"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	if err := validateS3UploadRequest(request.SourcePath, request.ObjectKey); err != nil {
		return nil, err
	}
	if s.gcpStorage == nil {
		return nil, errors.New("GCP Cloud Storage inventory is not available")
	}
	snapshot, err := s.discovery.Discover()
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	session, err := s.currentState(ctx, snapshot)
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	if !session.IsLocked || session.CurrentProviderID != "gcp" {
		s.mu.Unlock()
		return nil, errors.New("open a locked GCP workspace before uploading a Cloud Storage object")
	}
	profile, ok := findProfile(filterProfiles(snapshot.Profiles, session.CurrentProviderID), session.SelectedProfileID)
	if !ok {
		s.mu.Unlock()
		return nil, errors.New("the workspace's GCP profile is not available")
	}
	if !effectiveGcpWritesEnabled(session, profile) {
		s.mu.Unlock()
		return nil, errors.New("Cloud Storage upload requires write mode to be enabled for this GCP workspace")
	}
	bucket := strings.TrimSpace(session.SelectedGcpStorageBucket)
	if bucket == "" {
		s.mu.Unlock()
		return nil, errors.New("select a Cloud Storage bucket before uploading an object")
	}
	prefix := session.GcpStoragePrefixFilter
	s.mu.Unlock()

	timeoutCtx, cancel := s.withAzureTimeout(ctx)
	result, err := s.gcpStorage.UploadObject(timeoutCtx, profile, bucket, request.ObjectKey, request.SourcePath)
	cancel()
	if err != nil {
		return nil, err
	}
	s.invalidateResourceCacheScope(ctx, "gcp.storage.objects.page")
	s.mu.Lock()
	session, err = s.currentState(ctx, snapshot)
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	session.SelectedGcpStorageBucket = bucket
	session.GcpStoragePrefixFilter = prefix
	if err := s.store.SaveSession(ctx, session); err != nil {
		s.mu.Unlock()
		return nil, err
	}
	s.mu.Unlock()
	workspace, notifyErr := s.finishGcpWorkspace(
		ctx,
		snapshot,
		session,
		notifier,
		"success",
		fmt.Sprintf("Uploaded object %s to gs://%s/%s.", result.ObjectKey, result.BucketName, result.ObjectKey),
	)
	if notifyErr != nil {
		return nil, notifyErr
	}
	return map[string]any{
		"workspace": workspace,
		"result":    result,
	}, nil
}

func (s *Service) handleGcpStorageDeleteObject(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
	var request struct {
		ObjectKey string `json:"objectKey"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	objectKey := strings.TrimSpace(request.ObjectKey)
	objectKey = strings.TrimPrefix(objectKey, "/")
	if objectKey == "" {
		return nil, errors.New("object key is required")
	}
	if s.gcpStorage == nil {
		return nil, errors.New("GCP Cloud Storage inventory is not available")
	}
	snapshot, err := s.discovery.Discover()
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	session, err := s.currentState(ctx, snapshot)
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	if !session.IsLocked || session.CurrentProviderID != "gcp" {
		s.mu.Unlock()
		return nil, errors.New("open a locked GCP workspace before deleting a Cloud Storage object")
	}
	profile, ok := findProfile(filterProfiles(snapshot.Profiles, session.CurrentProviderID), session.SelectedProfileID)
	if !ok {
		s.mu.Unlock()
		return nil, errors.New("the workspace's GCP profile is not available")
	}
	if !effectiveGcpWritesEnabled(session, profile) {
		s.mu.Unlock()
		return nil, errors.New("Cloud Storage delete requires write mode to be enabled for this GCP workspace")
	}
	bucket := strings.TrimSpace(session.SelectedGcpStorageBucket)
	if bucket == "" {
		s.mu.Unlock()
		return nil, errors.New("select a Cloud Storage bucket before deleting an object")
	}
	s.mu.Unlock()

	timeoutCtx, cancel := s.withAzureTimeout(ctx)
	err = s.gcpStorage.DeleteObject(timeoutCtx, profile, bucket, objectKey)
	cancel()
	if err != nil {
		return nil, err
	}
	s.invalidateResourceCacheScope(ctx, "gcp.storage.objects.page")
	s.mu.Lock()
	session, err = s.currentState(ctx, snapshot)
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	session.SelectedGcpStorageBucket = bucket
	if err := s.store.SaveSession(ctx, session); err != nil {
		s.mu.Unlock()
		return nil, err
	}
	s.mu.Unlock()
	return s.finishGcpWorkspace(
		ctx,
		snapshot,
		session,
		notifier,
		"success",
		fmt.Sprintf("Deleted object %s from gs://%s/.", objectKey, bucket),
	)
}

type gcpStorageMutation struct {
	snapshot discovery.Snapshot
	profile  models.ProfileSummary
	bucket   string
	prefix   string
}

func gcpWorkspaceStillOpen(profile models.ProfileSummary, session models.SessionSnapshot) bool {
	return session.IsLocked &&
		session.CurrentProviderID == "gcp" &&
		session.SelectedProfileID == profile.ProfileID
}

func (s *Service) prepareGcpStorageMutation(
	ctx context.Context,
	action string,
	requireBucket bool,
) (gcpStorageMutation, error) {
	if s.gcpStorage == nil {
		return gcpStorageMutation{}, errors.New("GCP Cloud Storage inventory is not available")
	}
	snapshot, err := s.discovery.Discover()
	if err != nil {
		return gcpStorageMutation{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	session, err := s.currentState(ctx, snapshot)
	if err != nil {
		return gcpStorageMutation{}, err
	}
	if !session.IsLocked || session.CurrentProviderID != "gcp" {
		return gcpStorageMutation{}, fmt.Errorf("open a locked GCP workspace before %s", action)
	}
	profile, ok := findProfile(filterProfiles(snapshot.Profiles, session.CurrentProviderID), session.SelectedProfileID)
	if !ok {
		return gcpStorageMutation{}, errors.New("the workspace's GCP profile is not available")
	}
	if !effectiveGcpWritesEnabled(session, profile) {
		return gcpStorageMutation{}, fmt.Errorf("Cloud Storage %s requires write mode to be enabled for this GCP workspace", action)
	}
	bucket := strings.TrimSpace(session.SelectedGcpStorageBucket)
	if requireBucket && bucket == "" {
		return gcpStorageMutation{}, fmt.Errorf("select a Cloud Storage bucket before %s", action)
	}
	return gcpStorageMutation{
		snapshot: snapshot,
		profile:  profile,
		bucket:   bucket,
		prefix:   session.GcpStoragePrefixFilter,
	}, nil
}

func (s *Service) handleGcpStorageCreateBucket(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
	var request struct {
		BucketName string `json:"bucketName"`
		Location   string `json:"location"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	target, err := s.prepareGcpStorageMutation(ctx, "creating a bucket", false)
	if err != nil {
		return nil, err
	}
	timeoutCtx, cancel := s.withAzureTimeout(ctx)
	result, err := s.gcpStorage.CreateBucket(timeoutCtx, target.profile, request.BucketName, request.Location)
	cancel()
	if err != nil {
		return nil, err
	}
	s.invalidateResourceCacheScope(ctx, "gcp.storage.buckets")
	s.invalidateResourceCacheScope(ctx, "gcp.storage.objects.page")
	s.mu.Lock()
	session, err := s.currentState(ctx, target.snapshot)
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	// The create can outlive the workspace that started it. Selecting the new
	// bucket on a different profile would overwrite that workspace.
	if gcpWorkspaceStillOpen(target.profile, session) {
		session.SelectedGcpStorageBucket = result.BucketName
		session.GcpStoragePrefixFilter = ""
		if err := s.store.SaveSession(ctx, session); err != nil {
			s.mu.Unlock()
			return nil, err
		}
	}
	s.mu.Unlock()
	return s.finishGcpWorkspace(
		ctx,
		target.snapshot,
		session,
		notifier,
		"success",
		fmt.Sprintf("Created Cloud Storage bucket %s in %s.", result.URI, result.Location),
	)
}

func (s *Service) handleGcpStorageCopyObject(ctx context.Context, params json.RawMessage, notifier Notifier) (any, error) {
	var request struct {
		SourceObjectKey      string `json:"sourceObjectKey"`
		DestinationObjectKey string `json:"destinationObjectKey"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	target, err := s.prepareGcpStorageMutation(ctx, "copying an object", true)
	if err != nil {
		return nil, err
	}
	timeoutCtx, cancel := s.withAzureTimeout(ctx)
	result, err := s.gcpStorage.CopyObject(
		timeoutCtx,
		target.profile,
		target.bucket,
		request.SourceObjectKey,
		request.DestinationObjectKey,
	)
	cancel()
	if err != nil {
		return nil, err
	}
	s.invalidateResourceCacheScope(ctx, "gcp.storage.objects.page")
	s.mu.Lock()
	session, err := s.currentState(ctx, target.snapshot)
	if err != nil {
		s.mu.Unlock()
		return nil, err
	}
	s.mu.Unlock()
	// Leave the bucket and prefix the user has now. Writing the values captured
	// before gcloud returns would undo a selection they made while the copy ran.
	return s.finishGcpWorkspace(
		ctx,
		target.snapshot,
		session,
		notifier,
		"success",
		fmt.Sprintf("Copied gs://%s/%s to gs://%s/%s.", result.BucketName, result.SourceObjectKey, result.BucketName, result.DestinationObjectKey),
	)
}

func (s *Service) handleGcpStorageLoadMoreObjects(ctx context.Context, params json.RawMessage, _ Notifier) (any, error) {
	if s.gcpStorage == nil {
		return nil, errors.New("GCP Cloud Storage inventory is not available")
	}
	var request struct {
		PageToken string `json:"pageToken"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	token := strings.TrimSpace(request.PageToken)
	if token == "" {
		return nil, errors.New("page token is required to load more objects")
	}
	snapshot, err := s.discovery.Discover()
	if err != nil {
		return nil, err
	}
	session, err := s.Load(ctx, snapshot)
	if err != nil {
		return nil, err
	}
	if !session.IsLocked || session.CurrentProviderID != "gcp" {
		return nil, errors.New("open a GCP workspace before listing Cloud Storage objects")
	}
	profile, ok := findProfile(filterProfiles(snapshot.Profiles, session.CurrentProviderID), session.SelectedProfileID)
	if !ok {
		return nil, errors.New("the workspace's GCP profile is not available")
	}
	bucket := strings.TrimSpace(session.SelectedGcpStorageBucket)
	if bucket == "" {
		return nil, errors.New("select a Cloud Storage bucket before loading more objects")
	}

	timeoutCtx, cancel := s.withAzureTimeout(ctx)
	page, listErr := s.gcpStorageObjectPage(timeoutCtx, profile, bucket, session.GcpStoragePrefixFilter, token)
	cancel()
	if listErr != nil {
		return nil, fmt.Errorf("could not load more Cloud Storage objects: %w", listErr)
	}

	workspace := s.Build(ctx, snapshot, session, snapshotOptionsToPort(workspaceSnapshotOptions{
		skipAwsInventory:   true,
		skipAzureInventory: true,
	}))
	// Replace browser fields with the next page only; the UI appends to the list.
	workspace.GcpStorageObjects = page.Entries
	if workspace.GcpStorageObjects == nil {
		workspace.GcpStorageObjects = []models.GcpStorageObject{}
	}
	workspace.GcpStorageObjectsNextToken = page.NextPageToken
	workspace.GcpStorageObjectsHasMore = page.IsTruncated || page.NextPageToken != ""
	workspace.GcpStoragePrefixFilter = session.GcpStoragePrefixFilter
	workspace.SelectedGcpStorageBucket = bucket
	moreNote := "End of list."
	if workspace.GcpStorageObjectsHasMore {
		moreNote = "More results available."
	}
	workspace.GcpStorageStatusMessage = fmt.Sprintf("Loaded %d more item(s). %s", len(page.Entries), moreNote)
	return workspace, nil
}

// handleGcpStorageSignURL implements gcp.storage.signUrl (read-only; no write gate).
func (s *Service) handleGcpStorageSignURL(ctx context.Context, params json.RawMessage, _ Notifier) (any, error) {
	if s.gcpStorage == nil {
		return nil, errors.New("GCP Cloud Storage inventory is not available")
	}
	var request struct {
		ObjectKey       string `json:"objectKey"`
		BucketName      string `json:"bucketName"`
		DurationSeconds int    `json:"durationSeconds"`
	}
	if err := json.Unmarshal(params, &request); err != nil {
		return nil, err
	}
	snapshot, err := s.discovery.Discover()
	if err != nil {
		return nil, err
	}
	session, err := s.Load(ctx, snapshot)
	if err != nil {
		return nil, err
	}
	if !session.IsLocked || session.CurrentProviderID != "gcp" {
		return nil, errors.New("open a GCP workspace before generating a signed URL")
	}
	profile, ok := findProfile(filterProfiles(snapshot.Profiles, session.CurrentProviderID), session.SelectedProfileID)
	if !ok {
		return nil, errors.New("the workspace's GCP profile is not available")
	}
	bucketName := strings.TrimSpace(request.BucketName)
	if bucketName == "" {
		bucketName = session.SelectedGcpStorageBucket
	}
	objectKey := strings.TrimSpace(request.ObjectKey)
	objectKey = strings.TrimPrefix(objectKey, "/")
	if bucketName == "" {
		return nil, errors.New("select a Cloud Storage bucket before generating a signed URL")
	}
	if objectKey == "" {
		return nil, errors.New("select an object before generating a signed URL")
	}
	if strings.HasSuffix(objectKey, "/") {
		return nil, errors.New("signed URLs are not supported for folder prefixes")
	}

	actionCtx, cancel := s.withAzureTimeout(ctx)
	result, err := s.gcpStorage.SignURL(actionCtx, profile, bucketName, objectKey, request.DurationSeconds)
	cancel()
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"result": result,
	}, nil
}
