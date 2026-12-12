# Workspace design review and delivery plan

The first design pass focuses on three decisions people make in every session. Which account will I open? What can I safely change? Where is the service or identity I need? Findings come from a walkthrough of the desktop mock and the inventory code. They are hypotheses to test with operators.

| Priority | Observed friction | Change | Acceptance check |
| --- | --- | --- | --- |
| 1. Start | The welcome screen uses most of the window for a single paragraph. The next screen repeats the preview warning and wraps local runtime onto its own row, pushing profiles down. | Make the first step explain the route through setup. Keep the persistent warning, compact the provider choices and give the profiles and local route space. | At 1200 by 760 the next action is obvious. Skip, sign-in, missing tools, local runtime and read-only defaults still work. |
| 2. Orient | Overview repeats safety instructions, prioritises a subset of services and can show a failed list as zero. | Put the target and write state first. Make enabled inventory scannable with a direct route to the service. Keep runtime remediation and hidden resource prompts. | Deferred, failed and successfully empty inventory are distinct. Scanning the overview makes no new service calls. |
| 3. Navigate | Collapsed groups and long provider lists obscure services. Every Google Cloud service has the same icon. | Filter the sidebar by service or group, temporarily reveal collapsed matches and preserve layout preferences. Use distinct service glyphs. | Find a hidden match, open it with Enter, or press Escape to recover the original groups. Typing never changes cloud or starts an inventory read. |
| 4. Inspect | Operators cannot check whether a GCP service account is disabled or distinguish identities with reused names. | Add a project-scoped IAM list with status filters, stable IDs, copyable email and contextual details. | A user can find an account by ID, check status and copy its email without retrieving credentials or changing access. |

## Design constraints

Use the shipped cloud and cog mark, cool neutral surfaces, restrained indigo for selection, and semantic colours paired with words or icons. Keep focus indicators visible and respect reduced motion. Check light and dark at the minimum window size and a typical laptop size. Preserve the command palette for cross-workspace actions and keep sensitive operations behind existing confirmation flows.

## Next usability checks

- Ask operators to open a sandbox, identify the target before enabling writes, locate a service inside a collapsed group and distinguish an unavailable inventory from an empty one. Observe wrong-target selections, backtracking and requests for help.
- Investigate a common retry flow and freshness indicator across providers. Some AWS adapters return cached or empty rows without reporting the list failure. Add typed per-service status and establish reliable last-success times in the data model before displaying ages.
- Evaluate opt-in onboarding service selection against time to first workspace. Keep broad discovery available and avoid making first use longer by default.
