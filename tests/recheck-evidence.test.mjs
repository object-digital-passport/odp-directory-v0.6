import test from "node:test";
import assert from "node:assert/strict";
import { classifyEvidence, stateForEvidence, encodeGetCreator, decodeCreatorWallet, publishedWallet } from "../tools/recheck-evidence.mjs";

const config = { chainId: 137, registryAddress: "0xabc" };
const entry = { profileId: "B-123", evidenceHost: "brand.example" };
const doc = { odp: 1, chainId: 137, registry: "0xabc", profiles: [{ profileId: "B-123" }] };

test("only valid matching evidence is found", () => {
  assert.equal(classifyEvidence(doc, entry, config), "OK");
  assert.equal(classifyEvidence({ ...doc, profiles: [] }, entry, config), "MISSING");
  assert.equal(classifyEvidence({ ...doc, profiles: [null] }, entry, config), "UNREADABLE");
  assert.equal(classifyEvidence({ ...doc, registry: 42 }, entry, config), "UNREADABLE");
  // Missing envelope fields are never evidence of removal, even with an empty profiles array.
  assert.equal(classifyEvidence({ odp: 1, profiles: [] }, entry, config), "UNREADABLE");
  assert.equal(classifyEvidence({ odp: 1, chainId: 137, profiles: [] }, entry, config), "UNREADABLE");
  assert.equal(classifyEvidence({ odp: 1, registry: "0xabc", profiles: [] }, entry, config), "UNREADABLE");
  // A valid per-entry override still counts.
  assert.equal(classifyEvidence({ ...doc, registry: "0xdef", profiles: [{ profileId: "B-123", registry: "0xabc" }] }, entry, config), "OK");
});

test("success history never follows a changed or unknown evidence source", () => {
  const saved = { source: "137:0xabc:brand.example", everFound: true, consecutiveFailures: 0 };
  assert.equal(stateForEvidence(saved, entry, config).everFound, true);
  assert.equal(stateForEvidence(saved, { ...entry, evidenceHost: "other.example" }, config).everFound, false);
  assert.equal(stateForEvidence({ everFound: true }, entry, config).everFound, false);
  assert.equal(stateForEvidence(saved, entry, { ...config, chainId: 1 }).everFound, false);
});

test("a supplied wallet needs the registry's value; no lookup result is inconclusive", () => {
  const withWallet = { ...doc, profiles: [{ profileId: "B-123", wallet: "0xAA" }] };
  assert.equal(classifyEvidence(withWallet, entry, config, "0xaa"), "OK");
  assert.equal(classifyEvidence(withWallet, entry, config, "0xbb"), "MISSING");
  assert.equal(classifyEvidence(withWallet, entry, config, undefined), "UNREADABLE");
  assert.equal(classifyEvidence({ ...doc, profiles: [{ profileId: "B-123", wallet: 5 }] }, entry, config), "UNREADABLE");
});

test("getCreator call data and result decoding", () => {
  const data = encodeGetCreator("B-123");
  assert.match(data, /^0xaf0b77c6/);
  assert.equal(data.length, 2 + 8 + 64 * 3);
  const result = `0x${"0".repeat(62)}20${"0".repeat(62)}80${"0".repeat(24)}${"ab".repeat(20)}${"0".repeat(128)}`;
  assert.equal(decodeCreatorWallet(result), `0x${"ab".repeat(20)}`);
  assert.equal(decodeCreatorWallet("0x"), null);
  assert.equal(decodeCreatorWallet(`0x${"1".repeat(64 * 5)}`), null);
});

test("malformed documents never throw, whatever the helper", () => {
  const bad = [{ odp: 1, chainId: 137, registry: "0xabc", profiles: {} },
    { odp: 1, chainId: 137, registry: "0xabc", profiles: [{ profileId: "B-123", registry: 5 }] },
    { odp: 1, chainId: 137, profiles: [{ profileId: "B-123" }] }, null, [], "x"];
  for (const d of bad) {
    assert.equal(publishedWallet(d, entry, config), null);
    assert.equal(classifyEvidence(d, entry, config), "UNREADABLE");
  }
});

test("entry order does not change whether the wallet is looked up", () => {
  // An empty wallet string still counts as published: callers must test for null, not truthiness.
  const a = { profileId: "B-123", wallet: "" }, b = { profileId: "B-123", wallet: "0xAA" };
  assert.equal(publishedWallet({ ...doc, profiles: [a, b] }, entry, config), "");
  assert.equal(classifyEvidence({ ...doc, profiles: [a, b] }, entry, config, "0xaa"), "OK");
  assert.equal(classifyEvidence({ ...doc, profiles: [b, a] }, entry, config, "0xaa"), "OK");
  assert.equal(classifyEvidence({ ...doc, profiles: [a] }, entry, config, "0xaa"), "MISSING");
  const a2 = { profileId: "B-123" };
  for (const profiles of [[a2, b], [b, a2]]) {
    const d = { ...doc, profiles };
    assert.equal(publishedWallet(d, entry, config), "0xAA");
    assert.equal(classifyEvidence(d, entry, config, "0xaa"), "OK");
    assert.equal(classifyEvidence(d, entry, config, undefined), "UNREADABLE");
  }
});
