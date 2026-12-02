// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

// pnpm groups versions of a package into one licence-report entry. Match each
// version to its installed directory so its own copyright text is collected.
export function expandNpmNoticeEntry(entry, versionForPath) {
  const versions = entry.versions?.length ? entry.versions : ["unknown"];
  return versions.map((version) => {
    const dir = versions.length === 1
      ? entry.paths?.[0]
      : entry.paths?.find((candidate) => versionForPath(candidate) === version);
    if (!dir && versions.length > 1) {
      throw new Error(`Missing installed package for notice: ${entry.name}@${version}`);
    }
    return { version, dir };
  });
}
