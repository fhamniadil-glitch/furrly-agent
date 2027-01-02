// A seeded FIFO sample, distinct from the steady-state expectation.
// Two independent streams keep the nth arrival and nth service draw
// comparable when replaying a different pair of rates.
function intervals(rate, seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return -Math.log(((seed >>> 0) + 0.5) / 4294967296) / rate;
  };
}

export function createQueueTrace(arrival, capacity) {
  for (const rate of [arrival, capacity]) {
    if (!Number.isFinite(rate) || rate <= 0 || rate > 120) throw new RangeError("Invalid queue rate");
  }
  const interarrival = intervals(arrival, 0x31ae7dfa);
  const serviceTime = intervals(capacity, 0x951f305d);
  let elapsed = 0, arrived = 0, completed = 0;
  let nextArrival = interarrival(), nextDeparture = Infinity;
  let lastArrival = -Infinity, lastDeparture = -Infinity;
  return function advance(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 1) throw new RangeError("Invalid sample interval");
    elapsed += seconds;
    while (Math.min(nextArrival, nextDeparture) <= elapsed) {
      if (nextArrival <= nextDeparture) {
        lastArrival = nextArrival;
        nextArrival += interarrival();
        if (arrived === completed) nextDeparture = lastArrival + serviceTime();
        arrived++;
      } else {
        lastDeparture = nextDeparture;
        completed++;
        nextDeparture = arrived > completed ? lastDeparture + serviceTime() : Infinity;
      }
    }
    return {
      elapsed, arrived, completed, busy: arrived > completed,
      waiting: Math.max(0, arrived - completed - 1),
      nextArrival, lastArrival, lastDeparture,
    };
  };
}

// Plot Wq = 1000ρ / (μ(1−ρ)) milliseconds against offered load ρ.
// Stop at the chart ceiling rather than drawing a finite value at saturation.
export function waitCurve(capacity, ceiling) {
  const limit = ceiling * capacity / (1000 + ceiling * capacity);
  return Array.from({ length: 81 }, (_, i) => {
    const rho = limit * i / 80;
    return { rho, waitMs: 1000 * rho / (capacity * (1 - rho)) };
  });
}
