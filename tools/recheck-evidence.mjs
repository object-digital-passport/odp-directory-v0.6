// An unparseable or malformed response cannot prove that a profile was removed.
const matches = (profile, doc, entry, config) =>
  profile.profileId === entry.profileId &&
  (profile.registry ?? doc.registry).toLowerCase() === config.registryAddress.toLowerCase() &&
  (profile.chainId ?? doc.chainId) === config.chainId;

// SPEC §22.10 envelope: top-level chainId and registry are required even when entries override them.
function validShape(doc) {
  if (!doc || typeof doc !== "object" || doc.odp !== 1 || !Array.isArray(doc.profiles)) return false;
  if (typeof doc.registry !== "string" || !Number.isSafeInteger(doc.chainId)) return false;
  return doc.profiles.every((profile) => profile && typeof profile === "object" && !Array.isArray(profile) &&
    typeof profile.profileId === "string" &&
    (profile.wallet === undefined || typeof profile.wallet === "string") &&
    typeof (profile.registry ?? doc.registry) === "string" &&
    Number.isSafeInteger(profile.chainId ?? doc.chainId));
}

/** The `wallet` an entry publishes for this profile in this registry, or null when none (or the document is malformed). */
export function publishedWallet(doc, entry, config) {
  if (!validShape(doc)) return null;
  // Any matching entry with a wallet triggers the lookup, so entry order never changes the outcome.
  const hit = doc.profiles.find((p) => matches(p, doc, entry, config) && typeof p.wallet === "string");
  return hit ? hit.wallet : null;
}

// registryWallet: getCreator(profileId).wallet read from the registry; undefined = not looked up / lookup failed.
export function classifyEvidence(doc, entry, config, registryWallet) {
  if (!validShape(doc)) return "UNREADABLE";
  const hits = doc.profiles.filter((p) => matches(p, doc, entry, config));
  if (hits.length === 0) return "MISSING";
  // SPEC §22.10: a supplied wallet counts only if it equals getCreator(profileId).wallet.
  const supplied = hits.filter((p) => typeof p.wallet === "string");
  if (supplied.length === 0) return "OK";
  if (registryWallet === undefined) return "UNREADABLE"; // registry unavailable: inconclusive, never a warning
  return supplied.some((p) => p.wallet.toLowerCase() === registryWallet.toLowerCase()) ? "OK" : "MISSING";
}

// A previous success only applies to the same site and registry generation.
export function stateForEvidence(previous, entry, config) {
  const source = `${config.chainId}:${config.registryAddress.toLowerCase()}:${entry.evidenceHost.toLowerCase()}`;
  if (previous?.source !== source) return { source, consecutiveFailures: 0, everFound: false };
  return previous;
}

// keccak256("getCreator(string)")[0..4]; the ABI is chain/abi/IODPRegistry.json in the specifications repo.
const GET_CREATOR = "af0b77c6";
const word = (n) => n.toString(16).padStart(64, "0");

export function encodeGetCreator(profileId) {
  const data = Buffer.from(profileId, "utf8");
  return `0x${GET_CREATOR}${word(32)}${word(data.length)}${data.toString("hex").padEnd(Math.ceil(data.length / 32) * 64, "0")}`;
}

/** Wallet from the ABI-encoded CreatorRecord tuple (dynamic: offset word, then creatorId offset, wallet, ...); null if malformed. */
export function decodeCreatorWallet(hex) {
  if (typeof hex !== "string" || !/^0x([0-9a-f]{2})*$/i.test(hex) || hex.length < 2 + 64 * 5) return null;
  const w = hex.slice(2 + 64 * 2, 2 + 64 * 3);
  return /^0{24}/.test(w) ? `0x${w.slice(24)}` : null;
}
