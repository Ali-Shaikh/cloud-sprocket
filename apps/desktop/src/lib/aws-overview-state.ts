// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import { awsInventoryStatusMessage } from "@/lib/aws-inventory";
import type { AwsInventoryScope, WorkspaceSnapshot } from "@/types/backend";

/**
 * AWS snapshots lack the inventory flags used by Azure and GCP. A region list
 * alone is sufficient for tab navigation, but not evidence of zero resources.
 * Keep this presentation check separate from the fetch decision.
 */
export function awsOverviewState(
  workspace: WorkspaceSnapshot,
  scope: AwsInventoryScope,
  count: number,
): "loaded" | "deferred" | "unavailable" | "error" {
  const message = awsInventoryStatusMessage(workspace, scope)?.trim() ?? "";
  if (/^No (EC2 )?region is available/i.test(message)) return "unavailable";
  if (/^(Could not|Failed to|Unable to|Error\b)/i.test(message)) return "error";
  if (count > 0) return "loaded";
  // Restrict zeros to explicit list results. Unknown copy, selection prompts
  // and "Loaded N region(s)" all leave the resource count undetermined.
  const empty =
    /^No .+ were returned for |^No buckets are currently available|^Loaded 0 (?!region)/i;
  return empty.test(message) ? "loaded" : "deferred";
}
