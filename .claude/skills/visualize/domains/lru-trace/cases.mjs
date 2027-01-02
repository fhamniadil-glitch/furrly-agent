export function cacheTrace() {
  const cases = [];
  for (let capacity=2;capacity<=5;capacity++) {
    const recent = new Map();
    let evictions = 0, hits = 0;
    for (const [accessStep,op] of [..."ABCaDcEF"].entries()) {
      const key = op.toUpperCase();
      if (key !== op && recent.has(key)) hits++;
      if (key === op || recent.has(key)) recent.set(key,accessStep);
      if (recent.size > capacity) {
        recent.delete([...recent.keys()].sort((a,b)=>recent.get(a)-recent.get(b))[0]);
        evictions++;
      }
      const order = [...recent.keys()].sort((a,b)=>recent.get(b)-recent.get(a));
      cases.push({params:{capacity,accessStep},expected:{order,evictions,hits}});
    }
  }
  return cases;
}
