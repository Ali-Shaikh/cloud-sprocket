# Google Cloud Pub/Sub

Open a Google Cloud workspace with a gcloud configuration that has a project,
then open **Pub/Sub**. Topics and subscriptions load on demand. Refresh Discovery
reloads the inventory. A failed topic or subscription list is shown separately,
including when cached rows are available.

The account needs `pubsub.topics.list` and `pubsub.subscriptions.list` for the
respective inventories. Publishing also needs `pubsub.topics.publish` on the topic.
The Pub/Sub API must be enabled for the project.

## Publish a text message

1. Enable write mode for the workspace.
2. Select a topic. Its complete resource name is shown above the message field.
3. Enter UTF-8 text, up to 64 KiB, and choose **Publish message**.
4. Confirm the topic and project. Connected subscribers can process the message
   and trigger further work.

The result contains the message ID returned by Pub/Sub. The draft stays available
after a failure. An interrupted publish or an unexpected response can leave the
outcome uncertain, so check subscribers before sending the message again.

Publishing checks the current profile, project and write mode, verifies the topic
against a fresh project list, and checks the workspace again before sending.
Switching tabs does not allow a second publish while one is still in progress for
that profile. Message contents are passed through a temporary JSON flags file;
command arguments, diagnostics and activity logs exclude the body. Activity records
contain the topic and returned message ID.

Subscriptions show their delivery type and acknowledgement deadline. Their topic
may belong to another project. Subscription management and message consumption are
later slices.

References: [topic listing](https://docs.cloud.google.com/sdk/gcloud/reference/pubsub/topics/list),
[subscription listing](https://docs.cloud.google.com/sdk/gcloud/reference/pubsub/subscriptions/list),
[publishing](https://docs.cloud.google.com/sdk/gcloud/reference/pubsub/topics/publish),
[flags files](https://docs.cloud.google.com/sdk/gcloud/reference/topic/flags-file).
