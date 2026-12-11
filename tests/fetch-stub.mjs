// Preloaded into recheck.mjs (node --import): answers every fetch from ODP_FIXTURE
// = {"status":200,"body":"<text>","contentType":"..."} or {"throw":"<message>"}. No network.
const fx = JSON.parse(process.env.ODP_FIXTURE);
globalThis.fetch = async () => {
  if (fx.throw) throw new Error(fx.throw);
  return new Response(fx.body ?? "", {
    status: fx.status ?? 200,
    headers: { "content-type": fx.contentType ?? "application/json" },
  });
};
