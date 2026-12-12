# CloudSprocket project status

**Last updated:** 13 December 2026

**Latest release:** [v0.9.30](https://github.com/Ali-Shaikh/cloud-sprocket/releases/tag/v0.9.30)
**Recent releases:** v0.9.30 (JSON dependency security fixes), v0.9.29 (Cloud SQL metadata), v0.9.28 (Cloud Logging recent-entry reads), v0.9.27 (global Secret Manager metadata)

**Post-v0.9.30 on `dev` (not yet released):** Workspace navigation, setup and inventory redesign plus read-only IAM service accounts.

CloudSprocket is a local-first desktop cloud workbench: React + TypeScript + Tauri v2 + Go sidecar. The PySide6 legacy app was removed in PR #67. The Tauri rewrite is the active product. The app is labelled **Developer Preview** (not production-ready).

---

## Done

The [workspace design review](workspace-design.md) covers first run, profile discovery, service navigation, inventory status and follow-up usability checks.

### Core platform

- Tauri v2 desktop shell with Go JSON-RPC sidecar
- Multi-cloud profile discovery (AWS, Azure, GCP config visibility)
- Session/workspace model, SQLite persistence, write-mode gating for local endpoints and cloud profiles where permitted
- Local Runtime tab: Docker, LocalStack, floci-az emulator management
- OpenTofu deploy engine with 23 bundled recipes (AWS + Azure)
- Rail/sidebar UX redesign (v0.8.20): unified glyphs, app menu, profile badges
- Developer Preview labelling (v0.8.34): README, connect banner, workspace strip, app menu, window title
- Performance work (v0.8.10–v0.8.11): `runtime.get` poll split, Azure deferred inventory, parallel enrichers, code splitting, table virtualisation
- AWS deferred inventory (v0.8.23, PR #69): `aws.inventory.get` RPC
- Per-action capabilities (v0.8.23, PRs #71–#73)
- App.tsx decomposition Steps 4a–4d (v0.8.23–v0.8.24, PRs #74–#77); action hooks (v0.8.25, PR #78); further shell trim (~1,548 lines)
- **F-028** desktop providers: `AwsActionsProvider`, `AzureActionsProvider`, `WorkspaceNavigationProvider`, `WorkspaceSessionProvider`, `RuntimeEmulatorProvider`, `AwsActionStatusProvider`, `AzureActionStatusProvider` (slices 1–7; Azure loading flags on action-status context)
- TanStack Query narrow pilot (v0.8.28, PR #84): `runtime.get` poll + `deployments.list`
- Developer Toolbox (v0.8.28, PR #83)
- Service enablement Phases 1–3 (v0.8.27, PR #82)
- Shared `ResourceInventoryShell` + `ResourceTable` across all AWS inventory tabs and Azure Storage
- Multi-platform CI and release builds (Windows, macOS, Linux) with SBOM + provenance on tags
- Vendor-neutral chaos labs with Docker pause/unpause, per-step capability
  reasons, automatic cleanup, and daemon restart recovery
- **F-029** application domain extraction: `runtime`, `deployment`, `sessionport`, `app/aws`, `app/azure`, `app/labs` (Phases 0–6c; check registry + invoke-write dispatch in labs domain)

### AWS (live)

Eighteen service tabs: S3, EC2, Lambda, DynamoDB, SQS, SNS, RDS, ECS, API Gateway, Secrets Manager, IAM, CloudWatch Logs, EKS, CloudFormation, EventBridge, Route 53, ELBv2, KMS.

Write operations (LocalStack / local endpoints only unless noted; Phases 1–3 shipped):

| Service | Operations |
|---------|------------|
| S3 | Upload, delete object, create bucket, **copy object**, **create folder prefix** |
| EC2 | Start, stop, reboot, run, terminate |
| Lambda | Invoke, create, delete |
| SQS | Peek, send, create queue, **purge queue** |
| SNS | Publish, create topic, **create subscription** |
| DynamoDB | Put item, delete item, **sample scan load more**, **Query-by-key (read-only)** |
| RDS | Start, stop, **reboot** instance |
| ECS | **Force new deployment**, **update desired count (scale)** |
| Logs | Create log group, put log events, **filter/search events** |
| IAM | Create role |

### Azure (live)

Eleven service tabs plus four operational tools (15 Azure nav entries).

Storage depth workflows: **blob copy**, **folder prefix create**, **signed read SAS**, and **queue send** (write-gated where applicable).

Recent highlights: WAF workbench, Log Analytics, PostgreSQL Flexible Server start/stop, storage queue purge, Front Door cache purge, Cosmos SQL query and delete item, Bastion list/connect (cloud CLI), floci-az OpenTofu contract. Azure inventory/selection/writes/Bastion extracted to `internal/app/azure` (F-029 Phases 5a–5e).

### GCP (live via gcloud CLI)

Nine live service tabs:

| Service | Operations |
|---------|------------|
| Cloud Storage | List buckets/objects, prefix nav, create bucket, upload/delete, copy within a bucket, **signed read URL** |
| Compute Engine | List VMs, start, stop and hard reset |
| Cloud Functions | List (1st and 2nd gen), select, invoke and delete |
| GKE | List clusters and node pools, get credentials and update kubeconfig |
| Pub/Sub | List topics and subscriptions, publish UTF-8 text after confirmation |
| Secret Manager | List global secret metadata, replication locations and version states |
| Cloud Logging | List project log names, read recent entries by time window and minimum severity |
| Cloud SQL | List instance configuration and selected-instance database metadata |
| [IAM](gcp-iam.md) | Inspect project service accounts, filter by status and copy email addresses |

Write mutations gated by per-session `gcpWriteModeEnabled`. Profile discovery and overview remain available.

---

## Pre-v0.9 backlog (completed)

| Item | Status |
|------|--------|
| Step 5: ResourceTable for CloudFormation + EventBridge | Done |
| Step 6: S3 copy + folder prefix; Azure blob copy + folder prefix | Done |
| AWS write ops Phases 2–3 RPC routing in `service.go` | Fixed |
| floci-ui Steps 1–5 execution targets | Done |

---

## Architecture residual

F-028 desktop providers and F-029 daemon domain extraction for the planned phases are **complete** on `dev` (through F-028 slice 7 and F-029 Phase 6c). Remaining items are product polish, not blocked architecture:

| Item | Notes |
|------|--------|
| Azure Bastion UX | Optional polish only; cloud CLI `az network bastion` dependency is intentional |
| Live multi-cloud smoke | Manual against real AWS/Azure/GCP profiles after installers |

---

## Not done (deferred or external)

| Item | Target |
|------|--------|
| Cosmos SQL query panel (Step 6 remainder) | Done in v0.9.15 |
| Broader AWS write ops on inventory-only tabs (API GW, CFN, etc.) | Low priority; inventory-first by design |
| Service enablement Phase 4 onboarding wizard | v0.9.x polish |
| Deeper GCP workspace (conditional project policies and SDK path undecided) | Next service slices; v0.10 scope decision |
| Legacy AWS: Who Am I, SSO login/logout UI, open-config folder | Breadth vs polish |
| Performance Phase 4 (partial snapshots, push events) | v0.10 stabilisation |
| Upstream Rust advisory warnings | Four maintenance trackers: #435, #436, #437, #444; require upstream fixes or dependency migrations |
| Repository lint backlog | Existing desktop and backend lint steps remain non-blocking while findings are cleared |
| Release signing + auto-update | v1.0 |
| Hosted recipe registry | v2.0 |
| floci-az official Postgres image | External; local build works |

---

## Key references

| Document | Scope |
|----------|-------|
| `local/plans/V0.9-V1.0-PLAN.md` | Recipes + labs arc |
| `local/checkpoint.md` | Session resume log (gitignored) |
| `docs/floci-ui-inspiration.md` | Steps 1–6 execution order |
| `docs/aws-services-expansion-plan.md` | AWS tabs |
| `docs/aws-write-operations-plan.md` | AWS write RPC phases |
| `docs/service-enablement-plan.md` | Provider/service toggles |
| `CHANGELOG.md` | User-facing release notes |
