# Google Cloud Logging

The Cloud Logging tab discovers log names for the open Google Cloud project. Only logs containing entries are listed. Select a log, choose the last hour, 24 hours or 7 days and optionally a minimum severity, then choose **Read recent entries**. Listing names does not load entry bodies.

Reads return up to 100 newest matching entries. An extra entry is requested to detect additional matches; the view labels the result limit. Narrow the time window or raise the severity to reduce results. Each text, JSON or proto payload is limited to 8 KiB, with truncation explicitly labelled. The view includes timestamps, severity and resource type; it does not show every field of the original LogEntry. Empty results and permission failures are distinct.

Log bodies can contain sensitive information. They are returned only to the active reader, never written to inventory caches or activity logs, and redacted from desktop Debug Console responses and errors. Changing the log or read options clears the previous result. Refresh, top-bar discovery refresh, profile/project changes and tab unmounts discard pending results.

The daemon pins the gcloud configuration and project, verifies log membership against a fresh list and rechecks the locked workspace before and after reading. Read mode is sufficient. The Cloud Logging API and log-viewer permissions are required; private Data Access audit logs can require additional IAM permissions. Log-name inventory may be cached per profile/project; entry bodies are never cached. Hidden-service probes list names only and do not enable normal inventory.

This slice does not tail logs, accept custom query expressions, manage log buckets/views/sinks or write/delete log entries.

Official references checked on 6 December 2026:

- [gcloud logging logs list](https://docs.cloud.google.com/sdk/gcloud/reference/logging/logs/list)
- [gcloud logging read](https://docs.cloud.google.com/sdk/gcloud/reference/logging/read)
- [LogEntry schema](https://docs.cloud.google.com/logging/docs/reference/v2/rest/v2/LogEntry)
- [Logging query language](https://docs.cloud.google.com/logging/docs/view/logging-query-language)
- [Logging access control](https://docs.cloud.google.com/logging/docs/access-control)
