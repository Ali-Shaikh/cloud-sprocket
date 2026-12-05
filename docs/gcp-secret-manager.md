# Google Cloud Secret Manager

The Secret Manager tab lists global secrets for the open Google Cloud project. It shows names, creation and expiry times, replication policy and user-managed replica locations. Selecting a secret loads version numbers, states and creation/destruction times. Reload versions fetches a fresh list; Refresh reloads discovery and clears the current selection.

This slice reads metadata only. It does not access payloads, add versions, enable/disable versions or delete secrets. Regional secrets are outside this view. Read mode is sufficient.

The selected gcloud configuration needs the Secret Manager API enabled and metadata permissions such as `secretmanager.secrets.list` and `secretmanager.versions.list`. Google's Secret Manager Viewer role provides metadata access; payload access is separate. Permission failures remain errors, including when cached inventory is available.

The daemon pins every CLI request to the selected configuration and project. Before listing versions it verifies the fully qualified secret against a fresh project list, then checks that the workspace remains locked to the same profile and project. The UI discards responses from superseded selections, refreshes and unmounted views. Only global inventory metadata is cached, separately for each profile/project; version metadata is fetched on demand.

References checked on 6 December 2026:

- [gcloud secrets list](https://docs.cloud.google.com/sdk/gcloud/reference/secrets/list)
- [gcloud secrets versions list](https://docs.cloud.google.com/sdk/gcloud/reference/secrets/versions/list)
- [Secret metadata schema](https://docs.cloud.google.com/secret-manager/docs/reference/rest/v1/projects.secrets)
- [Secret version metadata schema](https://docs.cloud.google.com/secret-manager/docs/reference/rest/v1/projects.secrets.versions)
- [Version metadata permissions](https://docs.cloud.google.com/secret-manager/docs/view-secret-version)
