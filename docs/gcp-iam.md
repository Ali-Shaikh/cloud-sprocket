# Google Cloud IAM service accounts

Open a GCP workspace and select **IAM** under Security & Identity. You can also type `IAM` in the navigation filter and press Enter. Search for an email, name, description or numeric ID, then expand a row to check the full resource name and owner project. The unique ID distinguishes accounts even if an email is reused. Copy email only writes the selected address to the clipboard.

This inventory is read-only. It shows whether each service account is disabled. It does not evaluate permissions, retrieve keys, generate tokens, impersonate accounts or edit access policies.

## Data and permissions

The desktop requests `gcp.inventory.get` with scope `iam` when the tab opens. The daemon uses the selected gcloud configuration and project, validates returned identities and retains only the displayed metadata. Listing requires `iam.serviceAccounts.list` on the project. An unavailable list is distinct from a successful empty result. If a refresh fails and cached rows are available, treat the displayed status as stale until the next successful load.

The inventory cache is scoped to configuration and project. If IAM is disabled in settings, the hidden resource check may still list accounts to report a count. The hint does not expose account details.

See the [gcloud list command](https://docs.cloud.google.com/sdk/gcloud/reference/iam/service-accounts/list), [list permissions](https://docs.cloud.google.com/iam/docs/reference/rest/v1/projects.serviceAccounts/list) and [service account fields](https://docs.cloud.google.com/iam/docs/reference/rest/v1/projects.serviceAccounts).
