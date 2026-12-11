// Preloaded into recheck.mjs (node --import): answers every fetch from ODP_FIXTURE
// = {"status":200,"body":"<text>","contentType":"..."} or {"throw":"<message>"}. No network.
// POST requests (the registry JSON-RPC read) are answered from ODP_RPC_FIXTURE, same shape; unset = RPC down.
const fx = JSON.parse(process.env.ODP_FIXTURE);
const rpc = process.env.ODP_RPC_FIXTURE ? JSON.parse(process.env.ODP_RPC_FIXTURE) : { throw: "rpc unavailable" };
globalThis.fetch = async (_url, init) => {
  const f = init?.method === "POST" ? rpc : fx;
  if (f.throw) throw new Error(f.throw);
  return new Response(f.body ?? "", {
    status: f.status ?? 200,
    headers: { "content-type": f.contentType ?? "application/json" },
  });
};
