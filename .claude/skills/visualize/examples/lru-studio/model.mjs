const LRU_SEQUENCE = [
  { kind: "PUT", key: "A", value: 42 },
  { kind: "PUT", key: "B", value: 17 },
  { kind: "PUT", key: "C", value: 89 },
  { kind: "GET", key: "A" },
  { kind: "PUT", key: "D", value: 53 },
  { kind: "GET", key: "C" },
  { kind: "PUT", key: "E", value: 71 },
  { kind: "PUT", key: "F", value: 64 },
];

export function simModel(params, variant) {
  const defaultCap = variant === "tight" ? 3 : 4;
  const rawCap = params && params.capacity != null ? Number(params.capacity) : defaultCap;
  const capacity = Math.max(2, Math.min(5, Math.round(Number.isFinite(rawCap) ? rawCap : defaultCap)));

  const rawStep = params && params.accessStep != null ? Number(params.accessStep) : 2;
  const accessStep = Math.max(0, Math.min(LRU_SEQUENCE.length - 1, Math.round(Number.isFinite(rawStep) ? rawStep : 2)));

  // Real LRU Cache state: order[0] = MRU head (slot 1), order[order.length - 1] = LRU tail
  const order = [];
  const values = {};
  let hits = 0;
  let misses = 0;
  let evictions = 0;
  let lastEvicted = null;
  let lastEvictedValue = null;
  let lastOp = null;

  for (let i = 0; i <= accessStep; i++) {
    const op = LRU_SEQUENCE[i];
    if (op.kind === "GET") {
      const idx = order.indexOf(op.key);
      if (idx >= 0) {
        hits += 1;
        order.splice(idx, 1);
        order.unshift(op.key);
        lastOp = {
          kind: "GET",
          key: op.key,
          value: values[op.key],
          status: "HIT",
          label: 'GET("' + op.key + '") → ' + values[op.key],
          shortLabel: "GET " + op.key + " · HIT",
        };
      } else {
        misses += 1;
        lastOp = {
          kind: "GET",
          key: op.key,
          value: null,
          status: "MISS",
          label: 'GET("' + op.key + '") → ∅',
          shortLabel: "GET " + op.key + " · MISS",
        };
      }
    } else {
      const idx = order.indexOf(op.key);
      if (idx >= 0) {
        hits += 1;
        values[op.key] = op.value;
        order.splice(idx, 1);
        order.unshift(op.key);
        lastOp = {
          kind: "PUT",
          key: op.key,
          value: op.value,
          status: "HIT",
          label: 'PUT("' + op.key + '", ' + op.value + ")",
          shortLabel: "PUT " + op.key + " · UPD",
        };
      } else {
        misses += 1;
        let evictedThisStep = null;
        if (order.length >= capacity) {
          evictedThisStep = order.pop();
          lastEvicted = evictedThisStep;
          lastEvictedValue = values[evictedThisStep];
          delete values[evictedThisStep];
          evictions += 1;
        }
        values[op.key] = op.value;
        order.unshift(op.key);
        lastOp = {
          kind: "PUT",
          key: op.key,
          value: op.value,
          status: evictedThisStep ? "EVICT" : "MISS",
          evicted: evictedThisStep,
          label: 'PUT("' + op.key + '", ' + op.value + ")",
          shortLabel: evictedThisStep
            ? "PUT " + op.key + " · EVICT " + evictedThisStep
            : "PUT " + op.key + " · ADD",
        };
      }
    }
  }

  const totalLookups = hits + misses;
  const hitRatePct = totalLookups > 0 ? Math.round((hits / totalLookups) * 100) : 0;

  return {
    capacity,
    size: order.length,
    accessStep,
    totalOps: LRU_SEQUENCE.length,
    order,
    values,
    hits,
    misses,
    hitRatePct,
    evictions,
    lastEvicted,
    lastEvictedValue,
    lastOp,
  };
}
