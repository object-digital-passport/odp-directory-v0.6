// Pins what tools/recheck.mjs does with the legacy /.well-known/odp.json shape, where
// `registry` and `chainId` sit once at the top of the document instead of on every profile.
// Each case runs a COPY of tools/ in a temp directory, so the real CSV and state are never touched.
// Run: npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { COLUMNS } from "../tools/csv.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(root, "tools", "config.json"), "utf8"));
const ID = "C-000-000-000-001";
const REGISTRY = config.registryAddress;

function row(over = {}) {
  const base = {
    profileId: ID, profileType: "C", displayName: "Fixture Org", evidenceKind: "website",
    evidenceUrl: "https://fixture.example", evidenceHost: "fixture.example", checkMethod: "auto",
    status: "active", lastCheckedAt: "", lastVerifiedAt: "2026-01-01", archiveUrl: "", addedAt: "2026-01-01",
  };
  return { ...base, ...over };
}

/** Runs recheck against one row and one canned HTTP answer; returns the row, state and stdout. */
function recheck({ entry = row(), state = {}, fixture }) {
  const dir = mkdtempSync(join(tmpdir(), "odp-recheck-"));
  try {
    mkdirSync(join(dir, "tools", "state"), { recursive: true });
    for (const f of ["recheck.mjs", "csv.mjs", "config.json"]) cpSync(join(root, "tools", f), join(dir, "tools", f));
    writeFileSync(join(dir, config.csvFile), `${COLUMNS.join(",")}\n${COLUMNS.map((c) => entry[c]).join(",")}\n`);
    writeFileSync(join(dir, "tools", "state", "recheck-state.json"), JSON.stringify(state));
    const r = spawnSync(
      process.execPath,
      ["--import", join(root, "tests", "fetch-stub.mjs"), join(dir, "tools", "recheck.mjs")],
      { cwd: dir, encoding: "utf8", env: { ...process.env, ODP_FIXTURE: JSON.stringify(fixture) } },
    );
    assert.equal(r.status, 0, r.stderr);
    const [, line] = readFileSync(join(dir, config.csvFile), "utf8").trimEnd().split("\n");
    const cells = line.split(",");
    return {
      out: r.stdout,
      row: Object.fromEntries(COLUMNS.map((c, i) => [c, cells[i]])),
      state: JSON.parse(readFileSync(join(dir, "tools", "state", "recheck-state.json"), "utf8"))[ID],
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const legacy = (over = {}, profiles = [{ profileId: ID }]) => ({
  status: 200,
  body: JSON.stringify({ registry: REGISTRY, chainId: config.chainId, profiles, ...over }),
});

test("legacy doc-level registry and chainId: listed profile is active", () => {
  const r = recheck({ entry: row({ status: "unreachable" }), fixture: legacy() });
  assert.equal(r.row.status, "active");
  assert.equal(r.state.everFound, true);
  assert.equal(r.state.consecutiveFailures, 0);
  assert.match(r.row.lastCheckedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

test("legacy registry address is compared case-insensitively", () => {
  const r = recheck({ fixture: legacy({ registry: REGISTRY.toLowerCase() }) });
  assert.equal(r.row.status, "active");
});

test("legacy chainId given as a string still matches", () => {
  const r = recheck({ fixture: legacy({ chainId: String(config.chainId) }) });
  assert.equal(r.row.status, "active");
});

test("a profile-level registry/chainId overrides the legacy doc-level one", () => {
  const profiles = [{ profileId: ID, registry: "0x0000000000000000000000000000000000000001" }];
  const r = recheck({ state: { [ID]: { consecutiveFailures: 0, everFound: true } }, fixture: legacy({}, profiles) });
  assert.equal(r.row.status, "removed");
});

test("legacy doc listing the profile for another registry: removed only if it was ever found", () => {
  const fixture = legacy({ registry: "0x0000000000000000000000000000000000000001" });
  assert.equal(recheck({ state: { [ID]: { consecutiveFailures: 0, everFound: true } }, fixture }).row.status, "removed");
  const never = recheck({ fixture });
  assert.equal(never.row.status, "active");
  assert.equal(never.state.consecutiveFailures, 1);
});

test("legacy doc listing the profile for another chain is MISSING", () => {
  const r = recheck({ state: { [ID]: { consecutiveFailures: 0, everFound: true } }, fixture: legacy({ chainId: 1 }) });
  assert.equal(r.row.status, "removed");
  assert.match(r.out, /active -> removed/);
});

test("legacy doc without a profiles array is unreadable, never a warning", () => {
  const body = JSON.stringify({ registry: REGISTRY, chainId: config.chainId });
  const r = recheck({ state: { [ID]: { consecutiveFailures: 0, everFound: true } }, fixture: { status: 200, body } });
  assert.equal(r.row.status, "active");
  assert.equal(r.state.lastResult, "UNREADABLE");
  assert.equal(r.state.consecutiveFailures, 1);
});

test("HTML catch-all and HTTP errors are unreadable, and only the third failure marks unreachable", () => {
  for (const fixture of [{ status: 200, body: "<html></html>" }, { status: 503 }, { throw: "ECONNREFUSED" }]) {
    const state = { [ID]: { consecutiveFailures: config.unreachableAfterConsecutiveFailures - 1, everFound: true } };
    assert.equal(recheck({ state, fixture }).row.status, "unreachable");
    assert.equal(recheck({ fixture }).row.status, "active");
  }
});
