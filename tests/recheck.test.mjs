// Pins what tools/recheck.mjs does with the v0.7 /.well-known/odp.json shape (SPEC §22.10):
// {"odp":1,"chainId","registry","profiles":[{"profileId","wallet"?}]}, an entry MAY override chainId/registry.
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
// History is keyed to chain:registry:host, so a v0.6-era state can never carry over to v0.7.
const SOURCE = `${config.chainId}:${REGISTRY.toLowerCase()}:fixture.example`;
const seen = (over = {}) => ({ [ID]: { source: SOURCE, consecutiveFailures: 0, everFound: true, ...over } });

function row(over = {}) {
  const base = {
    profileId: ID, profileType: "C", displayName: "Fixture Org", evidenceKind: "website",
    evidenceUrl: "https://fixture.example", evidenceHost: "fixture.example", checkMethod: "auto",
    status: "active", lastCheckedAt: "", lastVerifiedAt: "2026-01-01", archiveUrl: "", addedAt: "2026-01-01",
  };
  return { ...base, ...over };
}

/** Runs recheck against one row and one canned HTTP answer; returns the row, state and stdout. */
function recheck({ entry = row(), state = {}, fixture, rpc }) {
  const dir = mkdtempSync(join(tmpdir(), "odp-recheck-"));
  try {
    mkdirSync(join(dir, "tools", "state"), { recursive: true });
    for (const f of ["recheck.mjs", "recheck-evidence.mjs", "csv.mjs", "config.json"]) cpSync(join(root, "tools", f), join(dir, "tools", f));
    writeFileSync(join(dir, config.csvFile), `${COLUMNS.join(",")}\n${COLUMNS.map((c) => entry[c]).join(",")}\n`);
    writeFileSync(join(dir, "tools", "state", "recheck-state.json"), JSON.stringify(state));
    const r = spawnSync(
      process.execPath,
      ["--import", join(root, "tests", "fetch-stub.mjs"), join(dir, "tools", "recheck.mjs")],
      { cwd: dir, encoding: "utf8", env: { ...process.env, ODP_FIXTURE: JSON.stringify(fixture), ...(rpc ? { ODP_RPC_FIXTURE: JSON.stringify(rpc) } : {}) } },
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
  body: JSON.stringify({ odp: 1, registry: REGISTRY, chainId: config.chainId, profiles, ...over }),
});

test("v0.7 doc-level registry and chainId: listed profile is active", () => {
  const r = recheck({ entry: row({ status: "unreachable" }), fixture: legacy() });
  assert.equal(r.row.status, "active");
  assert.equal(r.state.everFound, true);
  assert.equal(r.state.consecutiveFailures, 0);
  assert.match(r.row.lastCheckedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
});

test("registry address is compared case-insensitively", () => {
  const r = recheck({ fixture: legacy({ registry: REGISTRY.toLowerCase() }) });
  assert.equal(r.row.status, "active");
});

test("chainId given as a string is not accepted (UNREADABLE, never a warning)", () => {
  const r = recheck({ state: seen(), fixture: legacy({ chainId: String(config.chainId) }) });
  assert.equal(r.row.status, "active");
  assert.equal(r.state.lastResult, "UNREADABLE");
});

test("a profile-level registry/chainId overrides the v0.7 doc-level one", () => {
  const profiles = [{ profileId: ID, registry: "0x0000000000000000000000000000000000000001" }];
  const r = recheck({ state: seen(), fixture: legacy({}, profiles) });
  assert.equal(r.row.status, "removed");
});

test("doc listing the profile for another registry: removed only if it was ever found", () => {
  const fixture = legacy({ registry: "0x0000000000000000000000000000000000000001" });
  assert.equal(recheck({ state: seen(), fixture }).row.status, "removed");
  // Never found for this source: no warning, just a failure count.
  const never = recheck({ state: seen({ everFound: false }), fixture });
  assert.equal(never.row.status, "active");
  assert.equal(never.state.consecutiveFailures, 1);
});

test("doc listing the profile for another chain is MISSING", () => {
  const r = recheck({ state: seen(), fixture: legacy({ chainId: 1 }) });
  assert.equal(r.row.status, "removed");
  assert.match(r.out, /active -> removed/);
});

test("doc without a profiles array is unreadable, never a warning", () => {
  const body = JSON.stringify({ odp: 1, registry: REGISTRY, chainId: config.chainId });
  const r = recheck({ state: seen(), fixture: { status: 200, body } });
  assert.equal(r.row.status, "active");
  assert.equal(r.state.lastResult, "UNREADABLE");
  assert.equal(r.state.consecutiveFailures, 1);
});

test("HTML catch-all and HTTP errors are unreadable, and only the third failure marks unreachable", () => {
  for (const fixture of [{ status: 200, body: "<html></html>" }, { status: 503 }, { throw: "ECONNREFUSED" }]) {
    const state = seen({ consecutiveFailures: config.unreachableAfterConsecutiveFailures - 1 });
    assert.equal(recheck({ state, fixture }).row.status, "unreachable");
    assert.equal(recheck({ state: seen(), fixture }).row.status, "active");
  }
});

test("the v0.6 registry is not the v0.7 registry: a doc listing only the old one is MISSING", () => {
  const fixture = legacy({ registry: "0x012aC6393464A73EC16131D701ff2e000695b91b" });
  assert.equal(recheck({ state: seen(), fixture }).row.status, "removed");
});

test("a doc without odp:1 or a non-JSON content type is unreadable, never a warning", () => {
  const state = seen();
  const noOdp = JSON.parse(legacy().body);
  delete noOdp.odp;
  for (const fixture of [{ status: 200, body: JSON.stringify(noOdp) }, { ...legacy(), contentType: "text/html" }]) {
    const r = recheck({ state, fixture });
    assert.equal(r.row.status, "active");
    assert.equal(r.state.lastResult, "UNREADABLE");
  }
});

const W1 = "0x00000000000000000000000000000000000000aa";
const creatorReply = (wallet) => ({
  status: 200,
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, result: `0x${(32).toString(16).padStart(64, "0")}${(128).toString(16).padStart(64, "0")}${wallet.slice(2).padStart(64, "0")}${"0".repeat(64)}${"0".repeat(64)}` }),
});

