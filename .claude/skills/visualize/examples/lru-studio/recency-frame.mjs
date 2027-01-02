// Position encodes recency, never the address of an entry in physical memory.
// The lesson model owns all ordering, lookup, hit and eviction decisions.
export function recencyFrame(sim) {
  const positions = Array.from({ length: sim.capacity }, (_, i) => (i - (sim.capacity - 1) / 2) * 1.86);
  const entries = sim.order.map((key, i) => ({ key, value: sim.values[key], x: positions[i] }));
  return {
    positions, entries,
    links: entries.map(({ key }, i) => ({ key, rank: i + 1 })),
    orderText: entries.map(({ key, value }) => key + ":" + value).join("  →  "),
    operation: sim.lastOp.shortLabel,
    evicted: sim.lastOp.evicted ?? null,
  };
}
