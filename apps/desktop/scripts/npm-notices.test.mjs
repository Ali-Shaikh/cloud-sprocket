// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Ali Shaikh

import assert from "node:assert/strict";
import test from "node:test";
import { expandNpmNoticeEntry } from "./npm-notices.mjs";

test("includes both bundled API versions and uses each version's directory", () => {
  const installed = new Map([["api-new", "2.13.0"], ["api-old", "2.12.5"]]);
  const entries = expandNpmNoticeEntry({
    name: "@tauri-apps/api",
    versions: ["2.12.5", "2.13.0"],
    paths: ["api-new", "api-old"],
  }, (dir) => installed.get(dir));
  assert.deepEqual(entries, [
    { version: "2.12.5", dir: "api-old" },
    { version: "2.13.0", dir: "api-new" },
  ]);
});

test("fails rather than assigning another version's copyright text", () => {
  assert.throws(() => expandNpmNoticeEntry({
    name: "@tauri-apps/api",
    versions: ["2.12.5", "2.13.0"],
    paths: ["api-old"],
  }, () => "2.12.5"), /Missing installed package for notice: @tauri-apps\/api@2\.13\.0/);
});