test("a published wallet equal to the registry's (case-insensitive) counts", () => {
  const r = recheck({ fixture: legacy({}, [{ profileId: ID, wallet: W1.toUpperCase().replace("0X", "0x") }]), rpc: creatorReply(W1) });
  assert.equal(r.row.status, "active");
  assert.equal(r.state.lastResult, "OK");
});

test("a published wallet different from the registry's does not count: removed only if ever found", () => {
  const fixture = legacy({}, [{ profileId: ID, wallet: "0x00000000000000000000000000000000000000bb" }]);
  assert.equal(recheck({ state: seen(), fixture, rpc: creatorReply(W1) }).row.status, "removed");
  const never = recheck({ state: seen({ everFound: false }), fixture, rpc: creatorReply(W1) });
  assert.equal(never.row.status, "active");
  assert.equal(never.state.everFound, false);
});

test("an unavailable registry lookup is inconclusive, never a warning", () => {
  const fixture = legacy({}, [{ profileId: ID, wallet: W1 }]);
  for (const rpc of [undefined, { status: 500 }, { status: 200, body: "{}" }]) {
    const r = recheck({ state: seen(), fixture, rpc });
    assert.equal(r.row.status, "active");
    assert.equal(r.state.lastResult, "UNREADABLE");
  }
});

test("an active row with no saved history keeps the retry threshold on its first failed check", () => {
  for (const fixture of [{ status: 503 }, { throw: "ETIMEDOUT" }]) {
    const r = recheck({ fixture });
    assert.equal(r.row.status, "active");
    assert.equal(r.state.consecutiveFailures, 1);
  }
});

test("a known evidence source that changed invalidates the status at once", () => {
  const state = seen();
  state[ID].source = `${config.chainId}:0x0000000000000000000000000000000000000001:fixture.example`;
  assert.equal(recheck({ state, fixture: { status: 503 } }).row.status, "unreachable");
});
