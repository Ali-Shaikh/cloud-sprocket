# Google Cloud SQL

The Cloud SQL tab lists instances for the open Google Cloud project. It shows database engine/version, state, region, machine tier, availability type and allocated storage. Selecting an instance also shows its connection name, disk type and automatic-storage-increase setting, then loads database metadata. Reload databases fetches it again.

Database metadata includes names, character sets and collations where supplied by the API. SQL Server compatibility levels and recovery models are shown when available. Missing fields are labelled rather than inferred. Storage values remain exact decimal strings, including values beyond JavaScript's integer precision. Empty database lists remain distinct from permission or availability errors.

This slice reads Cloud SQL Admin API metadata through the selected gcloud configuration. It does not connect to a database, execute SQL, list table contents or mutate instances/databases. It retains only the listed metadata fields; user, password and certificate fields from provider output are discarded. Read mode is sufficient. The Cloud SQL Admin API and metadata permissions such as `cloudsql.instances.list` and `cloudsql.databases.list` are required; the Cloud SQL Viewer role includes these permissions.

The daemon pins configuration/project, verifies the selected instance against a fresh project inventory and rechecks the locked context before and after loading databases. Only instance metadata is cached, separately by profile/project. Discovery refresh invalidates those caches. Hidden-service probes list instances without enabling normal inventory or listing databases. The UI discards late results from old selections, refreshes, context changes and unmounted tabs.

Official references checked on 6 December 2026:

- [gcloud sql instances list](https://docs.cloud.google.com/sdk/gcloud/reference/sql/instances/list)
- [gcloud sql databases list](https://docs.cloud.google.com/sdk/gcloud/reference/sql/databases/list)
- [Instance metadata schema](https://docs.cloud.google.com/sql/docs/mysql/admin-api/rest/v1/instances)
- [Database metadata schema](https://docs.cloud.google.com/sql/docs/mysql/admin-api/rest/v1/databases)
- [Cloud SQL IAM roles](https://docs.cloud.google.com/sql/docs/mysql/iam-roles)
